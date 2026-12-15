# Mini-player on Android Home

Proposal for phones and tablets, based on v1.2.6 (`ec303de`).

Press Home or swipe home during a playing fullscreen movie and keep watching
in Android Picture-in-Picture (PiP). Keep the same WebView, stream, playback
position and subtitle selection. Use Android's window controls to move, expand
or dismiss the movie. No second player or overlay permission is needed.

## Proposed behavior

| User action | Expected result |
| --- | --- |
| Go Home while playing fullscreen | One floating video continues with uninterrupted sound. Hide subtitles, app controls, lock button, badges and update prompts. |
| Expand the window | Return to the same session and original view. Restore the selected subtitles immediately. Off stays off. No reload or second audio track. |
| Close or swipe away the window | All frames fall silent. Reopening the app must not unexpectedly restart playback. |
| Go Home during eligible page-view playback (proposed second phase) | Show the film alone. Expand back to the watch page at the same scroll position. |
| Go Home while paused, ended, browsing or playing a preview | No floating window. Pause any background media. |
| Go Home on TV, with PiP disabled or on an unsupported device | Leave normally and silence playback. No prompt or crash. |
| Press Back | Keep the current controls and fullscreen exit behavior. |

## First priority — hide subtitles only in PiP

The viewer wants a clean mini-player. Keep the selected language, track and
provider preferences intact. No new setting is needed. Apply the same rule to
fullscreen and any future page-view entry.

1. Send PiP mode changes from `MainActivity.onPictureInPictureModeChanged`
   to `player.js`, including nested player frames. Sync newly loaded frames
   and replacement players while PiP is active. Clear temporary overrides on
   expansion, dismissal and navigation, including a return after closing PiP.
2. Hide custom caption layers with PiP-only styles scoped to the player
   (CineSrc, JW, Plyr and Video.js). For native text tracks, first test cue
   styling. If necessary, temporarily switch only showing subtitle or caption
   tracks to hidden. Restore only tracks changed by the app on the same
   media. Leave hidden provider tracks, metadata and stored preferences alone.
   Text permanently embedded in the video pixels cannot be hidden separately.
3. Test with a long cue spanning both transitions, then with new cues while
   minimized. Check native and custom captions, Off, a replaced frame, repeated
   entry and dismissal. Pass when no selectable captions appear in PiP and
   expansion shows the current cue in the original language without a delay
   until the next line, duplicate captions or a playback restart.

## Existing fullscreen behavior and follow-up checks

1. **Check the released app first.** On the A56, try a real embedded movie with
   PiP allowed. Record whether the video reaches native fullscreen, enters PiP,
   keeps playing, expands and closes silently. Repeat with permission disabled.
   The reported website mode conflict may prevent fullscreen. If it does, use a
   controlled fullscreen video fixture to isolate the Android transition and
   repeat with the live provider after the site fix. Keep website changes out
   of this repo. Record each failing step separately, including known issue 3
   in [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

2. **Decide when to enter.** The manifest already opts in. In
   `MainActivity.java`, both `pipParams()` on Android 12+ and `onUserLeaveHint()`
   on Android 8–11 currently use fullscreen as a proxy for playback. Give both
   paths one eligibility rule. Use the visible player's state from `player.js`
   through the existing WebView messaging infrastructure. Verify that phone
   and nested providers actually report it. Refresh on fullscreen entry and
   play, pause, end or server change. Discard stale reports on navigation,
   replacement and fullscreen exit. Keep eligibility during brief buffering
   after play. If state is unavailable on an older WebView, retain today's
   fullscreen fallback until a reliable signal exists. Document that a paused
   video can still shrink in that case.

   **Pass when** both entry paths agree for known states, a hidden preview
   cannot enable PiP, and play immediately followed by Home works.

3. **Check the transition and dismissal.** Trace `onPause()`, PiP mode changes,
   `onStop()` and `onResume()` before changing their ordering. Keep the current
   visible source bounds. Check the fixed 16:9 ratio with wide and 4:3 content.
   Preserve `PAUSE_ALL` for a fully hidden app or failed entry. Confirm it
   reaches nested providers before WebView suspension. Fix reproduced failures
   and cover rapid Home, expand, Home and close in succession.

   **Pass when** the movie continues in PiP, expansion restores the session,
   and dismissal leaves no audible playback for at least ten seconds.

4. **Verify across devices.** Add JVM tests for entry decisions and JS fixtures
   for nested players, stale events and server changes. Run Gradle tests, lint,
   release assembly and the Node suite. Exercise button and gesture navigation
   where available on Android 12+ and the older entry path on Android 8–11.
   Include a tablet, TV exclusion, locked playback, rotation, subtitles and a
   pending update. Record device, WebView version, provider and outcome.
   Mark untested combinations explicitly. Update the README with verified
   behavior and any fallback.

## Second phase recommendation — support page view

Let viewers go straight Home while watching a movie or episode. Require an
intentional play or title selection, a visible primary watch-page player and
confirmed ongoing playback. Exclude trailers, autoplay previews, hidden
servers and ambiguous playback. Keep the fullscreen-only fallback on providers
where the app cannot reliably isolate the player.

Prototype a temporary video-only layout across the active frame chain. Test
that the transition never shows the whole website, forces landscape or reloads
the stream. On expansion restore the watch page, scroll position and captions.
If isolation fails, skip PiP and pause. Verify on the A56 with direct and
nested players before enabling this by default. This recommendation is pending
owner approval.
