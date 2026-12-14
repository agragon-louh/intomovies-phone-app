package com.intomovies.app;

import android.view.KeyEvent;

/** Maps remote-control media keys to the command words player.js understands. */
final class MediaKeys {
    static final String TOGGLE = "toggle", PLAY = "play", PAUSE = "pause", FORWARD = "fwd", BACK = "back";

    private MediaKeys() {}

    /** The player command for a key code, or null if it isn't a media key we handle. */
    static String commandFor(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return TOGGLE;
            case KeyEvent.KEYCODE_MEDIA_PLAY: return PLAY;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return PAUSE;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return FORWARD;
            case KeyEvent.KEYCODE_MEDIA_REWIND: return BACK;
            default: return null;
        }
    }

    /** The JavaScript to run in the main frame; player.js relays it down to every frame. */
    static String script(String command) {
        return "window.__imMedia&&window.__imMedia('" + command + "')";
    }
}
