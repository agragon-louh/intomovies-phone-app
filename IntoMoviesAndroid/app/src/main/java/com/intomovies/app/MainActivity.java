package com.intomovies.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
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

    /**
     * window.open does nothing. Only needed on old WebViews that can't run player.js (which does
     * the same in every frame) at document start.
     */
    private static final String GUARD_JS =
            "try{Object.defineProperty(window,'open',{value:function(){return null},writable:false})}"
            + "catch(e){window.open=function(){return null}}";

    /** Built-in list: filled once in onCreate, before the WebView exists, then only read. */
    private final Set<String> blocked = new HashSet<>();
    /** Downloaded list: swapped whole (never changed in place), read on WebView's network thread. */
    private volatile Set<String> remoteBlocked = java.util.Collections.emptySet();

    /** Renderer crash guard: a second crash soon after the first goes to the home page. */
    private static long lastRendererCrash;
    private static boolean startAtHome;
    private final java.util.concurrent.ExecutorService bg =
            java.util.concurrent.Executors.newSingleThreadExecutor();
    private boolean docStartScripts;
    private String tvNavJs;
    private final NavMode nav = new NavMode();
    private boolean isTv;
    private Updater updater;
    private TvCursor tvCursor;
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
        RemoteBlocklist.load(this, bg, MainActivity::isNeverBlock, set -> remoteBlocked = set);
        android.app.UiModeManager uiMode = getSystemService(android.app.UiModeManager.class);
        isTv = uiMode != null && uiMode.getCurrentModeType()
                == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION;

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        // Keep the page clear of the status and navigation bars (edge-to-edge is on by default).
        // Before Android 11 the window isn't edge-to-edge, so Android keeps it clear of the bars.
        if (android.os.Build.VERSION.SDK_INT >= 30) root.setOnApplyWindowInsetsListener((v, insets) -> {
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
        refresh.setOnChildScrollUpCallback((parent, child) -> web.getScrollY() > 0
                || fullscreenView != null || (tvCursor != null && tvCursor.isInjecting()));
        refresh.setEnabled(!isTv);   // a TV has no pull gesture; Up at the top edge must not reload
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
                loadFailed = false;
                nav.pageStarted();
                if (isTv && nav.mode() == NavMode.Mode.POINTER) pushNavActive(view);
                if (!docStartScripts) view.evaluateJavascript(GUARD_JS, null);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                refresh.setRefreshing(false);
                if (!loadFailed) hideError();
                // Old WebViews can't run a script at document start: load the TV script now.
                if (tvNavJs != null && !docStartScripts && isAllowedTop(Uri.parse(url))) {
                    view.evaluateJavascript(tvNavJs, null);
                }
                if (isTv && nav.mode() == NavMode.Mode.POINTER) pushNavActive(view);
            }

            /** The page's renderer crashed or was killed for memory (common on TVs): start over
             *  instead of letting the whole app crash. */
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail d) {
                long now = android.os.SystemClock.elapsedRealtime();
                // Crashed again within 30 s: that page probably keeps crashing it, so don't reopen it.
                startAtHome = lastRendererCrash != 0 && now - lastRendererCrash < 30_000;
                lastRendererCrash = now;
                recreate();
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req,
                                        android.webkit.WebResourceError err) {
                if (!req.isForMainFrame()) return;   // a broken image or ad doesn't count
                // A load cancelled by a newer one (a quick second tap, a refresh) isn't a failure.
                CharSequence why = err.getDescription();
                if (why != null && why.toString().contains("ERR_ABORTED")) return;
                loadFailed = true;
                failedUrl = req.getUrl().toString();
                showError();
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
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                if (videoBrightness >= 0) setWindowBrightness(videoBrightness);
                hintPending = true;
                ui.postDelayed(showSwipeHint, 800);   // after the turn to landscape
                updater.setVideoMode(true);
                nav.cancelHold();
                ui.removeCallbacks(holdTick);
                if (isTv) startPlayerIfAsked();
                tvCursor.bringToFront();
                tvCursor.setVideoMode(true);
                updatePipParams();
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
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                setWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE);
                endSwipe();
                hideSwipeHint();
                updater.setVideoMode(false);
                tvCursor.setVideoMode(false);
                applyMode();   // back to whichever mode the viewer chose
                setSystemBarsHidden(false);
                updatePipParams();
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
        // The page can't tell a TV from a phone; player.js reads this flag (1.5x hold, one-seek rewind).
        if (playerJs != null && isTv) playerJs = "window.__imTv=true;\n" + playerJs;
        if (playerJs != null && androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) {
            androidx.webkit.WebViewCompat.addDocumentStartJavaScript(
                    web, playerJs, java.util.Collections.singleton("*"));
            docStartScripts = true;
        }

        // TV: the highlight script, only for the main frame of the site itself.
        if (isTv) {
            tvNavJs = readAsset("tvnav.js");
            if (tvNavJs != null && docStartScripts) {
                androidx.webkit.WebViewCompat.addDocumentStartJavaScript(
                        web, tvNavJs, java.util.Collections.singleton("https://" + HOME_HOST));
            }
            web.requestFocus();
        }

        buildLockUi();
        buildErrorUi();
        buildSwipeUi();
        watchNetwork();

        updater = new Updater(this, root, bg, ui);
        updater.onCreate();
        // On a TV the banner takes the highlight when it shows, and gives it back when it goes.
        updater.setBannerListener(shown -> {
            if (!isTv || fullscreenView != null) return;
            if (shown && nav.mode() == NavMode.Mode.HIGHLIGHT) updater.focusBanner();
            else if (!shown) web.requestFocus();
        });

        // The pointer taps through root, so it reaches whatever is on top at that spot: the
        // page, the fullscreen video, the update banner or the "Try again" button.
        tvCursor = new TvCursor(this, root, ui, isTv, () -> root);
        // On a TV the remote drives a highlight (tvnav.js); the pointer starts hidden.

        // Back button (Android 13+ uses this; older versions call onBackPressed).
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }

        if (isTv && state == null) showPointerTip();
        if (state != null && !startAtHome) web.restoreState(state);
        else web.loadUrl(HOME_URL);
        startAtHome = false;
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
                    lockButton.animate().cancel();      // stop a fade-out that would hide it mid-press
                    lockButton.setAlpha(1f);
                    lockButton.setVisibility(View.VISIBLE);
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
        if (on) hideSwipeHint();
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

    /**
     * Fullscreen video, unlocked: a vertical swipe sets brightness (left half) or volume (right
     * half); anything else goes to the player as before, and a tap also shows the lock button.
     */
    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        int action = e.getActionMasked();
        // A real finger on the screen: the remote-control pointer gets out of the way.
        // (The pointer's own taps go straight to the page and never come through here.)
        if (action == MotionEvent.ACTION_DOWN && tvCursor != null && tvCursor.isShown()) tvCursor.hide();
        if (isInPictureInPictureMode()) return super.dispatchTouchEvent(e);
        if (swipe == SW_BRIGHT || swipe == SW_VOLUME) {          // mid-swipe: the player sees nothing
            boolean ownFingerUp = action == MotionEvent.ACTION_POINTER_UP
                    && e.getPointerId(e.getActionIndex()) == swipePointer;
            if (action == MotionEvent.ACTION_MOVE) moveSwipe(e);
            else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL
                    || ownFingerUp) endSwipe();
            return true;
        }
        if (fullscreenView != null && !locked) {
            switch (action) {
                case MotionEvent.ACTION_DOWN:
                    downX = e.getX();
                    downY = e.getY();
                    swipePointer = e.getPointerId(0);
                    swipe = inSwipeZone(e) ? SW_WAIT : SW_PASS;
                    break;
                case MotionEvent.ACTION_POINTER_DOWN:
                    if (swipe == SW_WAIT) swipe = SW_PASS;           // two fingers: leave it to the player
                    break;
                case MotionEvent.ACTION_MOVE:
                    // A finger that stayed put this long is a hold (2x / rewind in player.js),
                    // even if it drifts afterwards: leave it to the player.
                    if (swipe == SW_WAIT && e.getEventTime() - e.getDownTime() > HOLD_CUTOFF_MS) {
                        swipe = SW_PASS;
                    }
                    if (swipe == SW_WAIT) {
                        float dx = Math.abs(e.getX() - downX), dy = Math.abs(e.getY() - downY);
                        if (dy > touchSlop && dy > 2 * dx) { beginSwipe(e); return true; }
                        if (dx > touchSlop) swipe = SW_PASS;           // sideways: seek bar, etc.
                    }
                    break;
                case MotionEvent.ACTION_UP:
                    swipe = SW_NONE;
                    ui.post(this::showLockButton);
                    break;
                case MotionEvent.ACTION_CANCEL:
                    swipe = SW_NONE;
                    break;
            }
        }
        return super.dispatchTouchEvent(e);
    }

    // ---- Brightness / volume swipes (fullscreen video only) --------------------------------
    // Swipe up or down on the left half for brightness, the right half for volume. The top strip
    // (system-bar swipe) and the bottom strip (seek bar) are left alone. The brightness you pick
    // is kept for the next video in this session; leaving fullscreen goes back to the phone's own.

    private static final int SW_NONE = 0, SW_WAIT = 1, SW_BRIGHT = 2, SW_VOLUME = 3, SW_PASS = 4;
    private int swipe = SW_NONE;
    /** Under player.js's 450 ms hold, so a hold is never also a swipe. */
    private static final long HOLD_CUTOFF_MS = 400;
    private float downX, downY, startLevel;
    private int swipePointer;               // the finger that started the swipe
    private float videoBrightness = -1;
    private int touchSlop;
    private android.media.AudioManager audio;
    private android.widget.TextView levelBadge;
    private final Runnable hideBadge = () -> levelBadge.animate().alpha(0f).setDuration(200)
            .withEndAction(() -> levelBadge.setVisibility(View.GONE));

    private void buildSwipeUi() {
        float dp = getResources().getDisplayMetrics().density;
        audio = getSystemService(android.media.AudioManager.class);
        touchSlop = android.view.ViewConfiguration.get(this).getScaledTouchSlop();

        levelBadge = new android.widget.TextView(this);
        levelBadge.setTextColor(Color.WHITE);
        levelBadge.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 18);
        levelBadge.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
        bg.setColor(0x8C000000);
        bg.setCornerRadius(28 * dp);
        levelBadge.setBackground(bg);
        levelBadge.setPadding((int) (22 * dp), (int) (12 * dp), (int) (22 * dp), (int) (12 * dp));
        levelBadge.setVisibility(View.GONE);
        root.addView(levelBadge, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, android.view.Gravity.CENTER));

        // Hint: "swipe here for brightness / volume", one pill centred on each half of the screen.
        // Touches pass straight through it (nothing in it is clickable).
        android.widget.LinearLayout hint = new android.widget.LinearLayout(this);
        hint.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        hint.addView(hintHalf("☀\n↕\nSwipe up or down\nfor brightness", dp),
                new android.widget.LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        hint.addView(hintHalf("🔊\n↕\nSwipe up or down\nfor volume", dp),
                new android.widget.LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        hint.setVisibility(View.GONE);
        root.addView(hint, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        swipeHint = hint;
    }

    private View hintHalf(String text, float dp) {
        android.widget.TextView pill = new android.widget.TextView(this);
        pill.setText(text);
        pill.setTextColor(Color.WHITE);
        pill.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 15);
        pill.setGravity(android.view.Gravity.CENTER);
        pill.setLineSpacing(2 * dp, 1f);
        android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
        bg.setColor(0x99000000);
        bg.setCornerRadius(20 * dp);
        pill.setBackground(bg);
        pill.setPadding((int) (20 * dp), (int) (14 * dp), (int) (20 * dp), (int) (14 * dp));
        FrameLayout half = new FrameLayout(this);
        half.addView(pill, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT, android.view.Gravity.CENTER));
        return half;
    }

    // ---- Swipe hint: shown the first few times a video goes fullscreen -------------------------
    // Stops for good once you've used a swipe; until then it shows HINT_TIMES times.

    private static final String PREF_HINTS = "swipeHintShown";
    private static final int HINT_TIMES = 3;
    private View swipeHint;

    private final Runnable hideHintSlowly = () -> swipeHint.animate().alpha(0f).setDuration(400)
            .withEndAction(() -> swipeHint.setVisibility(View.GONE));

    private boolean hintPending;            // showSwipeHint is posted but hasn't run yet

    private final Runnable showSwipeHint = () -> {
        hintPending = false;
        if (fullscreenView == null || locked || swipe == SW_BRIGHT || swipe == SW_VOLUME) return;
        if (isTv || isInPictureInPictureMode()) return;   // swipes are for touch screens
        android.content.SharedPreferences p = getPreferences(MODE_PRIVATE);
        int shown = p.getInt(PREF_HINTS, 0);
        if (shown >= HINT_TIMES) return;
        p.edit().putInt(PREF_HINTS, shown + 1).apply();
        swipeHint.animate().cancel();
        swipeHint.setAlpha(0f);
        swipeHint.setVisibility(View.VISIBLE);
        swipeHint.bringToFront();
        lockButton.bringToFront();
        swipeHint.animate().alpha(1f).setDuration(250);
        ui.postDelayed(hideHintSlowly, 4000);
    };

    private void hideSwipeHint() {
        ui.removeCallbacks(showSwipeHint);
        ui.removeCallbacks(hideHintSlowly);
        hintPending = false;
        if (swipeHint == null) return;
        swipeHint.animate().cancel();
        swipeHint.setVisibility(View.GONE);
    }

    private boolean inSwipeZone(MotionEvent e) {
        int h = root.getHeight();
        float y = e.getY();
        if (y < h * 0.12f || y > h * 0.85f) return false;
        if (lockButton.getVisibility() == View.VISIBLE) {
            android.graphics.Rect r = new android.graphics.Rect();
            lockButton.getHitRect(r);
            int grow = (int) (16 * getResources().getDisplayMetrics().density);
            r.inset(-grow, -grow);
            if (r.contains((int) e.getX(), (int) y)) return false;
        }
        return true;
    }

    private void beginSwipe(MotionEvent e) {
        boolean left = downX < root.getWidth() / 2f;
        swipe = left ? SW_BRIGHT : SW_VOLUME;
        // Swiped while the hint was up or about to come up: they've found it, so no more hints.
        if (hintPending || (swipeHint != null && swipeHint.getVisibility() == View.VISIBLE)) {
            getPreferences(MODE_PRIVATE).edit().putInt(PREF_HINTS, HINT_TIMES).apply();
        }
        hideSwipeHint();
        if (left) {
            float b = getWindow().getAttributes().screenBrightness;
            startLevel = b >= 0 ? b : systemBrightness();
        } else {
            int max = audio.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC);
            startLevel = max > 0
                    ? audio.getStreamVolume(android.media.AudioManager.STREAM_MUSIC) / (float) max : 0;
        }
        downY = swipeY(e);  // count from here, so passing the slop doesn't make the level jump
        // The player already saw the start of this touch: cancel it there, so it isn't a tap or a hold.
        MotionEvent cancel = MotionEvent.obtain(e);
        cancel.setAction(MotionEvent.ACTION_CANCEL);
        super.dispatchTouchEvent(cancel);
        cancel.recycle();
        moveSwipe(e);
    }

    /** Y of the finger that started the swipe, even if other fingers came and went. */
    private float swipeY(MotionEvent e) {
        int i = e.findPointerIndex(swipePointer);
        return i >= 0 ? e.getY(i) : downY;
    }

    private void moveSwipe(MotionEvent e) {
        // Three quarters of the screen height goes from 0 to 100 %.
        float level = startLevel + (downY - swipeY(e)) / (root.getHeight() * 0.75f);
        level = Math.max(0f, Math.min(1f, level));
        if (swipe == SW_BRIGHT) {
            level = Math.max(0.01f, level);               // 0 can switch some screens fully off
            videoBrightness = level;
            setWindowBrightness(level);
            showBadge("☀  " + Math.round(level * 100) + "%");
        } else {
            int stream = android.media.AudioManager.STREAM_MUSIC;
            int max = audio.getStreamMaxVolume(stream);
            int v = Math.round(level * max);
            try {
                if (v != audio.getStreamVolume(stream)) audio.setStreamVolume(stream, v, 0);
            } catch (SecurityException ignored) { }       // e.g. Do Not Disturb rules on some phones
            int pct = max > 0 ? Math.round(100f * audio.getStreamVolume(stream) / max) : 0;
            showBadge((pct == 0 ? "🔇  " : "🔊  ") + pct + "%");
        }
    }

    private void endSwipe() {
        swipe = SW_NONE;
        if (levelBadge != null && levelBadge.getVisibility() == View.VISIBLE) {
            ui.removeCallbacks(hideBadge);
            ui.postDelayed(hideBadge, 600);
        }
    }

    private void showBadge(String text) {
        ui.removeCallbacks(hideBadge);
        levelBadge.animate().cancel();
        levelBadge.setText(text);
        levelBadge.setAlpha(1f);
        levelBadge.setVisibility(View.VISIBLE);
        levelBadge.bringToFront();
    }

    private float systemBrightness() {
        try {
            int v = android.provider.Settings.System.getInt(getContentResolver(),
                    android.provider.Settings.System.SCREEN_BRIGHTNESS);
            return Math.max(0.01f, Math.min(1f, v / 255f));
        } catch (Exception e) {
            return 0.5f;
        }
    }

    private void setWindowBrightness(float level) {
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        lp.screenBrightness = level;
        getWindow().setAttributes(lp);
    }

    // ---- No connection screen ----------------------------------------------------------------
    // If the site itself fails to load, cover the WebView's own error page with a plain message
    // and a Try again button. When the phone gets a connection back, it retries by itself.

    private boolean loadFailed;
    private String failedUrl;
    private View errorView;
    private android.widget.TextView errorTitle, errorText;
    private android.widget.Button retryButton;
    private android.net.ConnectivityManager.NetworkCallback netCallback;

    private void buildErrorUi() {
        float dp = getResources().getDisplayMetrics().density;
        android.widget.LinearLayout box = new android.widget.LinearLayout(this);
        box.setOrientation(android.widget.LinearLayout.VERTICAL);
        box.setGravity(android.view.Gravity.CENTER);
        box.setBackgroundColor(Color.BLACK);
        box.setClickable(true);                           // touches don't reach the page behind
        int pad = (int) (32 * dp);
        box.setPadding(pad, pad, pad, pad);

        errorTitle = new android.widget.TextView(this);
        errorTitle.setTextColor(Color.WHITE);
        errorTitle.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 20);
        errorTitle.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        errorTitle.setGravity(android.view.Gravity.CENTER);
        box.addView(errorTitle);

        errorText = new android.widget.TextView(this);
        errorText.setTextColor(0xB3FFFFFF);
        errorText.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 15);
        errorText.setGravity(android.view.Gravity.CENTER);
        android.widget.LinearLayout.LayoutParams tp = new android.widget.LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tp.topMargin = (int) (8 * dp);
        box.addView(errorText, tp);

        retryButton = new android.widget.Button(this);
        retryButton.setText("Try again");
        retryButton.setOnClickListener(v -> retry());
        android.widget.LinearLayout.LayoutParams bp = new android.widget.LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bp.topMargin = (int) (24 * dp);
        box.addView(retryButton, bp);

        box.setVisibility(View.GONE);
        root.addView(box, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        errorView = box;
    }

    private void showError() {
        boolean offline = !isOnline();
        errorTitle.setText(offline ? "No internet connection" : "Can't reach IntoMovies");
        errorText.setText(offline
                ? "Check your Wi-Fi or mobile data. The page reloads by itself when you're back online."
                : "The site isn't answering right now. Try again in a moment.");
        retryButton.setEnabled(true);
        retryButton.setText("Try again");
        errorView.setVisibility(View.VISIBLE);
        errorView.bringToFront();
        if (isTv) retryButton.requestFocus();   // OK on the remote presses Try again
    }

    private void hideError() {
        if (errorView != null && errorView.getVisibility() == View.VISIBLE) {
            errorView.setVisibility(View.GONE);
            if (isTv) web.requestFocus();
        }
    }

    /** Keeps the message up while loading, so the WebView's own error page never flashes. */
    private void retry() {
        retryButton.setEnabled(false);
        retryButton.setText("Loading…");
        web.loadUrl(failedUrl != null ? failedUrl : HOME_URL);
    }

    private boolean isOnline() {
        android.net.ConnectivityManager cm = getSystemService(android.net.ConnectivityManager.class);
        if (cm == null) return true;
        android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
        // VALIDATED: Android has checked the internet really works (not a captive portal or dead Wi-Fi).
        return caps != null
                && caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }

    /** True once the current network has been confirmed working; main thread only. */
    private boolean netValidated;

    private final Runnable autoRetry = () -> {
        if (errorView.getVisibility() == View.VISIBLE && retryButton.isEnabled()) retry();
    };

    private void watchNetwork() {
        android.net.ConnectivityManager cm = getSystemService(android.net.ConnectivityManager.class);
        if (cm == null) return;
        netValidated = isOnline();
        // Retry only when the connection *becomes* working, so a site that's down isn't retried
        // over and over each time the signal strength changes.
        netCallback = new android.net.ConnectivityManager.NetworkCallback() {
            @Override
            public void onCapabilitiesChanged(android.net.Network network,
                                              android.net.NetworkCapabilities caps) {
                boolean ok = caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED);
                ui.post(() -> {
                    if (ok && !netValidated) {
                        ui.removeCallbacks(autoRetry);
                        ui.postDelayed(autoRetry, 500);
                    }
                    netValidated = ok;
                });
            }

            @Override
            public void onLost(android.net.Network network) {
                ui.post(() -> netValidated = false);
            }
        };
        try { cm.registerDefaultNetworkCallback(netCallback); }
        catch (Exception e) { netCallback = null; }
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

    @SuppressWarnings("deprecation")
    private void setSystemBarsHidden(boolean hide) {
        if (android.os.Build.VERSION.SDK_INT < 30) {     // Android 8-10 (many TVs and Fire Sticks)
            getWindow().getDecorView().setSystemUiVisibility(hide
                    ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                      | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    : View.SYSTEM_UI_FLAG_VISIBLE);
            return;
        }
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
            if (blocked.contains(h) || remoteBlocked.contains(h)) return true;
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

    /** Android 12 and older; 13+ uses the OnBackInvokedCallback registered in onCreate. */
    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation")
    @Override
    public void onBackPressed() { handleBack(); }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    // ---- Remote control (Android TV) --------------------------------------------------------

    /**
     * Play/Pause, Fast-forward and Rewind during a fullscreen video, and OK on a TV while the
     * pointer is hidden (play/pause). The video lives in a cross-origin frame, so the app can't
     * reach it: it runs window.__imMedia in the main frame, and player.js (which runs in every
     * frame) relays the command to each child frame by postMessage; the frame whose fullscreen
     * element holds the video acts on it.
     */
    private boolean handleMediaKey(android.view.KeyEvent e) {
        int k = e.getKeyCode();
        String cmd = MediaKeys.commandFor(k);
        if (cmd == null && isTv && tvCursor != null && !tvCursor.isShown()
                && (k == android.view.KeyEvent.KEYCODE_DPAD_CENTER
                    || k == android.view.KeyEvent.KEYCODE_ENTER
                    || k == android.view.KeyEvent.KEYCODE_NUMPAD_ENTER
                    || k == android.view.KeyEvent.KEYCODE_BUTTON_A)) {
            cmd = MediaKeys.TOGGLE;
        }
        if (cmd == null) return false;
        if (e.getAction() == android.view.KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
            web.evaluateJavascript(MediaKeys.script(cmd), null);
        }
        return true;   // swallow the repeats and the key-up too
    }

    @Override
    public boolean dispatchKeyEvent(android.view.KeyEvent e) {
        if (fullscreenView != null && !locked && handleMediaKey(e)) return true;
        // On a TV the pointer takes keys only in a fullscreen video; elsewhere arrows and OK go to
        // the page, where tvnav.js moves the highlight.
        if (isTv && fullscreenView == null && !locked && !isInPictureInPictureMode()
                && isOkKey(e.getKeyCode()) && handleOkKey(e)) return true;
        if (isTv && fullscreenView == null && !locked && nav.mode() == NavMode.Mode.HIGHLIGHT
                && handleBannerKey(e)) return true;
        boolean pointerKeys = !isTv || fullscreenView != null || nav.mode() == NavMode.Mode.POINTER;
        if (pointerKeys && !locked && !isInPictureInPictureMode() && tvCursor != null && tvCursor.onKey(e)) return true;
        return super.dispatchKeyEvent(e);
    }

    // ---- TV modes: highlight or pointer ---------------------------------------------------------
    // Hold OK for 1 s (outside a fullscreen video) to switch. In highlight mode a short OK is held
    // back until it is released, so a hold never also presses the highlighted item; then it is
    // replayed to the page as a normal press. If the page has nothing to highlight, the pointer
    // comes on by itself (checked by asking the page, no bridge).

    private static final long POLL_MS = 1500;
    private int okCode;

    private static boolean isOkKey(int k) {
        return k == android.view.KeyEvent.KEYCODE_DPAD_CENTER || k == android.view.KeyEvent.KEYCODE_ENTER
                || k == android.view.KeyEvent.KEYCODE_NUMPAD_ENTER || k == android.view.KeyEvent.KEYCODE_BUTTON_A;
    }

    private final Runnable holdTick = () -> {
        if (nav.tick(android.os.SystemClock.uptimeMillis())) {
            applyMode();
            toastMode(nav.mode() == NavMode.Mode.POINTER
                    ? "Pointer on. Hold OK for 1 second to go back to the highlight."
                    : "Highlight on. Hold OK for 1 second to use the pointer.");
        }
    };

    /** True if this OK key was used here; false lets it carry on to the pointer or the page. */
    private boolean handleOkKey(android.view.KeyEvent e) {
        boolean highlight = nav.mode() == NavMode.Mode.HIGHLIGHT;
        if (e.getAction() == android.view.KeyEvent.ACTION_DOWN) {
            if (e.getRepeatCount() == 0) {
                okCode = e.getKeyCode();
                nav.okDown(android.os.SystemClock.uptimeMillis());
                ui.removeCallbacks(holdTick);
                ui.postDelayed(holdTick, NavMode.HOLD_MS);
            }
            return highlight;
        }
        if (e.getAction() != android.view.KeyEvent.ACTION_UP) return false;
        ui.removeCallbacks(holdTick);
        NavMode.OkUp up = nav.okUp();
        if (up == NavMode.OkUp.HOLD_END) return true;
        if (!highlight) return false;                  // the pointer handles its own tap
        if (up == NavMode.OkUp.TAP) {                  // replay the held-back press to the page
            long t = android.os.SystemClock.uptimeMillis();
            super.dispatchKeyEvent(new android.view.KeyEvent(t, t, android.view.KeyEvent.ACTION_DOWN, okCode, 0));
            super.dispatchKeyEvent(new android.view.KeyEvent(t, t, android.view.KeyEvent.ACTION_UP, okCode, 0));
        }
        return true;
    }

    /** Make the screen match the chosen mode (not used in a fullscreen video). */
    private void applyMode() {
        if (!isTv || tvCursor == null || fullscreenView != null) return;
        if (nav.mode() == NavMode.Mode.POINTER) {
            tvCursor.show();
        } else {
            tvCursor.hide();
            if (errorView != null && errorView.getVisibility() == View.VISIBLE) retryButton.requestFocus();
            else web.requestFocus();
        }
        pushNavActive(web);
    }

    private void pushNavActive(WebView v) {
        v.evaluateJavascript("window.__imNav&&window.__imNav.setActive("
                + (nav.mode() == NavMode.Mode.HIGHLIGHT) + ")", null);
    }

    private void toastMode(String text) {
        android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_LONG).show();
    }

    /**
     * OK on the player box (tvnav.js) puts the player's frame fullscreen and leaves a time stamp in
     * window.__imTvFs. If it is fresh, tap the middle once to start the player, and a bit later
     * send Play (which does nothing if it already plays), since the tap may have paused one that
     * started by itself.
     */
    private void startPlayerIfAsked() {
        web.evaluateJavascript("(function(){var t=window.__imTvFs||0;window.__imTvFs=0;"
                + "return t>0&&Date.now()-t<5000})()", v -> {
            if (!"true".equals(v) || fullscreenView == null) return;
            ui.postDelayed(() -> { if (fullscreenView != null) tvCursor.tapCenter(); }, 800);
            ui.postDelayed(() -> { if (fullscreenView != null) web.evaluateJavascript(
                    MediaKeys.script(MediaKeys.PLAY), null); }, 2200);
        });
    }

    /**
     * The banner is native, so the page can't highlight it. While it has the highlight: Up goes
     * back to the page, Left/Right move between Update and x. From the page, Down at the very end
     * of the page (tvnav.js stamps __imNavEdge) goes to the banner.
     */
    private boolean handleBannerKey(android.view.KeyEvent e) {
        if (!updater.bannerVisible()) return false;
        int k = e.getKeyCode();
        if (updater.bannerHasFocus()) {
            if (k == android.view.KeyEvent.KEYCODE_DPAD_UP || k == android.view.KeyEvent.KEYCODE_DPAD_DOWN) {
                if (e.getAction() == android.view.KeyEvent.ACTION_DOWN && k == android.view.KeyEvent.KEYCODE_DPAD_UP) {
                    web.requestFocus();
                }
                return true;
            }
            return false;                                // Left/Right: Android moves between the buttons
        }
        if (k == android.view.KeyEvent.KEYCODE_DPAD_DOWN && e.getAction() == android.view.KeyEvent.ACTION_DOWN) {
            ui.postDelayed(() -> web.evaluateJavascript(
                    "(Date.now()-(window.__imNavEdge||0))<600", v -> {
                if ("true".equals(v) && fullscreenView == null && updater.bannerVisible()) updater.focusBanner();
            }), 150);
        }
        return false;
    }

    private static final String PREF_TV_TIP = "tvPointerTip";
    private static final int TV_TIP_TIMES = 3;

    /** The first few times the app opens on a TV: how to get the pointer. */
    private void showPointerTip() {
        android.content.SharedPreferences p = getPreferences(MODE_PRIVATE);
        int shown = p.getInt(PREF_TV_TIP, 0);
        if (shown >= TV_TIP_TIMES) return;
        p.edit().putInt(PREF_TV_TIP, shown + 1).apply();
        ui.postDelayed(() -> toastMode("Tip: hold OK for 1 second to bring up a pointer."), 2500);
    }

    private final Runnable pollNav = this::pollNavNow;

    private void pollNavNow() {
        ui.postDelayed(pollNav, POLL_MS);
        boolean errorUp = errorView != null && errorView.getVisibility() == View.VISIBLE;
        if (fullscreenView != null || errorUp || isInPictureInPictureMode() || !nav.wantsPolls()
                || web.getProgress() < 100) return;
        web.evaluateJavascript("(window.__imNav?window.__imNav.count():-1)", v -> {
            int count;
            try { count = Integer.parseInt(v.trim()); } catch (Exception ex) { count = -1; }
            NavMode.Poll r = nav.onPoll(count);
            if (r == NavMode.Poll.NONE || fullscreenView != null) return;
            applyMode();
            toastMode(r == NavMode.Poll.TO_POINTER
                    ? "Nothing to highlight here, so the pointer is on. Hold OK for 1 second to switch."
                    : "Highlight is back.");
        });
    }

    // ---- Picture-in-picture -------------------------------------------------------------------
    // Leaving the app (Home, or switching apps) during a fullscreen video shrinks it into a small
    // window that keeps playing. Android 12+ does this smoothly by itself (auto-enter); older
    // versions are sent into it from onUserLeaveHint.

    private boolean hasPip() {
        return getPackageManager().hasSystemFeature(
                android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private android.app.PictureInPictureParams pipParams() {
        android.app.PictureInPictureParams.Builder b = new android.app.PictureInPictureParams.Builder()
                .setAspectRatio(new android.util.Rational(16, 9));
        if (android.os.Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(fullscreenView != null);
        return b.build();
    }

    private void updatePipParams() {
        if (!hasPip()) return;
        try { setPictureInPictureParams(pipParams()); } catch (Exception ignored) { }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (android.os.Build.VERSION.SDK_INT < 31 && fullscreenView != null && hasPip()) {
            try { enterPictureInPictureMode(pipParams()); } catch (Exception ignored) { }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, android.content.res.Configuration cfg) {
        super.onPictureInPictureModeChanged(inPip, cfg);
        if (inPip) {
            // Nothing but the video in the small window.
            setLocked(false);
            endSwipe();
            hideSwipeHint();
            ui.removeCallbacks(hideLock);
            lockButton.animate().cancel();
            lockButton.setVisibility(View.GONE);
            levelBadge.setVisibility(View.GONE);
            if (tvCursor != null) tvCursor.hide();
        }
    }

    // ---- Lifecycle ------------------------------------------------------------------------------


    /** In picture-in-picture the activity is paused but must keep playing. */
    @Override
    protected void onPause() {
        super.onPause();
        ui.removeCallbacks(holdTick);
        ui.removeCallbacks(pollNav);
        nav.cancelHold();
        if (!isInPictureInPictureMode()) web.onPause();
    }

    /** Fully hidden (including the small window being closed): stop playback. */
    @Override
    protected void onStop() {
        super.onStop();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (isTv) { ui.removeCallbacks(pollNav); ui.postDelayed(pollNav, POLL_MS); }
        if (updater != null) updater.onResume();
    }

    @Override
    protected void onDestroy() {
        if (updater != null) updater.onDestroy();
        bg.shutdownNow();
        if (netCallback != null) {
            try { getSystemService(android.net.ConnectivityManager.class).unregisterNetworkCallback(netCallback); }
            catch (Exception ignored) { }
        }
        ui.removeCallbacksAndMessages(null);
        web.destroy();
        super.onDestroy();
    }
}
