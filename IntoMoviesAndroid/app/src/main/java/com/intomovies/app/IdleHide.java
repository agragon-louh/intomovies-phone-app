package com.intomovies.app;

/** Idle clock for hiding the pointer during a video. Plain Java so it can be unit tested. */
final class IdleHide {
    static final long TIMEOUT_MS = 4000;

    private final long timeoutMs;
    private long lastActivity;

    IdleHide(long timeoutMs, long now) {
        this.timeoutMs = timeoutMs;
        this.lastActivity = now;
    }

    /** A key was pressed (or the pointer was just shown). */
    void activity(long now) { lastActivity = now; }

    /** Milliseconds until the pointer should hide; 0 or less means hide now. */
    long remaining(long now) { return lastActivity + timeoutMs - now; }
}
