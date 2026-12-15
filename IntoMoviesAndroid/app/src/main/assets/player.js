// Runs in every frame (including the nested video-player frames) before the page's own scripts.
// Adds YouTube-style touch gestures on phones, Netflix-style D-pad OSD in TV fullscreen,
// subtitle/server-bar fixes, and phone voice-search button wiring on the top frame.
(() => {
  const INTERACTIVE_SELECTOR =
    'button, a, input, select, textarea, [role="button"], [role="slider"], [role="menu"], ' +
    '[role="menuitem"], [role="menuitemradio"], [role="dialog"], media-control-bar, ' +
    'media-time-range, media-volume-range, .notflix-controlbar, .notflix-custom-time-range, ' +
    '.vjs-control-bar, .emb-bar, .emb-menu';

  const TV_OSD_BUTTONS = ['back15', 'play', 'fwd15', 'cc', 'speed', 'exit_fs'];

  function shouldFixCinesrcLift(hostname, isTv, vw, vh, hasCustomized) {
    if (hostname !== 'cinesrc.st' && !hostname.endsWith('.cinesrc.st')) return false;
    if (isTv) return true;
    if (hasCustomized) return false;
    return vw > 640 && vh > 640;
  }

  function hasInteractiveMatch(node) {
    let cur = node;
    while (cur) {
      const el = typeof cur.closest === 'function' ? cur : cur.parentElement;
      if (el && typeof el.closest === 'function' && el.closest(INTERACTIVE_SELECTOR)) return true;
      const root = typeof cur.getRootNode === 'function' ? cur.getRootNode() : null;
      cur = root && root.host ? root.host : null;
    }
    return false;
  }

  function containsDeep(container, target) {
    let cur = target;
    while (cur) {
      if (cur === container) return true;
      cur = cur.parentNode || cur.host || null;
    }
    return false;
  }

  function isInteractiveTarget(targetOrEvent) {
    if (!targetOrEvent) return false;
    if (typeof targetOrEvent.composedPath === 'function') {
      const path = targetOrEvent.composedPath();
      for (let i = 0; i < path.length; i++) {
        const n = path[i];
        if (!n) continue;
        if (typeof n.matches === 'function' && n.matches(INTERACTIVE_SELECTOR)) return true;
        if (typeof n.closest === 'function' && n.closest(INTERACTIVE_SELECTOR)) return true;
      }
      return false;
    }
    return hasInteractiveMatch(targetOrEvent);
  }

  function shouldRelayOuter(outer, fs) {
    return !!(outer || fs);
  }

  function cleanPromptLabel(text) {
    return String(text || '')
      .replace(/\s+/g, ' ')
      .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9)]+$/g, '')
      .trim();
  }

  function isSkipIntroLabel(text) {
    const s = cleanPromptLabel(text);
    return /^skip\s*(intro|opening|op|recap|outro|credits)(\s*(\(?\d+s?\)?|now))?$/i.test(s);
  }

  function isNextEpisodeLabel(text) {
    const s = cleanPromptLabel(text);
    return /^(play\s+|watch\s+)?next\s*(ep\.?|episode)(\b|$)/i.test(s)
      || /^(play|watch)\s+next(\b|$)/i.test(s)
      || /^up\s+next(\b|$)/i.test(s);
  }

  function isPromptButtonLabel(text) {
    return isSkipIntroLabel(text) || isNextEpisodeLabel(text);
  }

  /** Pure state machine for the Netflix-style TV fullscreen player OSD. */
  function tvOsdStep(state, key, trackCount, hasPrompt) {
    const s = state || { visible: false, row: 'buttons', index: 1, ccOpen: false, ccIndex: 0 };
    const tc = Math.max(0, Number(trackCount) || 0);
    const next = (patch) => Object.assign({}, s, patch);

    const mediaMap = {
      media_toggle: 'toggle',
      media_play: 'play',
      media_pause: 'pause',
      media_fwd: 'fwd15',
      media_back: 'back15'
    };

    if (!s.visible) {
      if (key === 'ok' && hasPrompt) {
        return { state: s, action: 'activate_prompt' };
      }
      if (key === 'back') {
        return { state: s, action: null };
      }
      if (mediaMap[key] || key === 'ok' || key === 'left' || key === 'right'
          || key === 'up' || key === 'down' || key === 'wake') {
        return { state: next({ visible: true, row: 'buttons', index: 1, ccOpen: false }), action: null };
      }
      return { state: s, action: null };
    }

    if (mediaMap[key]) {
      return { state: next({ visible: true, row: 'buttons', index: 1, ccOpen: false }), action: mediaMap[key] };
    }
    if (key === 'wake') {
      return { state: s, action: null };
    }

    if (s.ccOpen) {
      if (tc === 0) return { state: next({ ccOpen: false, ccIndex: 0 }), action: null };
      const curCc = Math.max(0, Math.min(tc, s.ccIndex || 0));
      if (key === 'up') return { state: next({ ccIndex: Math.max(0, curCc - 1) }), action: null };
      if (key === 'down') return { state: next({ ccIndex: Math.min(tc, curCc + 1) }), action: null };
      if (key === 'ok') return { state: next({ ccOpen: false, ccIndex: curCc }), action: 'cc_pick' };
      if (key === 'left' || key === 'right' || key === 'back') return { state: next({ ccOpen: false }), action: null };
      return curCc !== s.ccIndex ? { state: next({ ccIndex: curCc }), action: null } : { state: s, action: null };
    }

    if (key === 'back') return { state: next({ visible: false, ccOpen: false }), action: null };

    if (s.row === 'scrub') {
      if (key === 'left') return { state: s, action: 'back15' };
      if (key === 'right') return { state: s, action: 'fwd15' };
      if (key === 'down') return { state: next({ row: 'buttons', index: 1 }), action: null };
      if (key === 'ok') return { state: s, action: 'toggle' };
      return { state: s, action: null };
    }

    if (key === 'left') return { state: next({ index: Math.max(0, s.index - 1) }), action: null };
    if (key === 'right') return { state: next({ index: Math.min(TV_OSD_BUTTONS.length - 1, s.index + 1) }), action: null };
    if (key === 'up') return { state: next({ row: 'scrub' }), action: null };
    if (key === 'down') return { state: next({ visible: false, ccOpen: false }), action: null };
    if (key === 'ok') {
      if (s.index === 0) return { state: s, action: 'back15' };
      if (s.index === 1) return { state: s, action: 'toggle' };
      if (s.index === 2) return { state: s, action: 'fwd15' };
      if (s.index === 3) return tc > 0 ? { state: next({ ccOpen: true }), action: null } : { state: s, action: null };
      if (s.index === 4) return { state: s, action: 'speed' };
      if (s.index === 5) return { state: next({ visible: false, ccOpen: false }), action: 'exit_fs' };
    }
    return { state: s, action: null };
  }

  function normalizeSuggestions(items, limit) {
    const cap = Math.max(1, Number(limit) || 6);
    const out = [];
    const seen = new Set();
    for (let i = 0; i < (items ? items.length : 0); i++) {
      const it = items[i];
      if (!it) continue;
      const title = String(it.title || '').replace(/\s+/g, ' ').trim();
      if (!title) continue;
      const meta = String(it.meta || '').replace(/\s+/g, ' ').trim();
      const key = title.toLowerCase() + '|' + meta.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ title, meta });
      if (out.length >= cap) break;
    }
    return out;
  }

  function parseTmdbSuggestions(data, fallbackType, limit) {
    const raw = data && Array.isArray(data.results) ? data.results : [];
    const mapped = [];
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      if (!r || (r.media_type && r.media_type !== 'movie' && r.media_type !== 'tv')) continue;
      const title = String(r.title || r.name || '').trim();
      if (!title) continue;
      const isTvItem = r.media_type === 'tv' || (!r.media_type && fallbackType === 'tv');
      const year = String(r.release_date || r.first_air_date || '').slice(0, 4);
      const meta = (isTvItem ? 'TV' : 'Movie') + (/^\d{4}$/.test(year) ? ' · ' + year : '');
      mapped.push({ title, meta });
    }
    return normalizeSuggestions(mapped, limit);
  }

  function parseAnimeSuggestions(data, limit) {
    const media = data && data.data && data.data.Page && Array.isArray(data.data.Page.media)
      ? data.data.Page.media : [];
    const mapped = [];
    for (let i = 0; i < media.length; i++) {
      const m = media[i];
      if (!m) continue;
      const title = String((m.title && (m.title.english || m.title.romaji)) || '').trim();
      if (!title) continue;
      const yr = m.startDate && m.startDate.year ? String(m.startDate.year) : '';
      const meta = 'Anime' + (/^\d{4}$/.test(yr) ? ' · ' + yr : '');
      mapped.push({ title, meta });
    }
    return normalizeSuggestions(mapped, limit);
  }

  function filterLocalTitles(titles, query, limit) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    const prefix = [];
    const sub = [];
    for (let i = 0; i < (titles ? titles.length : 0); i++) {
      const t = String(titles[i] || '').replace(/\s+/g, ' ').trim();
      if (!t) continue;
      const lo = t.toLowerCase();
      if (lo.indexOf(q) === 0) prefix.push({ title: t, meta: '' });
      else if (lo.indexOf(q) > 0) sub.push({ title: t, meta: '' });
    }
    return normalizeSuggestions(prefix.concat(sub), limit);
  }

  function preferredTrackMode(tracks, savedMode) {
    for (let i = 0; i < (tracks ? tracks.length : 0); i++) {
      if (tracks[i] && tracks[i].mode === 'hidden') return 'hidden';
    }
    return savedMode === 'hidden' ? 'hidden' : 'showing';
  }

  function resetCinesrcSubPrefs(storage) {
    if (!storage) return false;
    try {
      if (storage.getItem('im_cinesrc_sub_reset_v1') === '1') return false;
      storage.removeItem('cinesrc-subtitle-preference');
      const keys = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (k && k.indexOf('cinesrc-subtitle-selection:') === 0) keys.push(k);
      }
      for (let i = 0; i < keys.length; i++) storage.removeItem(keys[i]);
      const raw = storage.getItem('cinesrc_player_settings');
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            parsed.preferredSubtitleLanguage = 'English';
            parsed.subtitlesEnabled = true;
            storage.setItem('cinesrc_player_settings', JSON.stringify(parsed));
          }
        } catch (e) {}
      }
      storage.setItem('im_cinesrc_sub_reset_v1', '1');
      return true;
    } catch (e) {
      return false;
    }
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      shouldFixCinesrcLift,
      isInteractiveTarget,
      shouldRelayOuter,
      isSkipIntroLabel,
      isNextEpisodeLabel,
      isPromptButtonLabel,
      tvOsdStep,
      TV_OSD_BUTTONS,
      normalizeSuggestions,
      parseTmdbSuggestions,
      parseAnimeSuggestions,
      filterLocalTitles,
      preferredTrackMode,
      resetCinesrcSubPrefs,
      containsDeep
    };
  }

  if (typeof window === 'undefined' || !window.document) return;
  if (window.__imGestures) return;
  window.__imGestures = true;

  // No popups from any frame.
  try { Object.defineProperty(window, 'open', { value: () => null, writable: false }); }
  catch (e) { window.open = () => null; }

  const SEEK = 15, DOUBLE_MS = 300, HOLD_MS = 450;
  // MainActivity prepends `window.__imTv=true;` to this script on a TV.
  const TV = window.__imTv === true;
  const HOLD_RATE = 2;
  const REWIND_TICK_MS = 200;
  const OSD_HIDE_MS = 5000;
  const SPEEDS = [1, 1.25, 1.5, 0.75];

  // Hide the player's own screen lock (Cinesrc/"Wave"): the app has its own lock.
  const hideCss = document.createElement('style');
  hideCss.textContent = 'button[aria-label="Lock controls"]{display:none!important}';
  const host = location.hostname;
  if (host === 'intomovies.vercel.app') {
    hideCss.textContent +=
      '@media (orientation:portrait){.player{aspect-ratio:1/1!important}}' +
      'html.im-fs .server-bar{display:none!important}';
  }
  // Wave's server picker floats over the top of the player: move below in portrait,
  // and hide whenever the video is playing or fullscreen.
  if (host === 'embedwave.cc') {
    hideCss.textContent +=
      '@media (orientation:portrait){' +
      '.emb-bar{background:#000!important}' +
      'html:not(.im-fs):not(.im-playing) .emb-frame{top:56px!important;height:calc(100% - 56px)!important}' +
      'html.im-fs .emb-frame,html.im-playing .emb-frame{top:0!important;height:100%!important}}' +
      'html.im-fs .emb-bar,html.im-fs .emb-badge,' +
      'html.im-playing .emb-bar,html.im-playing .emb-badge{display:none!important}';
  }
  // Cinesrc subtitle fixes + pin TV subtitles to very bottom-center across players.
  if (host === 'cinesrc.st' || host.endsWith('.cinesrc.st')) {
    if (TV) {
      try { resetCinesrcSubPrefs(localStorage); } catch (e) {}
    }
    hideCss.textContent += 'video::-webkit-media-text-track-container{transform:none!important}';
    let hasCustomized = false;
    try {
      const raw = localStorage.getItem('cinesrc-subtitle-display');
      if (raw) hasCustomized = JSON.parse(raw).hasCustomizedSubtitles === true;
    } catch (e) {}
    if (TV) {
      hideCss.textContent +=
        ':root{--subtitle-lift:0px!important}' +
        '[style*="--subtitle-overlay-bottom"]>div{bottom:2.5vh!important;top:auto!important;margin-bottom:0!important;transform:none!important}' +
        ':root.im-osd-open [style*="--subtitle-overlay-bottom"]>div{bottom:20vh!important}' +
        ':root.im-osd-open video::-webkit-media-text-track-container{transform:translateY(-18vh)!important}';
      if (!hasCustomized) {
        hideCss.textContent +=
          ':root{--subtitle-glass-font-size:clamp(1.4rem,4.5vh,3.2rem)!important;' +
          '--subtitle-font-size-preferred:2.5vw!important;--subtitle-font-size-max:3.2rem!important}';
      }
    } else if (!hasCustomized) {
      hideCss.textContent +=
        ':root.im-cinesrc-lift{--subtitle-lift:20px!important}' +
        '@media (max-width:500px){:root{--subtitle-glass-font-size:clamp(0.95rem,3.8vw,1.25rem)!important}}';
      const syncCinesrcLift = () => {
        if (!document.documentElement) return;
        document.documentElement.classList.toggle(
          'im-cinesrc-lift',
          shouldFixCinesrcLift(host, false, window.innerWidth, window.innerHeight, hasCustomized)
        );
      };
      syncCinesrcLift();
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncCinesrcLift);
      window.addEventListener('resize', syncCinesrcLift);
    }
  }
  // In TV fullscreen, replace built-in mouse/touch bars with our Netflix OSD, pin Video.js/native
  // subtitles to the very bottom-center, and highlight Skip Intro so OK clicks it directly.
  if (TV && host !== 'intomovies.vercel.app') {
    hideCss.textContent +=
      'html.im-fs .notflix-controlbar,html.im-fs media-control-bar,html.im-fs .vjs-control-bar,' +
      'html.im-fs .notflix-center-btn{display:none!important}' +
      'video::-webkit-media-text-track-container{transform:none!important}' +
      ':root.im-osd-open video::-webkit-media-text-track-container{transform:translateY(-18vh)!important}' +
      '.video-js .vjs-text-track-display{inset:0 0 2.5vh!important;bottom:2.5vh!important}' +
      ':root.im-osd-open .video-js .vjs-text-track-display{inset:0 0 20vh!important;bottom:20vh!important}' +
      '.im-skip-hl{outline:4px solid #fff!important;outline-offset:4px!important;' +
      'box-shadow:0 0 0 8px rgba(41,151,255,0.92),0 10px 28px rgba(0,0,0,0.85)!important;' +
      'transform:scale(1.08)!important;z-index:2147483645!important}';
  }

  // Next.js hydrates <html> as its React root, which can drop styles injected into <html> before
  // <head> existed. Keep hideCss inside <head> and re-attach if hydration removes it.
  let headObserver = null;
  function ensureStyle() {
    const head = document.head;
    if (!head) return;
    if (hideCss.parentNode !== head) head.appendChild(hideCss);
    if (!headObserver) {
      headObserver = new MutationObserver(() => {
        if (document.head && hideCss.parentNode !== document.head) {
          document.head.appendChild(hideCss);
        }
      });
      headObserver.observe(head, { childList: true });
    }
  }
  ensureStyle();
  if (!document.head) {
    const docObs = new MutationObserver(() => {
      if (document.head) { ensureStyle(); docObs.disconnect(); }
    });
    docObs.observe(document, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureStyle);
  window.addEventListener('load', ensureStyle);

  const hookedShadowRoots = typeof WeakSet === 'function' ? new WeakSet() : null;
  let lastSkipCheck = 0;
  function hookShadowRoot(sr) {
    if (!sr || (hookedShadowRoots && hookedShadowRoots.has(sr))) return;
    if (hookedShadowRoots) hookedShadowRoots.add(sr);
    if (TV && host !== 'intomovies.vercel.app' && !sr.querySelector('style[data-im-shadow]')) {
      const sh = document.createElement('style');
      sh.setAttribute('data-im-shadow', '1');
      sh.textContent =
        'video::-webkit-media-text-track-container{transform:none!important}' +
        ':host-context(:root.im-osd-open) video::-webkit-media-text-track-container{transform:translateY(-18vh)!important}' +
        '.im-skip-hl{outline:4px solid #fff!important;outline-offset:4px!important;' +
        'box-shadow:0 0 0 8px rgba(41,151,255,0.92),0 10px 28px rgba(0,0,0,0.85)!important;' +
        'transform:scale(1.08)!important;z-index:2147483645!important}';
      sr.appendChild(sh);
    }
    sr.addEventListener('play', onMediaPlayEvent, true);
    sr.addEventListener('playing', onMediaPlayingEvent, true);
    sr.addEventListener('pause', onMediaPauseEvent, true);
    sr.addEventListener('ended', onMediaEndedEvent, true);
    if (TV && host !== 'intomovies.vercel.app') {
      sr.addEventListener('timeupdate', onPromptTimeUpdate, true);
      sr.addEventListener('seeked', onPromptSeeked, true);
    }
  }

  function queryAllDeep(selector, root) {
    const out = [];
    const start = root || document;
    if (!start || !start.querySelectorAll) return out;
    const queue = [start];
    while (queue.length) {
      const r = queue.shift();
      try {
        const matched = r.querySelectorAll(selector);
        for (let i = 0; i < matched.length; i++) out.push(matched[i]);
        const all = r.querySelectorAll('*');
        for (let i = 0; i < all.length; i++) {
          if (all[i].shadowRoot) {
            hookShadowRoot(all[i].shadowRoot);
            queue.push(all[i].shadowRoot);
          }
        }
      } catch (e) {}
    }
    return out;
  }

  function biggestVideo() {
    let best = null, area = 0;
    const vids = queryAllDeep('video');
    for (let i = 0; i < vids.length; i++) {
      const v = vids[i], r = v.getBoundingClientRect(), a = r.width * r.height;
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
  function overlayContainer() {
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    if (fs && fs.tagName !== 'VIDEO') return fs.shadowRoot || fs;
    if (fs && fs.tagName === 'VIDEO') return document.body || document.documentElement || fs.parentElement;
    return document.body || document.documentElement;
  }

  function promoteTopLayer(el, showNow) {
    if (!el || typeof el.showPopover !== 'function') return;
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    const needPopover = !!(fs && fs.tagName === 'VIDEO' && showNow);
    try {
      if (needPopover) {
        if (!el.hasAttribute('popover')) el.setAttribute('popover', 'manual');
        if (!el.matches(':popover-open')) el.showPopover();
      } else if (el.hasAttribute('popover') && el.matches(':popover-open')) {
        el.hidePopover();
      }
    } catch (e) {}
  }

  function show(text, side, sticky) {
    if (!badge) {
      badge = document.createElement('div');
      const pad = TV ? '1.8vh 2.8vh' : '14px 22px';
      const font = TV ? '600 clamp(18px,3.3vh,36px) system-ui,sans-serif' : '600 18px system-ui,sans-serif';
      badge.style.cssText = 'position:fixed;inset:auto;top:50%;margin:0;border:none;transform:translateY(-50%);z-index:2147483647;' +
        `pointer-events:none;padding:${pad};border-radius:999px;background:rgba(0,0,0,.55);` +
        `color:#fff;font:${font};transition:opacity .2s;opacity:0`;
    }
    const container = overlayContainer();
    if (badge.parentNode !== container) container.appendChild(badge);
    badge.textContent = text;
    badge.style.left = side === 'L' ? '22%' : 'auto';
    badge.style.right = side === 'R' ? '22%' : 'auto';
    badge.style.opacity = '1';
    promoteTopLayer(badge, true);
    clearTimeout(hideTimer);
    if (!sticky) hideTimer = setTimeout(hide, 650);
  }
  function hide() {
    if (badge) {
      badge.style.opacity = '0';
      promoteTopLayer(badge, false);
    }
  }

  let inFullscreen = false;
  let isPlaying = false;
  let video = null, side = null, startX = 0, startY = 0, moved = false;
  let holdTimer = null, holding = null, rewindTimer = null, savedRate = 1, rewound = 0;
  let lastTapTime = 0, lastSide = null, seekTotal = 0, wasPlaying = false;

  function stopHold() {
    if (holding === 'R' && video) video.playbackRate = savedRate;
    clearInterval(rewindTimer);
    rewindTimer = null;
    if (holding === 'L' && video && rewound > 0) {
      video.currentTime = Math.max(0, video.currentTime - rewound);
    }
    rewound = 0;
    holding = null;
    hide();
  }

  // Touch gestures (phones/tablets; never interferes with TV remote D-pad).
  if (!TV) {
    document.addEventListener('touchstart', e => {
      if (holding) stopHold();
      video = null;
      moved = false;
      if (e.touches.length !== 1) { clearTimeout(holdTimer); return; }
      if (!(inFullscreen || document.fullscreenElement || document.webkitFullscreenElement)) return;
      if (isInteractiveTarget(e)) return;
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
      if (t && Math.hypot(t.clientX - startX, t.clientY - startY) > 15) {
        moved = true;
        clearTimeout(holdTimer);
      }
    }, { capture: true, passive: true });

    document.addEventListener('touchend', e => {
      clearTimeout(holdTimer);
      if (holding) {
        stopHold();
        e.preventDefault(); e.stopPropagation();
        return;
      }
      if (!video) return;
      if (moved) {
        seekTotal = 0;
        lastTapTime = 0;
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
        e.preventDefault(); e.stopPropagation();
        lastTapTime = now;
        return;
      }
      seekTotal = 0;
      lastTapTime = now;
      lastSide = side;
    }, { capture: true, passive: false });

    document.addEventListener('touchcancel', () => { clearTimeout(holdTimer); if (holding) stopHold(); }, true);
  }

  // ---- Netflix-style TV fullscreen OSD ---------------------------------------------------

  let osdState = { visible: false, row: 'buttons', index: 1, ccOpen: false, ccIndex: 0 };
  let osdRoot = null, osdTimeEl = null, osdDurEl = null, osdBarWrap = null, osdFill = null,
      osdThumb = null, osdBtns = [], osdCcPanel = null;
  let osdHideTimer = null, osdTickTimer = null, lastCcRenderKey = '';
  let childOsdOpen = false, osdChildSource = null, playingChildSource = null, lastReportedOsdOpen = false;

  function notifyOsdOpen(open) {
    const flag = !!open;
    if (flag === lastReportedOsdOpen) return;
    lastReportedOsdOpen = flag;
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage({ imOsdOpen: flag }, '*'); } catch (e) {}
    }
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const s = Math.floor(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
  }

  function getTracks(v) {
    if (!v || !v.textTracks) return [];
    const out = [];
    for (let i = 0; i < v.textTracks.length; i++) {
      const t = v.textTracks[i];
      if (!t.kind || t.kind === 'subtitles' || t.kind === 'captions') out.push(t);
    }
    return out;
  }

  function activeTrackIndex(tracks) {
    for (let i = 0; i < tracks.length; i++) {
      if (tracks[i].mode === 'showing' || tracks[i].mode === 'hidden') return i + 1;
    }
    return 0;
  }

  function applyTrackChoice(v, idx) {
    const tracks = getTracks(v);
    const onMode = preferredTrackMode(tracks, v._imTrackMode);
    v._imTrackMode = onMode;
    for (let i = 0; i < tracks.length; i++) {
      try { tracks[i].mode = (idx > 0 && i === idx - 1) ? onMode : 'disabled'; } catch (e) {}
    }
    try { v.textTracks.dispatchEvent(new Event('change')); } catch (e) {}
  }

  function ensureOsd() {
    if (osdRoot) return;
    osdRoot = document.createElement('div');
    osdRoot.style.cssText =
      'position:fixed;top:auto;left:0;right:0;bottom:0;margin:0;border:none;width:auto;' +
      'z-index:2147483646;pointer-events:none;' +
      'padding:4vh 5vw 4.2vh;background:linear-gradient(transparent,rgba(0,0,0,0.9));' +
      'color:#fff;font-family:system-ui,-apple-system,sans-serif;transition:opacity .18s ease;opacity:0;display:none';

    osdCcPanel = document.createElement('div');
    osdCcPanel.style.cssText =
      'display:none;position:absolute;right:5vw;bottom:18vh;min-width:24vw;max-width:44vw;' +
      'max-height:42vh;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;' +
      'background:rgba(20,20,24,0.96);border:2px solid rgba(255,255,255,0.22);' +
      'border-radius:1.4vh;padding:1.2vh;box-shadow:0 1.2vh 4vh rgba(0,0,0,0.85)';
    osdRoot.appendChild(osdCcPanel);

    const scrubRow = document.createElement('div');
    scrubRow.style.cssText = 'display:flex;align-items:center;gap:1.8vw;margin-bottom:2.4vh';

    osdTimeEl = document.createElement('span');
    osdTimeEl.style.cssText = 'font:600 clamp(14px,2.5vh,28px) system-ui,sans-serif;min-width:5vw';
    osdDurEl = document.createElement('span');
    osdDurEl.style.cssText = 'font:600 clamp(14px,2.5vh,28px) system-ui,sans-serif;min-width:5vw;text-align:right;color:rgba(255,255,255,0.75)';

    osdBarWrap = document.createElement('div');
    osdBarWrap.style.cssText =
      'position:relative;flex:1;height:1vh;border-radius:999px;background:rgba(255,255,255,0.28);padding:0';
    osdFill = document.createElement('div');
    osdFill.style.cssText = 'height:100%;width:0%;border-radius:999px;background:#e50914';
    osdThumb = document.createElement('div');
    osdThumb.style.cssText =
      'position:absolute;top:50%;left:0%;width:2.2vh;height:2.2vh;border-radius:50%;' +
      'background:#fff;transform:translate(-50%,-50%);box-shadow:0 0 0 0.4vh rgba(255,255,255,0.35);display:none';
    osdBarWrap.appendChild(osdFill);
    osdBarWrap.appendChild(osdThumb);

    scrubRow.appendChild(osdTimeEl);
    scrubRow.appendChild(osdBarWrap);
    scrubRow.appendChild(osdDurEl);
    osdRoot.appendChild(scrubRow);

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:1.4vw';
    const labels = ['↺ 15s', '▶ Play', '15s ↻', 'CC: Off', '1×', '⛶ Exit'];
    osdBtns = labels.map((lbl, idx) => {
      const b = document.createElement('div');
      b.textContent = lbl;
      b.style.cssText =
        'padding:1.2vh 1.8vw;border-radius:999px;font:600 clamp(15px,2.6vh,28px) system-ui,sans-serif;' +
        'background:rgba(255,255,255,0.14);color:#fff;border:2px solid transparent;white-space:nowrap' +
        (idx === 3 ? ';max-width:20vw;overflow:hidden;text-overflow:ellipsis' : '');
      btnRow.appendChild(b);
      return b;
    });
    osdRoot.appendChild(btnRow);
  }

  function isPromptVisible(el) {
    if (!el || el.disabled || !el.getClientRects || !el.getClientRects().length) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 10 || r.height <= 10) return false;
    let cur = el;
    for (let depth = 0; depth < 6 && cur && cur !== document.documentElement; depth++) {
      if (typeof getComputedStyle === 'function') {
        const cs = getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.2) return false;
        if (depth === 0 && cs.pointerEvents === 'none') return false;
      }
      cur = cur.parentElement || (cur.parentNode && cur.parentNode.host) || null;
    }
    return true;
  }

  let highlightedPrompt = null;
  function findPromptButton() {
    if (!TV || host === 'intomovies.vercel.app') return null;
    const btns = queryAllDeep('button, [role="button"], a');
    for (let i = 0; i < btns.length; i++) {
      const b = btns[i];
      if (b.disabled) continue;
      if (!isPromptButtonLabel(b.getAttribute('aria-label')) && !isPromptButtonLabel(b.textContent)) continue;
      if (isPromptVisible(b)) return b;
    }
    return null;
  }

  function syncPromptHighlight() {
    if (!TV || host === 'intomovies.vercel.app') return;
    const fs = inFullscreen || !!(document.fullscreenElement || document.webkitFullscreenElement);
    const btn = (fs && !osdState.visible && !childOsdOpen) ? findPromptButton() : null;
    if (highlightedPrompt && highlightedPrompt !== btn) {
      highlightedPrompt.classList.remove('im-skip-hl');
      highlightedPrompt = null;
    }
    if (btn && highlightedPrompt !== btn) {
      btn.classList.add('im-skip-hl');
      highlightedPrompt = btn;
    }
  }

  function checkPromptSoon() {
    if (!TV || host === 'intomovies.vercel.app') return;
    requestAnimationFrame(syncPromptHighlight);
    setTimeout(syncPromptHighlight, 250);
    setTimeout(syncPromptHighlight, 800);
    setTimeout(syncPromptHighlight, 2000);
  }

  let promptObserver = null, promptScanRaf = false;
  function syncPromptObserver() {
    if (!TV || host === 'intomovies.vercel.app' || typeof MutationObserver !== 'function') return;
    const fs = !!(inFullscreen || document.fullscreenElement || document.webkitFullscreenElement);
    if (!fs) {
      if (promptObserver) { promptObserver.disconnect(); promptObserver = null; }
      return;
    }
    if (promptObserver || !document.documentElement) return;
    promptObserver = new MutationObserver(() => {
      if (promptScanRaf) return;
      promptScanRaf = true;
      requestAnimationFrame(() => {
        promptScanRaf = false;
        syncPromptHighlight();
      });
    });
    promptObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  function onPromptTimeUpdate(e) {
    if (!e.target || e.target.tagName !== 'VIDEO') return;
    const now = performance.now();
    if (now - lastSkipCheck < 400) return;
    lastSkipCheck = now;
    requestAnimationFrame(syncPromptHighlight);
  }
  function onPromptSeeked(e) {
    if (!e.target || e.target.tagName !== 'VIDEO') return;
    requestAnimationFrame(syncPromptHighlight);
  }

  if (TV && host !== 'intomovies.vercel.app') {
    document.addEventListener('timeupdate', onPromptTimeUpdate, true);
    document.addEventListener('seeked', onPromptSeeked, true);
  }

  function ensureExitSiteFullscreen() {
    if (host !== 'intomovies.vercel.app') return;
    if (document.fullscreenElement || document.webkitFullscreenElement) return;
    const fsToggle = document.querySelector('[data-tv-fullscreen] .tv-fullscreen-toggle');
    if (fsToggle) fsToggle.click();
  }

  function requestExitFullscreen() {
    let exitedNative = false;
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        exitedNative = true;
        document.exitFullscreen().catch(() => {});
      } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
        exitedNative = true;
        document.webkitExitFullscreen();
      }
    } catch (e) {}
    if (host === 'intomovies.vercel.app') {
      if (!exitedNative) ensureExitSiteFullscreen();
      else setTimeout(ensureExitSiteFullscreen, 150);
    }
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage({ imExitFs: true }, '*'); } catch (e) {}
    }
  }

  function renderOsd(v, fromTick) {
    if (!TV) return;
    ensureOsd();
    if (!osdState.visible || !v) {
      clearTimeout(osdHideTimer);
      osdHideTimer = null;
      if (osdRoot) {
        promoteTopLayer(osdRoot, false);
        osdRoot.style.opacity = '0';
        osdRoot.style.display = 'none';
      }
      lastCcRenderKey = '';
      if (document.documentElement) document.documentElement.classList.remove('im-osd-open');
      clearInterval(osdTickTimer);
      osdTickTimer = null;
      notifyOsdOpen(childOsdOpen);
      syncPromptHighlight();
      return;
    }
    notifyOsdOpen(true);
    syncPromptHighlight();

    const container = overlayContainer();
    if (osdRoot.parentNode !== container) container.appendChild(osdRoot);
    if (document.documentElement) document.documentElement.classList.add('im-osd-open');

    const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const cur = v.currentTime || 0;
    const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
    osdTimeEl.textContent = fmtTime(cur);
    osdDurEl.textContent = dur > 0 ? fmtTime(dur) : '--:--';
    osdFill.style.width = pct + '%';
    osdThumb.style.left = pct + '%';

    const onScrub = osdState.row === 'scrub';
    osdBarWrap.style.height = onScrub ? '1.4vh' : '0.9vh';
    osdBarWrap.style.boxShadow = onScrub ? '0 0 0 0.45vh rgba(255,255,255,0.85)' : 'none';
    osdThumb.style.display = onScrub ? 'block' : 'none';

    const tracks = getTracks(v);
    if (osdState.ccOpen && tracks.length === 0) {
      osdState = Object.assign({}, osdState, { ccOpen: false, ccIndex: 0 });
    } else if (osdState.ccOpen && osdState.ccIndex > tracks.length) {
      osdState = Object.assign({}, osdState, { ccIndex: tracks.length });
    }
    const activeCc = activeTrackIndex(tracks);
    const ccLabel = activeCc > 0
      ? ('CC: ' + (tracks[activeCc - 1].label || tracks[activeCc - 1].language || 'On'))
      : (tracks.length > 0 ? 'CC: Off' : 'CC: —');
    const rate = v.playbackRate || 1;
    const texts = ['↺ 15s', v.paused ? '▶ Play' : '⏸ Pause', '15s ↻', ccLabel, rate + '×', '⛶ Exit'];

    for (let i = 0; i < osdBtns.length; i++) {
      const sel = osdState.row === 'buttons' && !osdState.ccOpen && osdState.index === i;
      const b = osdBtns[i];
      b.textContent = texts[i];
      b.style.background = sel ? '#ffffff' : 'rgba(255,255,255,0.14)';
      b.style.color = sel ? '#111111' : '#ffffff';
      b.style.borderColor = sel ? '#ffffff' : 'rgba(255,255,255,0.18)';
      b.style.transform = sel ? 'scale(1.06)' : 'scale(1)';
      if (i === 3 && tracks.length === 0) b.style.opacity = '0.45';
      else b.style.opacity = '1';
    }

    let pendingCcScroll = null;
    if (osdState.ccOpen && tracks.length > 0) {
      const opts = ['Off'].concat(tracks.map((t, idx) => t.label || t.language || ('Track ' + (idx + 1))));
      const ccKey = osdState.ccIndex + '|' + activeCc + '|' + opts.join('\0');
      if (ccKey !== lastCcRenderKey) {
        lastCcRenderKey = ccKey;
        osdCcPanel.innerHTML = '';
        let focusedRow = null;
        opts.forEach((name, idx) => {
          const row = document.createElement('div');
          const focused = idx === osdState.ccIndex;
          const active = idx === activeCc;
          row.textContent = (active ? '✓  ' : '    ') + name;
          row.style.cssText =
            'padding:1.1vh 1.4vw;border-radius:0.9vh;font:600 clamp(14px,2.4vh,26px) system-ui,sans-serif;' +
            `background:${focused ? '#ffffff' : 'transparent'};color:${focused ? '#111111' : '#ffffff'};` +
            'white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
          if (focused) focusedRow = row;
          osdCcPanel.appendChild(row);
        });
        pendingCcScroll = focusedRow;
      }
      osdCcPanel.style.display = 'block';
    } else {
      lastCcRenderKey = '';
      osdCcPanel.style.display = 'none';
    }

    osdRoot.style.display = 'block';
    osdRoot.style.opacity = '1';
    promoteTopLayer(osdRoot, true);
    if (pendingCcScroll && pendingCcScroll.scrollIntoView) {
      try { pendingCcScroll.scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }

    if (!fromTick) {
      clearTimeout(osdHideTimer);
      osdHideTimer = null;
    }
    if (v.paused || osdState.ccOpen) {
      clearTimeout(osdHideTimer);
      osdHideTimer = null;
    } else if (!osdHideTimer) {
      osdHideTimer = setTimeout(() => {
        osdHideTimer = null;
        osdState = Object.assign({}, osdState, { visible: false, ccOpen: false });
        renderOsd(biggestVideo());
      }, OSD_HIDE_MS);
    }
    if (!osdTickTimer) {
      osdTickTimer = setInterval(() => {
        const vid = biggestVideo();
        if (osdState.visible) {
          if (!vid) osdState = Object.assign({}, osdState, { visible: false, ccOpen: false });
          renderOsd(vid, true);
        }
      }, 500);
    }
  }

  function handleTvKey(key, outer) {
    pruneChildSources();
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    const v = biggestVideo();
    if (!v && (fs || outer) && !osdState.visible && !childOsdOpen && key === 'ok') {
      const endPrompt = findPromptButton();
      if (endPrompt) {
        endPrompt.click();
        endPrompt.classList.remove('im-skip-hl');
        highlightedPrompt = null;
        return;
      }
    }
    if (v && ((fs && containsDeep(fs, v)) || (outer && !fs))) {
      const tracks = getTracks(v);
      if (osdState.ccOpen && tracks.length === 0) {
        osdState = Object.assign({}, osdState, { ccOpen: false, ccIndex: 0 });
      } else if (osdState.ccOpen && osdState.ccIndex > tracks.length) {
        osdState = Object.assign({}, osdState, { ccIndex: tracks.length });
      }
      const promptBtn = findPromptButton();
      const prevCcOpen = osdState.ccOpen;
      const step = tvOsdStep(osdState, key, tracks.length, !!promptBtn);
      if (step.action === 'activate_prompt' && promptBtn) {
        promptBtn.click();
        promptBtn.classList.remove('im-skip-hl');
        highlightedPrompt = null;
        return;
      }
      osdState = step.state;
      if (step.action === 'exit_fs') {
        renderOsd(null);
        requestExitFullscreen();
        return;
      }
      if (!prevCcOpen && osdState.ccOpen) {
        osdState = Object.assign({}, osdState, { ccIndex: activeTrackIndex(tracks) });
      }
      if (step.action === 'toggle') {
        if (v.paused) v.play().catch(() => {}); else v.pause();
      } else if (step.action === 'play') {
        v.play().catch(() => {});
      } else if (step.action === 'pause') {
        v.pause();
      } else if (step.action === 'fwd15' || step.action === 'back15') {
        const dur = isFinite(v.duration) ? v.duration : Infinity;
        v.currentTime = Math.min(dur, Math.max(0, v.currentTime + (step.action === 'fwd15' ? SEEK : -SEEK)));
      } else if (step.action === 'cc_pick') {
        applyTrackChoice(v, osdState.ccIndex);
      } else if (step.action === 'speed') {
        const idx = SPEEDS.indexOf(v.playbackRate);
        v.playbackRate = SPEEDS[(idx + 1) % SPEEDS.length];
      }
      renderOsd(v);
    }
    const below = shouldRelayOuter(outer, fs || inFullscreen);
    const frames = queryAllDeep('iframe');
    for (let i = 0; i < frames.length; i++) {
      try { frames[i].contentWindow.postMessage({ imTvKey: key, imOuter: !!below }, '*'); } catch (e) {}
    }
  }
  window.__imTvKey = handleTvKey;

  // ---- Fullscreen & playing relays across frames -----------------------------------------

  function syncEmbedWaveUi() {
    if (host !== 'embedwave.cc') return;
    ensureStyle();
    if (document.documentElement) {
      document.documentElement.classList.toggle('im-fs', inFullscreen);
      document.documentElement.classList.toggle('im-playing', isPlaying);
    }
    const hideBar = inFullscreen || isPlaying;
    const bars = document.querySelectorAll('.emb-bar, .emb-badge');
    for (let i = 0; i < bars.length; i++) {
      const el = bars[i];
      const want = hideBar ? 'none' : '';
      if (el.style.display !== want) {
        if (hideBar) el.style.setProperty('display', 'none', 'important');
        else el.style.removeProperty('display');
      }
    }
  }

  if (host === 'embedwave.cc') {
    let embUiScheduled = false;
    const scheduleEmbUi = () => {
      if (embUiScheduled) return;
      embUiScheduled = true;
      requestAnimationFrame(() => {
        embUiScheduled = false;
        pruneChildSources();
        syncEmbedWaveUi();
        if (!isPlaying) biggestVideo();
      });
    };
    const startEmbWatch = () => {
      syncEmbedWaveUi();
      if (document.body) {
        new MutationObserver(scheduleEmbUi).observe(document.body, { childList: true, subtree: true });
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startEmbWatch);
    else startEmbWatch();
    window.addEventListener('load', syncEmbedWaveUi);
  }

  function setFullscreen(on) {
    inFullscreen = !!on;
    ensureStyle();
    if (document.documentElement) {
      document.documentElement.classList.toggle('im-fs', inFullscreen);
    }
    syncEmbedWaveUi();
    syncPromptObserver();
    syncPromptHighlight();
    if (inFullscreen && document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    if (!inFullscreen) {
      clearTimeout(holdTimer);
      if (holding) stopHold();
      childOsdOpen = false;
      osdChildSource = null;
      notifyOsdOpen(false);
      if (osdState.visible) {
        osdState = { visible: false, row: 'buttons', index: 1, ccOpen: false, ccIndex: 0 };
        renderOsd(null);
      }
      if (host === 'intomovies.vercel.app') {
        setTimeout(ensureExitSiteFullscreen, 150);
      }
    }
    const frames = queryAllDeep('iframe');
    for (let i = 0; i < frames.length; i++) {
      try { frames[i].contentWindow.postMessage({ imFs: inFullscreen }, '*'); } catch (e) {}
    }
  }
  window.__imFs = setFullscreen;

  function mediaCommand(cmd, outer) {
    if (cmd === 'pause') {
      const vids = queryAllDeep('video');
      for (let i = 0; i < vids.length; i++) {
        try { if (!vids[i].paused) vids[i].pause(); } catch (e) {}
      }
    }
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    const v = biggestVideo();
    if (v && ((fs && containsDeep(fs, v)) || (outer && !fs))) {
      if (cmd === 'toggle') { if (v.paused) v.play().catch(() => {}); else v.pause(); }
      else if (cmd === 'play') v.play().catch(() => {});
      else if (cmd === 'fwd' || cmd === 'back') {
        const dur = isFinite(v.duration) ? v.duration : Infinity;
        v.currentTime = Math.min(dur, Math.max(0, v.currentTime + (cmd === 'fwd' ? SEEK : -SEEK)));
        show(cmd === 'fwd' ? SEEK + 's  ▶▶' : '◀◀  ' + SEEK + 's', cmd === 'fwd' ? 'R' : 'L', false);
      }
    }
    const below = shouldRelayOuter(outer, fs || inFullscreen);
    const frames = queryAllDeep('iframe');
    for (let i = 0; i < frames.length; i++) {
      try { frames[i].contentWindow.postMessage({ imMedia: cmd, imOuter: !!below }, '*'); } catch (e) {}
    }
  }
  window.__imMedia = mediaCommand;

  // Report video play/pause up to parent frames so embedwave.cc hides its server picker when playing.
  function notifyPlaying(playing) {
    if (host === 'embedwave.cc') {
      isPlaying = !!playing;
      if (document.documentElement) document.documentElement.classList.toggle('im-playing', isPlaying);
      syncEmbedWaveUi();
    }
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage({ imPlaying: !!playing }, '*'); } catch (e) {}
    }
  }
  function onMediaPlayEvent(e) {
    if (e.target && e.target.tagName === 'VIDEO') notifyPlaying(true);
  }
  function onMediaPlayingEvent(e) {
    if (e.target && e.target.tagName === 'VIDEO') notifyPlaying(true);
  }
  function onMediaPauseEvent(e) {
    if (e.target && e.target.tagName === 'VIDEO' && !e.target.seeking) {
      notifyPlaying(false);
      checkPromptSoon();
    }
  }
  function onMediaEndedEvent(e) {
    if (e.target && e.target.tagName === 'VIDEO') {
      notifyPlaying(false);
      checkPromptSoon();
    }
  }
  document.addEventListener('play', onMediaPlayEvent, true);
  document.addEventListener('playing', onMediaPlayingEvent, true);
  document.addEventListener('pause', onMediaPauseEvent, true);
  document.addEventListener('ended', onMediaEndedEvent, true);
  document.addEventListener('fullscreenchange', () => { syncPromptObserver(); syncPromptHighlight(); }, true);
  document.addEventListener('webkitfullscreenchange', () => { syncPromptObserver(); syncPromptHighlight(); }, true);
  window.addEventListener('load', () => { biggestVideo(); syncPromptObserver(); syncPromptHighlight(); });

  // Ask parent for current fullscreen state when a nested frame finishes loading.
  if (window.parent && window.parent !== window) {
    const queryFs = () => {
      pruneChildSources();
      const v = biggestVideo();
      const playing = !!(isPlaying || (v && !v.paused && !v.ended));
      const osdOpen = !!(osdState.visible || childOsdOpen);
      try {
        window.parent.postMessage({ imFsQuery: true, imPlaying: playing, imOsdOpen: osdOpen }, '*');
      } catch (e) {}
    };
    queryFs();
    window.addEventListener('load', queryFs);
    window.addEventListener('pagehide', () => { notifyOsdOpen(false); notifyPlaying(false); });
    setTimeout(queryFs, 500);
    setTimeout(queryFs, 1500);
    setTimeout(queryFs, 3000);
  }

  function isFromChild(source) {
    const frames = queryAllDeep('iframe');
    for (let i = 0; i < frames.length; i++) {
      try { if (frames[i].contentWindow === source) return true; } catch (e) {}
    }
    return false;
  }

  function pruneChildSources() {
    if (childOsdOpen && (!osdChildSource || !isFromChild(osdChildSource))) {
      childOsdOpen = false;
      osdChildSource = null;
      notifyOsdOpen(osdState.visible);
      syncPromptHighlight();
    }
    if (isPlaying && playingChildSource && !isFromChild(playingChildSource)) {
      isPlaying = false;
      playingChildSource = null;
      if (document.documentElement) document.documentElement.classList.remove('im-playing');
      syncEmbedWaveUi();
      notifyPlaying(false);
    }
  }

  window.addEventListener('message', e => {
    if (!e.data) return;
    if (e.source === window.parent) {
      if (typeof e.data.imMedia === 'string') {
        mediaCommand(e.data.imMedia, e.data.imOuter === true);
      }
      if (typeof e.data.imTvKey === 'string') {
        handleTvKey(e.data.imTvKey, e.data.imOuter === true);
      }
      if (typeof e.data.imFs === 'boolean') {
        setFullscreen(e.data.imFs);
      }
      return;
    }
    if (isFromChild(e.source)) {
      if (e.data.imFsQuery === true) {
        const fs = !!(inFullscreen || document.fullscreenElement || document.webkitFullscreenElement);
        try { e.source.postMessage({ imFs: fs }, '*'); } catch (err) {}
      }
      if (typeof e.data.imPlaying === 'boolean') {
        if (e.data.imPlaying) {
          isPlaying = true;
          playingChildSource = e.source;
        } else if (!playingChildSource || playingChildSource === e.source || !isFromChild(playingChildSource)) {
          isPlaying = false;
          playingChildSource = null;
        }
        if (document.documentElement) {
          document.documentElement.classList.toggle('im-playing', isPlaying);
        }
        syncEmbedWaveUi();
        notifyPlaying(isPlaying);
        if (!isPlaying) checkPromptSoon();
      }
      if (typeof e.data.imOsdOpen === 'boolean') {
        if (e.data.imOsdOpen) {
          childOsdOpen = true;
          osdChildSource = e.source;
        } else if (!osdChildSource || osdChildSource === e.source || !isFromChild(osdChildSource)) {
          childOsdOpen = false;
          osdChildSource = null;
        }
        notifyOsdOpen(osdState.visible || childOsdOpen);
        syncPromptHighlight();
      }
      if (e.data.imExitFs === true) {
        requestExitFullscreen();
      }
    }
  });

  window.__imTvOsdBack = () => {
    pruneChildSources();
    if (!osdState.visible && !childOsdOpen) return false;
    handleTvKey('back', true);
    return true;
  };

  // ---- Phone voice + predictive search (top frame of intomovies.vercel.app) ----------------
  if (!TV && host === 'intomovies.vercel.app' && window === window.top) {
    hideCss.textContent +=
      '.search-box.im-has-voice{position:relative!important}' +
      '.search-box.im-has-voice input{padding-right:36px!important}' +
      '.search-box.im-has-voice input::-webkit-search-cancel-button{margin-right:4px}' +
      '.im-phone-suggest{position:fixed;z-index:2147483640;display:none;flex-direction:column;gap:2px;' +
      'padding:6px;border-radius:14px;background:rgba(18,18,22,0.97);' +
      'border:1px solid rgba(255,255,255,0.16);box-shadow:0 12px 32px rgba(0,0,0,0.65);' +
      'max-height:45vh;overflow-y:auto;overscroll-behavior:contain}' +
      '.im-phone-suggest.open{display:flex}' +
      '.im-phone-suggest-item{display:flex;align-items:center;justify-content:space-between;gap:12px;' +
      'width:100%;padding:11px 14px;border:none;border-radius:10px;background:transparent;' +
      'color:#f5f5f7;font:500 14px system-ui,-apple-system,sans-serif;text-align:left;cursor:pointer}' +
      '.im-phone-suggest-item:active{background:rgba(255,255,255,0.14)}' +
      '.im-phone-suggest-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.im-phone-suggest-meta{flex-shrink:0;font-size:12px;color:rgba(245,245,247,0.62)}';

    const MIC_SVG =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>' +
      '<path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>';

    const suggestCache = new Map();
    let suggestDrop = null, suggestTimer = null, suggestAbort = null, suggestGen = 0, activeSearchBox = null;

    function activeTab() {
      const btn = document.querySelector('.nav-links button.active');
      const txt = btn ? btn.textContent || '' : '';
      if (/anime/i.test(txt)) return 'anime';
      if (/tv/i.test(txt)) return 'tv';
      if (/movie/i.test(txt)) return 'movie';
      return 'multi';
    }

    function localPosterTitles() {
      const els = document.querySelectorAll('.poster-button[aria-label]');
      const out = [];
      for (let i = 0; i < els.length; i++) {
        out.push((els[i].getAttribute('aria-label') || '').replace(/^View\s+/i, '').trim());
      }
      return out;
    }

    async function fetchSuggestions(query, tab, signal) {
      const key = tab + '|' + query.toLowerCase();
      if (suggestCache.has(key)) return suggestCache.get(key);
      let items = [];
      try {
        if (tab === 'anime') {
          const resp = await fetch('https://graphql.anilist.co', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              query: 'query($search:String){Page(page:1,perPage:6){media(type:ANIME,isAdult:false,search:$search,sort:[SEARCH_MATCH]){title{english romaji}startDate{year}}}}',
              variables: { search: query }
            }),
            signal
          });
          if (resp.ok) items = parseAnimeSuggestions(await resp.json(), 6);
        } else {
          const path = 'search/' + (tab === 'tv' ? 'tv' : tab === 'movie' ? 'movie' : 'multi');
          const resp = await fetch('/api/tmdb?' + new URLSearchParams({ path, page: '1', query }), { signal });
          if (resp.ok) items = parseTmdbSuggestions(await resp.json(), tab, 6);
        }
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
      }
      if (!items.length) items = filterLocalTitles(localPosterTitles(), query, 6);
      if (items.length) {
        if (suggestCache.size >= 40) suggestCache.delete(suggestCache.keys().next().value);
        suggestCache.set(key, items);
      }
      return items;
    }

    function hidePhoneSuggest() {
      suggestGen++;
      clearTimeout(suggestTimer);
      suggestTimer = null;
      activeSearchBox = null;
      if (suggestAbort) { try { suggestAbort.abort(); } catch (e) {} suggestAbort = null; }
      if (suggestDrop) {
        suggestDrop.classList.remove('open');
        suggestDrop.innerHTML = '';
      }
    }

    function setReactInputValue(input, val) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, String(val || ''));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function positionPhoneSuggest(searchBox) {
      if (!suggestDrop || !searchBox) return false;
      const r = searchBox.getBoundingClientRect();
      const vv = window.visualViewport;
      const vw = (vv && vv.width) || window.innerWidth;
      const vh = (vv && vv.height) || window.innerHeight;
      const w = Math.min(Math.max(r.width, 260), vw - 24);
      const left = Math.max(12, Math.min(r.left, vw - w - 12));
      const top = Math.max(8, r.bottom + 6);
      const avail = Math.floor(vh - top - 12);
      if (avail < 48) {
        suggestDrop.classList.remove('open');
        return false;
      }
      const maxH = Math.min(Math.floor(vh * 0.45), avail);
      suggestDrop.style.width = w + 'px';
      suggestDrop.style.left = left + 'px';
      suggestDrop.style.top = top + 'px';
      suggestDrop.style.maxHeight = maxH + 'px';
      return true;
    }

    function showPhoneSuggest(items, input, searchBox) {
      if (!suggestDrop) {
        suggestDrop = document.createElement('div');
        suggestDrop.className = 'im-phone-suggest';
        suggestDrop.setAttribute('role', 'listbox');
      }
      if (suggestDrop.parentNode !== document.body && document.body) document.body.appendChild(suggestDrop);
      suggestDrop.innerHTML = '';
      if (!items.length || !input || !input.isConnected) {
        suggestDrop.classList.remove('open');
        return;
      }
      activeSearchBox = searchBox;
      if (!positionPhoneSuggest(searchBox)) return;
      items.forEach((it) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'im-phone-suggest-item';
        const titleSpan = document.createElement('span');
        titleSpan.className = 'im-phone-suggest-title';
        titleSpan.textContent = it.title;
        row.appendChild(titleSpan);
        if (it.meta) {
          const metaSpan = document.createElement('span');
          metaSpan.className = 'im-phone-suggest-meta';
          metaSpan.textContent = it.meta;
          row.appendChild(metaSpan);
        }
        row.addEventListener('pointerdown', (e) => e.preventDefault());
        row.addEventListener('mousedown', (e) => e.preventDefault());
        row.addEventListener('click', () => {
          delete input.dataset.imVoiceDraft;
          hidePhoneSuggest();
          setReactInputValue(input, it.title);
          if (typeof input.blur === 'function') input.blur();
        });
        suggestDrop.appendChild(row);
      });
      suggestDrop.classList.add('open');
    }

    function ensurePhoneSearchUi() {
      const tools = document.querySelector('.header-tools');
      const searchBox = tools && tools.querySelector('.search-box');
      if (!tools || !searchBox) {
        hidePhoneSuggest();
        return;
      }
      if (activeSearchBox && !activeSearchBox.isConnected) hidePhoneSuggest();

      if (window.__imHasVoice === true && window.imVoice && !searchBox.querySelector('.im-phone-voice')) {
        searchBox.classList.add('im-has-voice');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'im-phone-voice';
        btn.setAttribute('aria-label', 'Voice search');
        btn.title = 'Voice search';
        btn.innerHTML = MIC_SVG;
        btn.style.cssText =
          'position:absolute;right:4px;top:50%;transform:translateY(-50%);width:30px;height:30px;' +
          'border-radius:999px;border:none;background:transparent;color:rgba(245,245,247,0.85);' +
          'display:inline-flex;align-items:center;justify-content:center;cursor:pointer;z-index:2;padding:0';
        btn.addEventListener('click', () => {
          hidePhoneSuggest();
          try { window.imVoice.postMessage('mic'); } catch (e) {}
        });
        searchBox.appendChild(btn);
      }

      const input = searchBox.querySelector('input');
      if (input && input.dataset.imPred !== '1') {
        input.dataset.imPred = '1';
        const schedule = () => {
          const q = input.value.trim();
          if (q.length < 2) { hidePhoneSuggest(); return; }
          const gen = ++suggestGen;
          clearTimeout(suggestTimer);
          if (suggestAbort) { try { suggestAbort.abort(); } catch (e) {} suggestAbort = null; }
          suggestTimer = setTimeout(async () => {
            if (gen !== suggestGen) return;
            const ac = typeof AbortController === 'function' ? new AbortController() : null;
            suggestAbort = ac;
            try {
              const items = await fetchSuggestions(q, activeTab(), ac ? ac.signal : undefined);
              if (gen === suggestGen && document.activeElement === input) {
                showPhoneSuggest(items, input, searchBox);
              }
            } catch (e) {}
          }, 180);
        };
        const commitVoiceDraft = () => {
          if (input.dataset.imVoiceDraft !== '1') return;
          delete input.dataset.imVoiceDraft;
          setReactInputValue(input, input.value);
        };
        input._imLoadSuggest = schedule;
        input.addEventListener('input', () => {
          delete input.dataset.imVoiceDraft;
          schedule();
        });
        input.addEventListener('focus', () => { if (input.value.trim().length >= 2) schedule(); });
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            hidePhoneSuggest();
          } else if (e.key === 'Enter' || e.keyCode === 13 || e.key === 'Search') {
            commitVoiceDraft();
            hidePhoneSuggest();
          }
        });
        input.addEventListener('search', () => {
          commitVoiceDraft();
          hidePhoneSuggest();
        });
        input.addEventListener('blur', () => {
          setTimeout(() => {
            if (document.activeElement !== input) {
              commitVoiceDraft();
              hidePhoneSuggest();
            }
          }, 120);
        });
        searchBox.addEventListener('click', (e) => {
          if (e.target && e.target.closest('button:not(.im-phone-voice)')) hidePhoneSuggest();
        }, true);
      }
    }

    document.addEventListener('pointerdown', (e) => {
      if (!suggestDrop || !suggestDrop.classList.contains('open')) return;
      const t = e.target;
      if (t && (suggestDrop.contains(t) || (t.closest && t.closest('.search-box')))) return;
      hidePhoneSuggest();
    }, true);
    const repositionOpenSuggest = () => {
      if (!suggestDrop || !suggestDrop.classList.contains('open')) return;
      if (activeSearchBox && activeSearchBox.isConnected) positionPhoneSuggest(activeSearchBox);
      else hidePhoneSuggest();
    };
    window.addEventListener('scroll', hidePhoneSuggest, { passive: true });
    window.addEventListener('resize', repositionOpenSuggest);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', repositionOpenSuggest);

    window.__imVoiceSearch = (query) => {
      hidePhoneSuggest();
      const input = document.querySelector('.search-box input');
      if (!input) return;
      const val = String(query || '');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, val);
      input.dataset.imVoiceDraft = '1';
      input.focus();
      try { input.setSelectionRange(val.length, val.length); } catch (e) {}
      if (input._imLoadSuggest) input._imLoadSuggest();
    };

    let phoneUiScheduled = false;
    const schedulePhoneSearchUi = () => {
      if (phoneUiScheduled) return;
      phoneUiScheduled = true;
      requestAnimationFrame(() => {
        phoneUiScheduled = false;
        ensurePhoneSearchUi();
      });
    };
    const bootPhoneSearch = () => {
      ensurePhoneSearchUi();
      if (document.body) {
        new MutationObserver(schedulePhoneSearchUi).observe(document.body, { childList: true, subtree: true });
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootPhoneSearch);
    else bootPhoneSearch();
  }
})();
