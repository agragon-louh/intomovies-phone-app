# IntoMovies for Android

An Android app for phones, tablets, and Android TV that opens **IntoMovies** in a locked-down player: pop-ups and ad hosts are blocked, phones get swipe/touch/PiP controls, and Android TV gets a Netflix-style remote experience.

## Download & Install (for Friends)

Direct download (always points to the latest release):
**https://github.com/agragon-louh/intomovies-phone-app/releases/latest/download/IntoMovies.apk**

### On an Android Phone or Tablet
1. Tap the download link above and open **IntoMovies.apk** when it finishes.
2. If Android asks, turn on **Allow from this source** for your browser/Files app and go back.
3. If **Google Play Protect** warns that it doesn't recognize the developer, tap **More details → Install anyway**.
4. Tap **Install**. Future updates will appear automatically inside the app with an **Update** banner (nothing installs unless you tap **Update**).

### On Android TV / Google TV
1. On your TV's Play Store, install the free **Downloader** app (by AFTVnews) — or install **Send Files to TV** on both your phone and TV.
2. **Using Downloader:** open Downloader, type or paste `https://github.com/agragon-louh/intomovies-phone-app/releases/latest/download/IntoMovies.apk`, and press **Go**. When prompted, allow **Install unknown apps** for Downloader, choose **More details → Install anyway** if Play Protect asks, then tap **Install**.
3. **Using a USB drive or Send Files to TV:** download `IntoMovies.apk` on your phone, send/copy it to the TV, open it from a file manager, and tap **Install**.
4. Once installed, future updates can be installed directly inside the TV app using the **Update** banner.

