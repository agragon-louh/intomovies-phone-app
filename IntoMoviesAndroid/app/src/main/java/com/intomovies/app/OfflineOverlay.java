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
 * The site can be down while GitHub is reachable. Keep the native update controls accessible.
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
    private final int verticalPadding;

    private ConnectivityManager.NetworkCallback netCallback;
    private final Reconnect reconnect = new Reconnect();
    private volatile boolean destroyed;

    private final Runnable autoRetry = this::maybeAutoRetry;

    // Network validation and WebView failures arrive independently. A timer firing
    // before the error view is ready must not spend the retry for this connection.
    static final class Reconnect {
        private boolean validated, loading, pending;

        void startLoad() { loading = true; }
        void retry() { pending = false; loading = true; }
        void success() { pending = false; loading = false; }

        boolean network(boolean online, boolean errorVisible) {
            if (online == validated) return false;
            if (!online) pending = false;
            else pending = loading || errorVisible;
            validated = online;
            return true;
        }

        boolean canRetry(boolean visible, boolean enabled) {
            return pending && visible && enabled;
        }
    }

    void onLoadStarted() { reconnect.startLoad(); }

    private void scheduleRetryIfReady() {
        ui.removeCallbacks(autoRetry);
        if (reconnect.canRetry(isVisible(), retryButton.isEnabled())) {
            ui.postDelayed(autoRetry, 500);
        }
    }

    private void maybeAutoRetry() {
        if (destroyed || act.isFinishing() || act.isDestroyed()) return;
        if (reconnect.canRetry(isVisible(), retryButton.isEnabled())) retry();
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
        verticalPadding = (int) ((isTv ? 27 : 32) * dp);
        box.setPadding(hPad, verticalPadding, hPad, verticalPadding);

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
        retryButton.setText(R.string.offline_retry);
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

    void reserveBannerSpace(int top, int bottom) {
        // Keep the error view covering the page, even at the banner's margins.
        errorView.setPadding(errorView.getPaddingLeft(), verticalPadding + top,
                errorView.getPaddingRight(), verticalPadding + bottom);
    }

    void focusRetry() { retryButton.requestFocus(); }

    boolean retryHasFocus() { return retryButton.hasFocus(); }

    static boolean retryHttpError(boolean mainFrame, String method, int status) {
        return mainFrame && "GET".equals(method) && status >= 500 && status < 600;
    }

    void show() {
        boolean offline = !isOnline();
        if (offline) reconnect.network(false, true);
        errorTitle.setText(offline ? R.string.offline_network_title : R.string.offline_site_title);
        errorText.setText(offline ? R.string.offline_network_message : R.string.offline_site_message);
        retryButton.setEnabled(true);
        retryButton.setText(R.string.offline_retry);
        errorView.setVisibility(View.VISIBLE);
        listener.onShown();
        scheduleRetryIfReady();
    }

    void hide() {
        reconnect.success();
        ui.removeCallbacks(autoRetry);
        if (errorView.getVisibility() == View.VISIBLE) {
            errorView.setVisibility(View.GONE);
            listener.onHidden();
        }
    }

    /** Keeps the message up while loading, so the WebView's own error page never flashes. */
    void retry() {
        reconnect.retry();
        ui.removeCallbacks(autoRetry);
        retryButton.setEnabled(false);
        retryButton.setText(R.string.offline_loading);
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
        reconnect.network(isOnline(), false);
        netCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
                boolean ok = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
                ui.post(() -> {
                    if (destroyed || act.isFinishing() || act.isDestroyed()) return;
                    if (reconnect.network(ok, isVisible())) scheduleRetryIfReady();
                });
            }

            @Override
            public void onLost(Network network) {
                ui.post(() -> {
                    if (destroyed || act.isFinishing() || act.isDestroyed()) return;
                    reconnect.network(false, isVisible());
                    ui.removeCallbacks(autoRetry);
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
