package com.intomovies.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import android.view.KeyEvent;
import org.junit.Test;

public class MediaKeysTest {
    @Test public void mapsMediaKeys() {
        assertEquals("toggle", MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE));
        assertEquals("play", MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_PLAY));
        assertEquals("pause", MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_PAUSE));
        assertEquals("fwd", MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD));
        assertEquals("back", MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_REWIND));
    }

    @Test public void ignoresOtherKeys() {
        assertNull(MediaKeys.commandFor(KeyEvent.KEYCODE_DPAD_CENTER));
        assertNull(MediaKeys.commandFor(KeyEvent.KEYCODE_VOLUME_UP));
        assertNull(MediaKeys.commandFor(KeyEvent.KEYCODE_MEDIA_NEXT));
    }

    @Test public void mapsHiddenPointerKeys() {
        assertEquals("toggle", MediaKeys.hiddenPointerCommandFor(KeyEvent.KEYCODE_DPAD_CENTER));
        assertEquals("toggle", MediaKeys.hiddenPointerCommandFor(KeyEvent.KEYCODE_ENTER));
        assertEquals("toggle", MediaKeys.hiddenPointerCommandFor(KeyEvent.KEYCODE_NUMPAD_ENTER));
        assertEquals("toggle", MediaKeys.hiddenPointerCommandFor(KeyEvent.KEYCODE_BUTTON_A));
        assertEquals("back", MediaKeys.hiddenPointerCommandFor(KeyEvent.KEYCODE_DPAD_LEFT));
        assertEquals("fwd", MediaKeys.hiddenPointerCommandFor(KeyEvent.KEYCODE_DPAD_RIGHT));
        assertNull(MediaKeys.hiddenPointerCommandFor(KeyEvent.KEYCODE_DPAD_UP));
        assertNull(MediaKeys.hiddenPointerCommandFor(KeyEvent.KEYCODE_DPAD_DOWN));
    }

    @Test public void mapsTvFullscreenOsdKeys() {
        assertEquals("ok", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_CENTER));
        assertEquals("ok", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_ENTER));
        assertEquals("left", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_LEFT));
        assertEquals("right", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_RIGHT));
        assertEquals("up", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_UP));
        assertEquals("down", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_DPAD_DOWN));
        assertEquals("media_toggle", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE));
        assertEquals("media_fwd", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD));
        assertEquals("media_back", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MEDIA_REWIND));
        assertEquals("wake", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_MENU));
        assertEquals("wake", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_INFO));
        assertEquals("wake", MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_CAPTIONS));
        assertNull(MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_VOLUME_UP));
        assertNull(MediaKeys.tvPlayerKeyFor(KeyEvent.KEYCODE_BACK));
        assertEquals("window.__imTvKey&&window.__imTvKey('ok')", MediaKeys.tvPlayerKeyScript("ok"));
    }

    @Test public void scriptCallsTheBridgeSafely() {
        assertEquals("window.__imMedia&&window.__imMedia('toggle')", MediaKeys.script("toggle"));
    }
}
