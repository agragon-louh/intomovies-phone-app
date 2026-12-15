package com.intomovies.app;

/** Associates a DOM touch target with the current native down event. */
final class FullscreenSwipeTarget {
    static final String JS_OBJECT = "imFullscreenSwipe";
    // Both events use Android's input timestamp. Allow for conversion to wall time and rounding.
    private static final long TIMESTAMP_TOLERANCE_MS = 24;

    private enum Target { UNKNOWN, CONTENT, MENU }

    private long downTime;
    private long lastDownTime;
    private long previousDownTime;
    private Target target = Target.UNKNOWN;

    void start(long time) {
        previousDownTime = lastDownTime;
        downTime = lastDownTime = time;
        target = Target.UNKNOWN;
    }

    void report(String data) {
        if (downTime == 0 || target == Target.MENU || data == null || data.length() != 14) return;
        char kind = data.charAt(0);
        if (kind != 'm' && kind != 'c') return;
        long time = 0;
        for (int i = 1; i < data.length(); i++) {
            int digit = data.charAt(i) - '0';
            if (digit < 0 || digit > 9) return;
            time = time * 10 + digit;
        }
        long delta = Math.abs(time - downTime);
        if (delta <= TIMESTAMP_TOLERANCE_MS && delta < Math.abs(time - previousDownTime)) {
            target = kind == 'm' ? Target.MENU : Target.CONTENT;
        }
    }

    boolean isContent() { return target == Target.CONTENT; }

    boolean isMenu() { return target == Target.MENU; }

    void clear() {
        downTime = 0;
        target = Target.UNKNOWN;
    }
}
