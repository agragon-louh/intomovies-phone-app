// Runs in every frame (including the nested video-player frames) before the page's own scripts.
// Adds YouTube-style gestures to the biggest <video> in the frame (fullscreen only):
//   double-tap left/right  -> back/forward 15 s (more taps add more)
//   hold right half        -> 2x speed while held (1.5x on a TV)
//   hold left half         -> rewind while held (accumulates, one seek on release)
(() => {
  const INTERACTIVE_SELECTOR =
    'button, a, input, select, textarea, [role="button"], [role="slider"], [role="menu"], ' +
    '[role="menuitem"], [role="menuitemradio"], [role="dialog"], media-control-bar, ' +
    'media-time-range, media-volume-range, .notflix-controlbar, .notflix-custom-time-range, ' +
    '.vjs-control-bar, .emb-bar, .emb-menu';

  function shouldFixCinesrcLift(hostname, isTv, vw, vh, hasCustomized) {
    if (hasCustomized) return false;
    if (hostname !== 'cinesrc.st' && !hostname.endsWith('.cinesrc.st')) return false;
    return !!isTv || (vw > 640 && vh > 640);
  }

  function isInteractiveTarget(target) {
    if (!target) return false;
    const el = typeof target.closest === 'function' ? target : target.parentElement;
    return !!(el && typeof el.closest === 'function' && el.closest(INTERACTIVE_SELECTOR));
  }

  function shouldRelayOuter(outer, fs) {
    return !!(outer || fs);
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { shouldFixCinesrcLift, isInteractiveTarget, shouldRelayOuter };
  }

  if (typeof window === 'undefined' || !window.document) return;
  if (window.__imGestures) return;
  window.__imGestures = true;

  // No popups from any frame.
  try { Object.defineProperty(window, 'open', { value: () => null, writable: false }); }
  catch (e) { window.open = () => null; }

  const SEEK = 15, DOUBLE_MS = 300, HOLD_MS = 450;
  // MainActivity prepends `window.__imTv=true;` to this script on a TV. 2x decoding is too heavy
  // for a weak TV chip.
  const TV = window.__imTv === true;
  const HOLD_RATE = TV ? 1.5 : 2;
  const REWIND_TICK_MS = 200;

  // Hide the player's own screen lock (Cinesrc/"Wave"): the app has its own lock.
  const hideCss = document.createElement('style');
  hideCss.textContent = 'button[aria-label="Lock controls"]{display:none!important}';
  const host = location.hostname;
  // On the site itself: in portrait, give the 16:9 player box more height so the
  // player's controls (title, seek bar, buttons) don't pile on top of each other.
  if (host === 'intomovies.vercel.app') {
    hideCss.textContent += '@media (orientation:portrait){.player{aspect-ratio:1/1!important}}';
  }
  // Wave's server picker floats over the top of the player and covers its title.
  // In portrait, put the player below the picker; in fullscreen, hide the bar and badge.
  if (host === 'embedwave.cc') {
    hideCss.textContent +=
      '@media (orientation:portrait){' +
      '.emb-bar{background:#000!important}' +
      '.emb-frame{top:56px!important;height:calc(100% - 56px)!important}}' +
      'html.im-fs .emb-bar,html.im-fs .emb-badge{display:none!important}';
  }
  // Cinesrc subtitle fixes:
  // - Native <track> fallback shifts -100px + --subtitle-lift (-125px total on phones); reset it.
  // - TV WebViews (~960x540 CSS px, no touch) and tablets miss Cinesrc's mobile query and get
  //   a desktop 100px bottom lift, pushing captions to the middle of the screen.
  if (host === 'cinesrc.st' || host.endsWith('.cinesrc.st')) {
    hideCss.textContent += 'video::-webkit-media-text-track-container{transform:none!important}';
    let hasCustomized = false;
    try {
      const raw = localStorage.getItem('cinesrc-subtitle-display');
      if (raw) hasCustomized = JSON.parse(raw).hasCustomizedSubtitles === true;
    } catch (e) {}
    if (!hasCustomized) {
      if (TV) {
        hideCss.textContent +=
          ':root{--subtitle-lift:5.5vh!important;--subtitle-glass-font-size:clamp(1.4rem,4.5vh,3.2rem)!important;' +
          '--subtitle-font-size-preferred:2.5vw!important;--subtitle-font-size-max:3.2rem!important}';
      } else {
        hideCss.textContent +=
          '@media (min-width:641px) and (min-height:641px){:root{--subtitle-lift:20px!important}}' +
          '@media (max-width:500px){:root{--subtitle-glass-font-size:clamp(0.95rem,3.8vw,1.25rem)!important}}';
      }
    }
  }
  (function add() {
    const head = document.head || document.documentElement;
    if (head) head.appendChild(hideCss); else setTimeout(add, 0);
  })();

  function biggestVideo() {
    let best = null, area = 0;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect(), a = r.width * r.height;
      if (a > area) { area = a; best = v; }
    }
    return area > 0 ? best : null;
  }

  // Stop long-press text selection / "Copy" menus inside player frames.
  let styled = false;
  function noSelect() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = '*{-webkit-user-select:none!important;user-select:none!important;' +
                    '-webkit-touch-callout:none!important}';
    (document.head || document.documentElement).appendChild(s);
    document.addEventListener('contextmenu', e => e.preventDefault(), true);
  }

  // Bubble shown on the left or right of the video (22% clears the phone lock button).
  let badge = null, hideTimer = null;
  function show(text, side, sticky) {
    if (!badge) {
      badge = document.createElement('div');
      const pad = TV ? '1.8vh 2.8vh' : '14px 22px';
      const font = TV ? '600 clamp(18px,3.3vh,36px) system-ui,sans-serif' : '600 18px system-ui,sans-serif';
      badge.style.cssText = 'position:fixed;top:50%;transform:translateY(-50%);z-index:2147483647;' +
        `pointer-events:none;padding:${pad};border-radius:999px;background:rgba(0,0,0,.55);` +
        `color:#fff;font:${font};transition:opacity .2s;opacity:0`;
    }
    const container = document.fullscreenElement || document.webkitFullscreenElement || document.body;
    if (badge.parentNode !== container) container.appendChild(badge);
    badge.textContent = text;
    badge.style.left = side === 'L' ? '22%' : '';
    badge.style.right = side === 'R' ? '22%' : '';
    badge.style.opacity = '1';
    clearTimeout(hideTimer);
    if (!sticky) hideTimer = setTimeout(hide, 650);
  }
  function hide() { if (badge) badge.style.opacity = '0'; }

  let inFullscreen = false;
  let video = null, side = null, startX = 0, startY = 0;
  let holdTimer = null, holding = null, rewindTimer = null, savedRate = 1, rewound = 0;
  let lastTapTime = 0, lastSide = null, seekTotal = 0, wasPlaying = false;

  function stopHold() {
    if (holding === 'R' && video) video.playbackRate = savedRate;
    clearInterval(rewindTimer);
    rewindTimer = null;
    if (holding === 'L' && video && rewound > 0) {   // one seek on release (smoother on HLS)
      video.currentTime = Math.max(0, video.currentTime - rewound);
    }
    rewound = 0;
    holding = null;
    hide();
  }

  document.addEventListener('touchstart', e => {
    video = null;
    if (e.touches.length !== 1) { clearTimeout(holdTimer); return; }
    if (!(inFullscreen || document.fullscreenElement || document.webkitFullscreenElement)) return;
    if (isInteractiveTarget(e.target)) return;
    video = biggestVideo();
    if (!video) return;
    noSelect();
    const t = e.touches[0], r = video.getBoundingClientRect();
    if (t.clientY < r.top || t.clientY > r.bottom) { video = null; return; }
    startX = t.clientX; startY = t.clientY;
    side = startX < r.left + r.width / 2 ? 'L' : 'R';
    if (performance.now() - lastTapTime > DOUBLE_MS) wasPlaying = !video.paused;

    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      holding = side;
      if (side === 'R') {
        savedRate = video.playbackRate || 1;
        video.playbackRate = HOLD_RATE;
        show(HOLD_RATE + '×  ▶▶', 'R', true);
      } else {
        rewound = 0;
        show('◀◀  −0s', 'L', true);
        rewindTimer = setInterval(() => {
          rewound = Math.min(video.currentTime, rewound + 1);
          show('◀◀  −' + Math.round(rewound) + 's', 'L', true);
        }, REWIND_TICK_MS);
      }
    }, HOLD_MS);
  }, { capture: true, passive: true });

  document.addEventListener('touchmove', e => {
    const t = e.touches[0];
    if (t && Math.hypot(t.clientX - startX, t.clientY - startY) > 15) clearTimeout(holdTimer);
  }, { capture: true, passive: true });

  document.addEventListener('touchend', e => {
    clearTimeout(holdTimer);
    if (!video) return;
    if (holding) {                         // end of a hold: swallow it so the player doesn't toggle
      stopHold();
      e.preventDefault(); e.stopPropagation();
      return;
    }
    const now = performance.now();
    if (now - lastTapTime < DOUBLE_MS && side === lastSide) {
      seekTotal += SEEK;
      const d = side === 'R' ? SEEK : -SEEK;
      const dur = isFinite(video.duration) ? video.duration : Infinity;
      video.currentTime = Math.min(dur, Math.max(0, video.currentTime + d));
      show(side === 'R' ? `${seekTotal}s  ▶▶` : `◀◀  ${seekTotal}s`, side, false);
      if (wasPlaying && video.paused) video.play().catch(() => {});
      e.preventDefault(); e.stopPropagation();   // no click from the second tap
      lastTapTime = now;                         // keep tapping to add more
      return;
    }
    seekTotal = 0;
    lastTapTime = now;
    lastSide = side;
  }, { capture: true, passive: false });

  // Fullscreen state relay: MainActivity calls window.__imFs(true/false) in the main frame and
  // each frame relays it down to child frames so embedwave.cc can hide its server bar cleanly.
  function setFullscreen(on) {
    inFullscreen = !!on;
    if (document.documentElement) {
      document.documentElement.classList.toggle('im-fs', inFullscreen);
    }
    if (inFullscreen && document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    for (const f of document.querySelectorAll('iframe')) {
      try { f.contentWindow.postMessage({ imFs: inFullscreen }, '*'); } catch (e) {}
    }
  }
  window.__imFs = setFullscreen;

  // Remote-control media keys (Play/Pause, Fast-forward, Rewind). MainActivity calls
  // window.__imMedia(cmd) in the main frame only; each frame passes it on to its child frames
  // by postMessage (works across origins), and the frame whose fullscreen element holds the
  // video acts on it.
  // When the page above fullscreens this whole frame (the TV highlight does), there is no
  // fullscreen element in here: `outer` says an ancestor is fullscreen, so any video here counts.
  function mediaCommand(cmd, outer) {
    if (cmd === 'pause') {
      for (const vid of document.querySelectorAll('video')) {
        try { if (!vid.paused) vid.pause(); } catch (e) {}
      }
    }
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    const v = biggestVideo();
    if (v && ((fs && (fs === v || fs.contains(v))) || (outer && !fs))) {
      if (cmd === 'toggle') { if (v.paused) v.play().catch(() => {}); else v.pause(); }
      else if (cmd === 'play') v.play().catch(() => {});
      else if (cmd === 'fwd' || cmd === 'back') {
        const dur = isFinite(v.duration) ? v.duration : Infinity;
        v.currentTime = Math.min(dur, Math.max(0, v.currentTime + (cmd === 'fwd' ? SEEK : -SEEK)));
        show(cmd === 'fwd' ? SEEK + 's  ▶▶' : '◀◀  ' + SEEK + 's', cmd === 'fwd' ? 'R' : 'L', false);
      }
    }
    // Any fullscreen element here (section, video, or iframe) puts child frames in fullscreen too.
    const below = shouldRelayOuter(outer, fs);
    for (const f of document.querySelectorAll('iframe')) {
      try { f.contentWindow.postMessage({ imMedia: cmd, imOuter: !!below }, '*'); } catch (e) {}
    }
  }
  window.__imMedia = mediaCommand;
  window.addEventListener('message', e => {
    if (e.source === window.parent && e.data) {
      if (typeof e.data.imMedia === 'string') {
        mediaCommand(e.data.imMedia, e.data.imOuter === true);
      }
      if (typeof e.data.imFs === 'boolean') {
        setFullscreen(e.data.imFs);
      }
    }
  });

  document.addEventListener('touchcancel', () => { clearTimeout(holdTimer); if (holding) stopHold(); }, true);
})();
