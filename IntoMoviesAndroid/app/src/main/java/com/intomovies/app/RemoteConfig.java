package com.intomovies.app;

/**
 * Where the app reads updates and extra ad domains from: plain files in a public GitHub repo.
 * See updates-repo/README.md for what goes in that repo and how to publish an update.
 */
final class RemoteConfig {

    /** Change this one line if the repo has another owner or name. */
    static final String BASE = "https://raw.githubusercontent.com/agragon-louh/intomovies-updates/main/";

    static final String UPDATE_JSON = BASE + "update.json";
    static final String BLOCKLIST = BASE + "blocklist.txt";

    private RemoteConfig() { }
}
