# IntoMovies for Android

An Android app (phone, tablet and Android TV) that opens the IntoMovies website in a locked-down
WebView: pop-ups and ad hosts are blocked, and fullscreen video gets phone-player controls.

## What it does
- Opens only intomovies.vercel.app; pop-ups, redirects and known ad domains are blocked.
- Fullscreen video: landscape, screen stays on, screen lock, double-tap to seek, hold for 2x,
  swipe up/down for brightness (left) and volume (right).
- Picture-in-picture when you leave the app during a video.
- Android TV: remote-control pointer (arrows move, OK taps, push past an edge to scroll).
- "No internet connection" screen that reloads by itself.
- Update banner (nothing downloads until you tap Update) and a daily ad-domain list from this repo (see
  [IntoMoviesAndroid/updates-repo](IntoMoviesAndroid/updates-repo/README.md)).

## Build
Needs the Android SDK and JDK 17 or newer.

```
cd IntoMoviesAndroid
gradlew assembleRelease
```

The APK is in `IntoMoviesAndroid/app/build/outputs/apk/release/`. Install it with
`adb install -r app-release.apk`, or copy it to the phone and open it.

Known issues: [IntoMoviesAndroid/KNOWN_ISSUES.md](IntoMoviesAndroid/KNOWN_ISSUES.md).
