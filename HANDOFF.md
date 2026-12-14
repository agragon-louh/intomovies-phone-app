# Handoff

Where the work stands, so any session (or person) can pick it up. Newest state only; history is
in Git. **Updated: 15 Dec 2026.**

## The app in one line
An Android app (phones, tablets, Android TV) that shows intomovies.vercel.app in a locked-down
WebView. The website is the owner's brother's; this repo never changes it.

## Now
- **Version:** 1.1 (versionCode 2). Working toward v1.2: a good Android TV experience.
- **Main branch of work:** `bigger-features-pip-tv-updates`. Last code commit `f52881f`; the
  commits after it are documents only. Nothing is pushed since `3aff78b`. `origin` is a **public** GitHub repo.
- **Plan:** `IntoMoviesAndroid/ROADMAP-v1.2.md`. Read the section "Revised after the TV test"
  first; it replaces the older items below it.
- **Rule for v1.2:** the site has its own TV mode now. The site drives the TV experience; the
  app only helps it.

## In progress
- **Builder session "v1.2: follow the site's own TV mode"** (Sonnet), branch
  `claude/adoring-heisenberg-d21d01`, not merged. V12-A to V12-D are built in four commits
  (`30429a0`, `c0140e4`, `7b1faad`, `f35c56d`); its build and tests pass by its own report.
  - V12-A: site's TV mode on automatically on a TV, switch hidden (`tvboot.js`).
  - V12-B: the app's own highlight (`tvnav.js`) does nothing while the site's TV mode is on.
    Back closes the site's search dialog or its fullscreen first (`BackKeys`).
  - V12-C: page laid out 1920 wide on a TV (`MainActivity.TV_PAGE_WIDTH`, one number to tune).
  - V12-D: Android's keyboard no longer covers the whole screen (`KeyboardWebView`).
- **Reviewed 15 Dec (read-only) + 5 review fixes added on the same branch (`3aef573`), ready for final review and merge.** Branch tip `3aef573`:
  - Earlier fixes (`19833d7`, `8437b34`): holding OK for the pointer no longer presses the highlighted item; `tvboot.js` watches only `<head>`.
  - Latest fixes (`3aef573`): fullscreen media-key relay works when the site fullscreens `<section class="player-shell">`; `.tv-player-controls` is hidden and blurred during native fullscreen; TV subtitles and seek badge scale with `vh`/`vw` for `1920` layout width; `tvnav.js` stops its 400 ms watcher inside `stepAside()`; TV update banner sits at the top (clear of the site's bottom `.tv-remote-hint`).
- **Waiting on the owner:** a final review / yes to merge `claude/adoring-heisenberg-d21d01` into `bigger-features-pip-tv-updates` and build the test APK; then the owner tests on the TV.
- **Known gap:** in the site's TV mode, pressing Up from the top of the page doesn't jump into the top update banner; it takes the highlight when it first appears.
- **Hand checks for that TV test:** opens in TV mode with no switch; each arrow press moves the highlight once; search grid, server picker and fullscreen button work with arrows and OK; top player controls hide in fullscreen and OK / Left / Right / Back work; Back closes search and fullscreen before leaving the page; 6 posters per row at a readable size; player buttons and subtitles look well-sized at 1920 width; keyboard stays at the bottom.

## Next
1. Review `claude/adoring-heisenberg-d21d01` (`3aef573`), merge into `bigger-features-pip-tv-updates` on the owner's OK, and build `app-release.apk`.
2. Session 2 (Builder, Opus, then a Security look): V12-E microphone in the site's search, plus a verification test for K11-13 (the main-frame block itself landed in `f52881f`).
3. Owner tries the Google TV phone app as a remote (V12-06, no code).
4. Held for v1.3: own phone remote, native video player, the remaining K11 items.

## Tested and not tested
- **Passing at `3aef573` (`claude/adoring-heisenberg-d21d01`):** `gradlew testDebugUnitTest assembleRelease` (32 unit tests, none skipped) and 24 Node tests (`node --test app/src/test/js/tvboot.test.js app/src/test/js/tvnav.test.js app/src/test/js/player.test.js`).
- **Passing at `f52881f` (`bigger-features-pip-tv-updates`):** 23 unit tests + 15 Node tests + `assembleRelease`.
- **On the TV (TCL 55C6K):**
  - v1.1 TV fixes: playback good, smooth; slight 24 fps judder on some films, judged fine.
  - Highlight build of 14 Dec: **not good**. Two modes, search unusable in TV mode, zoomed in,
    keyboard full screen. Causes are in the roadmap's revised section.
- **Never run on a device:** everything in the in-progress session.

## Files not committed (on purpose)
- `IntoMoviesAndroid/KNOWN_ISSUES-v1.1.md`, `IntoMoviesAndroid/REVIEW-v1.2-session1.md`,
  `IntoMoviesAndroid/ROADMAP-v1.2.md`: they describe an unfixed security item (K11-13), and the
  repo is public. Commit them after K11-13 is fixed, or keep them local.

## Things a newcomer must know
- **JDK:** this PC has JDK 22 only (the project targets 17); builds pass with it.
- **APK for testing:** `IntoMoviesAndroid/app/build/outputs/apk/release/app-release.apk`.
  Install with `adb install -r`. Same key and version as the installed app, so it installs over it.
- **Signing:** release builds use this PC's debug key. Build updates on this PC only.
- **Site facts change.** The app relies on the site's class names (`tv-mode`, `.tv-mode-toggle`,
  `.poster-button`, `.search-box`, `.player`). Download the live site and check before building
  on them; the site was redesigned once already during v1.2.
- **How the owner works:** tests by hand on the TV, wants plain words and short replies, ease of
  use first. Reviews and fixes are separate sessions; never push or merge without being asked.
- **Asked of the brother (14 Dec):** warn before renaming the classes above; a Refresh button in
  TV mode would be welcome.
