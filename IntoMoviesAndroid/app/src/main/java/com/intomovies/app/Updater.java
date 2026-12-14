package com.intomovies.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.provider.Settings;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.security.SecureRandom;
import java.util.concurrent.Executor;

/**
 * Looks for a newer version in the update repo (update.json) at most every 6 hours. When the
 * user taps Update, the APK is downloaded straight into Android's installer, which shows its
 * normal "Do you want to update this app?" prompt. Android refuses any APK that isn't this app
 * signed with the same key, so a wrong or tampered file can't be installed.
 *
 * State that must survive the app being restarted (Android 11 restarts it when the user allows
 * installs; the installer's answer can arrive after a restart) is kept in SharedPreferences.
 */
final class Updater {

    static final String ACTION_INSTALL_STATUS = "com.intomovies.app.INSTALL_STATUS";
    private static final String EXTRA_TOKEN = "com.intomovies.app.INSTALL_TOKEN";
    private static final long CHECK_EVERY_MS = 6L * 60 * 60 * 1000;
    private static final long PENDING_MAX_AGE_MS = 60L * 60 * 1000;      // waiting for the setting
    private static final long TOKEN_MAX_AGE_MS = 30L * 60 * 1000;        // waiting for the installer
    private static final long MAX_APK_BYTES = 100L * 1024 * 1024;

    private static final class Update {
        int code;
        String name, apk, notes;

        static Update from(JSONObject o) throws org.json.JSONException {
            Update u = new Update();
            u.code = o.getInt("versionCode");
            u.name = o.optString("versionName", String.valueOf(u.code));
            u.apk = o.getString("apk");
            u.notes = o.optString("notes", "");
            return u;
        }

        String toJson() {
            try {
                return new JSONObject().put("versionCode", code).put("versionName", name)
                        .put("apk", apk).put("notes", notes).toString();
            } catch (org.json.JSONException e) {
                return "{}";
            }
        }
    }

    private final Activity act;
    private final Executor bg;
    private final Handler ui;
    private final SharedPreferences prefs;
    private volatile boolean cancelled;
    private volatile HttpURLConnection download;   // so onDestroy can cut it off

    Updater(Activity act, Executor bg, Handler ui) {
        this.act = act;
        this.bg = bg;
        this.ui = ui;
        prefs = act.getSharedPreferences("updates", Activity.MODE_PRIVATE);
    }

    private boolean gone() { return act.isFinishing() || act.isDestroyed(); }

    void checkSoon() {
        long now = System.currentTimeMillis();
        long last = prefs.getLong("lastCheck", 0);
        if (now >= last && now - last < CHECK_EVERY_MS) return;
        bg.execute(() -> {
            try {
                Update u = Update.from(new JSONObject(Net.fetchText(RemoteConfig.UPDATE_JSON, 64 * 1024)));
                prefs.edit().putLong("lastCheck", now).apply();
                if (u.code > BuildConfig.VERSION_CODE && u.apk.startsWith("https://")) {
                    ui.post(() -> offer(u));
                }
            } catch (Exception ignored) { }   // offline, repo not set up yet, bad file: try next launch
        });
    }

    private void offer(Update u) {
        if (gone()) return;
        String msg = "IntoMovies " + u.name + " is ready to install."
                + (u.notes.isEmpty() ? "" : "\n\n" + u.notes);
        new AlertDialog.Builder(act)
                .setTitle("Update available")
                .setMessage(msg)
                .setPositiveButton("Update", (d, w) -> start(u))
                .setNegativeButton("Later", null)
                .show();
    }

    private void start(Update u) {
        if (act.getPackageManager().canRequestPackageInstalls()) {
            download(u);
            return;
        }
        new AlertDialog.Builder(act)
                .setTitle("Allow updates")
                .setMessage("Android will now ask you to let IntoMovies install updates. Turn on "
                        + "\"Allow from this source\", then press Back to come back here. "
                        + "You only do this once.")
                .setPositiveButton("Continue", (d, w) -> {
                    prefs.edit().putString("pending", u.toJson())
                            .putLong("pendingAt", System.currentTimeMillis()).apply();
                    try {
                        act.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + act.getPackageName())));
                    } catch (Exception e) {
                        prefs.edit().remove("pending").apply();
                        toast("Couldn't open the setting. In Android settings, allow IntoMovies "
                                + "to install unknown apps, then try again.");
                    }
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    /** Back from the "install unknown apps" setting, possibly in a restarted app. */
    void onResume() {
        String json = prefs.getString("pending", null);
        if (json == null) return;
        long at = prefs.getLong("pendingAt", 0);
        prefs.edit().remove("pending").remove("pendingAt").apply();
        long age = System.currentTimeMillis() - at;
        if (age < 0 || age > PENDING_MAX_AGE_MS) return;   // stale: the next check offers it again
        try {
            Update u = Update.from(new JSONObject(json));
            if (act.getPackageManager().canRequestPackageInstalls()) download(u);
            else toast("Update cancelled: IntoMovies isn't allowed to install updates.");
        } catch (org.json.JSONException ignored) { }
    }

    /** The activity is going away: stop a running download (it can't finish into a dead window). */
    void onDestroy() {
        cancelled = true;
        HttpURLConnection c = download;
        if (c != null) new Thread(c::disconnect).start();   // disconnect may touch the network
    }

