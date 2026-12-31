package com.intomovies.app;

/**
 * Which way the remote drives the page on a TV: a highlight that jumps between items, or the
 * pointer. Pure logic with no Android classes, so it can be unit tested.
 *   - Holding OK for HOLD_MS switches between the two (a shorter press is a normal tap).
 *   - If the page has nothing to highlight for EMPTY_POLLS checks in a row, it falls back to the
 *     pointer by itself, and comes back to the highlight once the page has items again. A mode
 *     the viewer picked by hand is never changed by those checks.
 *   - While the site's own TV mode is on (siteTv), the site moves the highlight, not the app: the
 *     "highlight" mode then means only "the pointer is off", and the page is never judged empty.
 */
final class NavMode {
    // TV autoplay can switch between an Android custom view and a player
    // expanded by the page. Both presentations share one playback pointer.
    static final class Remote {
        final NavMode page = new NavMode();
        private final NavMode video = new NavMode();
        private NavMode current = page;

        NavMode current() { return current; }
        boolean inVideo() { return current == video; }

        void onViewChanged(boolean customView, boolean expanded) {
            NavMode next = customView || expanded ? video : page;
            current.cancelHold();
            if (current != next) video.reset();
            current = next;
        }
    }

    enum Mode { HIGHLIGHT, POINTER }
    /** What a released OK key means: a tap, the end of a hold that already switched, or nothing. */
    enum OkUp { TAP, HOLD_END, NONE }
    enum Poll { NONE, TO_POINTER, TO_HIGHLIGHT }

    static final long HOLD_MS = 1000;
    static final int EMPTY_POLLS = 3;
    /** What the page reports instead of an item count when the site's TV mode is on. */
    static final int SITE_TV = -2;

    private Mode mode = Mode.HIGHLIGHT;
    private boolean auto;            // the pointer is on because the page had nothing to highlight
    private long downAt = -1;
    private Object okFocus;
    private long focusGeneration;
    private boolean fired;
    private int empty;
    private boolean siteTv;

    /** Start out believing the site is in TV mode (the app turns it on itself); polls correct it. */
    void assumeSiteTv(boolean on) { siteTv = on; }

    boolean siteTv() { return siteTv; }

    Mode mode() { return mode; }

    long focusGeneration() { return focusGeneration; }
    void invalidateFocus() { focusGeneration++; }
    boolean canFocusBanner(long request) {
        return request == focusGeneration && downAt < 0 && mode == Mode.HIGHLIGHT;
    }

    void okDown(long now, Object focus) {
        if (downAt >= 0) return;
        downAt = now;
        fired = false;
        okFocus = focus;
    }

    boolean holdDue(long now) { return downAt >= 0 && !fired && now - downAt >= HOLD_MS; }

    /** Call when the hold timer fires: switches the mode once per press. True if it switched. */
    boolean tick(long now) {
        if (!holdDue(now)) return false;
        fired = true;
        auto = false;
        mode = mode == Mode.HIGHLIGHT ? Mode.POINTER : Mode.HIGHLIGHT;
        empty = 0;
        return true;
    }

    OkUp okUp(Object focus) {
        // Replay only if the same native view still owns the press.
        OkUp r = fired ? OkUp.HOLD_END : downAt >= 0 && focus == okFocus ? OkUp.TAP : OkUp.NONE;
        cancelHold();
        return r;
    }

    /** Forget a press in progress (a video went fullscreen, the app paused). */
    void cancelHold() {
        downAt = -1;
        fired = false;
        okFocus = null;
        invalidateFocus();
    }

    void reset() {
        cancelHold();
        mode = Mode.HIGHLIGHT;
        auto = false;
        empty = 0;
    }

    /** Should the page be checked for items now? */
    boolean wantsPolls() { return mode == Mode.HIGHLIGHT || auto; }

    void pageStarted() { empty = 0; invalidateFocus(); }

    /** count: items the page can highlight; 0 for none, -1 when the script isn't there. */
    Poll onPoll(int count) {
        // Keep down and up in the same mode. Only an intentional hold can
        // switch modes mid-press, and its release is never replayed as a tap.
        if (downAt >= 0) return Poll.NONE;
        siteTv = count == SITE_TV;
        if (siteTv || count > 0) {
            empty = 0;
            if (mode == Mode.POINTER && auto) { mode = Mode.HIGHLIGHT; auto = false; return Poll.TO_HIGHLIGHT; }
            return Poll.NONE;
        }
        if (mode == Mode.HIGHLIGHT && ++empty >= EMPTY_POLLS) {
            mode = Mode.POINTER;
            auto = true;
            empty = 0;
            return Poll.TO_POINTER;
        }
        return Poll.NONE;
    }
}
