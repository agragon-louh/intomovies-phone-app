package com.intomovies.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class FullscreenSwipeTargetTest {
    private static final long DOWN = 1_800_000_000_000L;
    private final FullscreenSwipeTarget target = new FullscreenSwipeTarget();

    @Test public void waitsForTheWebViewBeforeClaimingAFastDrag() {
        target.start(DOWN);
        assertFalse(target.isContent());
        target.report("m" + (DOWN + 2));
        assertTrue(target.isMenu());
        target.report("c" + DOWN);
        assertFalse(target.isContent());
    }

    @Test public void bareVideoCanBeClaimedAndTheNextGestureStartsUnclassified() {
        target.start(DOWN);
        target.report("c" + (DOWN - 3));
        assertTrue(target.isContent());
        target.clear();
        assertFalse(target.isContent());
        target.report("c" + DOWN);
        assertFalse(target.isContent());
        target.start(DOWN + 180);
        assertFalse(target.isContent());
        assertFalse(target.isMenu());
    }

    @Test public void rejectsMalformedAndLateReportsFromOtherGestures() {
        target.start(DOWN);
        target.clear();
        target.start(DOWN + 15);
        target.report("c" + (DOWN + 1));
        target.report("c" + (DOWN + 100));
        target.report("c+800000000015");
        target.report("v" + (DOWN + 15));
        assertFalse(target.isContent());
        target.report("c" + (DOWN + 15));
        assertTrue(target.isContent());
    }
}
