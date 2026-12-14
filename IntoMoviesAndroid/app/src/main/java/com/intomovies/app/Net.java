package com.intomovies.app;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * HTTPS downloads from GitHub only. Redirects are followed by hand so every hop is checked:
 * https, and a github.com / githubusercontent.com host. Call from a background thread.
 */
final class Net {

    private Net() { }

    static boolean allowedHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.ROOT);
        return h.equals("github.com") || h.equals("githubusercontent.com")
                || h.endsWith(".githubusercontent.com");
    }

    /** Opens a 200 OK connection to url, following up to 5 checked redirects. */
    static HttpURLConnection open(String url) throws IOException {
        for (int hop = 0; hop < 6; hop++) {
            URL u = new URL(url);
            if (!"https".equals(u.getProtocol()) || !allowedHost(u.getHost())) {
                throw new IOException("Not allowed: " + u.getHost());
            }
            HttpURLConnection c = (HttpURLConnection) u.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10_000);
            c.setReadTimeout(20_000);
            c.setUseCaches(false);
            c.setRequestProperty("User-Agent", "IntoMovies-Android");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String location = c.getHeaderField("Location");
                c.disconnect();
                if (location == null) throw new IOException("Redirect without a location");
                url = new URL(u, location).toString();
                continue;
            }
            if (code != HttpURLConnection.HTTP_OK) {
                c.disconnect();
                throw new IOException("Server answered " + code);
            }
            return c;
        }
        throw new IOException("Too many redirects");
    }

    /** Downloads a small text file (UTF-8), refusing anything over maxBytes. */
    static String fetchText(String url, int maxBytes) throws IOException {
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) {
                out.write(buf, 0, n);
                if (out.size() > maxBytes) throw new IOException("File too big");
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            c.disconnect();
        }
    }
}
