package com.intomovies.app;

import static org.junit.Assert.*;

import org.junit.Test;

public class RecoveryTest {
    @Test public void pipNeedsPlayingMediaDuringTheFullscreenEpisodeHandoff() {
        assertTrue(MainActivity.pipEligible(true, false, false, false));
        assertFalse(MainActivity.pipEligible(true, true, false, false));
        assertFalse(MainActivity.pipEligible(false, true, false, false));
        assertTrue(MainActivity.pipEligible(false, true, true, false));
        assertTrue(MainActivity.pipEligible(false, false, true, false));
        assertFalse(MainActivity.pipEligible(false, false, true, true));
        assertFalse(MainActivity.pipEligible(false, false, false, false));
    }

    @Test public void rendererExitReleasesLandscapeInBothPhoneFullscreenModes() {
        assertTrue(MainActivity.restoreOrientationOnRendererExit(false, true, false));
        assertTrue(MainActivity.restoreOrientationOnRendererExit(false, false, true));
        assertTrue(MainActivity.restoreOrientationOnRendererExit(false, true, true));
        assertFalse(MainActivity.restoreOrientationOnRendererExit(false, false, false));
        assertFalse(MainActivity.restoreOrientationOnRendererExit(true, true, false));
    }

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
        assertFalse(checks.finish(false, 300102));
        assertTrue(checks.start(300103));
    }

    @Test public void catalogueRetriesDuringAnOfflineCheckRequestOneFollowUpOnlyOnFailure() {
        Updater.CheckSchedule checks = new Updater.CheckSchedule();
        assertTrue(checks.start(100));
        assertFalse(checks.start(101, true));
        assertFalse(checks.start(102, true));
        assertTrue(checks.finish(false, 103));
        assertTrue(checks.start(104));
        assertFalse(checks.finish(false, 105));

        assertTrue(checks.start(106));
        assertFalse(checks.start(107, true));
        assertFalse(checks.finish(true, 108));
        assertFalse(checks.start(109, true));
        assertTrue(checks.start(300108));
        assertFalse(checks.finish(false, 300109));
    }

    @Test public void explicitRetryDuringAFollowUpSurvivesTheAutomaticRetryLimit() {
        Updater.CheckSchedule checks = new Updater.CheckSchedule();
        assertTrue(checks.start(0));
        assertFalse(checks.start(1, true));
        assertTrue(checks.finish(false, 2, false, false));
        assertTrue(checks.start(3));
        assertFalse(checks.start(4, true));
        assertFalse(checks.start(5, true));
        assertTrue(checks.finish(false, 6, false, true));
        assertTrue(checks.start(7));
        assertFalse(checks.finish(false, 8, false, true));

        assertTrue(checks.start(9));
        assertTrue(checks.finish(false, 10, true, false));
        assertTrue(checks.start(11));
        assertFalse(checks.finish(false, 12, true, true));
    }

    @Test public void aStagedDownloadWaitsForFreshReleaseDataAndExpiresAfterAnHour() {
        Updater.CheckSchedule checks = new Updater.CheckSchedule();
        assertFalse(checks.fresh(0));
        assertTrue(checks.start(0));
        checks.finish(true, 100);
        assertTrue(checks.fresh(300099));
        assertFalse(checks.fresh(300100));
        assertTrue(checks.start(300100));
        assertFalse(checks.fresh(300101));
        checks.finish(false, 300102);
        assertFalse(checks.fresh(300103));
        assertTrue(checks.start(300104));
        checks.finish(true, 300105);
        assertTrue(checks.fresh(300105));
        assertTrue(Updater.recentRequest(3600000));
        assertFalse(Updater.recentRequest(3600001));
        assertFalse(Updater.recentRequest(-1));
    }

    @Test public void aPendingInstallerPromptShowsFeedCheckProgressAndCanRetryOfflineFailure() {
        Updater.CheckSchedule checks = new Updater.CheckSchedule();
        assertEquals(0, checks.confirmationMessage(true));
        assertTrue(checks.start(0));
        checks.finish(true, 1);
        assertFalse(checks.start(300000));
        assertEquals(0, checks.confirmationMessage(true));
        assertTrue(checks.start(360000));
        assertEquals(R.string.update_checking, checks.confirmationMessage(true));
        assertEquals(0, checks.confirmationMessage(false));
        assertFalse(checks.start(360001, true));
        assertTrue(checks.finish(false, 360002));
        assertTrue(checks.start(360003));
        assertEquals(R.string.update_checking, checks.confirmationMessage(true));
        assertFalse(checks.finish(false, 360004));
        assertEquals(R.string.update_check_failed, checks.confirmationMessage(true));
        assertEquals(0, checks.confirmationMessage(false));
        assertTrue(checks.start(360005, true));
        assertEquals(R.string.update_checking, checks.confirmationMessage(true));
        checks.finish(true, 360006);
        assertEquals(0, checks.confirmationMessage(true));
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

    @Test public void installerConfirmationMustStillMatchTheCodeAndApkWeDownloaded() {
        Updater.Update offer = release(2);
        assertTrue(offer.sameRelease(offer.code, offer.apk));
        assertFalse(offer.sameRelease(offer.code - 1, offer.apk));
        assertFalse(offer.sameRelease(offer.code, offer.apk + ".old"));
        assertFalse(offer.sameRelease(offer.code, null));
    }

    private static Updater.Update release(int increment) {
        Updater.Update u = new Updater.Update();
        u.code = BuildConfig.VERSION_CODE + increment;
        u.apk = RemoteConfig.APK_PREFIX + u.code + "/IntoMovies.apk";
        return u;
    }
}
