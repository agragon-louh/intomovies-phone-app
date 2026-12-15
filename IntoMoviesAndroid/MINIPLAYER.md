# Mini-player on Android Home

Phones and tablets use the same WebView and playback session in both modes.
No second player, overlay permission or website change is required.

| Starting point | Home | Expand |
| --- | --- | --- |
| Fullscreen | Keep the existing Android PiP entry behavior | Return to fullscreen |
| Visible movie or episode playing on the watch page | Show the video alone | Restore the watch page and scroll position |
| Paused or ended page video, browsing or a preview outside the watch player | No PiP | No change |
| Android TV or unsupported device | Background the app and pause | No change |

## How it works

- The active frame chain in player.js reports playback to the watch page.
  Only the main site frame can send the inline playback signal to Android.
  A current WebView with document-start scripts and web message support is
  required for inline entry. Older versions retain the fullscreen path.
- MainActivity uses the same eligibility check for Android 12+ auto-entry and
  the older user-leave callback. The PiP callback defers updater UI and
  tells the page which presentation to use. A fully hidden app still pauses
  playback in all frames.
- Page mode temporarily sizes the visible player and its nested frames to
  the window. It keeps the media in place and removes the layout overrides
  when leaving PiP. Fullscreen mode keeps the provider's fullscreen layout.
- Both paths hide native cues and supported provider caption layers with
  temporary styles. The selected track and stored preferences are unchanged.
  Burned-in text, canvas rendering and unfamiliar overlays may remain visible.

## Device acceptance checks

1. On the A56, allow PiP. Play a movie on the watch page, scroll with the
   player still visible and press Home. Check for a video-only window,
   continuous audio and no captions. Expand and check the same scene,
   scroll position, selected language and current cue.
2. Repeat from fullscreen with subtitles enabled, then Off. Test native
   captions and custom overlays on live providers. Try a server switch,
   rotation, locked playback and rapid Home, expand and Home again.
3. Dismiss PiP. Listen for ten seconds and reopen. Check for stray audio,
   duplicate playback or hidden controls. Repeat with PiP permission denied.
4. Pause or finish a page video, browse, or scroll the player out of view.
   Home must leave without a floating window. Check that an inactive player
   cannot keep PiP enabled.
5. Cover gesture and button navigation, an Android 8?11 device, a tablet
   and TV exclusion. Confirm that update prompts stay out of the small window.
