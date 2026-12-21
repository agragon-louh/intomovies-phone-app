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
- **History** — Your last position for each title stays on this device. For series and anime, the card shows the episode. Clear history asks for confirmation before removing titles and resume times.
- **Language** — Supported players prefer the title's original language for audio and any enabled subtitles. You can change them separately. If Wave starts with a different dub and offers no matching track, the app tries VidSrc or another available server once. Choosing Wave again keeps it selected. The automatic switch preserves your saved server preference.
- **Wave loading** — If Wave fails to load or playback hasn't started after 12 seconds, the app tries another available server once. You can still open the server picker while waiting.
- **Pointer** — Hold OK for one second, move with the arrows, then tap OK to click. Hold OK again to switch back. No number keys are needed. Fullscreen has its own pointer setting.
- **Seeking** — When controls are hidden, Left or Right highlights the 15-second skip in that direction. OK confirms the jump. Press Up from the buttons to move along the timeline.
- **Switching servers** — Press Down from the fullscreen playback buttons or when controls are hidden. Use Left or Right and OK. “Played here” marks servers that started this title during the current visit. Outside fullscreen, pressing OK on the checked server reopens fullscreen during playback. Phones and TVs try to continue at the same position if the title, episode and runtime match. TV also tries to keep your pause state and subtitle language when supported. A provider may still restart or use its own position.
- **Search on phones and TV:** Edit a voice result, choose another phrase the recognizer heard, or pick a suggested title. Year and type help distinguish remakes and TV series.
- **More TV controls:** D-pad navigation, Skip Intro and Next Episode shortcuts, a bottom search keyboard, and double-Back to exit.
- **TV captions** — With the controls hidden, press Up, Right twice, then OK to open CC. Use Up or Down to choose a subtitle file or Off and press OK. On VidSrc, press Right in CC to switch languages. Pick a language with OK and select a numbered version. If the timing is off, try another version. Available files vary by server, language and episode. If CC says “No tracks”, press OK to choose another server.
- **Phones and tablets** — Tap an empty part of the fullscreen video to show or hide the controls. Double-tap the left or right side to skip 15 seconds. Hold the left side to preview a rewind and release to seek. Hold the right side during playback for 2× speed. Swipe vertically for brightness on the left or volume on the right. To unlock the screen, hold the lock icon or hold OK on a controller for one second.
- **Older WebViews** — If double-tap and hold gestures are unavailable in an embedded player, use its playback controls. On TV, move the pointer with the arrows and press OK to tap. Updating Android System WebView can restore gesture support.
- **Picture-in-Picture** — On supported phones and tablets, go Home while a movie or episode is playing on the watch page or in fullscreen. Expand the window to return to the same view. The mini-player hides supported subtitles without changing your selection. Subtitles baked into the picture remain visible. If a provider or older WebView doesn't support page-view playback in the mini-player, use fullscreen first.
- **Offline recovery and updates** — The app retries a failed page when the connection returns. It checks for updates on every fresh launch. When you return from the background, it checks again if at least five minutes have passed since the last successful check. Failed checks can retry on your next return. The update banner stays hidden during fullscreen playback. See [blocklist updates](IntoMoviesAndroid/updates-repo/README.md) for the daily ad-domain list.

## Build
Needs the Android SDK and JDK 17 or newer.

```
cd IntoMoviesAndroid
./gradlew assembleRelease
```

Release signing reads `IntoMoviesAndroid/keystore.properties` (gitignored) when present and falls back to the local debug key for contributor builds. The APK is written to `IntoMoviesAndroid/app/build/outputs/apk/release/app-release.apk`.

Known issues: [IntoMoviesAndroid/KNOWN_ISSUES.md](IntoMoviesAndroid/KNOWN_ISSUES.md).
