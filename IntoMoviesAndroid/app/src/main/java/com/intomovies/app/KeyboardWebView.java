package com.intomovies.app;

import android.content.Context;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.webkit.WebView;

/**
 * A WebView whose on-screen keyboard never goes fullscreen. Android TV's keyboard otherwise takes
 * the whole screen and hides the search results; with these flags it sits at the bottom.
 */
public class KeyboardWebView extends WebView {

    public KeyboardWebView(Context context) { super(context); }

    /** The flags the keyboard is asked for: no fullscreen mode, no separate text box. */
    static int withNoFullscreen(int imeOptions) {
        return imeOptions | EditorInfo.IME_FLAG_NO_FULLSCREEN | EditorInfo.IME_FLAG_NO_EXTRACT_UI;
    }

    @Override
    public InputConnection onCreateInputConnection(EditorInfo outAttrs) {
        InputConnection ic = super.onCreateInputConnection(outAttrs);
        if (outAttrs != null) outAttrs.imeOptions = withNoFullscreen(outAttrs.imeOptions);
        return ic;
    }
}
