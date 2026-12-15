package com.intomovies.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import org.junit.Test;

public class FallbackAutoplayTest {
    private final Map<Long, Runnable> pending = new TreeMap<>();
    private final List<String> actions = new ArrayList<>();
    private final FallbackAutoplay autoplay = new FallbackAutoplay((task, delay) -> pending.put(delay, task));

    private void schedule(int request) {
        autoplay.schedule(request, () -> actions.add("tap"), () -> actions.add("play"));
    }

    @Test public void startsUntouchedFullscreenPlayer() {
        schedule(autoplay.begin());
        pending.get(800L).run();
        pending.get(2200L).run();
        assertEquals(List.of("tap", "play"), actions);
    }

    @Test public void ignoresProbeResultAfterInputCancelsRequest() {
        int request = autoplay.begin();
        autoplay.cancel();
        schedule(request);
        assertTrue(pending.isEmpty());
        assertFalse(autoplay.isCurrent(request));
    }

    @Test public void cancelsRemainingPlayAfterTapAndManualPause() {
        schedule(autoplay.begin());
        pending.get(800L).run();
        autoplay.cancel();
        pending.get(2200L).run();
        assertEquals(List.of("tap"), actions);
    }

    @Test public void ignoresOldActionsAfterExitingAndReenteringFullscreen() {
        int oldRequest = autoplay.begin();
        schedule(oldRequest);
        List<Runnable> oldActions = new ArrayList<>(pending.values());
        autoplay.cancel();
        int newRequest = autoplay.begin();
        schedule(newRequest);
        oldActions.forEach(Runnable::run);
        assertTrue(actions.isEmpty());
        assertFalse(autoplay.isCurrent(oldRequest));
        assertTrue(autoplay.isCurrent(newRequest));
        pending.values().forEach(Runnable::run);
        assertEquals(List.of("tap", "play"), actions);
    }
}
