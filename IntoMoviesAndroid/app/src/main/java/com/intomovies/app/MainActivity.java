package com.intomovies.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.graphics.Rect;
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
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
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
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** A WebView locked to intomovies.vercel.app, with popups, redirects and ad hosts blocked. */
public class MainActivity extends Activity {

    private static final String HOME_URL = "https://intomovies.vercel.app/";
    private static final String HOME_HOST = "intomovies.vercel.app";

    /**
     * TV only: how many CSS pixels wide the site's main page is laid out. The site's TV layout is
     * drawn for 1920; a smaller number zooms everything in, a larger one makes it smaller.
     */
    static final int TV_PAGE_WIDTH = 1920;

    /**
     * window.open does nothing. Only needed on old WebViews that can't run player.js (which does
     * the same in every frame) at document start.
     */
    private static final String GUARD_JS =
            "try{Object.defineProperty(window,'open',{value:function(){return null},writable:false})}"
            + "catch(e){window.open=function(){return null}}";

    private static final class BlockSwClient extends androidx.webkit.ServiceWorkerClientCompat {
        private java.lang.ref.WeakReference<MainActivity> ref;

        BlockSwClient(MainActivity act) { this.ref = new java.lang.ref.WeakReference<>(act); }

        void clearIf(MainActivity act) {
            MainActivity cur = ref != null ? ref.get() : null;
            if (cur == null || cur == act) ref = null;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebResourceRequest req) {
            java.lang.ref.WeakReference<MainActivity> r = ref;
            MainActivity act = r != null ? r.get() : null;
            return act == null ? null : act.filterPlayerRequest(req);
        }
    }

    private static BlockSwClient swClient;

    /** Built-in list: filled once in onCreate, before the WebView exists, then only read. */
    private final Set<String> blocked = new HashSet<>();
    /** Downloaded list: swapped whole (never changed in place), read on WebView's network thread. */
    private volatile Set<String> remoteBlocked = java.util.Collections.emptySet();

