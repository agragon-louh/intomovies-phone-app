# Handoff

Where the work stands, so any session (or person) can pick it up. Newest state only; history is
in Git. **Updated: 15 Dec 2026.**

## The app in one line
An Android app (phones, tablets, Android TV) that shows intomovies.vercel.app in a locked-down
WebView. The website is the owner's brother's; this repo never changes it.

## Now
- Version 1.2.1 (versionCode 4). Working on `tv-subtitle-and-review-fixes` based on `ab61393`.
  The subtitle and search changes are local. No version change, push, merge, tag or publication.
- The Android project is in `IntoMoviesAndroid/`. The current plan is the section "Revised after
  the TV test" of `IntoMoviesAndroid/ROADMAP-v1.2.md`. Keep the site's own TV navigation in charge.
- In the TV fullscreen CC picker, OK applies the selected track or Off and immediately clears
  the picker and controls. Back cancels to the controls. Playback keeps its play/pause state.
  Long focused labels wrap and the rows are reused when moving the highlight.
- Phone and TV now share `search.js`, loaded only on the site. The first speech result stays
  editable. Up to two alternatives help rank titles locally or appear as "Also heard".
  The app checks recent posters, cached suggestions and the current tab's search provider.
  It can retry once with a shorter part of the original query. Corrections are optional.
- The search field expands on narrow phones. TV search focuses the chosen result and no
  longer replaces a suggestion under the highlight. TV navigation now waits for the page
  root when WebView injects scripts early.

## Verification
- `gradlew.bat test assembleRelease --offline --no-daemon` passed with 38 JVM tests.
  `node --test app/src/test/js/*.test.js` passed with 51 tests.
- Headless Chrome on the live homepage with simulated speech results, in 1920 × 1080 TV and
  360 × 740 phone layouts. Checked the mic button, editable text, typo suggestions, choosing
  Stranger Things and TV poster focus. The real Android recognizer and keyboard still need a device.
- Local Chrome video fixture with 40 subtitle tracks. Moving down 20 times went from 820 new
  rows to zero and from 60 full-page scans to 20. Verified selection, Off and Back while paused
  and with a playing test stream. These counts measure menu work. Video frame rate on the TCL
  has not been measured with this build.
- The new build is `IntoMoviesAndroid/app/build/outputs/apk/release/app-release.apk`.
  Verified its IntoMovies V2 signature and all four packaged JavaScript files (406,699 bytes total APK).
  The tracked `IntoMovies-test.apk` at the repo root is the earlier build.
- No Android device was connected for this pass. The previous TCL 55C6K playback check was on
  v1.1. It had slight judder on some 24 fps films.

## Next
1. Check the signed test build on the TCL TV and phone. Try changing languages while playing
   and paused, turning subtitles off, cancelling and reopening CC, and trying voice corrections.
   Check Skip Intro, Next Episode, Offline and Updater on the TV too.
2. Security look at `VoiceBridge` and a verification test for K11-13 (see known issues).
3. Try the Google TV phone app as a remote (V12-06). Own remote and native player are held for v1.3.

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
