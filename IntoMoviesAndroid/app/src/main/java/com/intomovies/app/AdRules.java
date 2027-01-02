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
            "intomovies.vercel.app", "vidsrc.to", "vidsrc.sh", "keepfast.st", "vidnest.fun", "vidnest.org",
            "megaplay.buzz", "embedwave.cc",
            "vidlink.pro", "vidfast.pro", "player.vidfast.vc", "vidfast.vc", "cinesrc.st", "image.tmdb.org", "graphql.anilist.co",
            "fonts.googleapis.com", "fonts.gstatic.com"));

    // Rotating domains reuse loader URLs. Match whole paths to leave media segments,
    // subtitle files and episode numbers alone. Do not match query values.
    private static final Pattern LOADER = Pattern.compile(
            "^/(?:script/suurl\\d*\\.php|[a-z]?jquery\\.reject(?:\\.min)?\\.css|r[a-z0-9]{10,24}/\\d{5,9}"
            + "|(?:popunder|popcash|popads|adsterra|adsbygoogle|(?:lib/)?aclib)(?:\\.min)?\\.js"
            + "|(?:vast|vmap)(?:/ads?)?\\.(?:xml|php))/?$", Pattern.CASE_INSENSITIVE);
    // VidSrc and VidFast also use a randomized script path with a five-letter
    // code. Require a capital in the code to spare /index, /audio and /video.
    private static final Pattern RANDOM_SCRIPT = Pattern.compile(
            "/[a-zA-Z][a-zA-Z0-9]{10,24}/(?=[a-z]*[A-Z])[a-zA-Z]{5}/?");
    private static final Pattern THIRD_PARTY = Pattern.compile(
            "^/(?:\\d{1,2}(/([0-9a-f]{32}|H4sI[^/]*|\\d{7,9}))?/?|gd/\\d{5,9}/?"
            + "|[a-zA-Z0-9]{1,6}/[a-z]pusher\\.min\\.js"
            + "|[a-zA-Z0-9]{1,6}/[a-zA-Z0-9]{2,10}/[a-z]typeahead\\.bundle\\.min\\.css"
            + "|pixel/sbs.*|sb/notifications/.*)$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern VIDSRC_POPUNDER = Pattern.compile("/[0-9a-f]{32}\\.js", Pattern.CASE_INSENSITIVE);
    private static final Pattern KEEPFAST_LAYER = Pattern.compile("^/embed/p/l/?$");
    private static final Pattern CLOUDFRONT_HOST = Pattern.compile("[a-z0-9]{10,20}\\.cloudfront\\.net");
    private static final Pattern AD_LOADER_QUERY = Pattern.compile(
            "[a-zA-Z][a-zA-Z0-9]{2,11}=\\d{5,9}(?:&[a-zA-Z0-9_]{1,8}=[a-zA-Z0-9_.-]{1,16})?");
    private static final Pattern ENTRY = Pattern.compile(
            "^/(?:embed/)?(?:movie/\\d+|tv/\\d+/\\d+/\\d+)/?$");
    // CineSrc carries the season and episode in the query, not in the path.
    private static final Pattern CINESRC_ENTRY = Pattern.compile("/embed/(?:movie|tv)/\\d+/?");
    private static final Pattern HI_ANIME_ENTRY = Pattern.compile("/stream/(?:mal|ani)/\\d+/\\d+/(?:sub|dub)/?");
    private static final Pattern VID_NEST_ENTRY = Pattern.compile("/(?:anime|animepahe)/\\d+/\\d+/(?:sub|dub)/?");
    private static final Pattern NETWORK_CHECK = Pattern.compile("ntwkbc[0-9]{1,4}\\.com");
    // The same redirector has appeared on all three working sources. Both
    // its 13-letter host and its short alphanumeric path change between visits.
    private static final Pattern REDIRECT_HOST = Pattern.compile("[a-z]{13}\\.(?:online|space|cfd|website)");
    private static final Pattern REDIRECT_PATH = Pattern.compile("/[0-9a-h]{1,20}/?", Pattern.CASE_INSENSITIVE);

    // AdMaven loads its popunder and floater scripts from rotating CloudFront
    // hosts at the root path with a numeric zone query parameter.
    static boolean adLoaderQuery(String host, String path, String query) {
        if (host == null || query == null) return false;
        if (path != null && !path.isEmpty() && !"/".equals(path)) return false;
        return CLOUDFRONT_HOST.matcher(normalize(host)).matches()
                && AD_LOADER_QUERY.matcher(query).matches();
    }

    // Some players proxy rotating ad loaders through worker endpoints via url=.
    static boolean blockedProxyTarget(String host, String targetUrl, Set<String> builtIn, Set<String> remote) {
        if (host == null || targetUrl == null || required(host)) return false;
        String trimmed = targetUrl.replaceAll("[\\t\\r\\n]+", "").trim();
        String lower = trimmed.toLowerCase(Locale.ROOT);
        int start = lower.startsWith("https://") ? 8
                : lower.startsWith("http://") ? 7
                : lower.startsWith("//") ? 2 : -1;
        if (start < 0) return false;
        while (start < trimmed.length() && (trimmed.charAt(start) == '/' || trimmed.charAt(start) == '\\')) start++;
        int frag = trimmed.indexOf('#', start);
        String noFrag = frag >= 0 ? trimmed.substring(start, frag) : trimmed.substring(start);
        int q = noFrag.indexOf('?');
        String beforeQuery = (q >= 0 ? noFrag.substring(0, q) : noFrag).replace('\\', '/');
        String targetQuery = q >= 0 ? noFrag.substring(q + 1) : null;
        int slash = beforeQuery.indexOf('/');
        String authority = slash >= 0 ? beforeQuery.substring(0, slash) : beforeQuery;
        String targetPath = slash >= 0 ? beforeQuery.substring(slash) : "";
        int at = authority.lastIndexOf('@');
        if (at >= 0) authority = authority.substring(at + 1);
        if (authority.startsWith("[")) return false;
        int colon = authority.indexOf(':');
        String targetHost = colon >= 0 ? authority.substring(0, colon) : authority;
        if (targetHost.isEmpty() || targetHost.indexOf(' ') >= 0) return false;
        return adLoaderQuery(targetHost, targetPath, targetQuery)
                || blocked(targetHost, targetPath, builtIn, remote);
    }

    // KeepFast uses this exact flag for its separate layer request. The regular
    // /embed/src response carries the player URL and must still reach VidSrc.
    static boolean adLayer(String host, String path, String layer) {
        return host != null && "data.keepfast.st".equals(normalize(host))
                && "/embed/src".equals(path) && "1".equals(layer);
    }

    static boolean playerEntry(String host, String path) {
        if (host == null || path == null) return false;
        String h = normalize(host);
        if ("cinesrc.st".equals(h)) return CINESRC_ENTRY.matcher(path).matches();
        if ("megaplay.buzz".equals(h)) return HI_ANIME_ENTRY.matcher(path).matches();
        if ("vidnest.fun".equals(h) || "vidnest.org".equals(h)) return VID_NEST_ENTRY.matcher(path).matches();
        if (!ENTRY.matcher(path).matches()) return false;
        if ("keepfast.st".equals(h)) return path.startsWith("/embed/");
        return h.equals("embedwave.cc") || h.equals("vidsrc.to")
                || h.equals("vidlink.pro") || h.equals("vidfast.pro") || h.equals("player.vidfast.vc")
                || h.equals("vidfast.vc");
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
        // The player itself serves one of CineSrc's pop-under loaders.
        if ("cinesrc.st".equals(h) && "/burger.js".equals(path)) return true;
        if ("umami.vidfast.vc".equals(h)) return true;
        if ("vidsrc.sh".equals(h) && path != null && VIDSRC_POPUNDER.matcher(path).matches()) return true;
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
        return path != null && (THIRD_PARTY.matcher(path).matches() || RANDOM_SCRIPT.matcher(path).matches()
                || KEEPFAST_LAYER.matcher(path).matches());
    }
}
