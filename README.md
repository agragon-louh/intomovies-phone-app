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
- Opens only `intomovies.vercel.app`; pop-ups, redirects, and known ad domains are blocked.
- **Android TV:** Press OK or an arrow to show playback controls. Dedicated media keys work on the first press. Choosing a subtitle or Off returns you to the video immediately. Back cancels the choice.
- **Search on phones and TV:** Edit a voice result, choose another phrase the recognizer heard, or pick a suggested title. Year and type help distinguish remakes and TV series.
- **More TV controls:** D-pad navigation, Skip Intro and Next Episode shortcuts, a bottom search keyboard, and double-Back to exit.
- **Phones & Tablets:** double-tap to seek, hold for 2x / rewind, swipe up/down for brightness (left) and volume (right), screen lock, and Picture-in-Picture when you leave the app during a video.
- **Built-in safety & updates:** automatic retry on offline connection, in-app GitHub release updater (checks at most every 6 hours), and daily ad-domain blocklist updates (see [IntoMoviesAndroid/updates-repo](IntoMoviesAndroid/updates-repo/README.md)).

## Build
Needs the Android SDK and JDK 17 or newer.

```
cd IntoMoviesAndroid
./gradlew assembleRelease
```

Release signing reads `IntoMoviesAndroid/keystore.properties` (gitignored) when present and falls back to the local debug key for contributor builds. The APK is written to `IntoMoviesAndroid/app/build/outputs/apk/release/app-release.apk`.

Known issues: [IntoMoviesAndroid/KNOWN_ISSUES.md](IntoMoviesAndroid/KNOWN_ISSUES.md).
