package com.intomovies.app;

import java.net.HttpURLConnection;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/** Cancellation, connection and commit decision for one update download. */
final class UpdateDownload {
    final AtomicBoolean cancelled = new AtomicBoolean();
    final AtomicReference<HttpURLConnection> connection = new AtomicReference<>();
    private final CompletableFuture<Boolean> commit = new CompletableFuture<>();
    private int readySession = -1;

    // The worker posts this only after closing the installer's output stream.
    void ready(int sessionId) { readySession = sessionId; }

    boolean isReady() { return readySession >= 0 && !commit.isDone(); }

    boolean acceptsStatus(int sessionId) {
        return readySession >= 0 && readySession == sessionId && commit.getNow(false);
    }

    // Cancel and allowCommit run on the UI thread, including cancellation on destroy.
    boolean cancel() {
        if (commit.isDone()) return false;
        cancelled.set(true);
        commit.complete(false);
        return true;
    }

    void allowCommit(boolean foreground, Runnable showInstalling) {
        if (!foreground || !isReady()) return;
        showInstalling.run();
        commit.complete(true);
    }

    boolean awaitCommit() {
        return commit.join();
    }
}
