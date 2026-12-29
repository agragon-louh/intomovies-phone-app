package com.intomovies.app;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/** Shared by WebView navigation, subresource loads and service workers. */
final class AdRules {
    private AdRules() {}

    private static final Set<String> REQUIRED = new HashSet<>(Arrays.asList(
            "intomovies.vercel.app", "vidsrc.to", "vidnest.fun", "megaplay.buzz", "embedwave.cc",
            "vidlink.pro", "vidfast.pro", "player.vidfast.vc", "cinesrc.st", "image.tmdb.org", "graphql.anilist.co",
            "fonts.googleapis.com", "fonts.gstatic.com"));

    // Rotating domains reuse loader URLs. Match whole paths to leave media segments,
    // subtitle files and episode numbers alone. Do not match query values.
    private static final Pattern LOADER = Pattern.compile(
            "^/(?:script/suurl\\d*\\.php|[a-z]?jquery\\.reject(?:\\.min)?\\.css|r[a-z0-9]{10,16}/\\d{5,9}"
            + "|(?:popunder|popcash|popads|adsterra|adsbygoogle)(?:\\.min)?\\.js"
            + "|(?:vast|vmap)(?:/ads?)?\\.(?:xml|php))/?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern THIRD_PARTY = Pattern.compile(
            "^/(?:\\d{1,2}(/([0-9a-f]{32}|H4sI[^/]*))?/?|pixel/sbs.*|sb/notifications/.*)$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern ENTRY = Pattern.compile(
            "^/(?:embed/)?(?:movie/\\d+|tv/\\d+/\\d+/\\d+)/?$");
    private static final Pattern NETWORK_CHECK = Pattern.compile("ntwkbc[0-9]{1,4}\\.com");
    // The same redirector has appeared on all three working sources. Both
    // its 13-letter host and its short alphanumeric path change between visits.
    private static final Pattern REDIRECT_HOST = Pattern.compile("[a-z]{13}\\.(?:online|space|cfd)");
    private static final Pattern REDIRECT_PATH = Pattern.compile("/[0-9a-h]{2,20}/?", Pattern.CASE_INSENSITIVE);

    static boolean playerEntry(String host, String path) {
        if (host == null || path == null || !ENTRY.matcher(path).matches()) return false;
        String h = normalize(host);
        return h.equals("embedwave.cc") || h.equals("vidsrc.to")
                || h.equals("vidlink.pro") || h.equals("vidfast.pro") || h.equals("player.vidfast.vc");
    }

    private static String normalize(String host) {
        String h = host.toLowerCase(Locale.ROOT);
        return h.endsWith(".") ? h.substring(0, h.length() - 1) : h;
    }

    static boolean required(String host) {
        String h = normalize(host);
        while (true) {
            if (REQUIRED.contains(h)) return true;
            int dot = h.indexOf('.');
            if (dot < 0) return false;
            h = h.substring(dot + 1);
        }
    }

    static boolean blocked(String host, String path, Set<String> builtIn, Set<String> remote) {
        if (host == null || host.isEmpty()) return false;
        if (path != null && LOADER.matcher(path).matches()) return true;
        String h = normalize(host);
        if (path != null && REDIRECT_HOST.matcher(h).matches() && REDIRECT_PATH.matcher(path).matches()) {
            return true;
        }
        while (true) {
            if (REQUIRED.contains(h)) return false;
            if (builtIn.contains(h) || remote.contains(h)) return true;
            if ("/ip".equals(path) && NETWORK_CHECK.matcher(h).matches()) return true;
            int dot = h.indexOf('.');
            if (dot < 0) break;
            h = h.substring(dot + 1);
        }
        return path != null && THIRD_PARTY.matcher(path).matches();
    }
}
