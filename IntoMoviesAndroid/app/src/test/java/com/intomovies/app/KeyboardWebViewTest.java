package com.intomovies.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.view.inputmethod.EditorInfo;

import org.junit.Test;

public class KeyboardWebViewTest {
    @Test
    public void addsBothFlagsAndKeepsTheOthers() {
        int out = KeyboardWebView.withNoFullscreen(EditorInfo.IME_ACTION_SEARCH);
        assertTrue((out & EditorInfo.IME_FLAG_NO_FULLSCREEN) != 0);
        assertTrue((out & EditorInfo.IME_FLAG_NO_EXTRACT_UI) != 0);
        assertEquals(EditorInfo.IME_ACTION_SEARCH, out & EditorInfo.IME_MASK_ACTION);
    }
}
