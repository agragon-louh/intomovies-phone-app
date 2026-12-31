package com.intomovies.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.util.concurrent.Executor;

/**
 * Check the release manifest on launch and on return after five minutes.
 * A banner offers the update outside fullscreen. Only tapping Update downloads
 * the APK. Dismissing the banner hides it for that version.
 *
 * After the tap, the APK is downloaded straight into Android's installer. On Android 12+ the
 * app asks to install without a second prompt (the user already said yes); Android decides,
 * and otherwise shows its normal "Do you want to update this app?" screen. Android refuses any
 * APK that isn't this app signed with the same key.
 */
final class Updater {

    private static final long PENDING_MAX_AGE_MS = 60L * 60 * 1000;
    private static final long MAX_APK_BYTES = 100L * 1024 * 1024;

    private static final int HIDDEN = 0, AVAILABLE = 1, DOWNLOADING = 2, INSTALLING = 3;

    /** The Updater of the live activity, so the install receiver can reset its banner. */
    private static WeakReference<Updater> active = new WeakReference<>(null);
    private static Intent pendingConfirm;
    private static final String CONFIRM_INSTALL = "android.content.pm.action.CONFIRM_INSTALL";

    static final class Update {
        int code;
        String name, apk;

        static Update from(JSONObject o) throws org.json.JSONException {
            Update u = new Update();
            u.code = o.getInt("versionCode");
            String n = o.optString("versionName", String.valueOf(u.code));
            u.name = n.length() > 20 ? n.substring(0, 20) : n;   // from the repo: keep it short
            u.apk = o.getString("apk");
            return u;
        }

        String toJson() {
            try {
                return new JSONObject().put("versionCode", code).put("versionName", name)
                        .put("apk", apk).toString();
            } catch (org.json.JSONException e) {
                return "{}";
            }
        }

        boolean usable() {
            return code > BuildConfig.VERSION_CODE && apk.startsWith(RemoteConfig.APK_PREFIX);
        }

        Update offerUnlessDismissed(int dismissed) {
            return usable() && code > dismissed ? this : null;
        }

        boolean sameRelease(Update other) {
            return other != null && sameRelease(other.code, other.apk);
        }

        boolean sameRelease(int targetCode, String targetApk) {
            return code == targetCode && apk.equals(targetApk);
        }
    }

    private final Activity act;
    private final Executor bg;
    private final Handler ui;
    private final SharedPreferences prefs;
    private final FrameLayout root;
    private final boolean isTv;
    private View banner;
    private TextView bannerText, closeButton;
    private Button updateButton;
    private int updateBtnId, closeBtnId;
    private int state = HIDDEN;
    private boolean videoMode;
    private Update available;
    private UpdateDownload currentDownload;
    private long downloadStartedAt, installingAt;
    private final Runnable installTimeout = this::recoverStalledInstall;
    private final CheckSchedule checks = new CheckSchedule();
    private AlertDialog permissionDialog;
    private boolean savingPermission;
    private boolean resumed;

    Updater(Activity act, FrameLayout root, Executor bg, Handler ui, boolean isTv) {
        this.act = act;
        this.root = root;
        this.bg = bg;
        this.ui = ui;
        this.isTv = isTv;
        prefs = act.getSharedPreferences("updates", Activity.MODE_PRIVATE);
        buildBanner();
        active = new WeakReference<>(this);
    }

    private boolean gone() { return act.isFinishing() || act.isDestroyed(); }

    // ---- Lifecycle (called by MainActivity) ------------------------------------------------

    void onCreate() {
        // First start after an update: say so.
        int last = prefs.getInt("lastVersion", 0);
        if (last != 0 && BuildConfig.VERSION_CODE > last) {
            forgetInstall(prefs);
            toast(act.getString(R.string.update_installed, BuildConfig.VERSION_NAME));
        }
        prefs.edit().putInt("lastVersion", BuildConfig.VERSION_CODE).apply();

        // An update found earlier: show the banner straight away, no network needed.
        String saved = prefs.getString("available", null);
        if (saved != null) {
            try {
                Update u = Update.from(new JSONObject(saved));
                if (u.usable()) offer(u); else prefs.edit().remove("available").apply();
            } catch (org.json.JSONException e) {
                prefs.edit().remove("available").apply();
            }
        }
    }

