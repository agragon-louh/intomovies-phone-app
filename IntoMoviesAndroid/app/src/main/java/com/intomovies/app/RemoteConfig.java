package com.intomovies.app;

/**
 * Where the app reads updates and extra ad domains from: plain files in a public GitHub repo.
 * See updates-repo/README.md for what goes in that repo and how to publish an update.
 */
final class RemoteConfig {

    /** Change these if the repo has another owner or name. */
    static final String OWNER = "agragon-louh";
    static final String REPO = "intomovies-updates";

    static final String BASE = "https://raw.githubusercontent.com/" + OWNER + "/" + REPO + "/main/";
    static final String UPDATE_JSON = BASE + "update.json";
    static final String BLOCKLIST = BASE + "blocklist.txt";

    /** An update APK is only downloaded from this repo's own releases. */
    static final String APK_PREFIX = "https://github.com/" + OWNER + "/" + REPO + "/releases/download/";

    private RemoteConfig() { }
}
