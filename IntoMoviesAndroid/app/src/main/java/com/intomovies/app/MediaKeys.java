package com.intomovies.app;

import android.view.KeyEvent;

/** Maps remote-control media keys to the command words player.js understands. */
final class MediaKeys {
    static final String TOGGLE = "toggle", PLAY = "play", PAUSE_ACTIVE = "pauseActive", FORWARD = "fwd", BACK = "back";
    static final String PAUSE_ALL = "pause"; // Lifecycle only, including inactive frames.
    static final String TV_OK = "ok", TV_LEFT = "left", TV_RIGHT = "right", TV_UP = "up", TV_DOWN = "down",
            TV_WAKE = "wake";
    static final String TV_MEDIA_TOGGLE = "media_toggle", TV_MEDIA_PLAY = "media_play",
            TV_MEDIA_PAUSE = "media_pause", TV_MEDIA_FWD = "media_fwd", TV_MEDIA_BACK = "media_back";

    private MediaKeys() {}

    /** The player command for a key code, or null if it isn't a media key we handle. */
    static String commandFor(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return TOGGLE;
            case KeyEvent.KEYCODE_MEDIA_PLAY: return PLAY;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return PAUSE_ACTIVE;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return FORWARD;
            case KeyEvent.KEYCODE_MEDIA_REWIND: return BACK;
            default: return null;
        }
    }

    static final String TV_POINTER = "pointer";

    /** The expanded catalogue still owns arrows, OK and Back after autoplay. */
    static String expandedPlayerKey(int keyCode) {
        String key = tvPlayerKeyFor(keyCode);
        return commandFor(keyCode) != null || TV_WAKE.equals(key) ? key : null;
    }

    /** Without scripts inside the iframe, use the pointer and leave media keys to Android. */
    static String tvPlayerKeyFor(int keyCode, boolean docStartScripts) {
        String key = tvPlayerKeyFor(keyCode);
        if (docStartScripts) return key;
        return TV_OK.equals(key) || TV_LEFT.equals(key) || TV_RIGHT.equals(key)
                || TV_UP.equals(key) || TV_DOWN.equals(key) ? TV_POINTER : null;
    }

    /** Key names routed to player.js's TV fullscreen controls. */
    static String tvPlayerKeyFor(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
            case KeyEvent.KEYCODE_BUTTON_A:
                return TV_OK;
            case KeyEvent.KEYCODE_DPAD_LEFT: return TV_LEFT;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return TV_RIGHT;
            case KeyEvent.KEYCODE_DPAD_UP: return TV_UP;
            case KeyEvent.KEYCODE_DPAD_DOWN: return TV_DOWN;
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: return TV_MEDIA_TOGGLE;
            case KeyEvent.KEYCODE_MEDIA_PLAY: return TV_MEDIA_PLAY;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return TV_MEDIA_PAUSE;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return TV_MEDIA_FWD;
            case KeyEvent.KEYCODE_MEDIA_REWIND: return TV_MEDIA_BACK;
            case KeyEvent.KEYCODE_MENU:
            case KeyEvent.KEYCODE_INFO:
            case KeyEvent.KEYCODE_CAPTIONS:
                return TV_WAKE;
            default: return null;
        }
    }

    /** player.js routes keys to the active player and background pause to every frame. */
    static String script(String command) {
        return "window.__imMedia&&window.__imMedia('" + command + "')";
    }

    /** The JavaScript to route a TV fullscreen OSD key down to the active player frame. */
    static String tvPlayerKeyScript(String key) {
        return "window.__imTvKey&&window.__imTvKey('" + key + "')";
    }
}
