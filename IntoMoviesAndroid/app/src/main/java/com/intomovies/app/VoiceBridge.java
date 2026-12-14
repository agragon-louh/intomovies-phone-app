package com.intomovies.app;

/**
 * Pure helper for the locked-down voice search trigger from https://intomovies.vercel.app.
 * Only the top frame of the site may post the single command {@link #CMD_MIC}, and recognized
 * speech is sanitized and escaped before being sent back to {@code window.__imVoiceSearch}.
 */
final class VoiceBridge {

    static final String JS_OBJECT = "imVoice";
    static final String CMD_MIC = "mic";
    static final String PREFERRED_PACKAGE = "com.google.android.tts";
    private static final String ALLOWED_HOST = "intomovies.vercel.app";
    private static final int MAX_QUERY_LEN = 100;

    private VoiceBridge() { }

    static String preferredRecognizerPackage(java.util.List<String> packages) {
        if (packages == null) return null;
        for (String pkg : packages) {
            if (PREFERRED_PACKAGE.equals(pkg)) return PREFERRED_PACKAGE;
        }
        return null;
    }

    static boolean isAllowed(String scheme, String host, boolean isMainFrame, String data) {
        return "https".equals(scheme)
                && ALLOWED_HOST.equalsIgnoreCase(host)
                && isMainFrame
                && CMD_MIC.equals(data);
    }

    static String sanitizeQuery(String raw) {
        if (raw == null) return "";
        String cleaned = raw.replaceAll("[\\r\\n\\t\\u0000-\\u001F\\u007F]+", " ")
                .replaceAll("\\s{2,}", " ")
                .trim();
        return cleaned.length() > MAX_QUERY_LEN ? cleaned.substring(0, MAX_QUERY_LEN) : cleaned;
    }

    static String applyQueryScript(String raw) {
        return "window.__imVoiceSearch&&window.__imVoiceSearch(" + jsQuote(sanitizeQuery(raw)) + ")";
    }

    static String jsQuote(String s) {
        StringBuilder out = new StringBuilder(s.length() + 4);
        out.append('\'');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\\': out.append("\\\\"); break;
                case '\'': out.append("\\'"); break;
                case '"': out.append("\\\""); break;
                case '<': out.append("\\u003C"); break;
                case '>': out.append("\\u003E"); break;
                case '\u2028': out.append("\\u2028"); break;
                case '\u2029': out.append("\\u2029"); break;
                default: out.append(c);
            }
        }
        out.append('\'');
        return out.toString();
    }
}
