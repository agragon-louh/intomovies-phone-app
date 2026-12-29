package com.intomovies.app;

import static org.junit.Assert.*;
import java.util.Collections;
import java.util.Set;
import org.junit.Test;

public class AdRulesTest {
    private static final Set<String> BASE = Collections.singleton("popup.example");
    private static final Set<String> EXTRA = Collections.singleton("rotating.example");

    @Test public void hostRulesIncludeSubdomainsButRespectBoundaries() {
        assertTrue(AdRules.blocked("Sub.POPUP.example.", "/anything", BASE, EXTRA));
        assertTrue(AdRules.blocked("new.rotating.example", null, BASE, EXTRA));
        assertFalse(AdRules.blocked("notpopup.example", "/video", BASE, EXTRA));
        assertFalse(AdRules.blocked(null, "/14", BASE, EXTRA));
        assertTrue(AdRules.blocked("cdn.ntwkbc88.com", "/ip", BASE, EXTRA));
        assertFalse(AdRules.blocked("cdn.example", "/ip", BASE, EXTRA));
    }

    @Test public void rotatingAdLoadersDoNotDependOnTheDomain() {
        for (String path : new String[]{"/script/suurl5.php", "/SCRIPT/SUURL31.PHP",
                "/xjquery.reject.min.css", "/cjquery.reject.min.css",
                "/r6b29252fb3250/131608", "/rdXHNU5TM1a/147000", "/vmap.xml", "/popunder.min.js",
                "/7/0123456789abcdef0123456789abcdef", "/14", "/11/H4sIabc",
                "/pixel/sbs", "/sb/notifications/push"}) {
            assertTrue(path, AdRules.blocked("new.example", path, BASE, EXTRA));
        }
    }

    @Test public void rotatingRedirectNeedsBothTheHostShapeAndPath() {
        assertTrue(AdRules.blocked("dfnljvxvovsrp.online", "/8c", BASE, EXTRA));
        assertTrue(AdRules.blocked("rdyqeqhsbnlvd.online", "/35e", BASE, EXTRA));
        assertFalse(AdRules.blocked("cdn.example", "/8c", BASE, EXTRA));
        assertTrue(AdRules.blocked("rdyqeqhsbnlvd.online", "/7c4d0g6g9", BASE, EXTRA));
        assertTrue(AdRules.blocked("ijarwjciakkmj.space", "/gg2gg", BASE, EXTRA));
        assertFalse(AdRules.blocked("rdyqeqhsbnlvd.online", "/hls/0a6f.ts", BASE, EXTRA));
        assertFalse(AdRules.blocked("cdn.example", "/7c4d0g6g9", BASE, EXTRA));
    }

    @Test public void onlyReportDirectPlayerPagesAsFailedServers() {
        assertTrue(AdRules.playerEntry("vidfast.pro", "/embed/movie/42"));
        assertTrue(AdRules.playerEntry("player.vidfast.vc", "/movie/42"));
        assertTrue(AdRules.playerEntry("player.vidfast.vc", "/tv/42/1/2"));
        assertFalse(AdRules.playerEntry("vidfast.vc", "/tv/42/1/2"));
        assertFalse(AdRules.playerEntry("player.vidfast.vc", "/tv/42/1/2/chunk.ts"));
        assertTrue(AdRules.playerEntry("vidlink.pro", "/tv/42/1/2"));
        assertFalse(AdRules.playerEntry("ads.vidlink.pro", "/tv/42/1/2"));
        assertFalse(AdRules.playerEntry("vidsrc.to", "/embed/movie/42/subtitle.vtt"));
        assertFalse(AdRules.playerEntry("image.tmdb.org", "/movie/42"));
    }

    @Test public void normalPlayerFilesAreUnchanged() {
        for (String path : new String[]{"/embed/tv/123/1/1", "/subtitles/14.vtt",
                "/video/ads/film.m3u8", "/hls/11.ts", "/master.mpd",
                "/script/suurl5.php.vtt", "/jquery.min.js", "/api/subtitles/search"}) {
            assertFalse(path, AdRules.blocked("cdn.example", path, BASE, EXTRA));
        }
        for (String host : new String[]{"intomovies.vercel.app","embedwave.cc","cinesrc.st",
                "vidsrc.to","vidlink.pro","vidfast.pro","player.vidfast.vc","vidnest.fun","megaplay.buzz"}) {
            assertFalse(AdRules.blocked(host, "/14", BASE, Collections.singleton(host)));
            assertTrue(AdRules.blocked(host, "/script/suurl5.php", BASE, EXTRA));
        }
    }
}
