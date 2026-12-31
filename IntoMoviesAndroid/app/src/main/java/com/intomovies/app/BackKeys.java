package com.intomovies.app;

/**
 * What the Back key does. Pure logic with no Android classes, so it can be unit tested.
 * Order: a locked screen swallows it; a fullscreen video is left; the site's own TV dialog
 * (the letter-grid search, a picker) or its in-page fullscreen is closed by sending the site an
 * Escape key, which it already listens for; only then does the app go back a page, and with no
 * page to go back to it moves to the background.
 */
final class BackKeys {
    enum Action { LOCKED, LEAVE_FULLSCREEN, CLOSE_SITE_OVERLAY, PAGE_BACK, MOVE_TO_BACK }

    private BackKeys() { }

    /**
     * @param siteOverlayOpen the site's TV mode is on and it has a dialog or fullscreen open
     *                        (an element with data-tv-dialog or data-tv-fullscreen)
     */
    static Action decide(boolean locked, boolean nativeFullscreen, boolean siteOverlayOpen,
                         boolean canGoBack) {
        if (locked) return Action.LOCKED;
        if (nativeFullscreen) return Action.LEAVE_FULLSCREEN;
        if (siteOverlayOpen) return Action.CLOSE_SITE_OVERLAY;
        return canGoBack ? Action.PAGE_BACK : Action.MOVE_TO_BACK;
    }

    static final long EXIT_CONFIRM_MS = 2000L;

    static boolean shouldExit(long nowMs, long lastBackMs) {
        return lastBackMs > 0 && nowMs >= lastBackMs && (nowMs - lastBackMs) <= EXIT_CONFIRM_MS;
    }

    /** App prompts consume Back directly. Only the site's own TV overlays need Escape. */
    static final String SITE_OVERLAY_PROBE =
            "(function(){if(window.__imCancelPhoneSearch&&window.__imCancelPhoneSearch())return 'handled';"
            + "if(window.__imCancelClear&&window.__imCancelClear())return 'handled';"
            + "if(window.__imExpandedBack&&window.__imExpandedBack())return 'handled';"
            + "if(window.__imStartup&&window.__imStartup.key('back'))return 'handled';"
            + "if(window.__imBackToTabs&&window.__imBackToTabs())return 'handled';"
            + "return document.documentElement.classList.contains('tv-mode')"
            + "&&!!document.querySelector('[data-tv-dialog],[data-tv-fullscreen]')})()";
}
