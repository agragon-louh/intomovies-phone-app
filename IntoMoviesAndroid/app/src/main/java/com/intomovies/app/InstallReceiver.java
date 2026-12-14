package com.intomovies.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Gets Android's answer about an update install. Not exported: only the PendingIntent the app
 * hands to the installer can reach it, so no other app can fake an answer.
 */
public class InstallReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        Updater.onInstallStatus(context.getApplicationContext(), intent);
    }
}
