# IntoMovies update files

The app reads two files from this folder of the public repo, at
`https://raw.githubusercontent.com/<owner>/intomovies-phone-app/main/IntoMoviesAndroid/updates-repo/`:

| File | What it does |
|---|---|
| `update.json` | Newest version. Checked on each fresh launch and on return after a five-minute cooldown. |
| `blocklist.txt` | Extra ad domains, on top of the ones built into the app. Fetched once a day. |

The files are read from the **main** branch, so changes count once they are on main.
If the repo has another owner or name, change `OWNER` / `REPO` in
`app/src/main/java/com/intomovies/app/RemoteConfig.java` and rebuild.

## Publish an update

1. In `app/build.gradle.kts`, raise `versionCode` by 1 and set `versionName` (e.g. 3 / "1.2").
2. Build on **the same PC as before** (`gradlew assembleRelease`) with `IntoMoviesAndroid/keystore.properties` pointing to the release keystore. The APK is signed with that release key; an APK signed with another key can't update the app. Back up `%USERPROFILE%\.android\intomovies-release.jks` and `IntoMoviesAndroid\keystore.properties`; losing them means everyone must uninstall and reinstall.
3. On GitHub (this repo's Releases page), make a release with tag `v1.2` and attach the APK, named `IntoMovies.apk`.
4. Edit `update.json` in this folder: the new `versionCode`, `versionName`, the release's APK link
   (`.../releases/download/v1.2/IntoMovies.apk`) and a short `notes` line. Commit.

The app checks on every fresh launch. When you return from the background, it checks
if at least five minutes have passed since the last successful check. Failed checks can
retry on the next return. There is no timer polling while the app is open.

The **Update** banner waits until you leave fullscreen. The APK downloads only when
you tap **Update**. Dismissing the banner hides it until the next version.
Installed versions through v1.2.4 still use the old six-hour interval until updated.

## Block a new ad domain

Add it on its own line in `blocklist.txt` and commit. Phones pick it up within a day.
