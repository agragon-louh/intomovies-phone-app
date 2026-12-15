# Mini-player on Android Home

Proposal for phones and tablets, based on v1.2.6 (`ec303de`).

Press Home or swipe home during a playing fullscreen movie and keep watching
in Android Picture-in-Picture (PiP). Keep the same WebView, stream, playback
position and subtitle selection. Use Android's window controls to move, expand
or dismiss the movie. No second player or overlay permission is needed.

## Proposed behavior

| User action | Expected result |
| --- | --- |
| Go Home while playing fullscreen | One floating video continues with uninterrupted sound. Hide app controls, lock button, badges and update prompts. |
| Expand the window | Return to the same fullscreen session with controls and the previous lock state restored. No reload or second audio track. |
| Close or swipe away the window | All frames fall silent. Reopening the app must not unexpectedly restart playback. |
| Go Home while paused, ended, browsing or watching inline | No floating window. Pause any background media. |
| Go Home on TV, with PiP disabled or on an unsupported device | Leave normally and silence playback. No prompt or crash. |
| Press Back | Keep the current controls and fullscreen exit behavior. |

## Work in order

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

## Separate decision for inline video

If Home should also work before the viewer taps fullscreen, first prototype
isolating the active embedded video from the watch page. A successful prototype
shows only the film, preserves playback and restores the page and scroll
position on expansion. Simply removing the fullscreen check risks shrinking
the entire website. Defer custom playback buttons and in-app floating video
while browsing to separate requests.
