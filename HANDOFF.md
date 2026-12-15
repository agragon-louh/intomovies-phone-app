# Handoff

Where the work stands, so any session (or person) can pick it up. Newest state only; history is
in Git. **Updated: 15 Dec 2026.**

## The app in one line
An Android app (phones, tablets, Android TV) that shows intomovies.vercel.app in a locked-down
WebView. The website is the owner's brother's; this repo never changes it.

## Now
- **Version:** 1.2.1 (versionCode 4).
- **Current branch:** `main` (local commit ahead of `origin` after `v1.2.1`; not pushed or released yet). `origin` is a **public** GitHub repo.
- **Plan:** `IntoMoviesAndroid/ROADMAP-v1.2.md`. Read the section "Revised after the TV test"
  first; it replaces the older items below it.
- **Rule for v1.2:** the site has its own TV mode now. The site drives the TV experience; the
  app only helps it.

## In progress
- **Subtitle & blind-review hardening committed locally on `main` (11 clean-slate blind review passes -> 0 issues):**
  - Watch-page D-pad order (`tvboot.js`): opens on Middle Play (`.big-play`), Down from `.back-button` or header jumps straight to `.big-play` (then Down steps through Season → Episode → Bottom Play → My List, and Up from `.big-play` returns to `.back-button`). Pressing Up from top of page (and from TV update banner in site `tv-mode`) moves cleanly between the update banner and page content (`__imNavTop`). Clicking Play on TV now auto-enters fullscreen cleanly; Back returns to the watch page, restores focus cleanly (`applyMode` yields to active TV banner), and double-Back within 2 seconds exits (`BackKeys.shouldExit`).
  - Server bar hidden while playing & fullscreen (`player.js`): hydration-proof `MutationObserver` in `<head>` + `syncEmbedWaveUi()` forces `.emb-bar` / `.emb-badge` hidden on `play`/`playing` and fullscreen, resets `im-playing` cleanly on child `pagehide` / detach (`pruneChildSources`), and preserves active `imPlaying` state across `imFsQuery` retries.
  - Netflix-style TV fullscreen player & built-in `CC` subtitle selection (`player.js`, `MainActivity`, `MediaKeys`): restored the built-in TV OSD `CC` track picker (`osdCcPanel`, clamping `ccIndex` if track counts change and scrolling after layout) so selecting `CC` never traps TV remote keys in third-party embed panels, plus a one-time TV migration (`resetCinesrcSubPrefs`) clearing stray `cinesrc-subtitle-preference` / `cinesrc-subtitle-selection:*` keys and resetting `cinesrc_player_settings.preferredSubtitleLanguage` to `'English'`. **Any** remote navigation/media/Menu/Info/Captions press while the OSD is hidden wakes the OSD first with Play highlighted (no accidental side effects), while visible **Skip Intro** / **Next Episode** prompts (including Shadow DOM and video-less wrapper prompts synced by a fullscreen-only `MutationObserver`) are highlighted and activated on OK; Back closes `CC` / OSD before leaving fullscreen. Full Shadow DOM support (`queryAllDeep`, `containsDeep`, `hookShadowRoot`, `composedPath`, Popover Top-Layer fallback when `<video>` itself fullscreens).
  - Bottom-keyboard, voice & predictive search (`tvboot.js`, `player.js`, `MainActivity`, `KeyboardWebView`, `VoiceBridge`): TV search shows `.im-search-bar` + bottom keyboard, allows leaving the keyboard via Up/Down/Enter/IME dismiss to predictive TMDB/AniList suggestions, commits `imVoiceDraft` on phone blur/Enter/Search, pushes `refresh` below TV update banners, and preserves Search/dialog/IME focus when background update checks finish.
  - Offline overlay, pointer & updater reliability (`Updater.java`, `Net.java`, `OfflineOverlay.java`, `TvCursor.java`, `AndroidManifest.xml`, `MainActivity.java`): `OfflineOverlay` traps D-pad inside the overlay and uses `WeakReference`/destroyed guards; `Updater` supports immediate mid-handshake/download HTTP cancellation (`AtomicReference` in `Net.open`), tracks permission dialogs cleanly on teardown, declares `CONFIRM_INSTALL` / `INSTALL_PACKAGE` `<queries>` for Android 11+, persists `"available"` until actual install, and defers `PackageInstaller` confirmation intents (`pendingConfirm`) across background/resume so Android 10+ background-launch blocks don't leave the banner stuck on `INSTALLING`; `TvCursor.tapCenter()` ignores stale cancelled `ACTION_UP` events (`tapGen`).
- **Waiting on the owner:** test the updated `app-release.apk` on TCL TV and phone (or say when ready to bump/push a release).

## Next
1. Owner tests `app-release.apk` on the TCL TV and phone (`CC` subtitle selection, OSD highlight, Skip Intro/Next Episode, Search/Voice, Offline/Updater).
2. Security look at `VoiceBridge` (`imVoice`) + add a verification test for K11-13 (the main-frame block itself landed in `f52881f`).
3. Owner tries the Google TV phone app as a remote (V12-06, no code).
4. Held for v1.3: own phone remote, native video player, the remaining K11 items.

## Tested and not tested
- **Passing on `main`:** `gradlew.bat testDebugUnitTest assembleRelease --no-daemon` (37 JVM unit tests, 0 skipped, 0 failures) and 39 Node tests (`node --test app/src/test/js/tvboot.test.js app/src/test/js/tvnav.test.js app/src/test/js/player.test.js`).
- **Blind review:** 11 clean-slate blind review rounds over Java, JS, Manifest, and Gradle build config; round #11 reported 0 Critical / 0 High / 0 Medium / 0 Low.
- **On the TV (TCL 55C6K):**
  - v1.1 TV fixes: playback good, smooth; slight 24 fps judder on some films, judged fine.
  - Highlight build of 14 Dec: **not good** (replaced by site TV mode + current build).
- **Ready for device testing (local signed release APK on `main`):** `app-release.apk` (`404,421` bytes, V2-signed `CN=IntoMovies`).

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
