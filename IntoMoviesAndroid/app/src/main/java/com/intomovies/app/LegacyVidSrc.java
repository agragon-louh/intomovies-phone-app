package com.intomovies.app;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.TreeMap;

/** Older WebViews cannot run player.js inside VidSrc's cross-origin KeepFast frame. */
final class LegacyVidSrc {
    private static final String PLAYER = "https://keepfast.st";
    private static final String ENDPOINT = "https://data.keepfast.st/embed/src?";
    private static final int MAX_BYTES = 256 * 1024;

    private LegacyVidSrc() {}

    // Only the wrapper's credential-free metadata fetch. Leave all media, redirects,
    // other origins and the same-host server picker to the WebView.
    static boolean eligible(String url, String method, Map<String, String> headers) {
        if (!"GET".equals(method) || !url.startsWith(ENDPOINT)) return false;
        String origin = headers.get("Origin");
        String referer = headers.get("Referer");
        return (origin != null || referer != null)
                && (origin == null || PLAYER.equals(origin))
                && (referer == null || referer.startsWith(PLAYER + "/"))
                && !headers.containsKey("Authorization") && !headers.containsKey("Cookie");
    }

    static WebResourceResponse intercept(WebResourceRequest request) {
        String url = request.getUrl().toString();
        Map<String, String> headers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        headers.putAll(request.getRequestHeaders());
        if (!eligible(url, request.getMethod(), headers)) return null;
        try {
            HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setConnectTimeout(4000);
                connection.setReadTimeout(5000);
                if (headers.containsKey("Referer")) connection.setRequestProperty("Referer", PLAYER + "/");
                for (String name : new String[]{"Origin", "User-Agent", "Accept"}) {
                    if (headers.containsKey(name)) connection.setRequestProperty(name, headers.get(name));
                }
                return filtered(connection);
            } finally {
                connection.disconnect();
            }
        } catch (IOException | JSONException | IllegalArgumentException ignored) {
            // If the endpoint changes or is unreachable, keep normal WebView recovery.
            return null;
        }
    }

    static WebResourceResponse filtered(HttpURLConnection connection) throws IOException, JSONException {
        int status = connection.getResponseCode();
        // KeepFast also reads its server-busy fallback from a 403 JSON response.
        if (status != 200 && status != 403) return null;
        String allow = connection.getHeaderField("Access-Control-Allow-Origin");
        if (!PLAYER.equals(allow) && !"*".equals(allow)) return null;
        if (connection.getContentLengthLong() > MAX_BYTES) return null;
        try (InputStream body = status == 403 ? connection.getErrorStream() : connection.getInputStream()) {
            if (body == null) return null;
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = body.read(buffer)) != -1; ) {
                if (bytes.size() + n > MAX_BYTES) return null;
                bytes.write(buffer, 0, n);
            }
            JSONObject reply = new JSONObject(bytes.toString("UTF-8"));
            // An empty value clears a previous layer and suppresses a second ad lookup.
            reply.put("lay", "");
            Map<String, String> response = new HashMap<>();
            response.put("Access-Control-Allow-Origin", allow);
            response.put("Cache-Control", "no-store");
            return new WebResourceResponse("application/json", "utf-8", status,
                    status == 403 ? "Forbidden" : "OK", response,
                    new ByteArrayInputStream(reply.toString().getBytes(StandardCharsets.UTF_8)));
        }
    }
}