    /** Renderer crash guard: a second crash soon after the first goes to the home page. */
    private static long lastRendererCrash;
    private static final String RECOVERY_URL = "intoMovies.rendererRecovery";
    private String lastPage = HOME_URL;
    private final java.util.concurrent.ExecutorService bg =
            java.util.concurrent.Executors.newFixedThreadPool(2);
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());
    private final FallbackAutoplay fallbackAutoplay = new FallbackAutoplay(ui::postDelayed);
    private static final int REQ_VOICE = 701;
    private volatile boolean docStartScripts;
    private boolean shownLegacyPlayerTip;
    private boolean hasVoice;
    private String playerJs;
    private String searchJs;
    private String tvNavJs;
    /** TV only: turns the site's own TV mode on and hides its switch (tvboot.js). */
    private String tvBootJs;
    private final NavMode.Remote remote = new NavMode.Remote();
    private final NavMode nav = remote.page;
    private boolean isTv;
    private Updater updater;
    private TvCursor tvCursor;
    private FullscreenTouchUi touchUi;
    private OfflineOverlay offline;
    private android.widget.ProgressBar loadingView;
    private boolean loadFailed;
    private boolean backPending;
    private int playerBackRequest;
    private long lastExitBackMs;
    // Both a new offer and a delayed navigation callback can move focus to Update.
    private static final String PAGE_BUSY =
            "(function(){var a=document.activeElement;"
            + "var ed=a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA'"
            + "||a.tagName==='SELECT'||a.isContentEditable);"
            + "return !!(ed||document.querySelector('[data-tv-dialog],[data-tv-fullscreen],.im-episode-wait,"
            + ".im-startup,.im-confirm-clear,.im-search-bar,[role=\"dialog\"],[aria-modal=\"true\"]'));})()";
    private boolean imeWasVisible;
    private boolean webPaused;
    private String pendingVoice;
    private boolean voiceInFlight;
    private long voiceDeadline;
    private final Runnable retryVoice = this::deliverVoice;
    private String failedUrl;
    private WebView web;
    private androidx.swiperefreshlayout.widget.SwipeRefreshLayout refresh;
    private FrameLayout root;
    private View fullscreenView;
    // Keep the WebView immersive between phone episodes after the native
    // custom view disappears with its iframe.
    private boolean episodeFullscreen;
    // The TV page can expand its player without an Android custom view.
    private boolean tvExpanded;
    private boolean inlinePipReady;
    private WebChromeClient.CustomViewCallback fullscreenCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        loadBlocklist();
        RemoteBlocklist.load(this, bg, AdRules::required, set -> remoteBlocked = set);
        android.app.UiModeManager uiMode = getSystemService(android.app.UiModeManager.class);
        isTv = (uiMode != null && uiMode.getCurrentModeType()
                == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION)
                || getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_LEANBACK);
        nav.assumeSiteTv(isTv);   // tvboot.js turns the site's TV mode on; the first poll confirms it
        float dp = getResources().getDisplayMetrics().density;

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        // Keep the page clear of the status and navigation bars (edge-to-edge is on by default).
        // Before Android 11 the window isn't edge-to-edge, so Android keeps it clear of the bars.
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                boolean imeNow = insets.isVisible(WindowInsets.Type.ime());
                if (isTv && fullscreenView == null && imeWasVisible && !imeNow && web != null) {
                    web.evaluateJavascript("window.__imTvImeClosed&&window.__imTvImeClosed()", null);
                }
                imeWasVisible = imeNow;
                if (!isPlayerFullscreen()) {
                    int types = WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout();
                    if (!isTv) types |= WindowInsets.Type.ime();
                    android.graphics.Insets bars = insets.getInsets(types);
                    v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                } else {
                    v.setPadding(0, 0, 0, 0);
                    if (touchUi != null) {
                        android.view.DisplayCutout dc = insets.getDisplayCutout();
                        touchUi.setCutoutInsets(dc != null ? dc.getSafeInsetLeft() : 0,
                                dc != null ? dc.getSafeInsetTop() : 0,
                                dc != null ? dc.getSafeInsetRight() : 0);
                    }
                }
                return insets;
            });
        } else if (android.os.Build.VERSION.SDK_INT >= 28) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                if (isPlayerFullscreen() && touchUi != null) {
                    android.view.DisplayCutout dc = insets.getDisplayCutout();
                    touchUi.setCutoutInsets(dc != null ? dc.getSafeInsetLeft() : 0,
                            dc != null ? dc.getSafeInsetTop() : 0,
                            dc != null ? dc.getSafeInsetRight() : 0);
                }
                return insets;
            });
        }

        web = new KeyboardWebView(this);
        web.setBackgroundColor(Color.BLACK);

        // Pull down at the top of the page to reload, like Chrome.
        refresh = new androidx.swiperefreshlayout.widget.SwipeRefreshLayout(this);
        refresh.addView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        refresh.setOnChildScrollUpCallback((parent, child) -> web == null || web.getScrollY() > 0
                || isPlayerFullscreen() || (tvCursor != null && tvCursor.isInjecting()));
        refresh.setEnabled(!isTv);   // a TV has no pull gesture; Up at the top edge must not reload
        refresh.setDistanceToTriggerSync((int) (140 * dp));
        refresh.setOnRefreshListener(web::reload);
        refresh.setColorSchemeColors(Color.WHITE);
        refresh.setProgressBackgroundColorSchemeColor(Color.rgb(40, 40, 40));
        root.addView(refresh, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        loadingView = new android.widget.ProgressBar(this);
        loadingView.setZ(2 * dp);
        loadingView.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(Color.WHITE));
        root.addView(loadingView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                android.view.Gravity.CENTER));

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
        if (isTv) {
            // Lay the page out at the width tvboot.js asks for, then fit it to the screen.
            s.setUseWideViewPort(true);
            s.setLoadWithOverviewMode(true);
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true); // players need it

        // Apply the same blocklist to requests made by service workers without leaking Activity.
        if (androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.SERVICE_WORKER_BASIC_USAGE)
                && androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)) {
            BlockSwClient client = new BlockSwClient(this);
            swClient = client;
            androidx.webkit.ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(client);
        }

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (req.isForMainFrame()) return !isAllowedTop(u);   // main window only shows the site
                return isBlockedUrl(u);                               // player iframes: anything but ads
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (req.isForMainFrame() && !isAllowedTop(u)) return blockedResponse();
                return filterPlayerRequest(req);
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
                // Includes watch-to-search history changes without a full page load.
                if (view == web && url != null && isAllowedTop(Uri.parse(url))) lastPage = url;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                if (view != web) return;
                endEpisodeFullscreen();
                setTvExpanded(false);
                setInlinePipReady(false);
                cancelFallbackAutoplay();
                if (offline != null) offline.onLoadStarted();
                loadFailed = false;
                nav.pageStarted();
                if (isTv && remote.current().mode() == NavMode.Mode.POINTER) pushNavActive(view);
                if (!docStartScripts) view.evaluateJavascript(GUARD_JS, null);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (view != web) return;
                refresh.setRefreshing(false);
                if (loadingView != null) loadingView.setVisibility(View.GONE);
                if (!loadFailed && offline != null) offline.hide();
                // Old WebViews can't run a script at document start: load the TV script now.
                if (!docStartScripts && isAllowedTop(Uri.parse(url))) {
                    if (hasVoice) view.evaluateJavascript("window.__imHasVoice=true;", null);
                    if (searchJs != null) view.evaluateJavascript(searchJs, null);
                    if (playerJs != null) view.evaluateJavascript(playerJs, null);
                    // The boot script goes first: it reloads the page once if TV mode wasn't saved yet.
                    if (tvBootJs != null) view.evaluateJavascript("window.__imBootLate=true;\n" + tvBootJs, null);
                    if (tvNavJs != null) view.evaluateJavascript(tvNavJs, null);
                }
                if (isTv && remote.current().mode() == NavMode.Mode.POINTER) pushNavActive(view);
            }

            /** The page's renderer crashed or was killed for memory (common on TVs): start over
             *  instead of letting the whole app crash. */
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail d) {
                if (view != web) return true;
                android.util.Log.w("IntoMovies", "WebView renderer exited, crashed=" + d.didCrash()
                        + ", tv=" + isTv + ", fullscreen=" + isPlayerFullscreen());
                // A dead renderer cannot service saveState, media commands or
                // pending UI work while Android recreates this activity.
                web = null;
                // Recreation retains the orientation request. The dead renderer
                // cannot send the normal custom-view exit callback to clear it.
                if (restoreOrientationOnRendererExit(isTv, fullscreenView != null, episodeFullscreen)) {
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                }
                episodeFullscreen = false;
                webPaused = true;
                playerBackRequest++;
                nav.invalidateFocus();
                cancelFallbackAutoplay();
                ui.removeCallbacksAndMessages(null);
                refresh.setOnRefreshListener(null);
                refresh.setEnabled(false);
                refresh.removeView(view);
                if (fullscreenView != null) {
                    fullscreenView.removeOnLayoutChangeListener(pipLayoutListener);
                    root.removeView(fullscreenView);
                    fullscreenView = null;
                    fullscreenCallback = null;
                }
                view.destroy();
                long now = android.os.SystemClock.elapsedRealtime();
                lastPage = recoveryPage(lastPage, lastRendererCrash, now);
                lastRendererCrash = now;
                if (!isFinishing() && !isDestroyed()) recreate();
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req,
                                        android.webkit.WebResourceError err) {
                // A load cancelled by a newer one (a quick second tap, a refresh) isn't a failure.
                CharSequence why = err.getDescription();
                if (why != null && why.toString().contains("ERR_ABORTED")) return;
                if (req.isForMainFrame()) showLoadFailure(req);
                else reportPlayerFailure(view, req);
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse res) {
                if (OfflineOverlay.retryHttpError(req.isForMainFrame(), req.getMethod(), res.getStatusCode())) {
                    showLoadFailure(req);
                } else if (!req.isForMainFrame() && res.getStatusCode() >= 400) {
                    reportPlayerFailure(view, req);
                }
            }

            // Ignore failed scripts, ads and images. The page checks that this exact
            // player URL is still selected and waiting for its first frame.
            private void reportPlayerFailure(WebView view, WebResourceRequest req) {
                if (view != web || !docStartScripts || !"GET".equals(req.getMethod())) return;
                Uri url = req.getUrl();
                if (!AdRules.playerEntry(url.getHost(), url.getPath())) return;
                view.evaluateJavascript("window.__imStartup&&window.__imStartup.failed("
                        + org.json.JSONObject.quote(url.toString()) + ")", null);
            }

            private void showLoadFailure(WebResourceRequest req) {
                loadFailed = true;
                failedUrl = isAllowedTop(req.getUrl()) ? req.getUrl().toString() : HOME_URL;
                if (offline != null) offline.show();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, Message msg) {
                return false; // never open popups / new windows
            }

            // Script dialogs do not go through onCreateWindow. A player frame
            // must not interrupt playback or hold the viewer on a departing page.
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                if (isCatalogue(url)) return false;
                result.confirm();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                if (isCatalogue(url)) return false;
                result.cancel();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String value, JsPromptResult result) {
                if (isCatalogue(url)) return false;
                result.cancel();
                return true;
            }

            @Override
            public boolean onJsBeforeUnload(WebView view, String url, String message, JsResult result) {
                if (isCatalogue(url)) return false;
                result.confirm();
                return true;
            }

            @Override
            public void onShowCustomView(View v, CustomViewCallback cb) {
                if (web == null) return;
                cancelFallbackAutoplay();
                if (fullscreenView != null) { cb.onCustomViewHidden(); return; }
                fullscreenView = v;
                // A new native custom view takes over the existing session.
                boolean continuing = episodeFullscreen;
                endEpisodeFullscreen();
                updateTvRemote();
                fullscreenCallback = cb;
                if (!isTv) v.addOnLayoutChangeListener(pipLayoutListener);
                v.setZ(dp);
                root.addView(v, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                updater.setVideoMode(true);
                web.evaluateJavascript("window.__imFs&&window.__imFs(true)", null);
                if (isTv) {
                    if (remote.current().mode() != NavMode.Mode.POINTER) tvCursor.hide();
                    pushNavActive(web, false);
                    // The player box is a fallback of tvnav.js; the site has its own fullscreen button.
                    if (!nav.siteTv() && !webPaused) startPlayerIfAsked();
                    ui.postDelayed(() -> {
                        if (fullscreenView == v) {
                            web.evaluateJavascript("window.__imFs&&window.__imFs(true)", null);
                        }
                    }, 700);
                } else {
                    if (!continuing && touchUi != null) touchUi.onEnterFullscreen();
                    setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                }
                tvCursor.setVideoMode(true);
                if (isTv && !docStartScripts) {
                    tvCursor.show();
                    toastMode("Use the arrows to move the pointer and OK to tap the video controls.");
                } else if (!docStartScripts && !shownLegacyPlayerTip) {
                    shownLegacyPlayerTip = true;
                    toastMode(getString(R.string.legacy_player_tip));
                }
                updatePipParams();
                setSystemBarsHidden(true);
            }

            @Override
            public void onHideCustomView() {
                if (fullscreenView == null) return;
                playerBackRequest++;
                backPending = false;
                cancelFallbackAutoplay();
                fullscreenView.removeOnLayoutChangeListener(pipLayoutListener);
                root.removeView(fullscreenView);
                fullscreenView = null;
                updateTvRemote();
                web.setVisibility(View.VISIBLE);
                if (episodeFullscreen) {
                    updatePipParams();
                    setSystemBarsHidden(true);
                } else {
                    exitPlayerUi();
                }
                CustomViewCallback callback = fullscreenCallback;
                fullscreenCallback = null;
                if (callback != null) callback.onCustomViewHidden();
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny(); // no camera/mic for anyone
            }
        });

        web.setDownloadListener((url, ua, cd, mime, len) -> { /* downloads are ignored */ });

        // Gestures + popup guard in every frame, including the nested player frames.
        searchJs = readAsset("search.js");
        playerJs = readAsset("player.js");
        // The page can't tell a TV from a phone; player.js reads this flag (TV OSD and subtitle lift).
        if (playerJs != null && isTv) playerJs = "window.__imTv=true;\n" + playerJs;
        Set<String> siteOrigins = java.util.Collections.singleton("https://" + HOME_HOST);
        // Voice search: only exposed to the top frame of https://intomovies.vercel.app.
        if (voiceIntent().resolveActivity(getPackageManager()) != null
                && androidx.webkit.WebViewFeature.isFeatureSupported(
                        androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER)) {
            androidx.webkit.WebViewCompat.addWebMessageListener(
                    web,
                    VoiceBridge.JS_OBJECT,
                    siteOrigins,
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (VoiceBridge.isAllowed(sourceOrigin.getScheme(), sourceOrigin.getHost(),
                                isMainFrame, message.getData())) {
                            ui.post(this::startVoiceSearch);
                        }
                    });
            hasVoice = true;
        }

        // TV: the highlight script, only for the main frame of the site itself.
        if (isTv) {
            tvNavJs = readAsset("tvnav.js");
            tvBootJs = readAsset("tvboot.js");
            if (tvBootJs != null) {
                tvBootJs = "window.__imTvWidth=" + TV_PAGE_WIDTH + ";\n"
                        + (hasVoice ? "window.__imHasVoice=true;\n" : "")
                        + tvBootJs;
            }
        }
        String startupJs = readAsset("startup.js");
        boolean classifiesSwipeTarget = false;
        if (playerJs != null && androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) {
            if (searchJs != null) {
                androidx.webkit.WebViewCompat.addDocumentStartJavaScript(web, searchJs, siteOrigins);
            }
            if (!isTv && hasVoice) {
                androidx.webkit.WebViewCompat.addDocumentStartJavaScript(web, "window.__imHasVoice=true;", siteOrigins);
            }
            installEpisodeFullscreen(siteOrigins);
            if (!isTv) {
                installLockVisibility(siteOrigins);
                installInlinePip(siteOrigins);
            }
            androidx.webkit.WebViewCompat.addDocumentStartJavaScript(
                    web, playerJs, java.util.Collections.singleton("*"));
            String subtitleJs = readAsset("subtitles.js");
            if (subtitleJs != null) {
                androidx.webkit.WebViewCompat.addDocumentStartJavaScript(web, subtitleJs, siteOrigins);
            }
            if (startupJs != null) {
                androidx.webkit.WebViewCompat.addDocumentStartJavaScript(web, startupJs, siteOrigins);
            }
            if (!isTv) classifiesSwipeTarget = installFullscreenSwipeTarget(siteOrigins);
            // Boot precedes navigation so the site sees its saved TV choice on startup.
            if (tvBootJs != null) {
                androidx.webkit.WebViewCompat.addDocumentStartJavaScript(web, tvBootJs, siteOrigins);
            }
            if (tvNavJs != null) {
                androidx.webkit.WebViewCompat.addDocumentStartJavaScript(web, tvNavJs, siteOrigins);
            }
            docStartScripts = true;
        } else if (playerJs != null && startupJs != null) {
            // Old WebViews can still use the direct player URL on the watch page.
            // They cannot report the first frame from a cross-origin player.
            playerJs += "\n;window.__imLegacyPlayer=true;\n" + startupJs;
        }
        if (isTv) {
            if (android.os.Build.VERSION.SDK_INT < 30 && web instanceof KeyboardWebView) {
                ((KeyboardWebView) web).setOnImeBack(() -> ui.postDelayed(() -> {
                    if (fullscreenView == null && web != null) {
                        web.evaluateJavascript("window.__imTvImeClosed&&window.__imTvImeClosed()", null);
                    }
                }, 80));
            }
            web.requestFocus();
        } else {
            touchUi = new FullscreenTouchUi(this, root, ui, classifiesSwipeTarget);
        }

        offline = new OfflineOverlay(this, root, ui, isTv, new OfflineOverlay.Listener() {
            @Override public void onRetry() {
                if (isFinishing() || isDestroyed() || web == null) return;
                if (updater != null) updater.retryCheck();
                web.loadUrl(failedUrl != null ? failedUrl : HOME_URL);
            }
            @Override public void onShown() {
                nav.invalidateFocus();
                if (loadingView != null) loadingView.setVisibility(View.GONE);
                if (isTv && (updater == null || !updater.bannerHasFocus())) offline.focusRetry();
            }
            @Override public void onHidden() {
                if (isTv && web != null && (updater == null || !updater.bannerHasFocus())) web.requestFocus();
            }
        });
        offline.watchNetwork();

        updater = new Updater(this, root, bg, ui, isTv);
        // On a TV the banner takes the highlight when it shows, and gives it back when it goes.
        updater.setBannerListener(shown -> {
            nav.invalidateFocus();
            if (!isTv || web == null || fullscreenView != null) return;
            if (offline.isVisible()) {
                if (!shown) offline.focusRetry();
                return;
            }
            if (shown) {
                long request = nav.focusGeneration();
                if (imeWasVisible || !nav.canFocusBanner(request)) return;
                web.evaluateJavascript(PAGE_BUSY, busy -> {
                    if (isFinishing() || isDestroyed() || !isTv || imeWasVisible
                            || fullscreenView != null
                            || (offline != null && offline.isVisible())
                            || !nav.canFocusBanner(request)) return;
                    if ("false".equals(busy)) updater.focusBanner();
                });
            } else {
                web.requestFocus();
            }
        });
        updater.setBannerInsetListener(inset -> {
            offline.reserveBannerSpace(isTv ? inset : 0, isTv ? 0 : inset);
            if (!isTv || refresh == null) return;
            int targetTop = fullscreenView != null ? 0 : inset;
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) refresh.getLayoutParams();
            if (lp.topMargin != targetTop) {
                lp.topMargin = targetTop;
                refresh.setLayoutParams(lp);
            }
        });
        updater.onCreate();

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
        // An activity can be saved before WebView has committed its first page.
        String recovery = state == null ? null : state.getString(RECOVERY_URL);
        if (recovery != null) {
            web.loadUrl(isAllowedTop(Uri.parse(recovery)) ? recovery : HOME_URL);
        } else {
            android.webkit.WebBackForwardList restored = state == null ? null : web.restoreState(state);
            if (restored == null || restored.getCurrentItem() == null) web.loadUrl(HOME_URL);
        }
    }

    static String recoveryPage(String page, long previous, long now) {
        return previous != 0 && now - previous < 30_000 ? HOME_URL : page;
    }

    static boolean restoreOrientationOnRendererExit(boolean tv, boolean customView, boolean episode) {
        return !tv && (customView || episode);
    }

    private static WebResourceResponse blockedResponse() {
        return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked",
                null, new ByteArrayInputStream(new byte[0]));
    }

    private boolean isPlayerFullscreen() { return fullscreenView != null || episodeFullscreen; }

    private void installEpisodeFullscreen(Set<String> siteOrigins) {
        if (!androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        androidx.webkit.WebViewCompat.addWebMessageListener(web, "imEpisodeFullscreen", siteOrigins,
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                    if (view != web || !isMainFrame || !isAllowedTop(sourceOrigin)) return;
                    if (isTv) {
                        if ("expanded".equals(message.getData())) setTvExpanded(true);
                        else if ("inline".equals(message.getData())) setTvExpanded(false);
                    } else if ("exit".equals(message.getData())) {
                        endEpisodeFullscreen();
                    } else if ("hold".equals(message.getData())) {
                        // Only extend a fullscreen session the viewer already entered.
                        boolean allow = fullscreenView != null && !webPaused && !loadFailed
                                && !isInPictureInPictureMode();
                        if (allow) {
                            episodeFullscreen = true;
                            inlinePipReady = false;
                            updatePipParams();
                        }
                        replyProxy.postMessage(allow ? "ready" : "inline");
                    }
                });
    }

    private void setTvExpanded(boolean expanded) {
        if (tvExpanded == expanded) return;
        tvExpanded = expanded;
        if (fullscreenView == null) {
            updateTvRemote();
            tvCursor.setVideoMode(remote.inVideo());
            applyMode();
        }
        updater.setVideoMode(tvExpanded || fullscreenView != null || isInPictureInPictureMode());
    }

    private void endEpisodeFullscreen() {
        if (!episodeFullscreen) return;
        episodeFullscreen = false;
        web.evaluateJavascript("window.__imStartup?.exitPhoneFullscreen()", null);
        if (fullscreenView == null) exitPlayerUi();
    }

    private void exitPlayerUi() {
        if (touchUi != null) touchUi.onExitFullscreen();
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web.evaluateJavascript("window.__imFs&&window.__imFs(false)", null);
        updater.setVideoMode(tvExpanded || isInPictureInPictureMode());
        tvCursor.setVideoMode(remote.inVideo());
        if (isTv) applyMode();
        else setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        setSystemBarsHidden(false);
        updatePipParams();
    }

    private void installLockVisibility(Set<String> siteOrigins) {
        if (!androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) return;
        if (!androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        String script = readAsset("lock.js");
        if (script == null) return;
        androidx.webkit.WebViewCompat.addWebMessageListener(web, "imLockVisibility", siteOrigins,
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                    if (view == web && isMainFrame && isAllowedTop(sourceOrigin)
                            && isPlayerFullscreen() && touchUi != null) {
                        touchUi.onPlayerControls(message.getData());
                    }
                });
        androidx.webkit.WebViewCompat.addDocumentStartJavaScript(
                web, script, java.util.Collections.singleton("*"));
    }

    private boolean installFullscreenSwipeTarget(Set<String> siteOrigins) {
        if (!androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER)) return false;
        if (!androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) return false;
        String script = readAsset("swipes.js");
        if (script == null) return false;
        androidx.webkit.WebViewCompat.addWebMessageListener(web, FullscreenSwipeTarget.JS_OBJECT,
                siteOrigins, (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                    // Only the site's top frame can classify the current gesture. Native motion
                    // events alone decide when to adjust either device setting and by how much.
                    if (view == web && isPlayerFullscreen() && touchUi != null && isMainFrame
                            && isAllowedTop(sourceOrigin) && !isInPictureInPictureMode() && !webPaused) {
                        touchUi.reportSwipeTarget(message.getData(), super::dispatchTouchEvent);
                    }
                });
        androidx.webkit.WebViewCompat.addDocumentStartJavaScript(
                web, script, java.util.Collections.singleton("*"));
        return true;
    }

    private boolean isLocked() { return touchUi != null && touchUi.isLocked(); }

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
            pendingVoice = null;
            if (isTv) nav.invalidateFocus();
            if (fullscreenView != null) cancelFallbackAutoplay();
            if (tvCursor != null && tvCursor.isShown()) tvCursor.hide();
        }
        if (touchUi != null && touchUi.handleTouch(e, isInPictureInPictureMode(), super::dispatchTouchEvent)) {
            return true;
        }
        return super.dispatchTouchEvent(e);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent e) {
        int action = e.getActionMasked();
        if (fullscreenView != null && (action == MotionEvent.ACTION_BUTTON_PRESS || action == MotionEvent.ACTION_SCROLL)) {
            cancelFallbackAutoplay();
        }
        return super.dispatchGenericMotionEvent(e);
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
            if (android.os.Build.VERSION.SDK_INT >= 28) root.requestApplyInsets();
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

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && isPlayerFullscreen()) setSystemBarsHidden(true);
        if (!hasFocus && fullscreenView != null) cancelFallbackAutoplay();
        if (!hasFocus) {
            if (touchUi != null) touchUi.cancelUnlockKey();
            ui.removeCallbacks(holdTick);
            remote.current().cancelHold();
        }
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

    private WebResourceResponse filterPlayerRequest(WebResourceRequest request) {
        Uri url = request.getUrl();
        if (isBlockedUrl(url)) return blockedResponse();
        if (!docStartScripts && !request.isForMainFrame() && "/embed/src".equals(url.getPath())) {
            return LegacyVidSrc.intercept(request);
        }
        return null;
    }

    private boolean isBlockedUrl(Uri u) {
        String host = u.getHost(), path = u.getPath(), query = u.getEncodedQuery();
        if ("/embed/src".equals(path) && AdRules.adLayer(host, path, u.getQueryParameter("l"))) return true;
        if (AdRules.adLoaderQuery(host, path, query)) return true;
        if (query != null && query.contains("url=") && u.isHierarchical()) {
            for (String target : u.getQueryParameters("url")) {
                if (AdRules.blockedProxyTarget(host, target, blocked, remoteBlocked)) return true;
            }
        }
        return AdRules.blocked(host, path, blocked, remoteBlocked);
    }

    private static boolean isCatalogue(String url) {
        return url != null && isAllowedTop(Uri.parse(url));
    }

    private static boolean isAllowedTop(Uri u) {
        int port = u.getPort();
        return "https".equals(u.getScheme()) && HOME_HOST.equalsIgnoreCase(u.getHost())
                && (port == -1 || port == 443);
    }

    private void handleBack() {
        if (web == null) return;
        pendingVoice = null;
        nav.invalidateFocus();
        if (fullscreenView != null) cancelFallbackAutoplay();
        if (backPending) return;
        if (!isLocked() && fullscreenView != null && isTv && docStartScripts) {
            backPending = true;
            askPlayerBack(++playerBackRequest, 0);
            return;
        }
        // Inline recovery and Clear history are also available outside TV mode.
        if (!isLocked() && !isPlayerFullscreen()) {
            backPending = true;
            int request = ++playerBackRequest;
            web.evaluateJavascript(BackKeys.SITE_OVERLAY_PROBE, v -> {
                if (request != playerBackRequest) return;
                backPending = false;
                if (isFinishing() || isDestroyed() || web == null || isPlayerFullscreen()) return;
                if ("\"handled\"".equals(v)) { lastExitBackMs = 0; return; }
                runBack("true".equals(v));
            });
        } else {
            runBack(false);
        }
    }

    private void askPlayerBack(int request, int attempt) {
        if (request != playerBackRequest || fullscreenView == null || isFinishing() || isDestroyed()) return;
        String method = attempt == 0 ? "__imTvOsdBack" : "__imTvBackResult";
        web.evaluateJavascript("window." + method + "?window." + method + "(" + request + "):false", v -> {
            if (request != playerBackRequest || fullscreenView == null || isFinishing() || isDestroyed()) return;
            if ("null".equals(v) && attempt < 12) {
                // Nested frames answer asynchronously. Only the first call dispatches the key.
                ui.postDelayed(() -> askPlayerBack(request, attempt + 1), 30);
                return;
            }
            backPending = false;
            if (!"true".equals(v)) runBack(false);
        });
    }

    private void runBack(boolean siteOverlayOpen) {
        switch (BackKeys.decide(isLocked(), isPlayerFullscreen(), siteOverlayOpen, web.canGoBack())) {
            case LOCKED: lastExitBackMs = 0; touchUi.showLockButton(); break;   // back does nothing while locked
            case LEAVE_FULLSCREEN:
                lastExitBackMs = 0;
                endEpisodeFullscreen();
                if (fullscreenView != null) web.getWebChromeClient().onHideCustomView();
                break;
            case CLOSE_SITE_OVERLAY: lastExitBackMs = 0; sendEscapeToPage(); break;
            case PAGE_BACK: lastExitBackMs = 0; web.goBack(); break;
            default: {
                long now = android.os.SystemClock.uptimeMillis();
                if (BackKeys.shouldExit(now, lastExitBackMs)) {
                    lastExitBackMs = 0;
                    moveTaskToBack(true);
                } else {
                    lastExitBackMs = now;
                    android.widget.Toast.makeText(this, "Press Back again to exit",
                            android.widget.Toast.LENGTH_SHORT).show();
                }
            }
        }
    }

    /**
     * The site closes its search dialog and leaves its fullscreen on Escape (it also takes
     * Backspace and GoBack). A real Escape key press is sent to the page, so the site handles it
     * as it would on a keyboard.
     */
    private void sendEscapeToPage() {
        long t = android.os.SystemClock.uptimeMillis();
        web.dispatchKeyEvent(new android.view.KeyEvent(t, t, android.view.KeyEvent.ACTION_DOWN,
                android.view.KeyEvent.KEYCODE_ESCAPE, 0));
        web.dispatchKeyEvent(new android.view.KeyEvent(t, t, android.view.KeyEvent.ACTION_UP,
                android.view.KeyEvent.KEYCODE_ESCAPE, 0));
    }

    /** Android 12 and older; 13+ uses the OnBackInvokedCallback registered in onCreate. */
    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation")
    @Override
    public void onBackPressed() { handleBack(); }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web == null) out.putString(RECOVERY_URL, lastPage);
        else web.saveState(out);
    }

    // ---- Remote control (Android TV) --------------------------------------------------------

    /** Relay phone and tablet media keys down to the active fullscreen player. */
    private boolean handleMediaKey(android.view.KeyEvent e) {
        String cmd = MediaKeys.commandFor(e.getKeyCode());
        if (cmd == null) return false;
        if (e.getAction() == android.view.KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
            web.evaluateJavascript(MediaKeys.script(cmd), null);
        }
        return true;   // swallow the repeats and the key-up too
    }

    @Override
    public boolean dispatchKeyEvent(android.view.KeyEvent e) {
        if (web == null) return super.dispatchKeyEvent(e);
        if (pendingVoice != null && e.getAction() == android.view.KeyEvent.ACTION_DOWN) {
            int key = e.getKeyCode();
            if (isOkKey(key) || e.isPrintingKey() || (key >= android.view.KeyEvent.KEYCODE_DPAD_UP
                    && key <= android.view.KeyEvent.KEYCODE_DPAD_RIGHT)) pendingVoice = null;
        }
        if (isTv && e.getAction() == android.view.KeyEvent.ACTION_DOWN) nav.invalidateFocus();
        if (fullscreenView != null && e.getAction() == android.view.KeyEvent.ACTION_DOWN) {
            cancelFallbackAutoplay();
        }
        boolean locked = isLocked();
        if (locked && isOkKey(e.getKeyCode())) {
            touchUi.handleLockedOk(e);
            return true;
        }
        // Keep OK down/up together. A long press must never tap Play or a pointer target.
        if (isTv && !locked && !isInPictureInPictureMode() && isOkKey(e.getKeyCode())
                && (fullscreenView == null || docStartScripts)) {
            return handleOkKey(e);
        }
        if (isTv && !locked && (fullscreenView != null ||
                (tvExpanded && docStartScripts && !isInPictureInPictureMode()))) {
            if (remote.current().mode() == NavMode.Mode.POINTER && tvCursor.onKey(e)) return true;
            String tvKey = fullscreenView == null ? MediaKeys.expandedPlayerKey(e.getKeyCode())
                    : MediaKeys.tvPlayerKeyFor(e.getKeyCode(), docStartScripts);
            if (MediaKeys.TV_POINTER.equals(tvKey)) return tvCursor.onKey(e);
            if (tvKey != null) {
                if (e.getAction() == android.view.KeyEvent.ACTION_DOWN
                        && (e.getRepeatCount() == 0
                        || ((MediaKeys.TV_LEFT.equals(tvKey) || MediaKeys.TV_RIGHT.equals(tvKey))
                        && e.getRepeatCount() % 3 == 0))) {
                    web.evaluateJavascript(MediaKeys.tvPlayerKeyScript(tvKey), null);
                }
                return true;
            }
        }
        if (!isTv && docStartScripts && isPlayerFullscreen() && !locked && handleMediaKey(e)) return true;
        if (isTv && !remote.inVideo() && !locked && nav.mode() == NavMode.Mode.HIGHLIGHT
                && offline != null && offline.isVisible() && !updater.bannerHasFocus()) {
            int k = e.getKeyCode();
            if (k == android.view.KeyEvent.KEYCODE_DPAD_UP
                    || k == android.view.KeyEvent.KEYCODE_DPAD_DOWN
                    || k == android.view.KeyEvent.KEYCODE_DPAD_LEFT
                    || k == android.view.KeyEvent.KEYCODE_DPAD_RIGHT) {
                if (e.getAction() == android.view.KeyEvent.ACTION_DOWN) {
                    if (k == android.view.KeyEvent.KEYCODE_DPAD_UP && updater.bannerVisible()) {
                        updater.focusBanner();
                    } else if (!offline.retryHasFocus()) offline.focusRetry();
                }
                return true;
            }
        }
        if (isTv && !remote.inVideo() && !locked && nav.mode() == NavMode.Mode.HIGHLIGHT
                && handleBannerKey(e)) return true;
        boolean pointerKeys = !isTv || (!remote.inVideo() && nav.mode() == NavMode.Mode.POINTER);
        if (pointerKeys && !locked && !isInPictureInPictureMode() && tvCursor != null && tvCursor.onKey(e)) return true;
        return super.dispatchKeyEvent(e);
    }

    // ---- Voice search (Speech Recognition & Synthesis from Google preferred) -------------------

    private android.content.Intent voiceBaseIntent() {
        return new android.content.Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "Search IntoMovies")
                .putExtra(android.speech.RecognizerIntent.EXTRA_MAX_RESULTS, VoiceBridge.MAX_RESULTS);
    }

    private android.content.Intent voiceIntent() {
        android.content.Intent i = voiceBaseIntent();
        java.util.List<android.content.pm.ResolveInfo> handlers =
                getPackageManager().queryIntentActivities(i, 0);
        java.util.List<String> pkgs = new java.util.ArrayList<>(handlers.size());
        for (android.content.pm.ResolveInfo ri : handlers) {
            if (ri.activityInfo != null && ri.activityInfo.packageName != null) {
                pkgs.add(ri.activityInfo.packageName);
            }
        }
        String preferred = VoiceBridge.preferredRecognizerPackage(pkgs);
        if (preferred != null) i.setPackage(preferred);
        return i;
    }

    @SuppressWarnings("deprecation")
    private void startVoiceSearch() {
        pendingVoice = null;
        ui.removeCallbacks(retryVoice);
        try {
            startActivityForResult(voiceIntent(), REQ_VOICE);
        } catch (android.content.ActivityNotFoundException | SecurityException primaryFail) {
            try {
                startActivityForResult(voiceBaseIntent(), REQ_VOICE);
            } catch (android.content.ActivityNotFoundException | SecurityException fallbackFail) {
                toastMode("Voice search isn't available on this device.");
            }
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    protected void onActivityResult(int req, int res, android.content.Intent data) {
        super.onActivityResult(req, res, data);
        if (req != REQ_VOICE || res != RESULT_OK || data == null || web == null) return;
        java.util.ArrayList<String> results = data.getStringArrayListExtra(
                android.speech.RecognizerIntent.EXTRA_RESULTS);
        String script = VoiceBridge.applyQueryScript(results);
        if (script == null) {
            toastMode("I didn't catch that. Try saying the title again.");
        } else {
            // The recognizer may have outlived the activity and its WebView.
            pendingVoice = VoiceBridge.whenReady(script);
            voiceDeadline = android.os.SystemClock.elapsedRealtime() + 30_000;
            deliverVoice();
        }
    }

    private void deliverVoice() {
        ui.removeCallbacks(retryVoice);
        if (pendingVoice == null || voiceInFlight || webPaused || isFinishing() || isDestroyed()) return;
        if (android.os.SystemClock.elapsedRealtime() >= voiceDeadline || fullscreenView != null) {
            pendingVoice = null;
            toastMode("Search isn't ready. Try saying the title again.");
            return;
        }
        String url = web.getUrl();
        if (url == null || !isAllowedTop(Uri.parse(url)) || loadFailed) {
            ui.postDelayed(retryVoice, 250);
            return;
        }
        String request = pendingVoice;
        voiceInFlight = true;
        web.evaluateJavascript(request, delivered -> {
            voiceInFlight = false;
            if (pendingVoice == request && "true".equals(delivered)) pendingVoice = null;
            if (pendingVoice != null && !webPaused && !isDestroyed()) ui.postDelayed(retryVoice, 250);
        });
    }

    // ---- TV modes: highlight or pointer ---------------------------------------------------------
    // The player gets its own mode. Leaving fullscreen restores the browsing mode.
    private static final long POLL_MS = 1500;
    private int okCode;

    private static boolean isOkKey(int k) {
        return MediaKeys.TV_OK.equals(MediaKeys.tvPlayerKeyFor(k));
    }

    private void updateTvRemote() {
        if (!isTv) return;
        ui.removeCallbacks(holdTick);
        remote.onViewChanged(fullscreenView != null, tvExpanded);
    }

    private final Runnable holdTick = () -> {
        NavMode mode = remote.current();
        if (!mode.tick(android.os.SystemClock.uptimeMillis())) return;
        boolean pointer = mode.mode() == NavMode.Mode.POINTER;
        if (fullscreenView == null) applyMode();
        else if (pointer) tvCursor.show();
        else tvCursor.hide();
        toastMode(pointer ? "Pointer on. Arrows move, OK taps. Hold OK to switch back."
                : !remote.inVideo() ? "Pointer off. Use arrows to select." : "Pointer off. OK shows controls.");
    };

    private boolean handleOkKey(android.view.KeyEvent e) {
        NavMode mode = remote.current();
        if (e.getAction() == android.view.KeyEvent.ACTION_DOWN) {
            if (e.getRepeatCount() == 0) {
                okCode = e.getKeyCode();
                mode.okDown(android.os.SystemClock.uptimeMillis(), getCurrentFocus());
                ui.removeCallbacks(holdTick);
                ui.postDelayed(holdTick, NavMode.HOLD_MS);
            }
            return true;
        }
        if (e.getAction() != android.view.KeyEvent.ACTION_UP) return false;
        ui.removeCallbacks(holdTick);
        if (e.isCanceled() || okCode != e.getKeyCode()) mode.cancelHold();
        if (mode.okUp(getCurrentFocus()) != NavMode.OkUp.TAP) return true;
        if (mode.mode() == NavMode.Mode.POINTER) {
            tvCursor.tap();
        } else if (fullscreenView != null) {
            web.evaluateJavascript(MediaKeys.tvPlayerKeyScript(MediaKeys.TV_OK), null);
        } else {
            // Android remotes report Center, A, Enter or Numpad Enter. The site's
            // keyboard handler expects Enter. Native banners and Retry keep their key.
            boolean page = web.hasFocus() || getCurrentFocus() == null;
            if (page && !web.hasFocus()) web.requestFocus();
            int code = page ? android.view.KeyEvent.KEYCODE_ENTER : okCode;
            long t = android.os.SystemClock.uptimeMillis();
            android.view.KeyEvent down = new android.view.KeyEvent(t, t, android.view.KeyEvent.ACTION_DOWN, code, 0);
            android.view.KeyEvent up = android.view.KeyEvent.changeAction(down, android.view.KeyEvent.ACTION_UP);
            if (page) {
                web.dispatchKeyEvent(down);
                web.dispatchKeyEvent(up);
            } else {
                super.dispatchKeyEvent(down);
                super.dispatchKeyEvent(up);
            }
        }
        return true;
    }

    /** Apply the current pointer choice when the WebView owns the visible surface. */
    private void applyMode() {
        if (!isTv || tvCursor == null || fullscreenView != null) return;
        if (remote.current().mode() == NavMode.Mode.POINTER) {
            tvCursor.show();
        } else {
            tvCursor.hide();
            if (offline != null && offline.isVisible()) offline.focusRetry();
            // Switching back from the pointer must leave a page dialog in control.
            // The banner remains reachable by pressing Up at the top of the page.
            else web.requestFocus();
        }
        pushNavActive(web);
    }

    private void pushNavActive(WebView v) {
        pushNavActive(v, remote.current().mode() == NavMode.Mode.HIGHLIGHT);
    }

    private void pushNavActive(WebView v, boolean active) {
        v.evaluateJavascript("window.__imNav&&window.__imNav.setActive(" + active + ");"
                + (active ? "window.__imRestoreFocus&&window.__imRestoreFocus()" : ""), null);
    }

    private void toastMode(String text) {
        android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_LONG).show();
    }

    /**
     * OK on the player box (tvnav.js) puts the player's frame fullscreen and records the request.
     * If it is fresh, tap the middle once to start the player, and a bit later
     * send Play (which does nothing if it already plays), since the tap may have paused one that
     * started by itself.
     */
    private void startPlayerIfAsked() {
        int request = fallbackAutoplay.begin();
        web.evaluateJavascript("(function(){var r=window.__imTvFs;window.__imTvFs=null;"
                + "if(!r||!r.frame||!(Date.now()-r.at<5000))return false;"
                + "r.frame.__imFallbackAutoplay={id:" + request + ",src:r.src};"
                + "return true})()", value -> {
            if (!"true".equals(value)) return;
            fallbackAutoplay.schedule(request,
                    () -> web.evaluateJavascript(fallbackPlayerScript(request, "return true"), samePlayer -> {
                        if (fallbackAutoplay.isCurrent(request) && "true".equals(samePlayer)) {
                            tvCursor.tapCenter();
                        }
                    }),
                    () -> web.evaluateJavascript(fallbackPlayerScript(request, MediaKeys.script(MediaKeys.PLAY)), null));
        });
    }

    /** Check the same frame in the page before each delayed action, including an in-place server change. */
    private static String fallbackPlayerScript(int request, String action) {
        return "(function(){var f=window.__imNav&&window.__imNav.fullscreenFrame();"
                + "var r=f&&f.__imFallbackAutoplay;"
                + "if(!r||r.id!==" + request + "||f.getAttribute('src')!==r.src)return false;"
                + action + "})()";
    }

    private void cancelFallbackAutoplay() {
        fallbackAutoplay.cancel();
        if (tvCursor != null) tvCursor.cancelTapCenter();
    }

    /**
     * The banner is native, so the page can't highlight it. While it has the highlight: Down goes
     * back to the page (the banner sits at the top on TV), Left/Right move between Update and x.
     * From the fallback highlight, Down at the very end of the page (tvnav.js stamps __imNavEdge)
     * also goes to the banner.
     */
    private boolean handleBannerKey(android.view.KeyEvent e) {
        if (!updater.bannerVisible()) return false;
        int k = e.getKeyCode();
        if (updater.bannerHasFocus()) {
            if (k == android.view.KeyEvent.KEYCODE_DPAD_UP || k == android.view.KeyEvent.KEYCODE_DPAD_DOWN) {
                if (e.getAction() == android.view.KeyEvent.ACTION_DOWN && k == android.view.KeyEvent.KEYCODE_DPAD_DOWN) {
                    if (offline != null && offline.isVisible()) offline.focusRetry();
                    else web.requestFocus();
                }
                return true;
            }
            return false;                                // Left/Right: Android moves between the buttons
        }
        if (e.getAction() == android.view.KeyEvent.ACTION_DOWN
                && (k == android.view.KeyEvent.KEYCODE_DPAD_UP || k == android.view.KeyEvent.KEYCODE_DPAD_DOWN)) {
            long request = nav.focusGeneration();
            String probe = k == android.view.KeyEvent.KEYCODE_DPAD_UP
                    ? "(Date.now()-(window.__imNavTop||0))<600"
                    : "(Date.now()-(window.__imNavEdge||0))<600";
            ui.postDelayed(() -> {
                if (!nav.canFocusBanner(request) || isFinishing() || isDestroyed()) return;
                web.evaluateJavascript(probe + "&&!" + PAGE_BUSY, v -> {
                    if ("true".equals(v) && nav.canFocusBanner(request) && !isFinishing() && !isDestroyed()
                            && fullscreenView == null && updater.bannerVisible()
                            && (offline == null || !offline.isVisible())) updater.focusBanner();
                });
            }, 150);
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
        if (web == null) return;
        ui.postDelayed(pollNav, nav.siteTv() ? 5000 : POLL_MS);
        boolean errorUp = offline != null && offline.isVisible();
        if (remote.inVideo() || errorUp || isInPictureInPictureMode() || !nav.wantsPolls()
                || web.getProgress() < 100) return;
        // -2: the site's TV mode is on (it drives the highlight); -1: no script; else item count.
        web.evaluateJavascript("(document.documentElement.classList.contains('tv-mode')?"
                + NavMode.SITE_TV + ":(window.__imNav?window.__imNav.count():-1))", v -> {
            if (remote.inVideo() || webPaused || isInPictureInPictureMode()
                    || (offline != null && offline.isVisible())) return;
            int count;
            try { count = Integer.parseInt(v.trim()); } catch (Exception ex) { count = -1; }
            NavMode.Poll r = nav.onPoll(count);
            if (r == NavMode.Poll.NONE) return;
            applyMode();
            toastMode(r == NavMode.Poll.TO_POINTER
                    ? "Nothing to highlight here, so the pointer is on. Hold OK for 1 second to switch."
                    : "Highlight is back.");
        });
    }

    // ---- Picture-in-picture -------------------------------------------------------------------
    // Only the main watch page can opt in. Embedded players report to their parent in player.js.
    private void installInlinePip(Set<String> siteOrigins) {
        if (!hasPip() || !androidx.webkit.WebViewFeature.isFeatureSupported(
                androidx.webkit.WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        androidx.webkit.WebViewCompat.addWebMessageListener(web, "imInlinePip", siteOrigins,
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                    if (view != web || !isMainFrame || !isAllowedTop(sourceOrigin)
                            || isInPictureInPictureMode() || loadFailed) return;
                    setInlinePipReady("playing".equals(message.getData()));
                });
    }

    private void setInlinePipReady(boolean ready) {
        if (inlinePipReady == ready) return;
        inlinePipReady = ready;
        updatePipParams();
    }

    private boolean canEnterPip() {
        return pipEligible(fullscreenView != null, episodeFullscreen, inlinePipReady, loadFailed);
    }

    static boolean pipEligible(boolean customView, boolean episode, boolean pagePlaying, boolean failed) {
        // Landscape can be held while the next season loads with no video on screen.
        return !failed && ((customView && !episode) || pagePlaying);
    }

    private boolean hasPip() {
        return !isTv && getPackageManager().hasSystemFeature(
                android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private final View.OnLayoutChangeListener pipLayoutListener = (view, l, t, r, b, oldL, oldT, oldR, oldB) -> {
        if (view == fullscreenView && !isInPictureInPictureMode()) updatePipParams();
    };

    private android.app.PictureInPictureParams pipParams() {
        android.app.PictureInPictureParams.Builder b = new android.app.PictureInPictureParams.Builder()
                .setAspectRatio(new android.util.Rational(16, 9));
        if (isPlayerFullscreen()) {
            Rect source = new Rect();
            View video = fullscreenView != null ? fullscreenView : web;
            if (video.getGlobalVisibleRect(source) && !source.isEmpty()) b.setSourceRectHint(source);
        }
        if (android.os.Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(canEnterPip());
        return b.build();
    }

    private void updatePipParams() {
        if (!hasPip()) return;
        try { setPictureInPictureParams(pipParams()); } catch (Exception ignored) { }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (android.os.Build.VERSION.SDK_INT < 31 && canEnterPip() && hasPip()) {
            try { enterPictureInPictureMode(pipParams()); } catch (Exception ignored) { }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, android.content.res.Configuration cfg) {
        super.onPictureInPictureModeChanged(inPip, cfg);
        if (isTv || web == null) return;
        String mode = !inPip ? "off" : isPlayerFullscreen() ? "fullscreen" : "inline";
        web.evaluateJavascript("window.__imPip&&window.__imPip('" + mode + "')", null);
        if (updater != null) updater.setVideoMode(inPip || isPlayerFullscreen());
        if (!inPip) setInlinePipReady(false);
        if (inPip) {
            // Nothing but the video in the small window.
            if (touchUi != null) touchUi.onEnterPip();
            if (tvCursor != null) tvCursor.hide();
        } else if (touchUi != null) {
            touchUi.onExitPip();
        }
    }

    // ---- Lifecycle ------------------------------------------------------------------------------


    /** In picture-in-picture the activity is paused but must keep playing. */
    @Override
    protected void onPause() {
        playerBackRequest++;
        cancelFallbackAutoplay();
        super.onPause();
        if (updater != null) updater.onPause();
        ui.removeCallbacks(holdTick);
        ui.removeCallbacks(pollNav);
        ui.removeCallbacks(retryVoice);
        remote.current().cancelHold();
        if (tvCursor != null) tvCursor.cancelActive();
        if (touchUi != null) touchUi.onPause();
        if (!isInPictureInPictureMode() && web != null && !webPaused) {
            web.evaluateJavascript(MediaKeys.script(MediaKeys.PAUSE_ALL), null);
            web.onPause();
            webPaused = true;
        }
    }

    /** Fully hidden (including the small window being closed): stop playback. */
    @Override
    protected void onStop() {
        cancelFallbackAutoplay();
        super.onStop();
        if (web != null && !webPaused) {
            web.evaluateJavascript(MediaKeys.script(MediaKeys.PAUSE_ALL), null);
            web.onPause();
            webPaused = true;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web == null) return;
        backPending = false;
        boolean wasPaused = webPaused;
        webPaused = false;
        web.onResume();
        if (wasPaused && docStartScripts) {
            web.evaluateJavascript("window.__imStartup?.setPaused(false)", null);
        }
        deliverVoice();
        if (isTv) { ui.removeCallbacks(pollNav); ui.postDelayed(pollNav, POLL_MS); }
        if (updater != null) updater.onResume();
    }

    @Override
    protected void onDestroy() {
        cancelFallbackAutoplay();
        BlockSwClient c = swClient;
        if (c != null) c.clearIf(this);
        if (updater != null) updater.onDestroy();
        if (offline != null) offline.onDestroy();
        if (tvCursor != null) tvCursor.hide();
        bg.shutdownNow();
        ui.removeCallbacksAndMessages(null);
        if (refresh != null && web != null) refresh.removeView(web);
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
