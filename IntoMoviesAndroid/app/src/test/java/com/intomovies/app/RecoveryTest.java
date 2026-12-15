package com.intomovies.app;

import static org.junit.Assert.*;

import org.junit.Test;

public class RecoveryTest {
    @Test public void rendererRecoveryReturnsToThePageUnlessItFailsAgainQuickly() {
        String watch = "https://intomovies.vercel.app/?watch=tv-7";
        assertEquals(watch, MainActivity.recoveryPage(watch, 0, 1000));
        assertEquals("https://intomovies.vercel.app/", MainActivity.recoveryPage(watch, 1000, 30999));
        assertEquals(watch, MainActivity.recoveryPage(watch, 1000, 31000));
    }

    @Test public void restoreOnlyRecentSelfUpdateSessionsForTheSameInstalledVersion() {
        String app = "com.intomovies.app";
        assertTrue(Updater.canRestoreConfirmation(5000, 8, 8, app, app, app));
        assertFalse(Updater.canRestoreConfirmation(-1, 8, 8, app, app, app));
        assertFalse(Updater.canRestoreConfirmation(3600001, 8, 8, app, app, app));
        assertFalse(Updater.canRestoreConfirmation(5000, 9, 8, app, app, app));
        assertFalse(Updater.canRestoreConfirmation(5000, 8, 8, app, "other", app));
        assertFalse(Updater.canRestoreConfirmation(5000, 8, 8, app, app, null));
    }

    @Test public void reconnectBeforeTheErrorKeepsOneRetryForTheFailedLoad() {
        OfflineOverlay.Reconnect recovery = new OfflineOverlay.Reconnect();
        recovery.startLoad();
        recovery.network(true, false);
        assertFalse(recovery.canRetry(false, true));
        assertTrue(recovery.canRetry(true, true));
        recovery.retry();
        recovery.network(true, true);
        assertFalse(recovery.canRetry(true, true));
    }

    @Test public void reconnectDuringManualRetryWaitsForTheResult() {
        OfflineOverlay.Reconnect recovery = new OfflineOverlay.Reconnect();
        recovery.retry();
        recovery.network(true, true);
        recovery.startLoad();
        assertFalse(recovery.canRetry(true, false));
        assertTrue(recovery.canRetry(true, true));
        recovery.success();
        assertFalse(recovery.canRetry(true, true));
    }

    @Test public void retryIsCancelledOnNetworkLossAndDoesNotCarryOverFromIdle() {
        OfflineOverlay.Reconnect recovery = new OfflineOverlay.Reconnect();
        recovery.network(true, false);
        recovery.startLoad();
        assertFalse(recovery.canRetry(true, true));
        recovery.network(false, true);
        recovery.network(true, true);
        assertTrue(recovery.canRetry(true, true));
        recovery.network(false, true);
        assertFalse(recovery.canRetry(true, true));
    }

    @Test public void retryOnlySiteDocumentOutages() {
        assertTrue(OfflineOverlay.retryHttpError(true, "GET", 500));
        assertTrue(OfflineOverlay.retryHttpError(true, "GET", 503));
        assertFalse(OfflineOverlay.retryHttpError(false, "GET", 503));
        assertFalse(OfflineOverlay.retryHttpError(true, "GET", 404));
        assertFalse(OfflineOverlay.retryHttpError(true, "POST", 502));
    }

    @Test public void freshLaunchChecksEvenIfThePreviousLaunchJustChecked() {
        Updater.CheckSchedule first = new Updater.CheckSchedule();
        assertTrue(first.start(0));
        first.finish(true, 1000);
        assertFalse(first.start(1001));
        assertTrue(new Updater.CheckSchedule().start(1001));
    }

    @Test public void returningWaitsFiveMinutesFromSuccessAndDoesNotExtendTheWait() {
        Updater.CheckSchedule checks = new Updater.CheckSchedule();
        assertTrue(checks.start(100));
        checks.finish(true, 500);
        assertFalse(checks.start(501));
        assertFalse(checks.start(300499));
        assertTrue(checks.start(300500));
        checks.finish(true, 300700);
        assertFalse(checks.start(600699));
        assertTrue(checks.start(600700));
    }

    @Test public void overlappingResumesShareOneCheckAndOfflineFailureAllowsRetry() {
        Updater.CheckSchedule checks = new Updater.CheckSchedule();
        assertTrue(checks.start(100));
        assertFalse(checks.start(101));
        assertFalse(checks.start(300101));
        checks.finish(false, 300102);
        assertTrue(checks.start(300103));
    }

    @Test public void aSuccessfulRefreshCanWithdrawOrReplaceACachedOffer() {
        Updater.Update old = release(2);
        assertSame(old, old.offerUnlessDismissed(0));
        assertNull(release(0).offerUnlessDismissed(0));
        assertNull(release(1).offerUnlessDismissed(BuildConfig.VERSION_CODE + 1));
        assertFalse(old.sameRelease(null));
        assertFalse(old.sameRelease(release(3)));
        assertTrue(old.sameRelease(release(2)));
        Updater.Update replacement = release(2);
        replacement.apk += ".new";
        assertFalse(old.sameRelease(replacement));
    }

    private static Updater.Update release(int increment) {
        Updater.Update u = new Updater.Update();
        u.code = BuildConfig.VERSION_CODE + increment;
        u.apk = RemoteConfig.APK_PREFIX + u.code + "/IntoMovies.apk";
        return u;
    }
}
