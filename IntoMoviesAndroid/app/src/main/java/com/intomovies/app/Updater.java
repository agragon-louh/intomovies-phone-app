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
import java.util.concurrent.Executor;

/**
 * Looks for a newer version in the update repo (update.json) at most every 6 hours. When the
 * user taps Update, the APK is downloaded straight into Android's installer, which shows its
 * normal "Do you want to update this app?" prompt. Android refuses any APK that isn't this app
 * signed with the same key, so a wrong or tampered file can't be installed.
 */
final class Updater {

    static final String ACTION_INSTALL_STATUS = "com.intomovies.app.INSTALL_STATUS";
    private static final long CHECK_EVERY_MS = 6L * 60 * 60 * 1000;
    private static final long MAX_APK_BYTES = 100L * 1024 * 1024;

    private static final class Update {
        int code;
        String name, apk, notes;
    }

    private final Activity act;
    private final Executor bg;
    private final Handler ui;
    private Update waitingForPermission;   // sent to Android settings to allow installs
    private volatile boolean cancelled;
    private volatile boolean installing;   // committed to the installer, waiting for its answer

    Updater(Activity act, Executor bg, Handler ui) {
        this.act = act;
        this.bg = bg;
        this.ui = ui;
    }

    void checkSoon() {
        SharedPreferences p = act.getSharedPreferences("updates", Activity.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long last = p.getLong("lastCheck", 0);
        if (now >= last && now - last < CHECK_EVERY_MS) return;
        bg.execute(() -> {
            try {
                JSONObject o = new JSONObject(Net.fetchText(RemoteConfig.UPDATE_JSON, 64 * 1024));
                Update u = new Update();
                u.code = o.getInt("versionCode");
                u.name = o.optString("versionName", String.valueOf(u.code));
                u.apk = o.getString("apk");
                u.notes = o.optString("notes", "");
                p.edit().putLong("lastCheck", now).apply();
                if (u.code > BuildConfig.VERSION_CODE && u.apk.startsWith("https://")) {
                    ui.post(() -> offer(u));
                }
            } catch (Exception ignored) { }   // offline, repo not set up yet, bad file: try next launch
        });
    }

    private void offer(Update u) {
        if (act.isFinishing() || act.isDestroyed()) return;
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
                    try {
                        waitingForPermission = u;
                        act.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + act.getPackageName())));
                    } catch (Exception e) {
                        waitingForPermission = null;
                        toast("Couldn't open the setting. In Android settings, allow IntoMovies "
                                + "to install unknown apps, then try again.");
                    }
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    /** Back from the "install unknown apps" setting. */
    void onResume() {
        Update u = waitingForPermission;
        if (u == null) return;
        waitingForPermission = null;
        if (act.getPackageManager().canRequestPackageInstalls()) download(u);
        else toast("Update cancelled: IntoMovies isn't allowed to install updates.");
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
                long len = c.getContentLengthLong();
                if (len > MAX_APK_BYTES) throw new IOException("the file is too big");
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
                        if (done > MAX_APK_BYTES) throw new IOException("the file is too big");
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

                Intent status = new Intent(act, MainActivity.class)
                        .setAction(ACTION_INSTALL_STATUS)
                        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT
                        | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent pi = PendingIntent.getActivity(act, 0, status, flags);
                installing = true;
                session.commit(pi.getIntentSender());
                session.close();
                session = null;
                ui.post(dlg::dismiss);
            } catch (Exception e) {
                if (session != null) {
                    try { session.abandon(); } catch (Exception ignored) { }
                }
                String why = e.getMessage() != null ? e.getMessage() : "unknown error";
                ui.post(() -> {
                    dlg.dismiss();
                    if (!cancelled) toast("Update failed: " + why + ". Try again later.");
                });
            } finally {
                if (c != null) c.disconnect();
            }
        });
    }

    /**
     * Android's answer about an install this class started; returns true if the intent was one
     * of those (handled or ignored). Any app can send an intent to the activity, so an answer is
     * only acted on while an install is running, and only the system installer is ever opened.
     */
    boolean handleIntent(Intent i) {
        if (i == null || !ACTION_INSTALL_STATUS.equals(i.getAction())) return false;
        if (!installing) return true;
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
                    act.startActivity(confirm);
                    return true;
                } catch (Exception ignored) { }
            }
            installing = false;
            toast("Update failed: Android's installer didn't open.");
            return true;
        }
        installing = false;
        if (status == PackageInstaller.STATUS_SUCCESS
                || status == PackageInstaller.STATUS_FAILURE_ABORTED) {   // done, or user tapped Cancel
            return true;
        }
        if (status == PackageInstaller.STATUS_FAILURE_CONFLICT) {
            toast("Update failed: this update was built with a different signing key. "
                    + "Uninstall IntoMovies and install the new APK by hand.");
        } else {
            String m = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            toast("Update failed" + (m != null ? ": " + m : "."));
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
        Toast.makeText(act, s, Toast.LENGTH_LONG).show();
    }
}
