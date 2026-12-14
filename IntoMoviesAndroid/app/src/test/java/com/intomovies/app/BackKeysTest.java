package com.intomovies.app;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class BackKeysTest {
    @Test public void lockedScreenSwallowsBack() {
        assertEquals(BackKeys.Action.LOCKED, BackKeys.decide(true, true, true, true));
    }

    @Test public void fullscreenVideoIsLeftFirst() {
        assertEquals(BackKeys.Action.LEAVE_FULLSCREEN, BackKeys.decide(false, true, true, true));
    }

    @Test public void siteDialogClosesBeforeTheAppGoesBack() {
        assertEquals(BackKeys.Action.CLOSE_SITE_OVERLAY, BackKeys.decide(false, false, true, true));
        assertEquals(BackKeys.Action.CLOSE_SITE_OVERLAY, BackKeys.decide(false, false, true, false));
    }

    @Test public void otherwiseGoBackAPageOrLeaveTheApp() {
        assertEquals(BackKeys.Action.PAGE_BACK, BackKeys.decide(false, false, false, true));
        assertEquals(BackKeys.Action.MOVE_TO_BACK, BackKeys.decide(false, false, false, false));
    }

    @Test public void exitRequiresTwoBackPressesWithinWindow() {
        assertEquals(false, BackKeys.shouldExit(1000L, 0L));
        assertEquals(true, BackKeys.shouldExit(2500L, 1000L));
        assertEquals(true, BackKeys.shouldExit(1000L + BackKeys.EXIT_CONFIRM_MS, 1000L));
        assertEquals(false, BackKeys.shouldExit(1001L + BackKeys.EXIT_CONFIRM_MS, 1000L));
        assertEquals(false, BackKeys.shouldExit(900L, 1000L));
    }
}
