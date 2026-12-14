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
    private boolean fired;
    private int empty;
    private boolean siteTv;

    /** Start out believing the site is in TV mode (the app turns it on itself); polls correct it. */
    void assumeSiteTv(boolean on) { siteTv = on; }

    boolean siteTv() { return siteTv; }

    /** The app holds back and replays OK only when it, not the site, drives the highlight. */
    boolean appDrivesHighlight() { return mode == Mode.HIGHLIGHT && !siteTv; }

    Mode mode() { return mode; }

    void okDown(long now) {
        if (downAt < 0) { downAt = now; fired = false; }   // a key repeat keeps the first time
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

    OkUp okUp() {
        OkUp r = downAt < 0 ? OkUp.NONE : fired ? OkUp.HOLD_END : OkUp.TAP;
        downAt = -1;
        fired = false;
        return r;
    }

    /** Forget a press in progress (a video went fullscreen, the app paused). */
    void cancelHold() { downAt = -1; fired = false; }

    /** Should the page be checked for items now? */
    boolean wantsPolls() { return mode == Mode.HIGHLIGHT || auto; }

    void pageStarted() { empty = 0; }

    /** count: items the page can highlight; 0 for none, -1 when the script isn't there. */
    Poll onPoll(int count) {
        siteTv = count == SITE_TV;
        if (siteTv) {
            empty = 0;
            if (mode == Mode.POINTER && auto) { mode = Mode.HIGHLIGHT; auto = false; return Poll.TO_HIGHLIGHT; }
            return Poll.NONE;
        }
        if (count > 0) {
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
