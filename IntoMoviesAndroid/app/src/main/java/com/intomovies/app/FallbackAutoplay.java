package com.intomovies.app;

/** Keeps the delayed start tied to the fallback fullscreen request that scheduled it. */
final class FallbackAutoplay {
    interface Scheduler { void postDelayed(Runnable action, long delayMs); }

    private final Scheduler scheduler;
    private int generation;

    FallbackAutoplay(Scheduler scheduler) {
        this.scheduler = scheduler;
    }

    int begin() { return ++generation; }

    void cancel() { generation++; }

    boolean isCurrent(int request) { return request == generation; }

    void schedule(int request, Runnable tap, Runnable play) {
        if (!isCurrent(request)) return;
        scheduler.postDelayed(() -> { if (isCurrent(request)) tap.run(); }, 800);
        scheduler.postDelayed(() -> { if (isCurrent(request)) play.run(); }, 2200);
    }
}
