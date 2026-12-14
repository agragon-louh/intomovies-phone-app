// Runs in every frame (including the nested video-player frames) before the page's own scripts.
// Adds YouTube-style gestures to the biggest <video> in the frame:
//   double-tap left/right  -> back/forward 15 s (more taps add more)
//   hold right half        -> 2x speed while held (1.5x on a TV)
//   hold left half         -> rewind while held (on a TV: counted up, one seek on release)
(() => {
  if (window.__imGestures) return;
  window.__imGestures = true;

  // No popups from any frame.
  try { Object.defineProperty(window, 'open', { value: () => null, writable: false }); }
  catch (e) { window.open = () => null; }

  // Hide the player's own screen lock (Cinesrc/"Wave"): the app has its own lock.
  const hideCss = document.createElement('style');
  hideCss.textContent = 'button[aria-label="Lock controls"]{display:none!important}';
  // On the site itself: in portrait, give the 16:9 player box more height so the
  // player's controls (title, seek bar, buttons) don't pile on top of each other.
  if (location.hostname === 'intomovies.vercel.app') {
    hideCss.textContent += '@media (orientation:portrait){.player{aspect-ratio:1/1!important}}';
  }
  // Wave's server picker floats over the top of the player and covers its title.
  // In the (now taller) portrait box, put the player below the picker instead.
  if (location.hostname === 'embedwave.cc') {
    hideCss.textContent += '@media (orientation:portrait){' +
      '.emb-bar{background:#000!important}' +
      '.emb-frame{top:56px!important;height:calc(100% - 56px)!important}}';
  }
  (function add() {
    const head = document.head || document.documentElement;
    if (head) head.appendChild(hideCss); else setTimeout(add, 0);
  })();

  const SEEK = 15, DOUBLE_MS = 300, HOLD_MS = 450;
  // MainActivity prepends `window.__imTv=true;` to this script on a TV. 2x decoding and a seek
  // five times a second are too heavy for a weak TV chip.
  const TV = window.__imTv === true;
  const HOLD_RATE = TV ? 1.5 : 2;
  const REWIND_TICK_MS = 200;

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

  // Bubble shown on the left or right of the video.
  let badge = null, hideTimer = null;
  function show(text, side, sticky) {
    if (!badge) {
      badge = document.createElement('div');
      badge.style.cssText = 'position:fixed;top:50%;transform:translateY(-50%);z-index:2147483647;' +
        'pointer-events:none;padding:14px 22px;border-radius:999px;background:rgba(0,0,0,.55);' +
        'color:#fff;font:600 18px system-ui,sans-serif;transition:opacity .2s;opacity:0';
    }
    const host = document.fullscreenElement || document.webkitFullscreenElement || document.body;
    if (badge.parentNode !== host) host.appendChild(badge);
    badge.textContent = text;
    badge.style.left = side === 'L' ? '12%' : '';
    badge.style.right = side === 'R' ? '12%' : '';
    badge.style.opacity = '1';
    clearTimeout(hideTimer);
    if (!sticky) hideTimer = setTimeout(hide, 650);
  }
  function hide() { if (badge) badge.style.opacity = '0'; }

  let video = null, side = null, startX = 0, startY = 0;
  let holdTimer = null, holding = null, rewindTimer = null, savedRate = 1, rewound = 0;
  let lastTapTime = 0, lastSide = null, seekTotal = 0, wasPlaying = false;

  function stopHold() {
    if (holding === 'R' && video) video.playbackRate = savedRate;
    clearInterval(rewindTimer);
    rewindTimer = null;
    if (TV && holding === 'L' && video && rewound > 0) {   // the one seek, on release
      video.currentTime = Math.max(0, video.currentTime - rewound);
    }
    rewound = 0;
    holding = null;
    hide();
  }

  document.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { clearTimeout(holdTimer); return; }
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
        show('◀◀  Rewinding', 'L', true);
        if (TV) {
          // No seeking while held: add up the time (1 s per tick, as before), show it, and
          // seek once in stopHold.
          rewound = 0;
          rewindTimer = setInterval(() => {
            rewound = Math.min(video.currentTime, rewound + 1);
            show('◀◀  −' + Math.round(rewound) + 's', 'L', true);
          }, REWIND_TICK_MS);
        } else {
          rewindTimer = setInterval(() => {
            video.currentTime = Math.max(0, video.currentTime - 1);
          }, REWIND_TICK_MS);
        }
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

  // Remote-control media keys (Play/Pause, Fast-forward, Rewind). MainActivity calls
  // window.__imMedia(cmd) in the main frame only; each frame passes it on to its child frames
  // by postMessage (works across origins), and the frame whose fullscreen element holds the
  // video acts on it.
  // When the page above fullscreens this whole frame (the TV highlight does), there is no
  // fullscreen element in here: `outer` says an ancestor is fullscreen, so any video here counts.
  function mediaCommand(cmd, outer) {
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    const v = biggestVideo();
    if (v && ((fs && (fs === v || fs.contains(v))) || (outer && !fs))) {
      if (cmd === 'toggle') { if (v.paused) v.play().catch(() => {}); else v.pause(); }
      else if (cmd === 'play') v.play().catch(() => {});
      else if (cmd === 'pause') v.pause();
      else if (cmd === 'fwd' || cmd === 'back') {
        const dur = isFinite(v.duration) ? v.duration : Infinity;
        v.currentTime = Math.min(dur, Math.max(0, v.currentTime + (cmd === 'fwd' ? SEEK : -SEEK)));
        show(cmd === 'fwd' ? SEEK + 's  ▶▶' : '◀◀  ' + SEEK + 's', cmd === 'fwd' ? 'R' : 'L', false);
      }
    }
    // A frame element in fullscreen here (or an ancestor in fullscreen) puts the frames below in it too.
    const below = outer || (fs && fs.tagName === 'IFRAME');
    for (const f of document.querySelectorAll('iframe')) {
      try { f.contentWindow.postMessage({ imMedia: cmd, imOuter: !!below }, '*'); } catch (e) {}
    }
  }
  window.__imMedia = mediaCommand;
  window.addEventListener('message', e => {
    if (e.source === window.parent && e.data && typeof e.data.imMedia === 'string') {
      mediaCommand(e.data.imMedia, e.data.imOuter === true);
    }
  });

  document.addEventListener('touchcancel', () => { clearTimeout(holdTimer); if (holding) stopHold(); }, true);
})();
