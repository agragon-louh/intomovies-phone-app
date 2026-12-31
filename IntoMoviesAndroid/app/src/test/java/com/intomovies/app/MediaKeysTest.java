package com.intomovies.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import android.view.KeyEvent;
import org.junit.Test;

public class MediaKeysTest {
    @Test public void mapsMediaKeys() {
        assertEquals("toggle", MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE));
        assertEquals("play", MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_PLAY));
        assertEquals("pauseActive", MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_PAUSE));
        assertEquals("pause", MediaKeys.PAUSE_ALL);
        assertEquals("fwd", MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD));
        assertEquals("back", MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_REWIND));
    }

    @Test public void ignoresOtherKeys() {
        assertNull(MediaKeys.commandFor(KeyEvent.KEYCODE_DPAD_CENTER));
        assertNull(MediaKeys.commandFor(KeyEvent.KEYCODE_VOLUME_UP));
        assertNull(MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_NEXT));
    }

    @Test public void mapsTvFullscreenOsdKeys() {
        assertEquals("ok", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_CENTER));
        assertEquals("ok", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_ENTER));
        assertEquals("ok", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_NUMPAD_ENTER));
        assertEquals("ok", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_BUTTON_A));
        assertEquals("left", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_LEFT));
        assertEquals("right", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_RIGHT));
        assertEquals("up", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_UP));
        assertEquals("down", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_DOWN));
        assertEquals("media_toggle", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE));
        assertEquals("media_play", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MEDIA_PLAY));
        assertEquals("media_pause", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MEDIA_PAUSE));
        assertEquals("media_fwd", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD));
        assertEquals("media_back", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MEDIA_REWIND));
        assertEquals("wake", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MENU));
        assertEquals("wake", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_INFO));
        assertEquals("wake", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_CAPTIONS));
        assertNull(MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_VOLUME_UP));
        assertNull(MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_BACK));
        assertEquals("window.__imTvKey&&window.__imTvKey('ok')", MediaKeys.tvPlayerKeyScript("ok"));
    }

    @Test public void expandedTvPlayerHandlesMediaAndWakeKeysWithoutTakingNavigation() {
        for (int key : new int[]{KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE,
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
                KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_INFO, KeyEvent.KEYCODE_CAPTIONS,
                KeyEvent.KEYCODE_MENU}) {
            assertEquals(MediaKeys.tvPlayerKeyFor(key), MediaKeys.expandedPlayerKey(key));
        }
        for (int key : new int[]{KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_DPAD_CENTER,
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_VOLUME_UP}) {
            assertNull(MediaKeys.expandedPlayerKey(key));
        }
    }

    @Test public void scriptCallsTheBridgeSafely() {
        assertEquals("window.__imMedia&&window.__imMedia('toggle')", MediaKeys.script("toggle"));
    }

    @Test public void olderTvWebViewsUsePointerAndLeaveOtherKeysToAndroid() {
        for (int code : new int[]{KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER,
                KeyEvent.KEYCODE_BUTTON_A, KeyEvent.KEYCODE_NUMPAD_ENTER, KeyEvent.KEYCODE_DPAD_LEFT,
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN}) {
            assertEquals(MediaKeys.TV_POINTER, MediaKeys.tvPlayerKeyFor(code, false));
        }
        for (int code : new int[]{KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PAUSE,
                KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
                KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_CAPTIONS}) {
            assertNull(MediaKeys.tvPlayerKeyFor(code, false));
        }
        assertEquals("media_pause", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MEDIA_PAUSE, true));
        assertEquals("ok", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_CENTER, true));
    }
}
