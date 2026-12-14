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

    @Test public void scriptCallsTheBridgeSafely() {
        assertEquals("window.__imMedia&&window.__imMedia('toggle')", MediaKeys.script("toggle"));
    }
}
