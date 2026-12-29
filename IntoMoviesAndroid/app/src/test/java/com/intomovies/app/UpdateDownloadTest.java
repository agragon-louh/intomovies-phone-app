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
    @Test public void deferredInstallerResultsBelongToOneSessionAndOnlyPromptOnce() {
        assertFalse(Updater.acceptsInstallResult(-1, -1, true, false));
        assertFalse(Updater.acceptsInstallResult(42, 41, false, false));
        assertTrue(Updater.acceptsInstallResult(42, 42, true, false));
        assertFalse(Updater.acceptsInstallResult(42, 42, true, true));
        assertTrue(Updater.acceptsInstallResult(42, 42, false, true));
        assertFalse(Updater.acceptsInstallResult(-1, 42, true, false));
    }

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
        first.ready(8);
        first.allowCommit(true, () -> fail("A cancelled download must not show Installing"));
        assertFalse(canCommit.get(5, TimeUnit.SECONDS));
        assertTrue(first.cancelled.get());

        retry.ready(9);
        retry.allowCommit(true, () -> { });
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
        download.ready(3);
        download.allowCommit(true, () -> installing.set(true));
        assertFalse(download.cancel());
        assertTrue(canCommit.get(5, TimeUnit.SECONDS));
    }

    @Test public void installWaitsForBothACompleteDownloadAndForegroundOutsideVideo() {
        UpdateDownload d = new UpdateDownload();
        assertFalse(d.isReady());
        d.allowCommit(true, () -> fail("The file is incomplete"));
        assertFalse(d.acceptsStatus(7));
        d.ready(8);
        d.allowCommit(false, () -> fail("Do not install during playback"));
        assertTrue(d.isReady());
        assertFalse(d.acceptsStatus(7));
        assertFalse(d.acceptsStatus(8));
        assertFalse(d.acceptsStatus(-1));
        d.allowCommit(true, () -> { });
        assertFalse(d.isReady());
        assertTrue(d.awaitCommit());
        assertTrue(d.acceptsStatus(8));
        assertFalse(d.acceptsStatus(7));
        assertFalse(d.acceptsStatus(-1));
        d.allowCommit(true, () -> fail("Do not install twice"));
    }

    @Test public void aReplacedOfferCanCancelWhileWaitingToExitFullscreen() {
        UpdateDownload d = new UpdateDownload();
        d.ready(4);
        d.allowCommit(false, () -> fail("Still in fullscreen"));
        assertTrue(d.cancel());
        assertFalse(d.isReady());
        d.allowCommit(true, () -> fail("The old release was replaced"));
        assertFalse(d.awaitCommit());
    }
}
