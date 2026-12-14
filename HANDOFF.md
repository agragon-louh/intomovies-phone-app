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
- **Builder session "v1.2: follow the site's own TV mode"** (Sonnet, own worktree and branch,
  started 15 Dec): items V12-A to V12-D.
  - V12-A: site's TV mode on automatically on a TV, switch hidden.
  - V12-B: the app's own highlight (`tvnav.js`) steps aside while the site's TV mode is on.
  - V12-C: page laid out about 1920 wide on a TV (it looked zoomed in).
  - V12-D: Android's keyboard no longer covers the whole screen.
- **When it reports:** review its branch (read-only), then ask the owner before merging into
  `bigger-features-pip-tv-updates`, build the APK, and the owner tests on the TV.

## Next
1. Session 2 (Builder, Opus, then a Security look): V12-E microphone in the site's search, and
   K11-13 from `IntoMoviesAndroid/KNOWN_ISSUES-v1.1.md`.
2. Owner tries the Google TV phone app as a remote (V12-06, no code).
3. Held for v1.3: own phone remote, native video player, the remaining K11 items.

## Tested and not tested
- **Passing at `f52881f`:** `gradlew test assembleRelease` (23 unit tests, none skipped) and 15
  Node tests (`node --test app/src/test/js/tvnav.test.js app/src/test/js/player.test.js`).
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
