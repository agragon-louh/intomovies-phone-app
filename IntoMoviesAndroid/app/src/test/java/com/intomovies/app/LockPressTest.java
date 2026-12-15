package com.intomovies.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.view.MotionEvent;
import org.junit.Test;

public class LockPressTest {
    @Test public void playerVisibilityOnlyControlsTheUnlockedIcon() {
        for (FullscreenTouchUi.LockMode mode : FullscreenTouchUi.LockMode.values()) {
            assertEquals(mode, mode.effective(false));
            assertEquals(FullscreenTouchUi.LockMode.FALLBACK, mode.effective(true));
        }
    }

    @Test public void videoTapHidesVisibleLockImmediatelyAndASeekDoesNotBringItBack() {
        assertEquals(FullscreenTouchUi.LockTap.SHOW_AFTER_DELAY, FullscreenTouchUi.lockTap(false, false, 900));
        assertEquals(FullscreenTouchUi.LockTap.HIDE, FullscreenTouchUi.lockTap(false, true, 650));
        assertEquals(FullscreenTouchUi.LockTap.IGNORE, FullscreenTouchUi.lockTap(false, false, 220));
        assertEquals(FullscreenTouchUi.LockTap.SHOW_AFTER_DELAY, FullscreenTouchUi.lockTap(false, false, 800));
    }

    @Test public void tappingTheLockItselfStillReachesTheButton() {
        assertEquals(FullscreenTouchUi.LockTap.IGNORE, FullscreenTouchUi.lockTap(true, true, 900));
    }

    private boolean active(boolean started, int action, float x, float y) {
        return FullscreenTouchUi.continuesLockPress(started, action, x, y, 52, 52, 8);
    }

    @Test public void draggingAwayCancelsEvenIfTheFingerReturns() {
        assertTrue(active(true, MotionEvent.ACTION_MOVE, -4, 54));
        boolean held = active(true, MotionEvent.ACTION_MOVE, 84, 20);
        assertFalse(held);
        assertFalse(active(held, MotionEvent.ACTION_UP, 23, 30));
        assertFalse(active(true, MotionEvent.ACTION_UP, 10, -15));
    }

    @Test public void onlyAnUninterruptedPressCanFinish() {
        assertTrue(active(true, MotionEvent.ACTION_UP, 20, 20));
        assertFalse(active(true, MotionEvent.ACTION_CANCEL, 20, 20));
        assertFalse(active(true, MotionEvent.ACTION_POINTER_DOWN, 20, 20));
        assertFalse(active(false, MotionEvent.ACTION_UP, 20, 20));
    }

    @Test public void controllerUnlockNeedsOneFullSecondAndAMatchingRelease() {
        FullscreenTouchUi.UnlockHold hold = new FullscreenTouchUi.UnlockHold();
        hold.down(23, 50);
        assertFalse(hold.up(23, 1049, false));
        assertFalse(hold.up(23, 1050, false));
        hold.down(23, 2000);
        assertTrue(hold.up(23, 3000, false));
        hold.down(23, 4000);
        assertFalse(hold.up(66, 5200, false));
        hold.down(23, 6000);
        assertFalse(hold.up(23, 7500, true));
        hold.down(23, 8000);
        hold.cancel();
        assertFalse(hold.up(23, 9500, false));
    }
}
