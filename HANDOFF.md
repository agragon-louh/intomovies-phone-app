# Handoff

Where the work stands, so any session (or person) can pick it up. Newest state only; history is
in Git. **Updated: 15 Dec 2026.**

## The app in one line
An Android app (phones, tablets, Android TV) that shows intomovies.vercel.app in a locked-down
WebView. The website is the owner's brother's; this repo never changes it.

## Now
- **Version:** 1.2 (versionCode 3).
- **Current branch:** `main` (pushed to `origin` with GitHub release `v1.2` / `IntoMovies.apk` and live `updates-repo/update.json`). `origin` is a **public** GitHub repo.
- **Plan:** `IntoMoviesAndroid/ROADMAP-v1.2.md`. Read the section "Revised after the TV test"
  first; it replaces the older items below it.
- **Rule for v1.2:** the site has its own TV mode now. The site drives the TV experience; the
  app only helps it.

## In progress
- **TV UX overhaul, predictive search, V12-E voice search, and blind-review fixes merged locally into `main`:**
  - Watch-page D-pad order (`tvboot.js`): opens on Middle Play (`.big-play`), Down from `.back-button` or header jumps straight to `.big-play` (then Down steps through Season → Episode → Bottom Play → My List, and Up from `.big-play` returns to `.back-button`). Clicking Play on TV now auto-enters fullscreen cleanly; Back returns to the watch page and restores focus to the watch controls; `MainActivity.handleBack()` guards against rapid double-Back skips, and leaving the app at root (`BackKeys.shouldExit`) requires pressing Back twice within 2 seconds (`"Press Back again to exit"` toast).
  - Server bar hidden while playing & fullscreen (`player.js`): hydration-proof `MutationObserver` in `<head>` + `syncEmbedWaveUi()` forces `.emb-bar` / `.emb-badge` hidden on `play`/`playing` (including direct `<video>` frames on `embedwave.cc`) and fullscreen, resets `im-playing` cleanly on child `pagehide` / source detach (`playingChildSource`), and preserves active `imPlaying` state across `imFsQuery` retries.
  - Netflix-style TV fullscreen player (`player.js`, `MainActivity`, `MediaKeys`): no `TvCursor` dot in fullscreen; **any** remote navigation/media/Menu/Info/Captions press while the OSD is hidden wakes the bottom OSD settings bar first (with Play/Pause highlighted and zero unintended play/pause/seek side effects, auto-hiding cleanly after 5s while playing and cleaning up if `<video>` unmounts), and subsequent presses operate `↺ 15s`, `▶ Play`/`⏸ Pause`, `15s ↻`, `CC` subtitle selection, playback speed, timeline scrub, or `⛶ Exit` fullscreen; on players with a built-in multi-subtitle menu (Cinesrc), clicking `CC` opens Cinesrc's full language/subtitle picker anchored cleanly on-screen with D-pad Up/Down/Right/Left/OK/Back navigation (falling back to the `<video>` text-track list on other players and preserving `'hidden'` track mode so captions don't duplicate); Back closes an open subtitle menu or OSD first before leaving fullscreen (`pagehide`, `osdChildSource`, and child-state-carrying `imFsQuery` keep nested state intact without delayed wipes); TV subtitles (including native `<track>`, Video.js, and Cinesrc) are pinned unconditionally to very bottom-center (`2.5vh`, lifting cleanly when the OSD opens); actually-visible **Skip Intro** and **Next Episode** prompts are auto-highlighted so pressing OK activates them immediately.
  - Bottom-keyboard & predictive search (`tvboot.js`, `player.js`, `MainActivity`, `KeyboardWebView`, `Updater`): observes `document.body` so the TV portal search dialog becomes a slim top search bar + bottom Android keyboard (`KeyboardWebView`), strips permanent `"Search: <keyword>"` suffix text from the `.tv-search` header button (keeping the typed text inside `.im-search-input`), lets the user exit the soft keyboard to predictive recommendations via Up/Down/Enter or IME dismissal (`WindowInsets.Type.ime()` on API 30+ and `KeyboardWebView.onKeyPreIme` fallback on API 26–29), lets Right on recommendations move to `Done` and Up from index 0 re-open the keyboard, and pushes `refresh` below any visible TV update banner (`Updater.setBannerInsetListener`); typing 2+ chars on **both TV and phone** fetches predictive title matches from `/api/tmdb` and AniList with local fallback; phone adds `ime()` insets + `visualViewport` repositioning and dynamic landscape height clamping; picking a suggestion or closing Search waits for the updated grid before focusing that title on TV.
  - Voice search / microphone (`VoiceBridge.java`, `MainActivity`, `tvboot.js`, `player.js`, `AndroidManifest.xml`): defaults to **Speech Recognition and Synthesis from Google** (`com.google.android.tts`, via `<queries>` + `queryIntentActivities` with default recognizer fallback) via locked-down `WebMessageListener` (`imVoice`, top frame of `https://intomovies.vercel.app` only, command `"mic"` only), adds a `Voice` button on TV (with zero keyboard-flash polling) and places an inline mic button inside `.search-box` on phone so narrow headers don't crowd; places the recognized text in the search field with predictive suggestions shown without auto-searching so you can edit mistakes before confirming.
  - Phone fullscreen & pointer polish (`player.js`, `FullscreenTouchUi.java`, `MainActivity`, `TvCursor`): fixes multi-touch hold cleanup, `setFullscreen(false)` `stopHold()` cleanup, and quick-drag (`moved`) false double-tap seeks; portrait `embedwave.cc` top gap while playing; `onExitFullscreen()` / `onEnterPip()` `unlockNow` + `levelBadge` + scale cleanup; PiP brightness reset & restore on return; multi-tap seek lock suppression; physical LTR `Gravity.LEFT` lock button + hint layout across RTL locales and right-edge cutout padding in reverse landscape; `TvCursor.cancelActive()` on `onPause()`; `WeakReference`-backed `BlockSwClient` preventing `ServiceWorkerControllerCompat` activity leaks; and registering `Updater` banner listeners before `onCreate()` so cached updates always receive focus on TV.
