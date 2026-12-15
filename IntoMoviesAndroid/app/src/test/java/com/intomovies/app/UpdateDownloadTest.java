package com.intomovies.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import org.junit.Test;

public class UpdateDownloadTest {
    @Test public void cancelAtTheCommitBoundaryStopsOnlyThatDownload() throws Exception {
        UpdateDownload first = new UpdateDownload();
        UpdateDownload retry = new UpdateDownload();
        CountDownLatch readyToCommit = new CountDownLatch(1);
        CompletableFuture<Boolean> canCommit = CompletableFuture.supplyAsync(() -> {
            readyToCommit.countDown();
            return first.awaitCommit();
        });

        assertTrue(readyToCommit.await(5, TimeUnit.SECONDS));
        assertTrue(first.cancel());
        first.allowCommit(() -> fail("A cancelled download must not show Installing"));
        assertFalse(canCommit.get(5, TimeUnit.SECONDS));
        assertTrue(first.cancelled.get());

        retry.allowCommit(() -> { });
        assertTrue(CompletableFuture.supplyAsync(retry::awaitCommit).get(5, TimeUnit.SECONDS));
        assertFalse(retry.cancelled.get());
    }

    @Test public void installingBannerPrecedesCommitAndRejectsLateCancel() throws Exception {
        UpdateDownload download = new UpdateDownload();
        AtomicBoolean installing = new AtomicBoolean();
        CountDownLatch readyToCommit = new CountDownLatch(1);
        CompletableFuture<Boolean> canCommit = CompletableFuture.supplyAsync(() -> {
            readyToCommit.countDown();
            return download.awaitCommit() && installing.get();
        });

        assertTrue(readyToCommit.await(5, TimeUnit.SECONDS));
        download.allowCommit(() -> installing.set(true));
        assertFalse(download.cancel());
        assertTrue(canCommit.get(5, TimeUnit.SECONDS));
    }
}
