package com.intomovies.app;

/**
 * Where the app reads updates and extra ad domains from: the updates-repo folder of this
 * project's public GitHub repo, and its Releases for the APK.
 * See updates-repo/README.md for how to publish an update.
 */
final class RemoteConfig {

    /** Change these if the repo has another owner or name. */
    static final String OWNER = "agragon-louh";
    static final String REPO = "intomovies-phone-app";

    static final String BASE = "https://raw.githubusercontent.com/" + OWNER + "/" + REPO
            + "/main/IntoMoviesAndroid/updates-repo/";
    static final String UPDATE_JSON = BASE + "update.json";
    static final String BLOCKLIST = BASE + "blocklist.txt";

    /** An update APK is only downloaded from this repo's own releases. */
    static final String APK_PREFIX = "https://github.com/" + OWNER + "/" + REPO + "/releases/download/";

    private RemoteConfig() { }
}