- **Waiting on the owner:** uninstall the old debug-signed build once on your TCL TV and phone, install the release-signed `v1.2` (`IntoMoviesAndroid/app/build/outputs/apk/release/app-release.apk` or via GitHub release), and test before sharing with friends.
- **Known gap:** in the site's TV mode, pressing Up from the top of the page doesn't jump into the top update banner; it takes the highlight when it first appears.

## Next
1. Owner tests `app-release.apk` on the TCL TV and phone (watch-page order, server bar hide, Netflix OSD first-click highlight & no cursor, bottom-keyboard search, and mic).
2. Security look at `VoiceBridge` (`imVoice`) + add a verification test for K11-13 (the main-frame block itself landed in `f52881f`).
3. Owner tries the Google TV phone app as a remote (V12-06, no code).
4. Held for v1.3: own phone remote, native video player, the remaining K11 items.

## Tested and not tested
- **Passing on `main`:** `gradlew testDebugUnitTest assembleRelease` (37 JVM unit tests, none skipped) and 36 Node tests (`node --test app/src/test/js/tvboot.test.js app/src/test/js/tvnav.test.js app/src/test/js/player.test.js`).
- **On the TV (TCL 55C6K):**
  - v1.1 TV fixes: playback good, smooth; slight 24 fps judder on some films, judged fine.
  - Highlight build of 14 Dec: **not good** (replaced by site TV mode + current build).
- **Ready for device testing (built on `main` & published as `v1.2`):** `app-release.apk` (`402,157` bytes).

## Files not committed (on purpose)
- `IntoMoviesAndroid/KNOWN_ISSUES-v1.1.md`, `IntoMoviesAndroid/REVIEW-v1.2-session1.md`,
  `IntoMoviesAndroid/ROADMAP-v1.2.md`: they describe an unfixed security item (K11-13), and the
  repo is public. Commit them after K11-13 is fixed, or keep them local.

## Things a newcomer must know
- **JDK:** this PC has JDK 22 only (the project targets 17); builds pass with it.
- **APK for testing:** `IntoMoviesAndroid/app/build/outputs/apk/release/app-release.apk`.
  Because `v1.2` switched from the debug key to the dedicated release key, uninstall the previous debug-signed build once on your existing TV/phone before installing this APK (subsequent release updates upgrade in place).
- **Signing:** release builds use `%USERPROFILE%\.android\intomovies-release.jks` via gitignored `IntoMoviesAndroid/keystore.properties` (falls back to debug if absent). **Back up both `%USERPROFILE%\.android\intomovies-release.jks` and `IntoMoviesAndroid\keystore.properties` safely** so you can sign future OTA updates.
- **Site facts change.** The app relies on the site's class names (`tv-mode`, `.tv-mode-toggle`,
  `.poster-button`, `.search-box`, `.player`). Download the live site and check before building
  on them; the site was redesigned once already during v1.2.
- **How the owner works:** tests by hand on the TV, wants plain words and short replies, ease of
  use first. Reviews and fixes are separate sessions; never push or merge without being asked.
- **Asked of the brother (14 Dec):** warn before renaming the classes above; a Refresh button in
  TV mode would be welcome.
