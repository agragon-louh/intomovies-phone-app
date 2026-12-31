package com.intomovies.app;

import static org.junit.Assert.*;

import java.util.Map;
import org.junit.Test;

public class LegacyVidSrcTest {
    private static final String SOURCE = "https://data.keepfast.st/embed/src?type=tv&id=8592&s=1&e=6&bz=1";
    private static final String PLAYER = "https://keepfast.st";

    @Test public void onlyTheWrapperMetadataRequestIsEligible() {
        assertTrue(LegacyVidSrc.eligible(SOURCE, "GET", Map.of("Origin", PLAYER)));
        assertTrue(LegacyVidSrc.eligible(SOURCE, "GET", Map.of("Referer", PLAYER + "/")));
        assertTrue(LegacyVidSrc.eligible(SOURCE, "GET", Map.of("Referer", PLAYER + "/embed/tv/8592/1/6")));
        assertTrue(LegacyVidSrc.eligible("https://data.keepfast.st/embed/src?type=movie&id=42",
                "GET", Map.of("Origin", PLAYER, "Referer", PLAYER + "/")));
        for (String other : new String[]{"http://data.keepfast.st/embed/src?id=1",
                "https://data.keepfast.st.example/embed/src?id=1", "https://data.keepfast.st:8443/embed/src?id=1",
                "https://keepfast.st/embed/multi/movie/1?json=1", "https://data.keepfast.st/embed/src/video.mp4"}) {
            assertFalse(other, LegacyVidSrc.eligible(other, "GET", Map.of("Origin", PLAYER)));
        }
    }

    @Test public void leaveOtherCallersAndCredentialedRequestsAlone() {
        for (String verb : new String[]{"OPTIONS", "HEAD", "POST"}) {
            assertFalse(LegacyVidSrc.eligible(SOURCE, verb, Map.of("Origin", PLAYER)));
        }
        assertFalse(LegacyVidSrc.eligible(SOURCE, "GET", Map.of()));
        assertFalse(LegacyVidSrc.eligible(SOURCE, "GET", Map.of("Origin", PLAYER + ".example")));
        assertFalse(LegacyVidSrc.eligible(SOURCE, "GET", Map.of("Referer", PLAYER + ".example/embed/movie/1")));
        assertFalse(LegacyVidSrc.eligible(SOURCE, "GET", Map.of("Origin", PLAYER, "Referer", "https://example.org/")));
        assertFalse(LegacyVidSrc.eligible(SOURCE, "GET", Map.of("Origin", PLAYER, "Cookie", "example")));
        assertFalse(LegacyVidSrc.eligible(SOURCE, "GET", Map.of("Origin", PLAYER, "Authorization", "example")));
    }
}
