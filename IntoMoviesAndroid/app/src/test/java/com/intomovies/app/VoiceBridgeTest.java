package com.intomovies.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class VoiceBridgeTest {
    @Test public void waitForTheCorrectSearchUiBeforeDeliveringSpeech() {
        String script = VoiceBridge.applyQueryScript(java.util.Collections.singletonList("Matrix"));
        for (boolean tv : new boolean[]{true, false}) {
            String wrapped = VoiceBridge.whenReady(script, tv);
            assertTrue(wrapped.contains("location.origin!=='https://intomovies.vercel.app'"));
            assertTrue(wrapped.contains(tv ? ".im-search-input,.tv-search" : ".header-tools .search-box input"));
            assertTrue(wrapped.contains("return false;" + script + ";return true"));
        }
    }

    @Test public void allowsOnlyTopHttpsSiteWithMicCommand() {
        assertTrue(VoiceBridge.isAllowed("https", "intomovies.vercel.app", true, "mic"));
        assertTrue(VoiceBridge.isAllowed("https", "IntoMovies.Vercel.App", true, "mic"));
        assertFalse(VoiceBridge.isAllowed("http", "intomovies.vercel.app", true, "mic"));
        assertFalse(VoiceBridge.isAllowed("https", "embedwave.cc", true, "mic"));
        assertFalse(VoiceBridge.isAllowed("https", "intomovies.vercel.app", false, "mic"));
        assertFalse(VoiceBridge.isAllowed("https", "intomovies.vercel.app", true, "other"));
        assertFalse(VoiceBridge.isAllowed("https", "intomovies.vercel.app", true, null));
    }

    @Test public void sanitizesAndCapsVoiceQueries() {
        assertEquals("", VoiceBridge.sanitizeQuery(null));
        assertEquals("House of the Dragon", VoiceBridge.sanitizeQuery("  House\n of\t  the  Dragon \r"));
        String longText = "a".repeat(150);
        assertEquals(100, VoiceBridge.sanitizeQuery(longText).length());
    }

    @Test public void escapesSpecialCharactersInJsScript() {
        String s = VoiceBridge.applyQueryScript(java.util.Arrays.asList("O'Brien\\<script>\"test\"", "it's\u2028a film"));
        assertEquals(
                "window.__imVoiceSearch&&window.__imVoiceSearch('O\\'Brien\\\\\\u003Cscript\\u003E\\\"test\\\"',['it\\'s\\u2028a film'])",
                s);
    }

    @Test public void keepsFirstUsableDraftAndTwoDistinctAlternativesInOrder() {
        assertEquals("window.__imVoiceSearch&&window.__imVoiceSearch('Doon',['Dune','Dune 2'])",
                VoiceBridge.applyQueryScript(java.util.Arrays.asList(
                        null, " ", " Doon ", "DOON", "Dune", " Dune\n 2", "unrequested")));
        assertEquals("window.__imVoiceSearch&&window.__imVoiceSearch('Up',[])",
                VoiceBridge.applyQueryScript(java.util.Collections.singletonList("Up")));
        assertNull(VoiceBridge.applyQueryScript(null));
        assertNull(VoiceBridge.applyQueryScript(java.util.Arrays.asList(null, "\n ")));
    }

    @Test public void prefersGoogleSpeechServicesWhenInstalled() {
        assertEquals(VoiceBridge.PREFERRED_PACKAGE,
                VoiceBridge.preferredRecognizerPackage(java.util.Arrays.asList(
                        "com.google.android.katniss", VoiceBridge.PREFERRED_PACKAGE)));
        assertEquals(null,
                VoiceBridge.preferredRecognizerPackage(java.util.Arrays.asList(
                        "com.google.android.katniss")));
        assertEquals(null, VoiceBridge.preferredRecognizerPackage(null));
    }
}
