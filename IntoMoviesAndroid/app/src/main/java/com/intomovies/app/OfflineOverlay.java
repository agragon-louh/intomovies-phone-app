package com.intomovies.app;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Handler;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Full-screen offline / error overlay with automatic retry when a validated network returns.
 * Fixed Z-layer (16 dp) sits above the page and update banner, below the TV pointer (24 dp).
 */
final class OfflineOverlay {

    interface Listener {
        void onRetry();
        void onShown();
        void onHidden();
    }

    private final Activity act;
    private final Handler ui;
    private final Listener listener;
    private final View errorView;
    private final TextView errorTitle, errorText;
    private final Button retryButton;

    private ConnectivityManager.NetworkCallback netCallback;
    private boolean netValidated;
    private volatile boolean destroyed;

    private final Runnable autoRetry = this::maybeAutoRetry;

    private void maybeAutoRetry() {
        if (destroyed || act.isFinishing() || act.isDestroyed()) return;
        if (isVisible() && retryButton.isEnabled()) retry();
    }

    OfflineOverlay(Activity act, FrameLayout root, Handler ui, boolean isTv, Listener listener) {
        this.act = act;
        this.ui = ui;
        this.listener = listener;

        float dp = act.getResources().getDisplayMetrics().density;
        LinearLayout box = new LinearLayout(act);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.BLACK);
        box.setClickable(true);
        box.setZ(16 * dp);
        int hPad = (int) ((isTv ? 48 : 32) * dp);
        int vPad = (int) ((isTv ? 27 : 32) * dp);
        box.setPadding(hPad, vPad, hPad, vPad);

        errorTitle = new TextView(act);
        errorTitle.setTextColor(Color.WHITE);
        errorTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        errorTitle.setTypeface(Typeface.DEFAULT_BOLD);
        errorTitle.setGravity(Gravity.CENTER);
        box.addView(errorTitle);

        errorText = new TextView(act);
        errorText.setTextColor(0xB3FFFFFF);
        errorText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        errorText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tp.topMargin = (int) (8 * dp);
        box.addView(errorText, tp);

        retryButton = new Button(act);
        int retryId = View.generateViewId();
        retryButton.setId(retryId);
        retryButton.setNextFocusUpId(retryId);
        retryButton.setNextFocusDownId(retryId);
        retryButton.setNextFocusLeftId(retryId);
        retryButton.setNextFocusRightId(retryId);
        retryButton.setText("Try again");
        retryButton.setOnClickListener(v -> retry());
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bp.topMargin = (int) (24 * dp);
        box.addView(retryButton, bp);

        box.setVisibility(View.GONE);
        root.addView(box, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        errorView = box;
    }

    boolean isVisible() { return errorView.getVisibility() == View.VISIBLE; }

    void focusRetry() { retryButton.requestFocus(); }

    boolean retryHasFocus() { return retryButton.hasFocus(); }

    static boolean retryHttpError(boolean mainFrame, String method, int status) {
        return mainFrame && "GET".equals(method) && status >= 500 && status < 600;
    }

    void show() {
        boolean offline = !isOnline();
        errorTitle.setText(offline ? "No internet connection" : "Can't reach IntoMovies");
        errorText.setText(offline
                ? "Check your Wi-Fi or mobile data. The page reloads by itself when you're back online."
                : "The site isn't answering right now. Try again in a moment.");
        retryButton.setEnabled(true);
        retryButton.setText("Try again");
        errorView.setVisibility(View.VISIBLE);
        listener.onShown();
    }

    void hide() {
        if (errorView.getVisibility() == View.VISIBLE) {
            errorView.setVisibility(View.GONE);
            listener.onHidden();
        }
    }

    /** Keeps the message up while loading, so the WebView's own error page never flashes. */
    void retry() {
        retryButton.setEnabled(false);
        retryButton.setText("Loading…");
        listener.onRetry();
    }

    boolean isOnline() {
        ConnectivityManager cm = act.getSystemService(ConnectivityManager.class);
        if (cm == null) return true;
        NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
        return caps != null
                && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }

    void watchNetwork() {
        ConnectivityManager cm = act.getSystemService(ConnectivityManager.class);
        if (cm == null) return;
        netValidated = isOnline();
        netCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
                boolean ok = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
                ui.post(() -> {
                    if (destroyed || act.isFinishing() || act.isDestroyed()) return;
                    if (ok && !netValidated) {
                        ui.removeCallbacks(autoRetry);
                        ui.postDelayed(autoRetry, 500);
                    }
                    netValidated = ok;
                });
            }

            @Override
            public void onLost(Network network) {
                ui.post(() -> {
                    if (destroyed || act.isFinishing() || act.isDestroyed()) return;
                    netValidated = false;
                });
            }
        };
        try { cm.registerDefaultNetworkCallback(netCallback); }
        catch (Exception e) { netCallback = null; }
    }

    void onDestroy() {
        destroyed = true;
        ui.removeCallbacks(autoRetry);
        if (netCallback != null) {
            try { act.getSystemService(ConnectivityManager.class).unregisterNetworkCallback(netCallback); }
            catch (Exception ignored) { }
            netCallback = null;
        }
    }
}
