package com.intomovies.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.view.MotionEvent;
import org.junit.Test;

public class LockPressTest {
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
}
