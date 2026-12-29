# Handoff

Where the work stands, so any session (or person) can pick it up. Newest state only; history is
in Git. **Updated 29 Dec 2026.**

## The app in one line
An Android app (phones, tablets, Android TV) that shows intomovies.vercel.app in a locked-down
WebView. The website is the owner's brother's; this repo never changes it.

## Now
- Published [IntoMovies v1.2.17](https://github.com/agragon-louh/intomovies-phone-app/releases/tag/v1.2.17)
  (versionCode 20, tag at `77d8067`) as the latest stable release. The shared update
  feed on `main` offers the same signed APK to phones, tablets and TVs.
- The catalogue still links to the old VidFast embed.
  In the app, the selected movie or TV episode now uses the [direct player](https://docs.vidfast.vc/embedding)
  with autoplay, no title or poster and episode navigation left to IntoMovies.
  Older WebViews without document-start scripts get the direct URL only. They cannot
  run the nested player checks and retain their original controls.
- On supported WebViews the app covers all seven players during startup. Tap or
  press OK for controls. The cover clears on playback or recovery. VidSrc handles
  its Play page on phones and TVs, including after closing the TV server picker.
  TV fullscreen also hides the Artplayer and Plyr transport bars.
- Startup sound follows the selected video through nested frames and brief fades.
  It preserves positive player volume, uses 50% for zero and leaves device volume
  alone. One follow-up after 400 ms handles a late automatic mute. A manual choice,
  pause or replay stops that follow-up. If unmuting pauses playback because a gesture
  is required, keep playing muted and offer Tap or OK for sound. An explicit subtitle
  Off choice is sent immediately to help it survive closing the app.
- The v1.2.17 updater retries an overlapping failed check, verifies an offer before
  releasing a delayed install and handles missing or stale installer replies.
  The shared phone and TV feed is `IntoMoviesAndroid/updates-repo/update.json` on `main`.
- The installed version handles the upgrade. If its banner is hidden or dismissed,
  install the signed release APK over the existing app to keep settings and history.
- In v1.2.16, update controls remain accessible on the catalogue error page. On TV,
  Up from Try again reaches Update and Down returns. Retry repeats a failed feed check.
  Installation waits until the app is visible outside fullscreen. The updater matches
  callbacks to their session, ignores duplicate prompts, expires old confirmations
  and cancels incomplete or superseded downloads.
- Wave and VidSrc now remember explicit subtitle choices across app restarts on each device.
  The top-level catalogue saves language or Off and compatible appearance settings in
  `im-subtitles-v1`. Up to 40 timing adjustments are keyed by movie or series. Removing a
  title or clearing history removes the corresponding adjustments. Session snapshots for
  autoplay and server switches still take priority. Automatic defaults and missing languages
  must never change the saved preference. Each player chooses its own file for the language.
- Wave and VidSrc TV menus reuse the list during scrolling and recheck the selection on OK.
  Wave waits up to 2.5 seconds for slow panels and keeps focus as languages arrive. Right
  opens timing and appearance. Changing movie subtitle color leaves the TV position alone.
  On phones, swipes in the Wave dialog stay in the player. Off clears the loading message.
- VidSrc respects choices made before playback and checks the release name and runtime
  when available. It filters mismatched titles, episodes, double episodes, discs, years,
  cuts, languages and partial tracks. If an automatic replacement fails and turns CC off,
  the app tries the previous working file once. Matching cannot guarantee dialogue sync.
  TV CC shows match scores. Left opens timing and Right switches languages. The list
  waits for the requested language's captions.
- Manual server switches on phones and TVs now use the watch page's subtitle preferences
  independently of resume time and runtime. Wave series, Wave movies (CineSrc) and VidSrc
  share language or Off, timing and compatible appearance choices. Keep the exact requested
  offset across different step sizes and the original server's extra settings on return.
  A late download must respect Off and timing edits made during the switch.
- TV and anime advance at the end of the active episode using the site's own controls.
  Series can cross seasons. In expanded TV view, Back closes the controls before exiting.
  Switching servers preserves pause with the controls hidden.
  No automatic change during PiP, in the background or for clips under two minutes.
- On phones and TVs, autoplay carries Wave and VidSrc language or Off, timing and supported
  appearance settings. The watch page keeps these in memory across the automatic transition,
  separately from playback position. Each episode uses its own subtitle file. A missing
  translation keeps the preferred language for the next episode. Manual changes take priority.
- On phones, automatic next episodes now keep the fullscreen session in landscape.
  Android keeps immersive mode while the watch page expands the replacement player.
  Back returns to inline playback. Starting inline stays inline. If the Android bridge
  is missing or unresponsive, autoplay can still continue on the page.
- Completed another blind review and fix loop for phone and TV autoplay. Fullscreen shows
  a loading message during series changes and waits up to 20 seconds for the new season.
  Taps on the message leave autoplay running. TV Back cancels the wait. Replay and Android
  pause cancel a pending switch. TV expanded controls survive provider focus, fast server
  fallback and a second denied fullscreen request.

## Verification
- v1.2.17 passed 82 JVM tests, 265 JavaScript tests, signed release assembly and
  release lint. The APK is 497,584 bytes with SHA-256
  `897093274c7239e0542d10da84cc02e46634e4c65a4bb03dcf90bf4be8dbdfb4`.
  It matches the v1.2.16 release package and signing certificate, has both launchers
  and contains the four verified player and TV scripts. Both the public v1.2.17
  and latest release downloads returned this exact signed APK.
- All 15 Android 14 Robolectric checks passed in `IntoMoviesAndroid/build/v17-flow/`.
  Eleven ran the v1.2.16 updater with the new manifest and APK, including phone and
  TV input, staging, retry, fullscreen and cancellation. Four ran v1.2.17 twice with
  saved updater state. Each showed the installed message once and cleared old offers.
  The installer and network were simulated. No physical installation was tested.
- The new blind review reproduced exposed startup screens and missing
  sound. Offline Chromium used the cached index-DEYj_hM9.js catalogue and local frames.
  In build/sitecheck/blind-start.cjs, 28 delayed mute and 28 zero-volume checks passed
  across phone and TV layouts with direct and nested Wave, VidLink, VidFast, VidSrc,
  HiAnime, VidNest and AnimePahe. Tests sampled the loading screen, measured a local
  tone, then checked silence after a manual mute and resume. Also checked nested fades,
  shadow controls, wrapper mute, VidSrc Play, TV picker cancellation and next-episode
  playback on Wave and VidSrc. No device connected to ADB. Live playback, Android
  speaker output and provider screens remain unverified.
- Rechecked the v1.2.15 to v1.2.16 path with the live manifest and signed APK.
  All seven released-version simulations passed again. Fourteen more Android 14
  simulations in build/upgrade-review/pending and eleven in build/upgrade-review/v14
  passed with the local changes. The installer and network were simulated in those tests.
- v1.2.16 passed 79 JVM tests, 251 JavaScript tests, release lint and signed release
  assembly. Verified version code 19, both launcher entries, the same package and
  signing certificate as the downloaded v1.2.15 release, and four packaged scripts.
  The APK is 493,192 bytes, SHA-256
  `7df1248b3624eb4ec73fca563d0bde7c7e060f0ea4ced402276d17cb27c38ba3`.
  Both GitHub's latest download and the v1.2.16 download returned that exact build.
- Five Android 14 simulations exercised the v1.2.15 updater with the new APK.
  Two checked the first two launches after upgrading on phone and TV. The offer
  cleared and the installed message appeared once. No physical install was tested.
- The v1.2.14 network code fetched the public feed and followed GitHub's redirect to
  the exact signed v1.2.15 APK. Both releases have the same package, signing certificate,
  minimum SDK and phone and TV launchers. Version code increases from 17 to 18.
- Android 14 Robolectric tests in ignored `IntoMoviesAndroid/build/upgrade-review/`
  used the downloaded feed and APK with a simulated installer. Five v1.2.14 checks
  covered phone and TV input, permission, restart, confirmation and cancel/retry.
  Two v1.2.15 checks confirmed the installed message appears once and the offer clears.
  Eleven checks with the local fixes also passed, including the TV error page and
  delayed callbacks. No hardware, emulator or real Android package replacement was tested.

### Published v1.2.15
- `gradlew.bat testDebugUnitTest --rerun test assembleRelease --offline --no-daemon` passed
  with 76 JVM tests. `node --test app/src/test/js/*.test.js` passed with 249 tests.
- A fresh blind review reproduced resets after closing the player. Chrome restart checks
  with fresh contexts and only the catalogue's local storage passed for both phone and TV
  layouts, including Off, slow downloads, different series and server changes. The TV
  season transition once started in English. Repeat checks passed and a dropped settings
  request now retries once. Tests also cover edits before playback, opening CC while
  loading, timing without a saved language, corrupt data and history removal.
- The cached CineSrc movie fixture restored French and Off, timing, opacity, lift, weight,
  custom color and Noto Sans. All 24 restart checks passed, including 12 TV restarts
  with lists delayed by 510 or 1900 ms. The player now waits for the initial language
  list and rechecks the selected row.
  Local probes include `build/sitecheck/cold-phone.cjs`, `build/sitecheck/reopen-tv.cjs`
  and `build/phone-menu/agent-movie-reopen.cjs`. These are ignored build files.
- Headless Chrome with the current site bundle and a local test video advanced series and
  anime on phone and TV layouts, updated history, crossed seasons and stopped at finales.
  Verified four consecutive episodes, TV remote keys after delayed or denied fullscreen,
  Back from the server picker and pause on a server switch.
- `build/sitecheck/phone-next.cjs` ran 22 offline scenarios with a simulated Android bridge.
  Checked fullscreen and inline transitions, Back, navigation, rotation, denied or late replies,
  native fullscreen re-entry, touch seeking and pause. Rechecked the full video is visible
  after returning to portrait. No phone or Android emulator was connected.
- Reproduced and fixed a 9.5-second season load on phone and TV. The new offline checks
  also cover rapid Wave to VidSrc fallback, TV remote focus, a tap while waiting, replay,
  Android pause and PiP interruption. Nine independent follow-up scenarios passed.
- Completed a new blind review and follow-up of Wave movies, Wave series and VidSrc
  using offline Chrome phone and TV layouts. With 100 or more files, 40 remote moves
  caused zero full-page or result-list scans on both players. Checked Wave timing,
  appearance, slow menus and redraws, VidSrc pre-play choices, out-of-order language
  searches, failed downloads, delay and reset. The offline movie fixture logs a React
  hydration warning with mock data. Local scripts are in ignored `build/sitecheck/`.
- A further blind review reproduced caption resets across autoplay. Offline Chrome with
  the cached site, local video and simulated provider controls passed on phone and TV.
  Wave kept French, Off, timing, size, color, background, edge and lift. French returned
  after an episode without that language. VidSrc kept Spanish, Off, timing and appearance
  across a season change, including slow searches and late default captions. Both players
  passed phone fullscreen transitions with a simulated Android bridge. The anime test
  used a VidNest frame with simulated VidSrc controls. Live anime servers may differ.
- The blind server-switch review reproduced resets on phone and TV. Rechecked
  both directions with the cached site, simulated nested series menus and a local video.
  Offline tests cover immediate switches, delayed language downloads, manual overrides,
  Off, pause, timing, color, size and return trips. The cached CineSrc movie menu was
  also tested with simulated incoming preferences and locally supplied captions.
- The tracked `IntoMovies-test.apk` at the repo root is an earlier build.
- No Android device was connected. Live streams, download time and actual audio sync are unverified.

## Next
1. Check VidFast in v1.2.17 on a phone and the TCL.
   Verify sound on first playback, manual mute and resume, TV controls, startup on a
   slow connection, server switching and the next episode. Check the other six choices too.
2. Check the in-app update from v1.2.16 on the TCL TV and phone outside fullscreen.
   In v1.2.17, try Wave and VidSrc. Adjust timing
   and style, choose another language or Off, close the app and reopen on each server.
   Check the delay on the same series and then another title. Check appearance and timing
   against speech after switching and autoplay.
3. On a phone, let a series and anime advance twice in fullscreen. Check landscape, hidden
   system bars, lock, swipes, PiP and Back. Check TV autoplay and Back on the TCL as well.

## Files not committed (on purpose)
- The signed test APK and offline probes stay in ignored build directories.
- Keep pre-existing untracked reviews, roadmap and known issues local (K11-13).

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