    private void download(Update u) {
        cancelled = false;
        float dp = act.getResources().getDisplayMetrics().density;
        TextView text = new TextView(act);
        text.setText("Downloading IntoMovies " + u.name + "…");
        ProgressBar bar = new ProgressBar(act, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        bar.setIndeterminate(true);
        LinearLayout box = new LinearLayout(act);
        box.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (24 * dp);
        box.setPadding(pad, pad / 2, pad, 0);
        box.addView(text);
        box.addView(bar);
        AlertDialog dlg = new AlertDialog.Builder(act)
                .setTitle("Updating")
                .setView(box)
                .setCancelable(false)
                .setNegativeButton("Cancel", (d, w) -> cancelled = true)
                .show();

        bg.execute(() -> {
            PackageInstaller installer = act.getPackageManager().getPackageInstaller();
            PackageInstaller.Session session = null;
            HttpURLConnection c = null;
            try {
                c = Net.open(u.apk);
                download = c;
                long len = c.getContentLengthLong();
                if (len > MAX_APK_BYTES) throw new Net.TooBigException();
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                        PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(act.getPackageName());   // only this app can be installed
                if (len > 0) params.setSize(len);
                session = installer.openSession(installer.createSession(params));
                try (InputStream in = c.getInputStream();
                     OutputStream out = session.openWrite("base.apk", 0, len > 0 ? len : -1)) {
                    byte[] buf = new byte[64 * 1024];
                    long done = 0;
                    int lastPct = -1;
                    for (int n; (n = in.read(buf)) > 0; ) {
                        if (cancelled) throw new IOException("cancelled");
                        done += n;
                        if (done > MAX_APK_BYTES) throw new Net.TooBigException();
                        out.write(buf, 0, n);
                        if (len > 0) {
                            int pct = (int) (done * 100 / len);
                            if (pct != lastPct) {
                                lastPct = pct;
                                ui.post(() -> { bar.setIndeterminate(false); bar.setProgress(pct); });
                            }
                        }
                    }
                    session.fsync(out);
                }
                if (cancelled) throw new IOException("cancelled");

                // The installer's answer comes back to the (exported) activity. Only an answer
                // carrying this random token, which no other app can know, is acted on.
                String token = newToken();
                prefs.edit().putString("token", token)
                        .putLong("tokenAt", System.currentTimeMillis()).commit();
                Intent status = new Intent(act, MainActivity.class)
                        .setAction(ACTION_INSTALL_STATUS)
                        .putExtra(EXTRA_TOKEN, token)
                        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT
                        | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent pi = PendingIntent.getActivity(act, 0, status, flags);
                session.commit(pi.getIntentSender());
                session.close();
                session = null;
                ui.post(() -> { if (!gone()) dlg.dismiss(); });
            } catch (Exception e) {
                if (session != null) {
                    try { session.abandon(); } catch (Exception ignored) { }
                }
                String why = Net.plainReason(e);
                ui.post(() -> {
                    if (gone()) return;
                    dlg.dismiss();
                    if (!cancelled) toast("Update failed: " + why + ". Try again later.");
                });
            } finally {
                download = null;
                if (c != null) c.disconnect();
            }
        });
    }

    private static String newToken() {
        byte[] b = new byte[16];
        new SecureRandom().nextBytes(b);
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }

    /** True if the intent carries the token of the install we're waiting for. */
    private boolean isOurAnswer(Intent i) {
        String want = prefs.getString("token", null);
        long age = System.currentTimeMillis() - prefs.getLong("tokenAt", 0);
        String got = i.getStringExtra(EXTRA_TOKEN);
        return want != null && want.equals(got) && age >= 0 && age < TOKEN_MAX_AGE_MS;
    }

    private void forgetToken() {
        prefs.edit().remove("token").remove("tokenAt").apply();
    }

    /**
     * Android's answer about an install this class started; returns true if the intent was one
     * of those (handled or ignored). Any app can send an intent to the activity, so only an
     * answer with our token is acted on, and only the system installer is ever opened.
     */
    boolean handleIntent(Intent i) {
        if (i == null || !ACTION_INSTALL_STATUS.equals(i.getAction())) return false;
        if (!isOurAnswer(i)) return true;
        int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = Build.VERSION.SDK_INT >= 33
                    ? i.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                    : legacyIntentExtra(i);
            if (confirm != null && isSystemActivity(confirm)) {
                confirm.setFlags(confirm.getFlags() & ~(Intent.FLAG_GRANT_READ_URI_PERMISSION
                        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION));
                try {
                    act.startActivity(confirm);   // token kept: the final answer comes next
                    return true;
                } catch (Exception ignored) { }
            }
            forgetToken();
            toast("Update failed: Android's installer didn't open.");
            return true;
        }
        forgetToken();
        if (status == PackageInstaller.STATUS_SUCCESS
                || status == PackageInstaller.STATUS_FAILURE_ABORTED) {   // done, or user tapped Cancel
            return true;
        }
        if (status == PackageInstaller.STATUS_FAILURE_CONFLICT) {
            toast("Update failed: this update was built with a different signing key. "
                    + "Uninstall IntoMovies and install the new APK by hand.");
        } else if (status == PackageInstaller.STATUS_FAILURE_STORAGE) {
            toast("Update failed: not enough storage space on this device.");
        } else {
            toast("Update failed. Try again later.");
        }
        return true;
    }

    @SuppressWarnings("deprecation")
    private static Intent legacyIntentExtra(Intent i) {
        return i.getParcelableExtra(Intent.EXTRA_INTENT);
    }

    private boolean isSystemActivity(Intent intent) {
        PackageManager pm = act.getPackageManager();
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
