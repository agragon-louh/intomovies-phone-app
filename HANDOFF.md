# Handoff

Where the work stands, so any session (or person) can pick it up. Newest state only; history is
in Git. **Updated 2 Jan 2027.**

## The app in one line
An Android app (phones, tablets, Android TV) that shows intomovies.vercel.app in a locked-down
WebView. The website is the owner's brother's; this repo never changes it.

## Now
- Published [IntoMovies v1.2.19](https://github.com/agragon-louh/intomovies-phone-app/releases/tag/v1.2.19) (22). Windows built and signed `IntoMoviesAndroid/build/v1.2.19/IntoMovies.apk` from `c518edb`. SHA-256 `73c4d02da93ff0633b7e479f01c48aaade3f445ddb41e299ae5c0975a04df0c8`. Gradle test, assembleRelease, lintRelease and 409 JavaScript tests passed. Verified the package, version, phone and TV launchers and matching signer against the published v1.2.18 APK. No device testing this session. Both public APK links matched the signed file. The shared phone and TV feed now offers v1.2.19. Summary of changes in v1.2.19:
  - **VidSrc, VidLink, CineSrc, VidFast, anime & proxy ads:** added 8 observed KeepFast/LightServ
    AdMaven hosts (`d3qz54uw3vi4mp.cloudfront.net`, `d1mnqxp622iau5.cloudfront.net`,
    `d3gzvoml0v92ql.cloudfront.net`, `dlvds9i67c60j.cloudfront.net`, `werefilledwit.org`,
    `eartismadeofl.org`, `ukankingwithea.com`, `bookhome.info`), 2 rotated VidLink ad-loader
    hosts (`rrjriecnmtsf.com`, `pxyvwlyy.com`), KeepFast `Tongo`'s `intelligenceadx.com`,
    CineSrc analytics trackers (`a.cineflix.st`, `a2.cineflix.st`), and anime ad/tracker hosts
    (`nekostream.site` HiAnime/VidNest Monetag loader, `statlytic.net` anime tracker) to both
    `blocklist.txt` files; blocked `umami.vidfast.vc` before the `REQUIRED` suffix check in
    `AdRules.java`, widened `AdRules.REDIRECT_HOST` to `[a-z]{13}\.(?:online|space|cfd|website)`
    (catching VidLink's `lwewkwwyghqcj.website/...` redirector), blocked `/embed/p/l` on
    non-required hosts, `(?:lib/)?aclib(?:\.min)?\.js` loaders (e.g. `vidrock.net/lib/aclib.js`),
    rotated VidLink `[a-z]pusher.min.js` and `[a-z]typeahead.bundle.min.css` paths in
    `AdRules.THIRD_PARTY`, broadened rotating CloudFront root-query ad loaders
    (`AdRules.adLoaderQuery`), and hardened `AdRules.blockedProxyTarget` (case-insensitive scheme,
    stripped embedded ASCII `\t`/`\r`/`\n`, protocol-relative `//host/path` targets, extra leading
    `/` or `\`, backslash normalization to `/` before authority splitting, direct parsing without
    `URI` fail-open on unescaped query chars) plus all repeated `url=` params in
    `MainActivity.isBlockedUrl`; extended KeepFast's DOM floater guard (removing empty-`src`
    `z-index: 2147483647` AdMaven wrappers) to nested `multi` frames via `inKeepFast`.
  - **Two players on VidSrc, VidLink & fallbacks:** updated TV fullscreen CSS to hide KeepFast
    `#sv,#sh,#pk,#nx`, LightServ `#r.resume,.snd`, Vidstack `media-controls`/`.vds-controls`,
    VidLink (`[class*="video-layout_controls__"]`, `[data-media-player]>[role="group"]`, and
    `html.im-fs [data-media-player]>div:not(.im-osd):has(>button[aria-label^="Seek "])` for the 3
    center paused/pre-play buttons), KeepFast `4K` (`#player.player.layout-labeled` bars/panels),
    `Vidspark` (`[data-media-player]>div:has(>[class*="_cluster_"])`), `Vidcore`
    (`.vc-player .ui-overlay`), VidRock, VidNest, Vidy, and VidMario controls; protected app
    `.im-osd`, `.im-sound-btn`, and `.im-skip-hl` from `.vidy-container` hiding; lifted
    `.vds-captions`, VidLink/Vidspark captions, and VidNest captions for the TV OSD; hid those
    caption containers in PiP; and hid `media-captions.vds-captions[aria-hidden="true"]` so
    disabled cues never stay frozen.
  - **LightServ Vidstack, KeepFast `4K`, CineSrc, VidLink & VidFast subtitles/controls:** tagged
    `vidstackTracks` with `.vidstack`, preferred `media-player.remoteControl` (`disableCaptions` /
    `changeTextTrackMode`) with fallback, synced `mode-change`/`change` events in
    `requestEpisodeCaptions` + `syncNativeCaptions`, reset `direct.vsTried` in
    `queueCaptionUpdate`, deduplicated existing Vidstack languages in `osdTracks`, filtered empty
    `hidden` placeholder `<track>`s (e.g. KeepFast `4K`) out of non-Vidstack `osdTracks` so app
    captions stay clean without duplicated `· Player` rows, and skipped/hid `.im-vid-language` when
    `vidstackTracks(v)` exists (including late load) or on `vidFast`. Recognized VidFast's active
    `hidden` track with 0 cues in `activeNativeCaptions` (scoped strictly to `vidFast`) and
    guarded `Vidspark` custom captions in `providerHasCaptions`. Reworked VidFast phone subtitle
    dialog sync to handle nested `OpenSubtitles` submenus (`.vf-menu-back` header, `menuitemradio`,
    and a `textTracks` `'change'` watcher for slow fetches >150ms), required a new active track
    or new stored language before clearing `vfPending` (excluding `Servers?|Source` dialogs), and
    scoped bare `"Off"` to `Subtitles` dialogs. Extended standalone TheSubtitleDB fallback
    (`startup.js` `vidCaptionKey`, `player.js` `imFindCaptions`/`imEpisodeCaptions`) to
    `cinesrc.st` (3500ms settle delay in `requestEpisodeCaptions`, `media-controller` overlay
    root in `drawSessionTrack`, native CineSrc caption suppression in `activeNativeCaptions`/
    `providerHasCaptions`, hidden-until-active `.im-vid-language` via `direct.reveal` that also
    hides while CineSrc's `.notflix-settings-menu` is open, and `<Language> · App` row kept
    visible in CineSrc TV CC via `refreshCineRows` + `cinePickerKey`); in `cinePickerKey` cleared
    `session.direct.native` and clicked native `Off` under `session.applying = true`, and
    subscribed `'removetrack'` + early cached `sessionTrack` redraw in `findVidCaptions` so
    switching back to `English · App` while paused immediately clears native captions and draws
    cached App captions without resuming; tracked `direct.missingEnglish` across
    `restoreMovieCaptions` (passing `v` in `picker`), `refreshCineRows`, and manual
    `Subtitle settings` clicks so CineSrc Phone users starting a no-English movie with saved
    `"es"` or `"off"` can still reveal `.im-vid-language` to pick English (while movies with
    native English like `movie-550` keep `.im-vid-language` hidden with 0 TSDB requests); added
    `setDirectMenu` dynamic `imExtra` option so non-36 ISO codes (e.g. `mk` →
    `CC · Macedonian`) never blank `.im-vid-language`, and guarded CineSrc Phone
    `.im-vid-language` `change` with `session.direct.native = null` + `session.applying = true`
    while disabling native tracks so switching native → App never trips `syncNativeCaptions` →
    `'off'`; normalized CineSrc saved caption prefs to ISO codes via `captionCode`
    (`rememberCaptions`, `movieChoice`, `episodeSnapshot`, with `rememberCaptions` overwriting
    `session.waveLanguage`) while preserving legacy name restore in `episodeTrack`; added
    diacritic/harakat-stripping `captionNorm` + endonym normalization/matching in `captionCode` and
    `episodeTrack` so VidLink endonyms (`Español`, `Français`, `اَلْعَرَبِيَّةُ`, `বাংলা`) restore
    from ISO prefs and normalize back to ISO codes; and preserved/expanded raw 2–3 letter ISO
    codes (e.g. `"mk"` → `"Macedonian"`) in `movieRow`. Suppressed Lock in `lock.js` while a
    VidFast `[role="dialog"]`, CineSrc `.notflix-settings-menu:not([data-closed])`, or Vidstack
    `media-menu-items[data-open]` / `[role="menu"][data-open]` /
    `[role="dialog"][data-open]:not(.im-player-overlay)` menu is open (querying both `controls`
    and `document` for portaled Vidstack menus, and observing `data-closed`,
    `.notflix-settings-menu`, `.vds-controls`, and `[class*="video-layout_controls__"]`
    alongside menu insertions/removals/attrs), added `media-menu-items` to `swipes.js` `MENU`, and
    reported `shown` for `[data-media-player]` with `[data-visible]` controls or `data-paused`
    before `data-can-play` (VidLink startup/buffering). Added `vidfast.vc` alongside
    `player.vidfast.vc` across `AdRules` (`REQUIRED`/`playerEntry`), `startup.js` (`playerOrigin`,
    `configurePlayer` preserving `vidfast.pro` -> `player.vidfast.vc`, symmetric `vidfast.vc` <->
    `player.vidfast.vc` matching in `storeSessionTrack` and `failed`), and `player.js`
    (`shareEpisodeTrack`, `captionPreferences`).
  - **Multi-word typo search recovery:** added ordered phonetic per-word fuzzy scoring
    (`fuzzyWordScore`, `ph` → `f`, ignoring `and|the|a|an|of` fillers) and secondary-word TMDB
    retry fallback (`fallbackRetryTerm`) in `search.js` (checking `>= 4`-letter non-filler word,
    then `3`-letter non-filler word such as `"breakng bad"` → `"bad"`, then 4-char prefix such as
    `"the godfther"` → `"godf"`), skipping early return when only `'Also heard'` results appear,
    triggering retry when TMDB returns sparse loose non-matching results (e.g. `"jurasic park"`),
    and requiring primary/secondary retries to actually match when results exist (e.g.
    `"harry poter filosopher"` → ranks *Harry Potter and the Philosopher's Stone* #1).
  - **Startup recovery prompt & TV UX hints:** `startup.js` prefers `nextServer(frame)` on
    timeout/failure (cycling across servers) and falls back to `Retry` only when no other server
    is available; `switchFromWave` also uses `nextServer(frame)` instead of hardcoded `VidSrc`;
    `Keep waiting` re-arms the 20s startup timer during initial load (`!item.failed && !item.at`)
    instead of permanently dismissing (`Dismiss`, buffering, and `Back` still dismiss
    permanently); updated the TV loading hint in `startup.js` to `'Press Up for controls · Down
    for servers'`; appended `'  ·  ↓ Switch server'` to the TV OSD guide (`renderOsd`, showing
    `CC: <Language>` when app fallback renders on CineSrc); and added a centered TV HUD toast
    (`left: '50%'`, `translate(-50%,-50%)`, `2800ms` timeout, cleared immediately on
    `onMediaPlayEvent`) showing `'Paused · Press OK to play'` when closing CC while paused
    (`cinePickerKey`, `vidPickerKey`, `handleTvKey`).
  - **Verified locally (no APK built):** `node --test IntoMoviesAndroid/app/src/test/js/*.test.js`
    (**409/409 passed**), `bash ./gradlew test --no-daemon` (`BUILD SUCCESSFUL`), and live
    headless Chrome blind-review checks (Rounds 2–7) against `intomovies.vercel.app` (`movie-550`,
    `movie-671`, `tv-1396`, `anime-21`):
    - **Rounds 2–4:** confirmed `VidLink` TV loaders blocked (`jpusher`/`qpusher`/`jtypeahead`/
      `qtypeahead`), KeepFast TV (`Vidfast`, `4K`, `Vidspark`, `Vidcore`, `Tongo`
      `intelligenceadx.com` blocked, `visBtnCount: 0`), `LightServ` Phone/TV Vidstack Off/re-enable
      and portaled `MEDIA-MENU-ITEMS[data-open]` lock suppression, `VidFast` Phone nested
      `OpenSubtitles` sync, `VidLink` Phone paused pre-`data-can-play` lock state, and `CineSrc`
      Phone/TV `movie-671` fallback captions + `lock.js` transitions.
    - **Rounds 5–7 (0 Critical / 0 High / 0 Medium; 2 Low-only observations):**
      - Cold-cache typo searches: `'breakng bad'` → *Breaking Bad*, `'the godfther'` → *The
        Godfather*, `'jurasic park'` → *Jurassic Park*, `'harry poter stones'` & `'harry poter
        filosopher'` → *Harry Potter and the Philosopher's Stone*, `'strnger things'` → *Stranger
        Things*, `'fght club'` → *Fight Club*.
      - `CineSrc` Phone (`movie-671` fresh, saved `es`, saved `off`; `movie-550` fresh & saved
        `es`): fresh auto-rendered synced English App captions, Macedonian (`mk`) showed
        `CC · Macedonian` without blanking dropdown and saved `"mk"`, native `Spanish` →
        `.im-vid-language` `'en'` cleared native captions (even while paused), rendered English App
        captions across continued playback, synced CineSrc's native menu to `Off`, and saved
        `"en"`; saved `es` and saved `off` revealed `.im-vid-language` on tap for English recovery
        (0 TSDB requests while `off`), while `movie-550` kept `.im-vid-language` hidden with 0 TSDB
        requests.
      - `CineSrc` TV (`movie-671`): paused `Spanish` → `English · App` cleared native captions and
        drew cached App English captions immediately without calling `play()`; centered
        `Paused · Press OK to play` toast stayed visible past `1500ms` and hid on `play()`.
      - `VidLink` TV (`movie-550`): `visCount: 0` both paused and playing, `lwewkwwyghqcj.website`
        + `intellipopup`/`rrjriecnmtsf`/`pxyvwlyy`/`yamaexchange`/CloudFront loaders all blocked,
        0 unblocked ads.
      - `VidFast` TV (`movie-550`, `tv-1396`), `VidSrc`/KeepFast/`LightServ` (`movie-550`,
        `movie-671` saved `es` → `Spanish · OpenSubtitles` `showing`, `visCount: 0`,
        `d3qz54uw3vi4mp.cloudfront.net` + `histats` blocked, 0 unblocked ads), `CineSrc` TV
        (`tv-1396`), and anime (`anime-21` HiAnime/VidNest/AnimePahe: `nekostream.site`,
        `statlytic.net`, `googletagmanager.com`, and proxied ad workers all blocked, `visCount: 0`),
        plus cross-server `es` handoff across CineSrc → VidFast → CineSrc.
      - Remaining Low-only items: single-word typo transposed within the first 4 chars with no
        second word (e.g. `"incpetion"`) returns no TMDB hits; cookieless analytics beacons
        (`plausible.io/js/script.js` on HiAnime `megaplay.buzz`,
        `static.cloudflareinsights.com/beacon.min.js` on VidLink).
- Published [IntoMovies v1.2.18](https://github.com/agragon-louh/intomovies-phone-app/releases/tag/v1.2.18)
  (21) from tag `v1.2.18` at `63733fd`. The shared phone and TV feed on
  `main` offers the release as `IntoMovies.apk`. The version-specific and
  latest public download links both returned the exact signed APK through
  the app's network code. The website was unchanged.
- All seven live players produced video and audio in the manual Windows
  viewer using the current player-check APK's assets. The owner confirmed
  the series and anime checks. VidNest needed a manual retry. The viewer
  recorded no unexpected switches, popup windows, outside navigation or
  dialogs. The owner reported no visible ads or caption problems.
  The release includes subtitles.js, LegacyVidSrc.java, the new tests and
  both blocklists.
- HiAnime implements Skip Intro and Skip Outro using inert links and a
  delegated click handler. The redirect rule now leaves the handler intact
  only for those two identified controls and still prevents navigation.
  A visible Skip Intro or Skip Opening control on later episodes gets a
  five-second progress bar. Activity cancels the skip. Season 1 episode 1
  stays manual. Anime players expose the episode number alone, so their
  first episode stays manual. Recaps, outros, credits and unknown episodes
  are never skipped automatically.
- VidFast requests English at startup with its own `sub=en` option when
  the URL, current episode and app preferences have no language choice.
  An explicit Off skips that default. If the URL sets the language, the
  app leaves rendering to VidFast. The owner saw English start automatically.
- VidSrc sometimes displayed a blank document with an X or an ad over the
  picture. The KeepFast filter now checks for the full-size frame and
  randomly named DIV covering the video, even before playback begins. An
  immediate startup pause can be recovered once. A gesture, remote command
  or background transition cancels recovery.
- The latest local Android fixes cover History results, different films with
  the same title, phone search dismissal, TV detail accessibility and the
  correct Remove action when a card changes lists. Phone and TV Back cancel
  a pending poster selection even after the menu closes. Back now reaches the
  expanded TV player even when the iframe has pointer focus. A buffering
  prompt leaves an open server picker alone. The TV pointer keeps separate
  browsing and playback settings through autoplay. Renderer recovery releases
  landscape mode on phones. A phone video that starts out of view now asks
  for the saved time before its first visible progress update. Deliberate
  seeks take priority. Update checks honor an explicit retry during a
  failed follow-up.
- VidSrc now respects native Off and saves the language when the viewer
  turns a disabled track back on. It retains the language of a matching
  same-episode file when no preference was saved. A stale provider dropdown
  cannot veto an explicitly requested working file. The TV controls show the
  active app captions and can restore them on pause. A disabled native track
  keeps its own menu entry alongside Retry and alternate app languages.
  Regional choices survive track changes and differences in how servers
  name their languages. A temporary loss of the active video allows one
  new request. VidSrc skips partial, songs-only and signs-only replacements.
  Fullscreen video gets its own caption layer, with a temporary text track
  for older WebViews. PiP hides the app selector and provider captions.
  During fullscreen episode changes,
  PiP waits for a playing replacement before it becomes available again.
  These changes were checked offline.
- VidSrc can now request standalone captions if its player has no usable file.
  The catalogue checks the selected movie or exact TV episode before calling
  The Subtitle DB with its TMDB ID and language. Only the catalogue loads
  `subtitles.js`. The lookup uses no key, cookies or referrer. The catalogue
  credit links to the service and copies its address on tap, leaving navigation
  inside the app. Keep this attribution with the integration. The lookup does
  not play another stream. Phone and TV have app subtitle choices for players
  without a usable track menu. The owner opened VidSrc first with an empty
  cache, confirmed one set of synchronized English captions and then verified
  all seven servers played with captions and no ads, redirects or unwanted
  switches in the manual Windows viewer. Nothing was installed.
- CineSrc rejected the first subtitle file for Parks and Recreation S1 E1.
  The owner reproduced this in the Windows test viewer and confirmed another
  English file worked on the same server, but the text sat near the middle.
  The local player now repairs recognizable nonstandard subtitle times and
  can try one other full file in the same language on startup. Manual choices,
  including Off, take priority. CineSrc now anchors inline dialogue near the
  bottom and keeps explicit position changes separate from text styling.
  The owner confirmed automatic English captions near the bottom on CineSrc
  and no ads in the manual check. All seven providers played in the Windows
  viewer. Two follow-up problems affected VidSrc and AnimePahe.
  Keep live testing manual and local. The owner declined installation.
- AnimePahe and VidNest now start at the final vidnest.org player address.
  The original redirect lost the iframe's fullscreen permission. AnimePahe
  suppresses native subtitle rendering while Artplayer shows the same cues.
  The owner confirmed AnimePahe is working. The log records fullscreen entry
  and exit. The controls hid on their own when idle.
- VidSrc playback worked but its search reported the subtitle service was
  not responding. A checked TV language can now retry after an empty search.
  The owner asked for reuse of captions already loaded on the same episode.
  On the same watch page, the latest selected series track can be kept in
  memory for VidSrc. The app checks the exact title, season, episode,
  language and runtime. The file is never added to saved preferences. A
  previous manual run confirmed the fallback displayed English once, in sync,
  with no ad. A fresh start now uses a direct lookup if needed.
- The owner manually played VidSrc and VidFast on Parks and Recreation S1 E1
  in ordinary Chrome Guest. Both played. An ad opened in another tab or window
  while the player stayed open. The website does not run the app's ad filter.
  The automated 403s are specific to the earlier test conditions. Their exact
  cause is unknown. The catalogue uses vidfast.pro and this local app build uses
  player.vidfast.vc. Both use the same VidSrc URL.
- A local Windows test viewer uses the existing WebView2 runtime, signed APK
  scripts, compiled Java filter and popup handling. It is operated manually
  without installing anything. The viewer and log are in
  `IntoMoviesAndroid/build/direct-playback/` as `ManualPlayback.exe` and
  `manual-session.log`. All seven returned HTTP 200 and produced audio, including
  VidSrc's nested KeepFast and VidFast's direct player. The owner confirmed all
  seven played directly without ads, redirects or unwanted server changes.
  VidNest and AnimePahe had slow starts. CineSrc had a subtitle warning.
  These results apply to Windows. No Android device was used.
- An earlier Windows viewer used the assets from
  `IntoMoviesAndroid/build/direct-captions/IntoMovies-captions.apk`.
  The manual viewer, session log and results are `DirectCaptions.exe`,
  `manual-session.log` and `Results.md` in that directory.
- In earlier automated Chrome tests, five providers played on both layouts. VidSrc's nested
  KeepFast page and VidFast's direct player returned HTTP 403 before video.
  The unchanged catalogue reproduced both failures without any app filter or
  scripts. KeepFast showed a LiteSpeed access denial. VidFast showed a Cloudflare
  block page. Neither named a rule. No client fix was established for these 403s.
  The latest investigation changed local test tools only. UTC timestamps and
  request IDs are in `Provider-requests.md` beside the APK. Nothing was sent.
  Startup failures and timeouts now offer a retry on the selected server.
  An explicit tap or OK reloads the same movie or episode. None of the seven
  current servers switches automatically. The viewer can still use the picker.
  TV fullscreen preserves focus on the prompt and VidFast's TV Play action
  recognizes both saved player layouts. VidSrc errors must match the selected
  movie or the exact season and episode. The player retains Play retries through
  short pauses and TV picker interruptions.
- TV Back and update focus respect recovery prompts. Switching servers keeps the
  player fullscreen. TV seek works in expanded view after autoplay. Phone Back
  cancels pending season changes and dismisses Clear history. A delayed update
  confirmation shows progress or retry feedback if a feed check fails.
- History suggests watched items only. TV offers Remove per card. Only confirmed
  Clear all can wipe unrelated progress and timing. Tab changes and Back avoid
  reopening a dismissed watch page. Search merges duplicate Discover shelf IDs.
  A cleared last subtitle adjustment stays at zero. Brief player fades preserve
  saved time and captions.
- VidSrc uses KeepFast. The app removes its extra ad frame and blocks separate ad
  requests. Older WebViews without early script injection clear the ad field from
  matching playback replies, keeping the video and fallback data. Unrecognized or
  unreachable replies fall back to normal WebView handling.
- CineSrc's popup scripts and backup loader are blocked. Across players the app
  closes hidden ad dialogs, preserves settings and restores ad filtering when
  player components are added or redrawn. Direct player HTTP and connection
  failures clear the cover immediately, including after VidNest redirects.
- The live catalogue now offers CineSrc in place of Wave. The app recognizes CineSrc's
  season and episode query and sends both VidFast link formats to its direct player.
- The previous release was [IntoMovies v1.2.17](https://github.com/agragon-louh/intomovies-phone-app/releases/tag/v1.2.17)
  (versionCode 20, tag at `77d8067`).
- In the app, the selected movie or TV episode uses the [direct player](https://docs.vidfast.vc/embedding)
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
- The signed release file is `IntoMoviesAndroid/build/release-v1.2.18/IntoMovies.apk`.
  Version 1.2.18 (21) is 522,069 bytes. SHA-256 is
  `08e8df61e45d9bf8b21fcad71d7b6287f573b53ae64394901502272f910ad577`.
  All 372 JavaScript and 97 JVM tests passed, including the new intro and
  subtitle tests. Release lint reported no issues. The package retains the
  application ID, phone and TV launchers and signing certificate of the
  public v1.2.17 APK. All nine assets match the manual seven-player check.
  No device installation was performed.
- The manual playback build is `IntoMoviesAndroid/build/player-check/IntoMovies-player.apk`.
  It is 522,065 bytes, version 1.2.17 (20), SHA-256
  `5d750be8dce8067f62fcafd88221b48bce6ec180f24ae4c011ce325ccd0e9f60`.
  Both launchers and the published signing certificate were verified.
  Release assembly, release lint and JavaScript syntax checks passed. All
  nine assets matched the source. Only player.js and startup.js differ
  from the offline review package. Nothing was installed or published.
  See `IntoMoviesAndroid/build/seven-live/Results.md` and `observations.log`
  for the latest full manual pass. All eight provider changes followed
  manual choices. CineSrc, VidSrc, HiAnime and VidNest passed 20 seconds.
  VidFast, VidLink and AnimePahe had shorter visits. VidNest had no playback
  for 39 seconds on the first visit and started in five seconds on the retry.
  HiAnime episode 1 stayed manual. Episode 4 jumped to 1:51 after five
  seconds. No opening control was observed for the other providers.
  In this run VidSrc had a same-episode caption file. The earlier player-check
  session on this APK covered direct caption lookup and both ad layouts.
  An earlier 1,207-second stream had no verified file and was not repeated.
  See `IntoMoviesAndroid/build/review-rounds/Manual-live.md` for those checks.
- Nine rounds of review covered the phone and TV app. The report records
  25 corrected cases. The last blind pass found no further reproducible
  issues within the offline scope.
- The offline review APK is `IntoMoviesAndroid/build/review-rounds/IntoMovies-reviewed.apk`.
  The same directory contains `Results.md`, `gradle.log`, `tests.log` and `serial.log`.
  All 368 JavaScript and 97 JVM tests passed. Release assembly and lint
  passed. All nine packaged assets match source, and the built-in blocklist
  covers the 28 update domains. The 517,941-byte APK still has version
  1.2.17 (20), both launchers and the published signing certificate. SHA-256
  `4e95ed7dea69f56d59ead8c317d0c96562f810ae4cd05c06545c05708611b7db`.
  The owner tested all seven players in the manual Windows viewer using
  that package. VidSrc and VidFast prompted the two follow-up fixes above.
- The earlier manual run used Parks and Recreation S1 E1 and anime-45.
  VidSrc and KeepFast returned HTTP 200. At 13:45:25 UTC there were no
  cached captions or native tracks. Audio began at 13:45:27 and the app's
  direct search fetched WebVTT at 13:45:29. Captions appeared at 13:45:30.
  VidFast, VidLink, CineSrc, HiAnime, VidNest and AnimePahe followed. All
  returned HTTP 200 with audio. No popup or external navigation was logged.
  Details are in `IntoMoviesAndroid/build/direct-captions/Results.md`.
- In the earlier session reuse check, CineSrc supplied 434 cues for Parks and Recreation
  S1 E1. VidSrc kept its own video and drew the first fallback line six seconds
  after playback started. The videos lasted 1,294 and 1,296 seconds. The owner
  confirmed the timing visually. The seven-server run and focused follow-ups
  are separate sessions. See `IntoMoviesAndroid/build/caption-session/Results.md`.
- The direct caption build passed 92 JVM tests, 340 JavaScript tests, release assembly
  and lint. Its 514,533-byte APK matches the published signing certificate and
  includes the phone and TV launchers. All nine packaged assets match source
  and the Windows viewer's files. SHA-256
  `3b922367343effda572f3be82d57cb7f600be720261777134864abbe12840ad9`.
- The manual viewer used the same six phone scripts and blocklist as the APK,
  verified by hash. Additional local Android 14 simulations passed in phone
  and TV modes. All eight native new-window attempts were declined, with and
  without a user gesture. Optional WebView features were disabled in that test.
- Latest live checks in isolated Chrome used the packaged scripts and compiled
  rules. All 14 sessions kept the selected server. Ten passed with the same
  visible video advancing, pausing and resuming. Four stopped before playback
  with 403. The new test counts each HTTP denial once even if the browser also
  refuses to display its error page. There were 55 filtered requests and no
  pop-ups, dialogs, downloads or external navigations. No ad markers or blocked
  center controls were seen in 115 samples. See `strict-summary.json` in
  `build/direct-playback/`. Android playback and late ads remain unverified.
- Earlier live check in isolated Chrome with the app's compiled rules and scripts.
  CineSrc, VidLink, HiAnime, VidNest and AnimePahe decoded video on phone and TV
  layouts. The selected server stayed unchanged in all 18 sessions. All ten
  direct plays paused and resumed. CineSrc showed a subtitle response warning.
  VidSrc and VidFast returned HTTP 403 on series and movies before video. All four
  manual movie retries reached the same players and repeated the refusal. A separate
  check of the original catalogue VidFast link also returned HTTP 403.
  The rules blocked 67 requests. No pop-ups or script dialogs appeared and 152
  samples showed no matching ad overlays. These short muted Chrome checks cannot
  rule out later ads or establish native playback. Nothing was installed.
- An offline outage test caught lost TV focus on fullscreen entry and rapid reloads
  that left the old error document in place. Both fixes passed all 28 direct and
  nested retry cases using the packaged scripts, a saved catalogue and local video.
  All 16 legacy VidSrc cases passed on repeat after one unfiltered baseline timeout.
  Details are in `build/direct-playback/Results.md` under the app.
- Additional reviews covered TV focus, switching and cancellation in five fullscreen
  modes, brief fades, History search, removal, missing title IDs and tab exits.
  Offline Chrome and Android 14 simulations exercised Back, delayed update retries
  and player failure callbacks. The final review found no other reproducible blocker
  in the tested flows. See `build/verified-playback/Playback-review.md` in the app.
- The live catalogue (`index-CKo09lSV.js`) and seven player entry pages responded.
  Offline Chrome passed 28 direct and nested phone and TV checks with the catalogue,
  local video and late overlays on CineSrc, VidLink, VidFast, VidSrc, HiAnime, VidNest
  and AnimePahe. Four cached Wave cases passed. Live Wave timed out.
- Replayed the saved VidSrc and KeepFast pages with simulated replies. All four modern
  player checks passed. On the older WebView path the original replies triggered ads
  in six of eight cases. The filtered replies triggered none and the backup picker worked.
  The earlier KeepFast metadata request returned 403. See the live results above.
- Four offline Android 14 Robolectric checks covered requests, dialogs, simulated
  KeepFast replies and player failures across all seven servers. The isolated copy
  disables optional WebView features and uses a simulated network connection.
  Chrome passed 288 input checks and 36 focused dialog cases, including late ad
  markers, redrawn components and delayed settings. One TV pointer test focused
  Dismiss unexpectedly. It did not recur in 70 repeated switches. Test files are
  in `IntoMoviesAndroid/build/ads-check/`.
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
- No Android device was connected. Actual Android playback, download time and
  audio sync on hardware remain unverified.

## Next
1. Keep testing local. The owner declined installation. Use manual checks for
   live playback. The automated 403s did not reproduce with manual operation.
   The earlier provider reports are local and unsent. Keep each choice on the
   selected server. The app's standalone caption fallback depends on The
   Subtitle DB having a suitable match. Never start another player automatically
   to populate captions.
2. Hardware checks remain pending separate authorization. On a phone and the TCL,
   start with VidSrc, especially the first tap and Retry. Check CineSrc, VidFast and
   the other choices.
   Confirm that settings and captions open and ads do not take the first tap.
   Verify sound on first playback, manual mute and resume, TV controls, startup on a
   slow connection, server switching and the next episode.
3. Check the in-app update from v1.2.17 on the TCL TV and phone outside fullscreen.
   In v1.2.18, try CineSrc and VidSrc. Adjust timing
   and style, choose another language or Off, close the app and reopen on each server.
   Check the delay on the same series and then another title. Check appearance and timing
   against speech after switching and autoplay.
4. On a phone, let a series and anime advance twice in fullscreen. Check landscape, hidden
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
