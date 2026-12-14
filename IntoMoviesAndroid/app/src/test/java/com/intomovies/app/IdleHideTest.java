package com.intomovies.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class IdleHideTest {
    @Test public void countsDownFromStart() {
        IdleHide h = new IdleHide(4000, 1000);
        assertEquals(4000, h.remaining(1000));
        assertEquals(1000, h.remaining(4000));
    }

    @Test public void dueAtTimeout() {
        IdleHide h = new IdleHide(4000, 0);
        assertTrue(h.remaining(4000) <= 0);
        assertTrue(h.remaining(9000) < 0);
    }

    @Test public void activityRestartsTheClock() {
        IdleHide h = new IdleHide(4000, 0);
        h.activity(3500);
        assertEquals(3500, h.remaining(4000));
        assertTrue(h.remaining(7500) <= 0);
    }
}