    void onResume() {
        resumed = true;
        active = new WeakReference<>(this);
        // The first resume is the launch check. Creating the activity only restores cached data.
        checkForUpdate(false);
        resumeUpdateUi();
    }

    void onPause() {
        resumed = false;
    }

    /** Fullscreen video on or off: the banner stays out of the way of videos. */
    void setVideoMode(boolean on) {
        videoMode = on;
        refreshBanner();
        if (!on) resumeUpdateUi();
    }

    private void resumeUpdateUi() {
        if (!resumed || videoMode || gone()) return;
        recoverStalledInstall();
        launchPendingConfirm();
        continueAfterPermission();
        allowInstallWhenReady();
    }

    static boolean recentRequest(long age) {
        return age >= 0 && age <= PENDING_MAX_AGE_MS;
    }

    // A session can finish in the background. Apply any due feed check before
    // releasing the worker, so a withdrawn or replaced APK can still be abandoned.
    private void allowInstallWhenReady() {
        if (state != DOWNLOADING || currentDownload == null || !currentDownload.isReady()
                || !resumed || videoMode || gone()) return;
        long now = SystemClock.elapsedRealtime();
        if (!recentRequest(now - downloadStartedAt)) {
            if (cancelDownload()) restoreOffer();
        } else if (!checks.fresh(now)) {
            checkForUpdate(false);
        } else {
            currentDownload.allowCommit(true, () -> setState(INSTALLING));
        }
    }

    // Some installers close without delivering a terminal callback. Retire
    // only that attempt. A late broadcast must not reset a later download.
    private void recoverStalledInstall() {
        if (state != INSTALLING || recentRequest(SystemClock.elapsedRealtime() - installingAt)) return;
        resetInstall();
    }

    private void resetInstall() {
        forgetInstall(prefs);
        currentDownload = null;
        restoreOffer();
    }

    void onDestroy() {
        resumed = false;
        ui.removeCallbacks(installTimeout);
        cancelDownload();
        if (permissionDialog != null && permissionDialog.isShowing()) {
            permissionDialog.dismiss();
        }
        permissionDialog = null;
    }

    private boolean cancelDownload() {
        UpdateDownload download = currentDownload;
        if (download == null || !download.cancel()) return false;
        currentDownload = null;
        HttpURLConnection c = download.connection.getAndSet(null);
        if (c == null) return true;
        Thread t = new Thread(() -> {
            try { c.disconnect(); } catch (Exception ignored) { }
        }, "im-dl-cancel");
        t.setDaemon(true);
        t.start();
        return true;
    }

    private static void clearConfirmation(SharedPreferences prefs) {
        pendingConfirm = null;
        if (prefs.contains("confirmAt") || prefs.contains("confirmSession")) {
            prefs.edit().remove("confirmSession").remove("confirmInstaller").remove("confirmAt")
                    .remove("confirmVersion").apply();
        }
    }

    private static void forgetInstall(SharedPreferences prefs) {
        clearConfirmation(prefs);
        prefs.edit().remove("installSession").remove("prompted")
                .remove("installCode").remove("installApk").remove("installAt").apply();
    }

    private static boolean recentInstall(SharedPreferences prefs) {
        return prefs.contains("installAt")
                && recentRequest(System.currentTimeMillis() - prefs.getLong("installAt", 0));
    }

    static boolean acceptsInstallResult(int expected, int incoming, boolean prompt, boolean prompted) {
        return expected >= 0 && expected == incoming && !(prompt && prompted);
    }

    static boolean canRestoreConfirmation(long age, int installed, int original, String app,
                                          String installer, String target) {
        return recentRequest(age) && installed == original
                && app.equals(installer) && app.equals(target);
    }

