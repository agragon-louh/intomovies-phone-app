package com.intomovies.app;

import static org.junit.Assert.*;

import org.junit.Test;

public class RecoveryTest {
    @Test public void retryOnlySiteDocumentOutages() {
        assertTrue(OfflineOverlay.retryHttpError(true, "GET", 500));
        assertTrue(OfflineOverlay.retryHttpError(true, "GET", 503));
        assertFalse(OfflineOverlay.retryHttpError(false, "GET", 503));
        assertFalse(OfflineOverlay.retryHttpError(true, "GET", 404));
        assertFalse(OfflineOverlay.retryHttpError(true, "POST", 502));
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