## What it does
- Opens only `intomovies.vercel.app`. The app blocks pop-ups, known ad domains, common player overlays and ad loaders that change domains. Ads embedded in the video itself may still appear.
- **Android TV** — Use Left and Right within a row and Up and Down between rows. Press OK to choose. Up from the tabs highlights Search. Back from a shelf returns to the tabs. In My List, press Down from a poster to reach Remove.
- **Watching** — From Play, press Left for Episodes on a series, Right for My List or Down for servers. Choose an episode to return to Play. In fullscreen, press Up to show controls without pausing, OK to toggle playback with controls hidden or Down to pick a server.
- **History** — Your last position for each title stays on this device. For series and anime, the card shows the episode. Removing a title also clears its subtitle timing adjustment. Clear history asks for confirmation before removing titles, resume times and timing adjustments.
- **Language** — Supported players prefer the title's original language for audio. Enabled subtitles also follow the original language until you choose one. If Wave starts with a different dub and offers no matching track, the app tries VidSrc or another available server once. Choosing Wave again keeps it selected. The automatic switch preserves your saved server preference.
- **Starting playback** — On supported WebViews, IntoMovies shows one loading screen while the selected server starts. Tap it or press OK on TV to show controls early. The app checks for muted playback without changing your device volume. If sound needs a gesture, tap the sound prompt or press OK on TV.
- **Wave loading** — If Wave fails to load or playback hasn't started after 12 seconds, the app tries another available server once. You can still open the server picker while waiting.
- **Pointer** — Hold OK for one second, move with the arrows, then tap OK to click. Hold OK again to switch back. No number keys are needed. Fullscreen has its own pointer setting.
- **Seeking** — When controls are hidden, Left or Right highlights the 15-second skip in that direction. OK confirms the jump. Press Up from the buttons to move along the timeline.
- **Switching servers** — Press Down from the fullscreen playback buttons or when controls are hidden. Use Left or Right and OK. “Played here” marks servers that started this title during the current visit. Outside fullscreen, pressing OK on the checked server reopens fullscreen during playback. Phones and TVs try to continue at the same position if the title, episode and runtime match. TV also tries to keep your pause state. A provider may still restart or use its own position.
- **Saved subtitles** — Wave and VidSrc remember your language or Off and supported appearance settings when you close and reopen the app. Each phone or TV saves its own choices. Timing adjustments apply to one movie or series at a time. The app remembers up to 40 adjusted titles. Clearing history keeps your language and appearance.
- **Automatic captions** — VidFast requests English when you have no saved choice. If VidSrc or CineSrc has no usable track, IntoMovies can request captions from The Subtitle DB for the selected movie or episode. A matching file may not be available for every cut.
- **Skip Intro** — On supported players, a five-second bar appears on the opening button. Leave the controls alone to skip, or move the pointer, tap or press a remote key to cancel. Season 1 episode 1 and the first anime episode stay manual. Recaps, outros and credits stay manual too.
- **Subtitles when switching servers** — On phones and TVs, Wave and VidSrc share your language or Off, timing and compatible appearance settings. If a setting has different steps, the app uses the closest available one. Switching back restores the original value unless you changed it. A server can only show languages it offers.
- **Search on phones and TV:** Edit a voice result, choose another phrase the recognizer heard, or pick a suggested title. Year and type help distinguish remakes and TV series.
- **Next episode** — When a TV or anime episode ends, the app plays the next available episode on the watch page. A TV series can continue into the next season. On phones, start in fullscreen to keep watching in landscape across episodes. Press Back to return to the page. If you start inline, the next episode stays inline. If Android WebView can't keep fullscreen active, playback continues on the page. Autoplay needs a player that reports the end of the video. It skips clips under two minutes, background playback and picture-in-picture.
- **Subtitles during autoplay** — Wave and VidSrc carry your settings into the next episode. Each episode loads its own file. If a language is missing, the player can use its default for that episode. The app tries your choice again on the next one.
- **Season changes** — The app waits up to 20 seconds for the next episode list. A fullscreen message shows when it's loading. On TV, press Back during the wait to cancel autoplay and return to the watch page.
- **More TV controls** — D-pad navigation, Skip Intro and Next Episode shortcuts, a bottom search keyboard, and double-Back to exit.
- **TV captions** — With the controls hidden, press Up, Right twice, then OK to open CC. Choose a file or Off with Up or Down and press OK. On Wave, press Right in CC to adjust timing, size, color, background and position. Some players also offer a font or edge style. On VidSrc, press Left from the file list for timing or Right for languages. In Timing, press Left to show subtitles earlier or Right to show them later. Press OK to finish. If CC says “No tracks”, press OK to choose another server.
- **Subtitle sync** — On phones and TVs, VidSrc checks the release name, episode and runtime when the server supplies them. If you choose a file before playback, the app keeps your choice. The match percentage describes the file name. Different edits can still need another file or a timing adjustment. On phones, use the player's subtitle settings. Wave lists timing under **Subtitle appearance** or **Customize**, depending on the player.
- **Phones and tablets** — Tap an empty part of the fullscreen video to show or hide the controls. Double-tap the left or right side to skip 15 seconds. Hold the left side to preview a rewind and release to seek. Hold the right side during playback for 2× speed. Swipe vertically for brightness on the left or volume on the right. To unlock the screen, hold the lock icon or hold OK on a controller for one second.
- **Older WebViews** — If double-tap and hold gestures are unavailable in an embedded player, use its playback controls. On TV, move the pointer with the arrows and press OK to tap. Updating Android System WebView can restore gesture support.
- **Picture-in-Picture** — On supported phones and tablets, go Home while a movie or episode is playing on the watch page or in fullscreen. Expand the window to return to the same view. The mini-player hides supported subtitles without changing your selection. Subtitles baked into the picture remain visible. If a provider or older WebView doesn't support page-view playback in the mini-player, use fullscreen first.
- **Offline recovery and updates** — The app retries a failed page when the connection returns. It checks for updates on every fresh launch and when you return after at least five minutes since the last successful check. **Try again** also retries a failed update check. On TV, press **Up** from **Try again** to reach an available update and **Down** to return. The banner stays hidden during fullscreen playback. If an update finishes downloading in fullscreen, the app waits until you leave fullscreen before starting installation. See [blocklist updates](IntoMoviesAndroid/updates-repo/README.md) for the daily ad-domain list.

## Build
Needs the Android SDK and JDK 17 or newer.

```
cd IntoMoviesAndroid
./gradlew assembleRelease
```

Release signing reads `IntoMoviesAndroid/keystore.properties` (gitignored) when present and falls back to the local debug key for contributor builds. The APK is written to `IntoMoviesAndroid/app/build/outputs/apk/release/app-release.apk`.

Known issues: [IntoMoviesAndroid/KNOWN_ISSUES.md](IntoMoviesAndroid/KNOWN_ISSUES.md).
