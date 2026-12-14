package com.intomovies.app;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class BrightnessTest {
    @Test public void normalizesStandard255Scale() {
        assertEquals(0.5f, FullscreenTouchUi.normalizeBrightness(128, 255, false), 0.01f);
        assertEquals(1.0f, FullscreenTouchUi.normalizeBrightness(255, 255, false), 0.001f);
        assertEquals(0.01f, FullscreenTouchUi.normalizeBrightness(1, 255, false), 0.001f);
    }

    @Test public void normalizesHighBitDepthScales() {
        assertEquals(0.5f, FullscreenTouchUi.normalizeBrightness(512, 1023, false), 0.01f);
        assertEquals(0.5f, FullscreenTouchUi.normalizeBrightness(2048, 4095, false), 0.01f);
        // Inferred scale when maxSetting is unavailable (0)
        assertEquals(0.5f, FullscreenTouchUi.normalizeBrightness(512, 0, false), 0.01f);
        assertEquals(0.5f, FullscreenTouchUi.normalizeBrightness(2048, 0, false), 0.01f);
    }

    @Test public void handlesAutoBrightnessOverflowAndZero() {
        assertEquals(0.5f, FullscreenTouchUi.normalizeBrightness(0, 255, false), 0.001f);
        assertEquals(0.5f, FullscreenTouchUi.normalizeBrightness(600, 255, true), 0.001f);
    }
}
