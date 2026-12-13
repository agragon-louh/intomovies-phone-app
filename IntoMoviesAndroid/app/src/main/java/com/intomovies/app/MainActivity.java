package com.intomovies.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.InputStreamReader;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** A WebView locked to intomovies.vercel.app, with popups, redirects and ad hosts blocked. */
public class MainActivity extends Activity {

    private static final String HOME_URL = "https://intomovies.vercel.app/";
    private static final String HOME_HOST = "intomovies.vercel.app";

    /** Hosts the site needs; never blocked even if the list says otherwise. */
    private static final Set<String> NEVER_BLOCK = new HashSet<>(Arrays.asList(
            "intomovies.vercel.app", "vidsrc.to", "vidnest.fun", "megaplay.buzz", "embedwave.cc",
            "image.tmdb.org", "graphql.anilist.co", "fonts.googleapis.com", "fonts.gstatic.com"));

    /** Runs in every page: window.open does nothing. */
    private static final String GUARD_JS =
            "try{Object.defineProperty(window,'open',{value:function(){return null},writable:false})}"
            + "catch(e){window.open=function(){return null}}";

    private final Set<String> blocked = new HashSet<>();
    private WebView web;
    private androidx.swiperefreshlayout.widget.SwipeRefreshLayout refresh;
    private FrameLayout root;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        loadBlocklist();

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        // Keep the page clear of the status and navigation bars (edge-to-edge is on by default).
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (fullscreenView == null) {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                v.setPadding(0, 0, 0, 0);
            }
            return insets;
        });

        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);

        // Pull down at the top of the page to reload, like Chrome.
        refresh = new androidx.swiperefreshlayout.widget.SwipeRefreshLayout(this);
        refresh.addView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        refresh.setOnChildScrollUpCallback((parent, child) -> web.getScrollY() > 0 || fullscreenView != null);
        refresh.setOnRefreshListener(web::reload);
        refresh.setColorSchemeColors(Color.WHITE);
        refresh.setProgressBackgroundColorSchemeColor(Color.rgb(40, 40, 40));
        root.addView(refresh, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(true);              // so popups come to onCreateWindow, where we drop them
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true); // players need it

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (req.isForMainFrame()) return !isAllowedTop(u);   // main window only shows the site
                return isBlockedUrl(u);                               // player iframes: anything but ads
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                if (isBlockedUrl(req.getUrl())) {
                    return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked",
                            null, new ByteArrayInputStream(new byte[0]));
                }
                return null;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                view.evaluateJavascript(GUARD_JS, null);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                refresh.setRefreshing(false);
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, Message msg) {
                return false; // never open popups / new windows
            }

            @Override
            public void onShowCustomView(View v, CustomViewCallback cb) {
                if (fullscreenView != null) { cb.onCustomViewHidden(); return; }
                fullscreenView = v;
                fullscreenCallback = cb;
                root.addView(v, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
                lockShield.bringToFront();
                lockButton.bringToFront();
                setSystemBarsHidden(true);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            }

            @Override
            public void onHideCustomView() {
                if (fullscreenView == null) return;
                setLocked(false);
                lockButton.setVisibility(View.GONE);
                root.removeView(fullscreenView);
                fullscreenView = null;
                web.setVisibility(View.VISIBLE);
                setSystemBarsHidden(false);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                if (fullscreenCallback != null) fullscreenCallback.onCustomViewHidden();
                fullscreenCallback = null;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny(); // no camera/mic for anyone
            }
        });

        web.setDownloadListener((url, ua, cd, mime, len) -> { /* downloads are ignored */ });

        // Gestures + popup guard in every frame, including the nested player frames.
        String playerJs = readAsset("player.js");
        if (playerJs != null && androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) {
            androidx.webkit.WebViewCompat.addDocumentStartJavaScript(
                    web, playerJs, java.util.Collections.singleton("*"));
        }

        buildLockUi();

        // Back button (Android 13+ uses this; older versions call onBackPressed).
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }

        if (state != null) web.restoreState(state);
        else web.loadUrl(HOME_URL);
    }

    // ---- Screen lock (fullscreen video only) ---------------------------------------------
    // Tap the screen: a lock button shows for 3 s. Tap it to lock. While locked every touch is
    // swallowed; a tap shows the (closed) lock again, and holding it for 1 s unlocks.

    private android.widget.ImageView lockButton;
    private View lockShield;
    private boolean locked;
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable hideLock = () -> lockButton.animate().alpha(0f).setDuration(200)
            .withEndAction(() -> lockButton.setVisibility(View.GONE));
    private boolean unlockedThisPress;
    private final Runnable unlockNow = () -> {
        unlockedThisPress = true;   // so letting go doesn't count as a tap that locks again
        setLocked(false);
        lockButton.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS);
        showLockButton();
    };

    private void buildLockUi() {
        float dp = getResources().getDisplayMetrics().density;

        lockShield = new View(this);
        lockShield.setVisibility(View.GONE);
        lockShield.setClickable(true);
        lockShield.setOnTouchListener((v, e) -> {
            if (e.getAction() == android.view.MotionEvent.ACTION_UP) showLockButton();
            return true; // swallow everything while locked
        });
        root.addView(lockShield, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        lockButton = new android.widget.ImageView(this);
        lockButton.setImageResource(R.drawable.ic_lock_open);
        lockButton.setBackgroundResource(R.drawable.lock_bg);
        int pad = (int) (12 * dp);
        lockButton.setPadding(pad, pad, pad, pad);
        lockButton.setContentDescription("Lock screen");
        lockButton.setVisibility(View.GONE);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams((int) (52 * dp), (int) (52 * dp),
                android.view.Gravity.START | android.view.Gravity.CENTER_VERTICAL);
        lp.leftMargin = (int) (28 * dp);
        root.addView(lockButton, lp);

        lockButton.setOnTouchListener((v, e) -> {
            switch (e.getAction()) {
                case android.view.MotionEvent.ACTION_DOWN:
                    unlockedThisPress = false;
                    ui.removeCallbacks(hideLock);
                    lockButton.setAlpha(1f);
                    if (locked) {
                        lockButton.animate().scaleX(1.3f).scaleY(1.3f).setDuration(1000);
                        ui.postDelayed(unlockNow, 1000);
                    }
                    return true;
                case android.view.MotionEvent.ACTION_UP:
                case android.view.MotionEvent.ACTION_CANCEL:
                    lockButton.animate().cancel();
                    lockButton.setScaleX(1f); lockButton.setScaleY(1f);
                    if (locked) {
                        ui.removeCallbacks(unlockNow);
                        if (e.getAction() == android.view.MotionEvent.ACTION_UP) {
                            android.widget.Toast.makeText(this, "Hold the lock to unlock",
                                    android.widget.Toast.LENGTH_SHORT).show();
                        }
                    } else if (e.getAction() == android.view.MotionEvent.ACTION_UP && !unlockedThisPress) {
                        setLocked(true);
                    }
                    unlockedThisPress = false;
                    showLockButton();
                    return true;
            }
            return true;
        });
    }

    private void setLocked(boolean on) {
        locked = on;
        lockButton.setImageResource(on ? R.drawable.ic_lock : R.drawable.ic_lock_open);
        lockButton.setContentDescription(on ? "Screen locked. Hold to unlock" : "Lock screen");
        lockShield.setVisibility(on ? View.VISIBLE : View.GONE);
        if (on) { lockShield.bringToFront(); lockButton.bringToFront(); }
    }

    private void showLockButton() {
        if (fullscreenView == null) return;
        lockButton.animate().cancel();
        lockButton.setAlpha(1f);
        lockButton.setVisibility(View.VISIBLE);
        lockButton.bringToFront();
        ui.removeCallbacks(hideLock);
        ui.postDelayed(hideLock, 3000);
    }

    /** Any tap on the fullscreen video shows the lock button (the touch still reaches the player). */
    @Override
    public boolean dispatchTouchEvent(android.view.MotionEvent e) {
        if (fullscreenView != null && !locked && e.getActionMasked() == android.view.MotionEvent.ACTION_UP) {
            ui.post(this::showLockButton);
        }
        return super.dispatchTouchEvent(e);
    }

    private String readAsset(String name) {
        try (java.io.InputStream in = getAssets().open(name)) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (Exception e) {
            return null;
        }
    }

    private void setSystemBarsHidden(boolean hide) {
        WindowInsetsController c = getWindow().getInsetsController();
        if (c == null) return;
        if (hide) {
            c.hide(WindowInsets.Type.systemBars());
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        } else {
            c.show(WindowInsets.Type.systemBars());
        }
        root.requestApplyInsets();
    }

    private void loadBlocklist() {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(getAssets().open("blocklist.txt")))) {
            String line;
            while ((line = r.readLine()) != null) {
                int hash = line.indexOf('#');
                if (hash >= 0) line = line.substring(0, hash);
                line = line.trim();
                if (!line.isEmpty()) blocked.add(line.toLowerCase(Locale.ROOT));
            }
        } catch (Exception ignored) { }
    }

    /** Ad loaders rotate domains but keep this URL shape: /14, /7/<32 hex>, /11/H4sI..., /pixel/sbs, /sb/notifications/... */
    private static final java.util.regex.Pattern AD_PATH = java.util.regex.Pattern.compile(
            "^/(\\d{1,2}(/([0-9a-f]{32}|H4sI[^/]*))?/?|pixel/sbs.*|sb/notifications/.*)$");

    private boolean isBlockedUrl(Uri u) {
        String host = u.getHost();
        if (isBlocked(host)) return true;
        if (host == null || isNeverBlock(host)) return false;
        String path = u.getPath();
        return path != null && AD_PATH.matcher(path).matches();
    }

    private static boolean isNeverBlock(String host) {
        String h = host.toLowerCase(Locale.ROOT);
        while (true) {
            if (NEVER_BLOCK.contains(h)) return true;
            int dot = h.indexOf('.');
            if (dot < 0) return false;
            h = h.substring(dot + 1);
        }
    }

    private boolean isBlocked(String host) {
        if (host == null || host.isEmpty()) return false;
        String h = host.toLowerCase(Locale.ROOT);
        while (true) {
            if (NEVER_BLOCK.contains(h)) return false;
            if (blocked.contains(h)) return true;
            int dot = h.indexOf('.');
            if (dot < 0) return false;
            h = h.substring(dot + 1);
        }
    }

    private static boolean isAllowedTop(Uri u) {
        return "https".equals(u.getScheme()) && HOME_HOST.equalsIgnoreCase(u.getHost());
    }

    private void handleBack() {
        if (locked) { showLockButton(); return; }   // back does nothing while locked
        if (fullscreenView != null) {
            web.getWebChromeClient().onHideCustomView();
        } else if (web.canGoBack()) {
            web.goBack();
        } else {
            moveTaskToBack(true);
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() { handleBack(); }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); }

    @Override
    protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
