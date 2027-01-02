package com.intomovies.app;

import static org.junit.Assert.*;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.HashSet;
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
        assertTrue(AdRules.blocked("abcdefghijklm.online", "/h", BASE, EXTRA));
        assertFalse(AdRules.blocked("abcdefghijklm.online", "/", BASE, EXTRA));
        assertTrue(AdRules.blocked("dfnljvxvovsrp.online", "/8c", BASE, EXTRA));
        assertTrue(AdRules.blocked("rdyqeqhsbnlvd.online", "/35e", BASE, EXTRA));
        assertFalse(AdRules.blocked("cdn.example", "/8c", BASE, EXTRA));
        assertTrue(AdRules.blocked("rdyqeqhsbnlvd.online", "/7c4d0g6g9", BASE, EXTRA));
        assertTrue(AdRules.blocked("ijarwjciakkmj.space", "/gg2gg", BASE, EXTRA));
        assertTrue(AdRules.blocked("lwewkwwyghqcj.website", "/fd622a65ha47c13", BASE, EXTRA));
        assertFalse(AdRules.blocked("cdn.example.website", "/fd622a65ha47c13", BASE, EXTRA));
        assertFalse(AdRules.blocked("rdyqeqhsbnlvd.online", "/hls/0a6f.ts", BASE, EXTRA));
        assertFalse(AdRules.blocked("cdn.example", "/7c4d0g6g9", BASE, EXTRA));
    }

    @Test public void playerAdScriptsAndAnimeTagsCanChangeHosts() {
        for (String path : new String[]{"/k0123456789/AbCdE", "/r0123456789abcdef01234567/131608",
                "/a0123456789abcdef01234567/JLlLJ", "/kBCEFGHIJKL/VvMrO", "/gd/130989", "/5/12419355/"}) {
            assertTrue(path, AdRules.blocked("new.example", path, BASE, EXTRA));
        }
        for (String path : new String[]{"/k0123456789/AbCdE.vtt", "/a0123456789/index",
                "/a0123456789/audio", "/a0123456789/video",
                "/gd/130989.ts", "/5/12419355/part.mp4", "/tag.min.js"}) {
            assertFalse(path, AdRules.blocked("cdn.example", path, BASE, EXTRA));
        }
    }

    @Test public void blockVidSrcAdLayerWithoutDroppingTheVideoOrServerPicker() {
        assertTrue(AdRules.blocked("vidsrc.sh", "/f59d610a61063c7ef3ccdc1fd40d2ae6.js", BASE, EXTRA));
        assertFalse(AdRules.blocked("cdn.example", "/f59d610a61063c7ef3ccdc1fd40d2ae6.js", BASE, EXTRA));
        assertTrue(AdRules.adLayer("data.keepfast.st", "/embed/src", "1"));
        assertTrue(AdRules.adLayer("DATA.KEEPFAST.ST.", "/embed/src", "1"));
        assertFalse(AdRules.adLayer("data.keepfast.st", "/embed/src", null));
        assertFalse(AdRules.adLayer("data.keepfast.st", "/embed/src", "0"));
        assertFalse(AdRules.adLayer("data.keepfast.st", "/embed/multi/movie/55", "1"));
        assertFalse(AdRules.adLayer("cdn.example", "/embed/src", "1"));
        for (String path : new String[]{"/embed/src", "/embed/multi/tv/8592/1/6", "/vs_src.php",
                "/embed/iframe_player/assets/vsdec.js", "/api.php", "/assets/sbx.js"}) {
            assertFalse(AdRules.blocked("keepfast.st", path, BASE, EXTRA));
            assertFalse(AdRules.blocked("vidsrc.sh", path, BASE, EXTRA));
        }
    }

    @Test public void reportOnlyKeepFastMovieAndEpisodeFramesAsVidSrcFailures() {
        assertTrue(AdRules.playerEntry("keepfast.st", "/embed/movie/1003596"));
        assertTrue(AdRules.playerEntry("keepfast.st", "/embed/tv/8592/1/1"));
        assertFalse(AdRules.playerEntry("keepfast.st", "/tv/8592/1/1"));
        assertFalse(AdRules.playerEntry("keepfast.st", "/embed/src"));
        assertFalse(AdRules.playerEntry("keepfast.st", "/embed/tv/8592/1/1/subtitle.vtt"));
        assertFalse(AdRules.playerEntry("data.keepfast.st", "/embed/movie/1003596"));
        assertFalse(AdRules.playerEntry("keepfast.st.example", "/embed/tv/8592/1/1"));
    }

    @Test public void onlyReportDirectPlayerPagesAsFailedServers() {
        assertTrue(AdRules.playerEntry("vidfast.pro", "/embed/movie/42"));
        assertTrue(AdRules.playerEntry("player.vidfast.vc", "/movie/42"));
        assertTrue(AdRules.playerEntry("player.vidfast.vc", "/tv/42/1/2"));
        assertTrue(AdRules.playerEntry("vidfast.vc", "/tv/42/1/2"));
        assertFalse(AdRules.playerEntry("ads.vidfast.vc", "/tv/42/1/2"));
        assertFalse(AdRules.playerEntry("player.vidfast.vc", "/tv/42/1/2/chunk.ts"));
        assertTrue(AdRules.playerEntry("vidlink.pro", "/tv/42/1/2"));
        assertFalse(AdRules.playerEntry("ads.vidlink.pro", "/tv/42/1/2"));
        assertFalse(AdRules.playerEntry("vidsrc.to", "/embed/movie/42/subtitle.vtt"));
        assertFalse(AdRules.playerEntry("image.tmdb.org", "/movie/42"));
    }

    @Test public void cineSrcPopupsAreBlockedWithoutBlockingItsPlayerOrOtherCdnUsers() throws IOException {
        Set<String> bundled = new HashSet<>(Files.readAllLines(Path.of("src/main/assets/blocklist.txt")));
        Set<String> daily = new HashSet<>(Files.readAllLines(Path.of("../updates-repo/blocklist.txt")));
        for (String host : new String[]{"www.xadsmart.com", "d11enq2rymy0yl.cloudfront.net",
                "www.zcktecweawyrn.com", "www.kodqizvptvr.com", "ns.clypeiescapes.com",
                "a.cineflix.st", "a2.cineflix.st"}) {
            assertTrue(host, AdRules.blocked(host, "/new-script.js", bundled, EXTRA));
            assertFalse(host, AdRules.required(host));
            assertTrue(host, AdRules.blocked(host, "/new-script.js", BASE, daily));
        }
        assertTrue(AdRules.blocked("CineSrc.st.", "/burger.js", bundled, daily));
        assertFalse(AdRules.blocked("cinesrc.st", "/embed/tv/8592", bundled, daily));
        assertFalse(AdRules.blocked("cinesrc.st", "/_next/static/chunks/burger.js", bundled, daily));
        assertFalse(AdRules.blocked("other.cloudfront.net", "/burger.js", bundled, daily));
    }

    @Test public void cineSrcReportsOnlyItsOwnDirectMovieAndSeriesEmbeds() {
        assertTrue(AdRules.playerEntry("cinesrc.st", "/embed/movie/1003596"));
        assertTrue(AdRules.playerEntry("CINESRC.ST.", "/embed/tv/8592"));
        assertFalse(AdRules.playerEntry("sub.cinesrc.st", "/embed/tv/8592"));
        assertFalse(AdRules.playerEntry("cinesrc.st", "/embed/tv/8592/1/6"));
        assertFalse(AdRules.playerEntry("cinesrc.st", "/embed/tv/8592/subtitle.vtt"));
        assertFalse(AdRules.playerEntry("cinesrc.st", "/movie/1003596"));
        assertFalse(AdRules.playerEntry("cinesrc.st", "/burger.js"));
        assertFalse(AdRules.playerEntry("vidsrc.to", "/embed/tv/8592"));
    }

    @Test public void animePageErrorsIncludeTheVidNestRedirectButNotChildResources() {
        for (String host : new String[]{"vidnest.fun", "vidnest.org"}) {
            assertTrue(AdRules.playerEntry(host, "/anime/45/1/sub"));
            assertTrue(AdRules.playerEntry(host, "/animepahe/45/2/dub"));
            assertFalse(AdRules.playerEntry(host, "/anime/45/1/sub/master.m3u8"));
            assertFalse(AdRules.playerEntry(host, "/stream/mal/97/1/sub"));
        }
        assertTrue(AdRules.playerEntry("megaplay.buzz", "/stream/mal/97/1/sub"));
        assertTrue(AdRules.playerEntry("megaplay.buzz", "/stream/ani/45/2/dub"));
        assertFalse(AdRules.playerEntry("megaplay.buzz", "/stream/getSources"));
        assertFalse(AdRules.playerEntry("cdn.vidnest.org", "/anime/45/1/sub"));
    }

    @Test public void vidSrcAdMavenHostsLoadersAndLayerAreBlockedWithoutDroppingPlayers() throws IOException {
        Set<String> bundled = new HashSet<>(Files.readAllLines(Path.of("src/main/assets/blocklist.txt")));
        Set<String> daily = new HashSet<>(Files.readAllLines(Path.of("../updates-repo/blocklist.txt")));
        for (String host : new String[]{"d3qz54uw3vi4mp.cloudfront.net", "d1mnqxp622iau5.cloudfront.net",
                "d3gzvoml0v92ql.cloudfront.net", "dlvds9i67c60j.cloudfront.net",
                "werefilledwit.org", "eartismadeofl.org", "ukankingwithea.com", "bookhome.info",
                "rrjriecnmtsf.com", "pxyvwlyy.com", "intelligenceadx.com", "www.intelligenceadx.com",
                "nekostream.site", "statlytic.net", "domain.statlytic.net"}) {
            assertTrue(host, AdRules.blocked(host, "/floater", bundled, EXTRA));
            assertFalse(host, AdRules.required(host));
            assertTrue(host, AdRules.blocked(host, "/floater", BASE, daily));
        }
        assertTrue(AdRules.blocked("new.example", "/yR/qpusher.min.js", BASE, EXTRA));
        assertTrue(AdRules.blocked("new.example", "/C/OKJ/qtypeahead.bundle.min.css", BASE, EXTRA));
        assertFalse(AdRules.blocked("new.example", "/pusher.min.js", BASE, EXTRA));
        assertFalse(AdRules.blocked("new.example", "/typeahead.bundle.min.css", BASE, EXTRA));
        assertFalse(AdRules.blocked("vidlink.pro", "/yR/qpusher.min.js", BASE, EXTRA));
        assertTrue(AdRules.adLoaderQuery("d3qz54uw3vi4mp.cloudfront.net", "/", "wuzqd=1743064"));
        assertTrue(AdRules.adLoaderQuery("D9999999999ABC.CLOUDFRONT.NET.", "", "abcd=123456"));
        assertTrue(AdRules.adLoaderQuery("d3qz54uw3vi4mp.cloudfront.net", "/", "wuzqd=1743064&v=1"));
        assertTrue(AdRules.adLoaderQuery("d3qz54uw3vi4mp.cloudfront.net", "/", "Ab3de=123456"));
        assertFalse(AdRules.adLoaderQuery("d3qz54uw3vi4mp.cloudfront.net", "/hls/seg.ts", "wuzqd=1743064"));
        assertFalse(AdRules.adLoaderQuery("d3qz54uw3vi4mp.cloudfront.net", "/player.js", "wuzqd=1743064"));
        assertFalse(AdRules.adLoaderQuery("d3qz54uw3vi4mp.cloudfront.net", "/", "wuzqd=abc"));
        assertFalse(AdRules.adLoaderQuery("d3qz54uw3vi4mp.cloudfront.net", "/", "id=movie&page=1"));
        assertFalse(AdRules.adLoaderQuery("cdn.example", "/", "wuzqd=1743064"));
        assertTrue(AdRules.blocked("vidrock.net", "/lib/aclib.js", BASE, EXTRA));
        assertTrue(AdRules.blocked("vidrock.net", "/aclib.min.js", BASE, EXTRA));
        assertTrue(AdRules.blockedProxyTarget("assetproxy-raw.done-67.workers.dev",
                "https://bb.chiripaethenes.com/rz63yIY8itxcu/130989?r=wdy2v6cmvhc", BASE, EXTRA));
        assertTrue(AdRules.blockedProxyTarget("proxy.example",
                "HTTPS://d3qz54uw3vi4mp.cloudfront.net/?wuzqd=1743064", BASE, EXTRA));
        assertTrue(AdRules.blockedProxyTarget("proxy.example",
                "https://popup.example/a?x=1|2{3}^4 5", BASE, EXTRA));
        assertTrue(AdRules.blockedProxyTarget("proxy.example",
                "https://user:pass@popup.example:8443/ad#frag", BASE, EXTRA));
        assertTrue(AdRules.blockedProxyTarget("proxy.example",
                "https://popup.example\\path?a=1", BASE, EXTRA));
        assertTrue(AdRules.blockedProxyTarget("proxy.example",
                "https://d3qz54uw3vi4mp.cloudfront.net\\?wuzqd=1743064", BASE, EXTRA));
        assertTrue(AdRules.blockedProxyTarget("proxy.example",
                "https:///popup.example/ad", BASE, EXTRA));
        assertTrue(AdRules.blockedProxyTarget("proxy.example",
                "//popup.example/ad", BASE, EXTRA));
        assertTrue(AdRules.blockedProxyTarget("proxy.example",
                "https://pop\tup.example/ad", BASE, EXTRA));
        assertTrue(AdRules.blockedProxyTarget("proxy.example",
                "ht\ttps://popup.example/ad", BASE, EXTRA));
        assertFalse(AdRules.blockedProxyTarget("proxy.example",
                "https://cdn.example:8443/master.m3u8?a=1", BASE, EXTRA));
        assertFalse(AdRules.blockedProxyTarget("intomovies.vercel.app",
                "https://d3qz54uw3vi4mp.cloudfront.net/?wuzqd=1743064", BASE, EXTRA));
        assertFalse(AdRules.blockedProxyTarget("proxy.example", "not a url", BASE, EXTRA));
        assertFalse(AdRules.blockedProxyTarget("proxy.example", "javascript:alert(1)", BASE, EXTRA));
        assertTrue(AdRules.blocked("stellardraftnexus.com", "/embed/p/l", BASE, EXTRA));
        assertTrue(AdRules.blocked("other.example", "/embed/p/l/", BASE, EXTRA));
        assertFalse(AdRules.blocked("stellardraftnexus.com", "/embed/p/movie/550", BASE, EXTRA));
        assertFalse(AdRules.blocked("stellardraftnexus.com", "/embed/p/tv/8592/1/1", BASE, EXTRA));
        assertFalse(AdRules.blocked("keepfast.st", "/embed/p/l", BASE, EXTRA));
        assertTrue(AdRules.blocked("umami.vidfast.vc", "/script.js", BASE, EXTRA));
        assertTrue(AdRules.blocked("UMAMI.VIDFAST.VC", "/api/send", BASE, EXTRA));
        assertFalse(AdRules.blocked("vidfast.vc", "/movie/671", BASE, EXTRA));
        assertFalse(AdRules.blocked("player.vidfast.vc", "/movie/671", BASE, EXTRA));
        assertFalse(AdRules.blocked("opensubs.vidfast.vc", "/search/cached", BASE, EXTRA));
    }

    @Test public void normalPlayerFilesAreUnchanged() {
        for (String path : new String[]{"/embed/tv/123/1/1", "/subtitles/14.vtt",
                "/video/ads/film.m3u8", "/hls/11.ts", "/master.mpd",
                "/script/suurl5.php.vtt", "/jquery.min.js", "/api/subtitles/search"}) {
            assertFalse(path, AdRules.blocked("cdn.example", path, BASE, EXTRA));
        }
        for (String host : new String[]{"intomovies.vercel.app","embedwave.cc","cinesrc.st",
                "vidsrc.to","vidlink.pro","vidfast.pro","player.vidfast.vc","vidfast.vc","vidnest.fun","megaplay.buzz"}) {
            assertFalse(AdRules.blocked(host, "/14", BASE, Collections.singleton(host)));
            assertTrue(AdRules.blocked(host, "/script/suurl5.php", BASE, EXTRA));
        }
    }
}
