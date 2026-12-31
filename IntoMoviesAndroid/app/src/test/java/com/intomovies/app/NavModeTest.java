package com.intomovies.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class NavModeTest {
    @Test public void expandedTvPlaybackKeepsItsOwnPointerAcrossCustomViewChanges() {
        NavMode.Remote remote = new NavMode.Remote();
        remote.onViewChanged(false, true);
        assertTrue(remote.inVideo());
        remote.current().okDown(0, null);
        assertTrue(remote.current().tick(1000));
        remote.current().okUp(null);
        remote.onViewChanged(true, true);
        assertEquals(NavMode.Mode.POINTER, remote.current().mode());
        remote.current().okDown(1500, null);
        remote.onViewChanged(false, true);
        assertEquals(NavMode.OkUp.NONE, remote.current().okUp(null));
        assertTrue(remote.inVideo());
        assertEquals(NavMode.Mode.POINTER, remote.current().mode());
        remote.onViewChanged(false, false);
        assertFalse(remote.inVideo());
        assertEquals(NavMode.Mode.HIGHLIGHT, remote.current().mode());
        remote.onViewChanged(true, false);
        assertEquals(NavMode.Mode.HIGHLIGHT, remote.current().mode());
    }

    @Test public void browsingPointerReturnsOnlyAfterTheExpandedPlayerCloses() {
        NavMode.Remote remote = new NavMode.Remote();
        remote.current().okDown(0, null);
        assertTrue(remote.current().tick(1000));
        remote.current().okUp(null);
        remote.onViewChanged(true, false);
        remote.onViewChanged(false, true);
        assertEquals(NavMode.Mode.HIGHLIGHT, remote.current().mode());
        remote.onViewChanged(false, false);
        assertEquals(NavMode.Mode.POINTER, remote.current().mode());
    }

    @Test public void okCannotActivateABannerThatAppearsDuringThePress() {
        NavMode m = new NavMode();
        Object web = new Object(), update = new Object();
        m.okDown(1000, web);
        assertFalse(m.canFocusBanner(m.focusGeneration()));
        assertEquals(NavMode.OkUp.NONE, m.okUp(update));
        m.okDown(1300, update);
        assertEquals(NavMode.OkUp.TAP, m.okUp(update));
        m.okDown(1500, update);
        assertEquals(NavMode.OkUp.NONE, m.okUp(web));
    }

    @Test public void aLaterKeyOrPageChangeInvalidatesAnOutstandingBannerRequest() {
        NavMode m = new NavMode();
        long up = m.focusGeneration();
        assertTrue(m.canFocusBanner(up));
        m.invalidateFocus();
        assertFalse(m.canFocusBanner(up));
        long down = m.focusGeneration();
        m.pageStarted();
        assertFalse(m.canFocusBanner(down));
        long next = m.focusGeneration();
        m.cancelHold();
        assertFalse(m.canFocusBanner(next));
    }

    @Test public void siteTvModeIsNeverAnEmptyPage() {
        NavMode m = new NavMode();
        for (int i = 0; i < 10; i++) assertEquals(NavMode.Poll.NONE, m.onPoll(NavMode.SITE_TV));
        assertEquals(NavMode.Mode.HIGHLIGHT, m.mode());
        assertTrue(m.siteTv());
    }

    @Test public void siteTvModeKeepsTheOkHoldAndTapLogic() {
        NavMode m = new NavMode();
        m.assumeSiteTv(true);
        m.okDown(0, null);                       // a short press is still a tap, replayed on release
        assertEquals(NavMode.OkUp.TAP, m.okUp(null));
        m.okDown(0, null);                       // a 1 s hold switches to the pointer and sends nothing
        assertTrue(m.tick(1000));
        assertEquals(NavMode.Mode.POINTER, m.mode());
        assertEquals(NavMode.OkUp.HOLD_END, m.okUp(null));
        assertTrue(m.siteTv());
    }

    @Test public void anAutoPointerHandsBackWhenTheSiteTvModeAppears() {
        NavMode m = new NavMode();
        m.onPoll(0); m.onPoll(0);
        assertEquals(NavMode.Poll.TO_POINTER, m.onPoll(0));
        assertEquals(NavMode.Poll.TO_HIGHLIGHT, m.onPoll(NavMode.SITE_TV));
    }

    @Test public void aHandPickedPointerStaysWhenTheSiteTvModeAppears() {
        NavMode m = new NavMode();
        m.okDown(0, null); m.tick(1000); m.okUp(null);
        assertEquals(NavMode.Poll.NONE, m.onPoll(NavMode.SITE_TV));
        assertEquals(NavMode.Mode.POINTER, m.mode());
    }

    @Test public void startsInHighlight() {
        assertEquals(NavMode.Mode.HIGHLIGHT, new NavMode().mode());
    }

    @Test public void shortOkIsATap() {
        NavMode m = new NavMode();
        m.okDown(0, null);
        assertFalse(m.holdDue(999));
        assertEquals(NavMode.OkUp.TAP, m.okUp(null));
        assertEquals(NavMode.Mode.HIGHLIGHT, m.mode());
    }

    @Test public void holdingOkForASecondSwitchesBothWays() {
        NavMode m = new NavMode();
        m.okDown(0, null);
        assertTrue(m.holdDue(1000));
        assertTrue(m.tick(1000));
        assertEquals(NavMode.Mode.POINTER, m.mode());
        assertEquals(NavMode.OkUp.HOLD_END, m.okUp(null));   // the release is not a tap
        m.okDown(5000, null);
        assertTrue(m.tick(6000));
        assertEquals(NavMode.Mode.HIGHLIGHT, m.mode());
    }

    @Test public void aHoldSwitchesOnlyOncePerPress() {
        NavMode m = new NavMode();
        m.okDown(0, null);
        assertTrue(m.tick(1000));
        assertFalse(m.tick(2500));
        assertEquals(NavMode.Mode.POINTER, m.mode());
    }

    @Test public void keyRepeatsDoNotRestartTheClock() {
        NavMode m = new NavMode();
        m.okDown(0, null);
        m.okDown(300, null);   // auto-repeat
        assertTrue(m.holdDue(1000));
    }

    @Test public void upWithoutDownDoesNothing() {
        assertEquals(NavMode.OkUp.NONE, new NavMode().okUp(null));
    }

    @Test public void cancelledHoldNeverFires() {
        NavMode m = new NavMode();
        m.okDown(0, null);
        m.cancelHold();
        assertFalse(m.tick(5000));
        assertEquals(NavMode.OkUp.NONE, m.okUp(null));
    }

    @Test public void emptyPageFallsBackToPointerAfterThreePolls() {
        NavMode m = new NavMode();
        assertEquals(NavMode.Poll.NONE, m.onPoll(0));
        assertEquals(NavMode.Poll.NONE, m.onPoll(0));
        assertEquals(NavMode.Poll.TO_POINTER, m.onPoll(0));
        assertEquals(NavMode.Mode.POINTER, m.mode());
    }

    @Test public void aMissingScriptCountsAsEmpty() {
        NavMode m = new NavMode();
        m.onPoll(-1); m.onPoll(-1);
        assertEquals(NavMode.Poll.TO_POINTER, m.onPoll(-1));
    }

    @Test public void anItemInBetweenResetsTheCount() {
        NavMode m = new NavMode();
        m.onPoll(0); m.onPoll(0);
        assertEquals(NavMode.Poll.NONE, m.onPoll(5));
        assertEquals(NavMode.Poll.NONE, m.onPoll(0));
        assertEquals(NavMode.Mode.HIGHLIGHT, m.mode());
    }

    @Test public void automaticFallbackComesBackWhenItemsAppear() {
        NavMode m = new NavMode();
        m.onPoll(0); m.onPoll(0); m.onPoll(0);
        assertTrue(m.wantsPolls());
        assertEquals(NavMode.Poll.TO_HIGHLIGHT, m.onPoll(4));
        assertEquals(NavMode.Mode.HIGHLIGHT, m.mode());
    }

    @Test public void automaticPointerKeepsThePressUntilReleaseWhenItemsAppear() {
        for (int count : new int[]{4, NavMode.SITE_TV}) {
            NavMode m = new NavMode();
            m.onPoll(0); m.onPoll(0); m.onPoll(0);
            m.okDown(100, null);
            assertEquals(NavMode.Poll.NONE, m.onPoll(count));
            assertEquals(NavMode.Mode.POINTER, m.mode());
            assertEquals(NavMode.OkUp.TAP, m.okUp(null));
            assertEquals(NavMode.Poll.TO_HIGHLIGHT, m.onPoll(count));
        }
    }

    @Test public void automaticFallbackCannotStealAHighlightPress() {
        NavMode m = new NavMode();
        m.onPoll(0); m.onPoll(0);
        m.okDown(100, null);
        assertEquals(NavMode.Poll.NONE, m.onPoll(0));
        assertEquals(NavMode.Mode.HIGHLIGHT, m.mode());
        assertEquals(NavMode.OkUp.TAP, m.okUp(null));
        assertEquals(NavMode.Poll.TO_POINTER, m.onPoll(0));
    }

    @Test public void aModeChosenByHandIsNotOverriddenByPolls() {
        NavMode m = new NavMode();
        m.okDown(0, null); m.tick(1000); m.okUp(null);             // viewer chose the pointer
        assertFalse(m.wantsPolls());
        assertEquals(NavMode.Poll.NONE, m.onPoll(4));
        assertEquals(NavMode.Mode.POINTER, m.mode());
    }

    @Test public void newPageRestartsTheEmptyCount() {
        NavMode m = new NavMode();
        m.onPoll(0); m.onPoll(0);
        m.pageStarted();
        assertEquals(NavMode.Poll.NONE, m.onPoll(0));
    }

    @Test public void fullscreenHasAnIndependentPointerAndDropsUnfinishedPresses() {
        NavMode page = new NavMode(), video = new NavMode();
        video.okDown(0, null);
        assertTrue(video.tick(1000));
        assertEquals(NavMode.OkUp.HOLD_END, video.okUp(null));
        assertEquals(NavMode.Mode.POINTER, video.mode());
        assertEquals(NavMode.Mode.HIGHLIGHT, page.mode());
        video.okDown(2000, null);
        video.reset();
        assertFalse(video.tick(3000));
        assertEquals(NavMode.OkUp.NONE, video.okUp(null));
        assertEquals(NavMode.Mode.HIGHLIGHT, video.mode());
    }
}