    // Retain only the identity of the system installer and its session across process death.
    private Intent restoredConfirmation() {
        int id = prefs.getInt("confirmSession", -1);
        if (available == null || !prefs.contains("confirmAt")) return null;
        long age = System.currentTimeMillis() - prefs.getLong("confirmAt", 0);
        int original = prefs.getInt("confirmVersion", -1);
        if (!recentRequest(age) || original != BuildConfig.VERSION_CODE) return null;
        // Some vendors provide a one-use intent without a recoverable session ID.
        if (id < 0) return pendingConfirm;
        try {
            PackageInstaller.SessionInfo info = act.getPackageManager().getPackageInstaller().getSessionInfo(id);
            if (info == null || !canRestoreConfirmation(age, BuildConfig.VERSION_CODE, original, act.getPackageName(),
                    info.getInstallerPackageName(), info.getAppPackageName())) return null;
            if (pendingConfirm != null) return pendingConfirm;
            ComponentName installer = ComponentName.unflattenFromString(prefs.getString("confirmInstaller", ""));
            if (installer == null) return null;
            return new Intent(CONFIRM_INSTALL).setComponent(installer)
                    .putExtra(PackageInstaller.EXTRA_SESSION_ID, id);
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private void launchPendingConfirm() {
        if (!resumed || videoMode || gone() || !prefs.contains("confirmAt")) return;
        if (!recentInstall(prefs)) {
            resetInstall();
            return;
        }
        if (!checks.fresh(SystemClock.elapsedRealtime())) {
            checkForUpdate(false);
            return;
        }
        Intent confirm = restoredConfirmation();
        clearConfirmation(prefs);
        launchConfirmation(confirm);
    }

    private void launchConfirmation(Intent confirm) {
        if (gone()) return;
        // A callback can arrive after the feed has already changed.
        if (confirm == null || available == null || !available.sameRelease(
                prefs.getInt("installCode", -1), prefs.getString("installApk", null))) {
            resetInstall();
            return;
        }
        if (!isSystemActivity(act, confirm)) {
            resetInstall();
            toast(act.getString(R.string.update_installer_unavailable));
            return;
        }
        try {
            if (state != INSTALLING) setState(INSTALLING);
            act.startActivity(confirm);
        } catch (Exception e) {
            resetInstall();
            toast(act.getString(R.string.update_installer_unavailable));
        }
    }

    // ---- Looking for an update -------------------------------------------------------------

    /** Each launch gets a new schedule. Elapsed time includes sleep and ignores clock changes. */
    static final class CheckSchedule {
        private static final long COOLDOWN_MS = 5L * 60 * 1000;
        private long nextCheck;
        private boolean checking, retryPending, failed;

        boolean fresh(long now) { return now < nextCheck; }

        // A delayed Android confirmation needs a fresh offer. Keep its Update
        // button usable and show why the installer hasn't opened yet.
        int confirmationMessage(boolean pending) {
            if (!pending) return 0;
            if (checking) return R.string.update_checking;
            return failed ? R.string.update_check_failed : 0;
        }

        boolean start(long now) { return start(now, false); }

        boolean start(long now, boolean retry) {
            if (checking) {
                retryPending |= retry;
                return false;
            }
            if (fresh(now)) return false;
            checking = true;
            return true;
        }

        boolean finish(boolean success, long now) {
            return finish(success, now, false, false);
        }

        boolean finish(boolean success, long now, boolean staged, boolean followUp) {
            if (success) nextCheck = now + COOLDOWN_MS;
            checking = false;
            failed = !success;
            // A staged download gets one automatic retry. A new Try again
            // during that check still deserves a retry if the check fails.
            boolean retry = !success && (retryPending || (staged && !followUp));
            retryPending = false;
            return retry;
        }
    }

    // Coalesce catalogue retries while the launch request is still in flight.
    void retryCheck() { checkForUpdate(true); }

    private void checkForUpdate(boolean retry) {
        checkForUpdate(retry, false);
    }

    private void checkForUpdate(boolean retry, boolean followUp) {
        if (!resumed || gone()) return;
        if (!checks.start(SystemClock.elapsedRealtime(), retry)) return;
        if (state == AVAILABLE) refreshOfferText();
        bg.execute(() -> {
            try {
                Update u = Update.from(new JSONObject(Net.fetchText(RemoteConfig.UPDATE_JSON, 64 * 1024)));
                ui.post(() -> finishCheck(u, null, followUp));
            } catch (Exception e) {
                ui.post(() -> finishCheck(null, e, followUp));
            }
        });
    }

    // Publish freshness and the corresponding offer together on the UI thread.
    private void finishCheck(Update u, Exception error, boolean followUp) {
        if (gone()) return;
        boolean staged = resumed && !videoMode && state == DOWNLOADING && currentDownload != null
                && currentDownload.isReady();
        boolean retry = checks.finish(u != null, SystemClock.elapsedRealtime(), staged, followUp);
        if (u != null) {
            SharedPreferences.Editor e = prefs.edit();
            if (u.usable()) e.putString("available", u.toJson()); else e.remove("available");
            e.apply();
            offer(u);
            launchPendingConfirm();
            allowInstallWhenReady();
        } else if (resumed && retry) {
            checkForUpdate(false, true);
        } else if (staged && cancelDownload()) {
            restoreOffer();
            toast(act.getString(R.string.update_download_failed, Net.plainReason(error)));
        } else if (state == AVAILABLE) {
            refreshOfferText();
        }
    }

    private void offer(Update u) {
        Update next = u.offerUnlessDismissed(prefs.getInt("dismissed", 0));
        if (available != null && !available.sameRelease(next)) {
            if (permissionDialog != null) permissionDialog.dismiss();
            prefs.edit().remove("pending").remove("pendingAt").apply();
            if (state != INSTALLING) forgetInstall(prefs);
            if (state == DOWNLOADING && cancelDownload()) setState(HIDDEN);
        }
        available = next;
        if (state != DOWNLOADING && state != INSTALLING) restoreOffer();
    }

    private void restoreOffer() {
        setState(available == null ? HIDDEN : AVAILABLE);
    }

    // ---- The banner ------------------------------------------------------------------------

    private void buildBanner() {
        float dp = act.getResources().getDisplayMetrics().density;
        LinearLayout bar = new LinearLayout(act);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xF2262626);
        bg.setCornerRadius(12 * dp);
        bar.setBackground(bg);
        bar.setZ(18 * dp);   // above a site error (16), below the TV pointer (24)
        int vPad = (int) ((isTv ? 10 : 4) * dp);
        bar.setPadding((int) ((isTv ? 20 : 16) * dp), vPad, (int) ((isTv ? 8 : 4) * dp), vPad);
        bar.setClickable(true);   // taps on the bar don't fall through to the page

        bannerText = new TextView(act);
        bannerText.setTextColor(Color.WHITE);
        bannerText.setTextSize(TypedValue.COMPLEX_UNIT_SP, isTv ? 18 : 14);
        bar.addView(bannerText, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        updateButton = new Button(act, null, android.R.attr.borderlessButtonStyle);
        updateBtnId = View.generateViewId();
        updateButton.setId(updateBtnId);
        updateButton.setText(R.string.update_action);
        updateButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, isTv ? 16 : 14);
        updateButton.setTextColor(0xFF8AB4F8);
        updateButton.setOnClickListener(v -> onUpdateTapped());
        bar.addView(updateButton);
        frameOnFocus(updateButton, dp);

        closeButton = new TextView(act);
        closeBtnId = View.generateViewId();
        closeButton.setId(closeBtnId);
        closeButton.setText(R.string.update_close_symbol);
        closeButton.setTextColor(0xB3FFFFFF);
        closeButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, isTv ? 20 : 18);
        closeButton.setGravity(Gravity.CENTER);
        int tap = (int) (44 * dp);
        closeButton.setMinWidth(tap);
        closeButton.setMinHeight(tap);
        closeButton.setClickable(true);
        closeButton.setOnClickListener(v -> onCloseTapped());
        bar.addView(closeButton);
        frameOnFocus(closeButton, dp);

        updateButton.setNextFocusLeftId(updateBtnId);
        updateButton.setNextFocusRightId(closeBtnId);
        closeButton.setNextFocusLeftId(updateBtnId);
        closeButton.setNextFocusRightId(closeBtnId);

        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                isTv ? Gravity.TOP : Gravity.BOTTOM);
        int hMargin = (int) ((isTv ? 48 : 8) * dp);
        int tMargin = (int) ((isTv ? 27 : 8) * dp);
        int bMargin = (int) (8 * dp);
        lp.setMargins(hMargin, tMargin, hMargin, bMargin);
        bar.setVisibility(View.GONE);
        bar.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> notifyInset());
        root.addView(bar, lp);
        banner = bar;
    }

    private void refreshOfferText() {
        int message = checks.confirmationMessage(prefs.contains("confirmAt"));
        if (message != 0) bannerText.setText(message);
        else bannerText.setText(act.getString(R.string.update_available, available.name));
    }

    private void setState(int s) {
        int prev = state;
        if (prev == INSTALLING) ui.removeCallbacks(installTimeout);
        if (s == INSTALLING) {
            installingAt = SystemClock.elapsedRealtime();
            ui.postDelayed(installTimeout, PENDING_MAX_AGE_MS + 1);
        }
        state = s;
        switch (s) {
            case AVAILABLE:
                refreshOfferText();
                updateButton.setVisibility(View.VISIBLE);
                closeButton.setVisibility(View.VISIBLE);
                closeButton.setNextFocusLeftId(updateBtnId);
                closeButton.setContentDescription(act.getString(R.string.update_hide));
                break;
            case DOWNLOADING:
                bannerText.setText(R.string.update_downloading);
                updateButton.setVisibility(View.GONE);
                closeButton.setVisibility(View.VISIBLE);
                closeButton.setNextFocusLeftId(closeBtnId);
                closeButton.setContentDescription(act.getString(R.string.update_cancel_download));
                break;
            case INSTALLING:
                bannerText.setText(R.string.update_installing);
                updateButton.setVisibility(View.GONE);
                closeButton.setVisibility(View.GONE);
                break;
        }
        boolean wasShown = bannerShown;
        refreshBanner();
        if (wasShown && bannerShown && bannerListener != null
                && (s == DOWNLOADING || ((prev == DOWNLOADING || prev == INSTALLING) && s == AVAILABLE))) {
            bannerListener.onBannerShown(true);
        }
    }

    private void refreshBanner() {
        boolean show = state != HIDDEN && !videoMode;
        banner.setVisibility(show ? View.VISIBLE : View.GONE);
        if (show != bannerShown) {
            bannerShown = show;
            if (bannerListener != null) bannerListener.onBannerShown(show);
        }
        notifyInset();
    }

    // ---- Remote control: the banner's buttons can take the highlight ------------------------

    interface BannerListener { void onBannerShown(boolean shown); }
    private BannerListener bannerListener;
    private java.util.function.IntConsumer insetListener;
    private boolean bannerShown;

    void setBannerListener(BannerListener l) {
        bannerListener = l;
        if (bannerShown && l != null) l.onBannerShown(true);
    }

    void setBannerInsetListener(java.util.function.IntConsumer l) {
        insetListener = l;
        notifyInset();
    }

    private int bannerInset() {
        if (!bannerVisible() || banner.getHeight() <= 0) return 0;
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) banner.getLayoutParams();
        return banner.getHeight() + (isTv ? lp.topMargin : lp.bottomMargin);
    }

    private void notifyInset() {
        if (insetListener != null) insetListener.accept(bannerInset());
    }

    boolean bannerVisible() { return banner != null && banner.getVisibility() == View.VISIBLE; }

    boolean bannerHasFocus() { return bannerVisible() && banner.hasFocus(); }

    /** Puts the highlight on Update (or on the x while downloading). */
    void focusBanner() {
        if (!bannerVisible()) return;
        (updateButton.getVisibility() == View.VISIBLE ? updateButton : closeButton).requestFocus();
    }

    /** A clear white frame around the focused button, from across the room. */
    private void frameOnFocus(View v, float dp) {
        GradientDrawable frame = new GradientDrawable();
        frame.setCornerRadius(8 * dp);
        frame.setStroke((int) (4 * dp), Color.WHITE);
        v.setOnFocusChangeListener((view, has) -> view.setBackground(has ? frame : null));
    }

    private void onCloseTapped() {
        if (state == DOWNLOADING) {
            if (cancelDownload()) restoreOffer();
            return;
        }
        if (state != AVAILABLE) return;
        forgetInstall(prefs);
        if (available != null) prefs.edit().putInt("dismissed", available.code).apply();
        available = null;
        setState(HIDDEN);
    }

    private void onUpdateTapped() {
        Update u = available;
        if (state != AVAILABLE || u == null || savingPermission) return;
        if (prefs.contains("confirmAt") && recentInstall(prefs)) {
            if (checks.fresh(SystemClock.elapsedRealtime())) launchPendingConfirm();
            else checkForUpdate(true);
            return;
        }
        if (act.getPackageManager().canRequestPackageInstalls()) {
            download(u);
            return;
        }
        if (permissionDialog != null && permissionDialog.isShowing()) {
            permissionDialog.dismiss();
        }
        permissionDialog = new AlertDialog.Builder(act)
                .setTitle(R.string.update_permission_title)
                .setMessage(R.string.update_permission_message)
                .setPositiveButton(R.string.update_permission_continue, (d, w) -> requestInstallPermission(u))
                .setNegativeButton(R.string.update_permission_cancel, null)
                .setOnDismissListener(d -> permissionDialog = null)
                .show();
    }

    private void requestInstallPermission(Update u) {
        if (savingPermission || !u.sameRelease(available)) return;
        savingPermission = true;
        long requestedAt = System.currentTimeMillis();
        // Android may restart us when permission changes. Finish saving off the UI
        // thread before opening Settings, and discard a withdrawn or dismissed offer.
        bg.execute(() -> {
            boolean saved = prefs.edit().putString("pending", u.toJson())
                    .putLong("pendingAt", requestedAt).commit();
            ui.post(() -> {
                savingPermission = false;
                if (gone() || prefs.getLong("pendingAt", 0) != requestedAt) return;
                if (!saved || !resumed || videoMode || !u.sameRelease(available)) {
                    prefs.edit().remove("pending").remove("pendingAt").apply();
                    if (!saved && resumed) toast(act.getString(R.string.update_save_failed));
                    return;
                }
                try {
                    act.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + act.getPackageName())));
                } catch (Exception e) {
                    prefs.edit().remove("pending").remove("pendingAt").apply();
                    toast(act.getString(R.string.update_permission_unavailable));
                }
            });
        });
    }

    /** Back from the "install unknown apps" setting (possibly in a restarted app). */
    private void continueAfterPermission() {
        if (savingPermission) return;
        String json = prefs.getString("pending", null);
        if (json == null) return;
        long at = prefs.getLong("pendingAt", 0);
        prefs.edit().remove("pending").remove("pendingAt").apply();
        long age = System.currentTimeMillis() - at;
        if (!recentRequest(age)) return;
        try {
            Update u = Update.from(new JSONObject(json));
            if (!u.sameRelease(available)) return;
            if (act.getPackageManager().canRequestPackageInstalls()) download(u);
            else toast(act.getString(R.string.update_permission_denied));
        } catch (org.json.JSONException ignored) { }
    }

    // ---- Download and install (only after the user tapped Update) --------------------------

    private void download(Update u) {
        if (state == DOWNLOADING || state == INSTALLING) return;
        UpdateDownload download = new UpdateDownload();
        currentDownload = download;
        downloadStartedAt = SystemClock.elapsedRealtime();
        forgetInstall(prefs);
        setState(DOWNLOADING);
        Context app = act.getApplicationContext();

        bg.execute(() -> {
            PackageInstaller installer = null;
            PackageInstaller.Session session = null;
            int sessionId = -1;
            try {
                installer = app.getPackageManager().getPackageInstaller();
                HttpURLConnection c = Net.open(u.apk, download.connection, download.cancelled);
                if (download.cancelled.get()) throw new IOException("cancelled");
                long len = c.getContentLengthLong();
                if (len > MAX_APK_BYTES) throw new Net.TooBigException();
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                        PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(app.getPackageName());   // only this app can be installed
                if (Build.VERSION.SDK_INT >= 31) {
                    // The user tapped Update, so skip Android's second prompt where it allows
                    // (it does once IntoMovies installed itself before); otherwise it still asks.
                    params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                }
                if (len > 0) params.setSize(len);
                sessionId = installer.createSession(params);
                session = installer.openSession(sessionId);
                try (InputStream in = c.getInputStream();
                     OutputStream out = session.openWrite("base.apk", 0, len > 0 ? len : -1)) {
                    byte[] buf = new byte[64 * 1024];
                    long done = 0;
                    int lastPct = -1;
                    for (int n; (n = in.read(buf)) > 0; ) {
                        if (download.cancelled.get()) throw new IOException("cancelled");
                        done += n;
                        if (done > MAX_APK_BYTES) throw new Net.TooBigException();
                        out.write(buf, 0, n);
                        if (len > 0) {
                            int pct = (int) (done * 100 / len);
                            if (pct != lastPct) {
                                lastPct = pct;
                                ui.post(() -> {
                                    if (!gone() && currentDownload == download && state == DOWNLOADING) {
                                        bannerText.setText(act.getString(R.string.update_progress, pct));
                                    }
                                });
                            }
                        }
                    }
                    if (done == 0 || (len > 0 && done != len)) throw new IOException("Incomplete update");
                    session.fsync(out);
                }
                if (download.cancelled.get()) throw new IOException("cancelled");

                // Android's answer goes to a receiver no other app can reach (not exported).
                int readySession = sessionId;
                Intent status = new Intent(app, InstallReceiver.class)
                        .putExtra(PackageInstaller.EXTRA_SESSION_ID, sessionId);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT
                        | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent pi = PendingIntent.getBroadcast(app, sessionId, status, flags);
                // Let the UI settle any pending Cancel and hide its button before committing.
                boolean posted = ui.post(() -> {
                    if (!gone() && currentDownload == download && state == DOWNLOADING) {
                        download.ready(readySession);
                        allowInstallWhenReady();
                    } else {
                        download.cancel();
                    }
                });
                if (!posted || !download.awaitCommit()) throw new IOException("cancelled");
                // Android may deliver the result to a recreated activity. Record which
                // session owns it before handing the package to the installer.
                if (!prefs.edit().putInt("installSession", sessionId).remove("prompted")
                        .putLong("installAt", System.currentTimeMillis())
                        .putInt("installCode", u.code).putString("installApk", u.apk).commit()) {
                    throw new IOException("Cannot save update session");
                }
                session.commit(pi.getIntentSender());
            } catch (Exception e) {
                // Abandon by id too: openSession can fail after createSession made one.
                if (session != null) {
                    try { session.abandon(); } catch (Exception ignored) { }
                } else if (sessionId != -1) {
                    try { installer.abandonSession(sessionId); } catch (Exception ignored) { }
                }
                if (!download.cancelled.get()) {
                    String why = Net.plainReason(e);
                    ui.post(() -> {
                        if (gone() || currentDownload != download) return;
                        currentDownload = null;
                        forgetInstall(prefs);
                        restoreOffer();
                        toast(act.getString(R.string.update_download_failed, why));
                    });
                }
            } finally {
                HttpURLConnection c = download.connection.getAndSet(null);
                try {
                    if (session != null) session.close();
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        });
    }

    /** Android's answer about the install (from {@link InstallReceiver}). */
    static void onInstallStatus(Context ctx, Intent i) {
        Updater owner = active.get();
        int sessionId = i.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
        if (owner != null && !owner.gone() && owner.currentDownload != null
                && !owner.currentDownload.acceptsStatus(sessionId)) return;
        int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        SharedPreferences prefs = ctx.getSharedPreferences("updates", Context.MODE_PRIVATE);
        boolean prompt = status == PackageInstaller.STATUS_PENDING_USER_ACTION;
        if (!acceptsInstallResult(prefs.getInt("installSession", -1), sessionId,
                prompt, prefs.getBoolean("prompted", false))) return;
        if (!recentInstall(prefs)) {
            forgetInstall(prefs);
            failed(ctx, null);
            return;
        }
        if (prompt) prefs.edit().putBoolean("prompted", true).apply();
        else forgetInstall(prefs);
        if (status == PackageInstaller.STATUS_SUCCESS) return;   // the app is being replaced
        if (prompt) {
            Intent rawConfirm = Build.VERSION.SDK_INT >= 33
                    ? i.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                    : legacyIntentExtra(i);
            // Some installers omit the nested ID. If present it must match the callback.
            if (rawConfirm != null && rawConfirm.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, sessionId)
                    == sessionId && isSystemActivity(ctx, rawConfirm)) {
                Intent confirm = new Intent(rawConfirm);
                confirm.setFlags(confirm.getFlags() & ~(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION));
                // InstallReceiver runs on the main thread. Save before returning from onReceive.
                clearConfirmation(prefs);
                Updater u = active.get();
                if (u != null && !u.gone() && u.resumed && !u.videoMode
                        && u.checks.fresh(SystemClock.elapsedRealtime())) {
                    u.launchConfirmation(confirm);
                } else {
                    pendingConfirm = confirm;
                    SharedPreferences.Editor saved = prefs.edit().putLong("confirmAt", System.currentTimeMillis())
                            .putInt("confirmVersion", BuildConfig.VERSION_CODE);
                    int id = confirm.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
                    ComponentName installer = confirm.resolveActivity(ctx.getPackageManager());
                    if (id >= 0 && CONFIRM_INSTALL.equals(confirm.getAction()) && installer != null) {
                        saved.putInt("confirmSession", id)
                                .putString("confirmInstaller", installer.flattenToString());
                    }
                    saved.apply();
                    if (u != null && !u.gone()) {
                        u.restoreOffer();
                        u.launchPendingConfirm();
                    }
                }
                return;
            }
            forgetInstall(prefs);
            failed(ctx, ctx.getString(R.string.update_installer_unavailable));
            return;
        }
        if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {   // tapped Cancel on Android's screen
            failed(ctx, null);
        } else if (status == PackageInstaller.STATUS_FAILURE_CONFLICT
                || status == PackageInstaller.STATUS_FAILURE_INVALID) {
            // Not this app signed with our key. Never suggest working around that check.
            failed(ctx, ctx.getString(R.string.update_verification_failed));
        } else if (status == PackageInstaller.STATUS_FAILURE_STORAGE) {
            failed(ctx, ctx.getString(R.string.update_storage_failed));
        } else {
            failed(ctx, ctx.getString(R.string.update_install_failed));
        }
    }

    /** The install didn't happen: show the message and put the Update banner back. */
    private static void failed(Context ctx, String message) {
        // InstallReceiver already runs on the UI thread. A posted callback
        // could reset a new download started after a cancellation.
        if (message != null) Toast.makeText(ctx, message, Toast.LENGTH_LONG).show();
        Updater u = active.get();
        if (u != null && !u.gone()) {
            u.currentDownload = null;
            u.restoreOffer();
        }
    }

    @SuppressWarnings("deprecation")
    private static Intent legacyIntentExtra(Intent i) {
        return i.getParcelableExtra(Intent.EXTRA_INTENT);
    }

    private static boolean isSystemActivity(Context ctx, Intent intent) {
        PackageManager pm = ctx.getPackageManager();
        ComponentName cn = intent.resolveActivity(pm);
        if (cn == null) return false;
        try {
            ApplicationInfo ai = pm.getApplicationInfo(cn.getPackageName(), 0);
            return (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private void toast(String s) {
        if (!gone()) Toast.makeText(act, s, Toast.LENGTH_LONG).show();
    }
}
