// Runs in every frame (including the nested video-player frames) before the page's own scripts.
// Adds YouTube-style touch gestures on phones, Netflix-style D-pad OSD in TV fullscreen,
// subtitle/server-bar fixes, and phone voice-search button wiring on the top frame.
(() => {
  const INTERACTIVE_SELECTOR =
    'button, a, input, select, textarea, [role="button"], [role="slider"], [role="menu"], ' +
    '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="dialog"], ' +
    '[role="listbox"], [role="option"], .jw-menu, .jw-controls, .notflix-settings-menu, media-control-bar, ' +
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

  // A watch page can keep a separate preview player mounted behind the film.
  function isPlayerMedia(el, fs) {
    if (fs && !containsDeep(fs, el)) return false;
    if (el === fs) return true;
    if (el.checkVisibility) return el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true});
    // Older TV WebViews don't have checkVisibility.
    for (let node = el; node; node = node.parentElement || (node.parentNode && node.parentNode.host)) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    }
    return true;
  }

  function childFrame(source, frames, controlsOnly, fs) {
    for (const frame of frames) {
      if (frame.tagName !== 'IFRAME') continue;
      try {
        if (frame.contentWindow === source) {
          return !controlsOnly || isPlayerMedia(frame, fs) ? frame : null;
        }
      } catch (e) {}
    }
    return null;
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
  function tvOsdStep(state, key, trackCount, hasPrompt, hasCaptionMenu) {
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

    if (mediaMap[key]) {
      return { state: next({ visible: true, row: 'buttons', index: 1, ccOpen: false }), action: mediaMap[key] };
    }

    if (!s.visible) {
      if (key === 'ok' && hasPrompt) {
        return { state: s, action: 'activate_prompt' };
      }
      if (key === 'back') {
        return { state: s, action: null };
      }
      if (key === 'ok' || key === 'left' || key === 'right'
          || key === 'up' || key === 'down' || key === 'wake') {
        // A directional wake previews that side's seek. Only OK commits it.
        const index = key === 'left' ? 0 : key === 'right' ? 2 : 1;
        return { state: next({ visible: true, row: 'buttons', index, ccOpen: false }), action: key === 'ok' ? 'toggle' : null };
      }
      return { state: s, action: null };
    }

    if (key === 'wake') {
      return { state: s, action: null };
    }

    if (s.ccOpen) {
      if (tc === 0) return { state: next({ ccOpen: false, ccIndex: 0 }), action: null };
      const curCc = Math.max(0, Math.min(tc, s.ccIndex || 0));
      if (key === 'up') return { state: next({ ccIndex: Math.max(0, curCc - 1) }), action: null };
      if (key === 'down') return { state: next({ ccIndex: Math.min(tc, curCc + 1) }), action: null };
      if (key === 'ok') return { state: next({ visible: false, ccOpen: false, ccIndex: curCc }), action: 'cc_pick' };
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

    if (key === 'left' || key === 'right') {
      const delta = key === 'left' ? -1 : 1;
      let index = s.index + delta;
      if (index === 3 && !tc && !hasCaptionMenu) index += delta;
      return { state: next({ index: Math.max(0, Math.min(TV_OSD_BUTTONS.length - 1, index)) }), action: null };
    }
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

  // Native captions may coexist with hidden tracks used for preloading.
  // A custom renderer can also use hidden as its only active mode.
  function activeTrackIndex(tracks, custom) {
    let hidden = 0;
    for (let i = 0; i < tracks.length; i++) {
      if (tracks[i].mode === 'showing') return i + 1;
      if (!hidden && tracks[i].mode === 'hidden') hidden = i + 1;
    }
    return custom ? hidden : 0;
  }

  function preferredTrackMode(tracks, savedMode, custom) {
    const active = activeTrackIndex(tracks, custom);
    if (active) return tracks[active - 1].mode;
    return savedMode === 'hidden' ? 'hidden' : 'showing';
  }

  // Off has no track. A language follows its TextTrack even if names repeat.
  function trackFocus(track) {
    return track ? {track, label:track.label, language:track.language} : null;
  }

  function reconcileTrackFocus(tracks, target, custom) {
    if (!target) return { index: 0, lost: false };
    const index = tracks.indexOf(target.track);
    if (index < 0 || target.label !== target.track.label || target.language !== target.track.language) {
      return { index: activeTrackIndex(tracks, custom), lost: true };
    }
    return { index: index + 1, lost: false };
  }

  function languageCode(value) {
    const code = String(value || '').trim().split(/[-_]/)[0].toLowerCase();
    if (!/^[a-z]{2,3}$/.test(code) || /^(und|mul|zxx)$/.test(code)) return '';
    try { return Intl.getCanonicalLocales(code)[0]; } catch (e) { return code; }
  }

  function languageName(code, locale = 'en') {
    try { return new Intl.DisplayNames([locale], {type:'language'}).of(code); }
    catch (e) { return code.toUpperCase(); }
  }

  // Providers disagree on ISO codes, region suffixes and display names.
  // Never infer the audio language from a subtitle or quality label.
  function originalTrack(tracks, code, current) {
    const names = code ? [languageName(code), languageName(code, code)].map(n => n.toLowerCase()) : [];
    let best = -1, score = 0;
    tracks.forEach((track, i) => {
      const label = String(track.label || track.name || '').trim().toLowerCase();
      if (/\b(dub(?:bed)?|commentary|descriptions?|descriptive|ad|forced|sub)\b/.test(label) ||
          /commentary|descriptions/.test(track.kind)) return;
      const lang = languageCode(track.language || track.lang);
      if (code && lang && lang !== code) return;
      const original = /\boriginal\b/.test(label);
      const plain = label.split(/\s*[(\[]|\s+-\s+/)[0].trim();
      const match = code && (lang === code || languageCode(plain) === code || names.includes(plain));
      if (!original && !match) return;
      const rank = (match ? 4 : 0) + (original ? 2 : 0) + (current === i ? 1 : 0);
      if (rank > score) { score = rank; best = i; }
    });
    return best;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      shouldFixCinesrcLift,
      isInteractiveTarget,
      shouldRelayOuter,
      isPlayerMedia,
      childFrame,
      isSkipIntroLabel,
      isNextEpisodeLabel,
      isPromptButtonLabel,
      tvOsdStep,
      TV_OSD_BUTTONS,
      preferredTrackMode,
      activeTrackIndex,
      trackFocus,
      reconcileTrackFocus,
      originalTrack,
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
  hideCss.textContent += 'dialog.im-player-overlay::backdrop{background:transparent}';
  const host = location.hostname;
  if (window !== window.top && host !== 'intomovies.vercel.app') {
    // Player ads often use a transparent link covering the controls. Remove its hit
    // area too, so the viewer's first tap reaches the video. Leave local controls,
    // blob downloads, media, and the site's own navigation alone.
    hideCss.textContent +=
      'a[href][target="_blank" i]:not([download]),a[href][target="_top" i],' +
      'a[rel~="sponsored"],ins.adsbygoogle,[data-ad-slot],[data-ad-client],' +
      '.ad-overlay,.ads-overlay,.ad-banner,.ad-container,.popunder,' +
      'iframe[title="Advertisement" i],iframe[id^="google_ads_iframe"]' +
      '{display:none!important;pointer-events:none!important}';
    const blockRedirect = event => {
      const link = event.target && event.target.closest && event.target.closest('a[href],area[href]');
      if (!link || link.protocol === 'blob:' || link.protocol === 'data:') return;
      if (link.origin === location.origin && !/^_(blank|top|parent)$/i.test(link.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('click', blockRedirect, true);
    window.addEventListener('auxclick', blockRedirect, true);
  }
  const cineSrc = host === 'cinesrc.st' || host.endsWith('.cinesrc.st');
  if (host === 'intomovies.vercel.app') {
    hideCss.textContent +=
      '@media (orientation:portrait){.player{aspect-ratio:1/1!important}}' +
      'html.im-fs .server-bar{display:none!important}';
    if (window === window.top) {
      // The site's TV handler exits fullscreen if its own toggle didn't initiate it.
      // Only shield entry from the embedded player. The player still receives its
      // own events, and normal exits (including Android Back) reach the page.
      const keepPlayerFullscreen = event => {
        const fs = document.fullscreenElement || document.webkitFullscreenElement;
        if (fs && fs.tagName === 'IFRAME' && fs.closest('.player')) event.stopPropagation();
      };
      window.addEventListener('fullscreenchange', keepPlayerFullscreen, true);
      window.addEventListener('webkitfullscreenchange', keepPlayerFullscreen, true);
    }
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
  // Place the text at the viewport edge during playback. Leave room for
  // the progress bar only while the player is actually showing controls.
  if (host !== 'intomovies.vercel.app') {
    hideCss.textContent +=
      'html.im-fs{--im-cc-edge:max(4px,env(safe-area-inset-bottom,0px))}' +
      'html.im-fs.im-controls-open{--im-cc-edge:max(92px,env(safe-area-inset-bottom,0px))}' +
      'html.im-fs.im-controls-open .notflix-controller{--im-cc-edge:108px}' +
      'html.im-fs.im-osd-open{--im-cc-edge:20vh}' +
      'html.im-fs #player.jw .jw-subs{bottom:var(--im-cc-edge)!important;top:auto!important;' +
      'margin-bottom:0!important;transform:none!important;left:0!important;right:0!important;text-align:center!important}';
    if (!TV) hideCss.textContent +=
      'html.im-fs{--subtitle-lift:0px!important}' +
      'html.im-fs [style*="--subtitle-overlay-bottom"]>div,html.im-fs .plyr__captions,' +
      'html.im-fs .jw-captions,html.im-fs .shaka-text-container,html.im-fs [data-media-captions]{' +
      'bottom:var(--im-cc-edge)!important;margin-bottom:0!important;padding-bottom:0!important;text-align:center!important}' +
      'html.im-fs [style*="--subtitle-overlay-bottom"]>div{transform:none!important;top:auto!important}' +
      'html.im-fs .video-js .vjs-text-track-display{inset:0 0 var(--im-cc-edge)!important;transform:none!important}' +
      'html.im-fs .vjs-text-track-display>div{margin-bottom:0!important}' +
      'html.im-fs video::-webkit-media-text-track-container{transform:none!important}';
  }
  // Cinesrc subtitle fixes + pin TV subtitles to very bottom-center across players.
  if (cineSrc) {
    hideCss.textContent += 'video::-webkit-media-text-track-container{transform:none!important}';
    let hasCustomized = false;
    try {
      const raw = localStorage.getItem('cinesrc-subtitle-display');
      if (raw) hasCustomized = JSON.parse(raw).hasCustomizedSubtitles === true;
    } catch (e) {}
    if (TV) {
      hideCss.textContent +=
        '.im-cine-cc .notflix-settings-menu{opacity:0!important;pointer-events:none!important}' +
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
        ':root.im-cinesrc-lift:not(.im-fs){--subtitle-lift:20px!important}' +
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
    if (!TV && pipMode !== 'off') stylePipRoot(sr);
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
    sr.addEventListener('playing', onMediaPlayEvent, true);
    sr.addEventListener('loadedmetadata', onMetadata, true);
    sr.addEventListener('pause', onMediaPauseEvent, true);
    sr.addEventListener('ended', onMediaEndedEvent, true);
    if (!TV) {
      watchStreamChanges(sr);
      observePipMedia(sr);
    }
    if (TV && host !== 'intomovies.vercel.app') {
      sr.addEventListener('timeupdate', onPromptTimeUpdate, true);
      sr.addEventListener('seeked', onPromptSeeked, true);
    }
    watchBuffering(sr);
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

  // The document reports the host when a player fullscreens a node inside its shadow tree.
  function fullscreenTarget() {
    let el = document.fullscreenElement || document.webkitFullscreenElement;
    while (el && el.shadowRoot) {
      const inner = el.shadowRoot.fullscreenElement || el.shadowRoot.webkitFullscreenElement;
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  function largestPlayerMedia(media, includeFrames, preferPlaying = false) {
    const fs = fullscreenTarget();
    // Providers sometimes put all input on a wrapper. Include those videos in
    // the browser's stacking and clipping test, then restore the exact inline
    // styles before any input event or player command can be delivered.
    const restore = [];
    try {
      if (includeFrames) {
        for (const el of media) {
          if (el === fs || getComputedStyle(el).pointerEvents !== 'none' || !isPlayerMedia(el, fs)) continue;
          restore.push([el, el.getAttribute('style')]);
          el.style.setProperty('pointer-events', 'auto', 'important');
        }
      }
      return pickPlayerMedia(media, includeFrames, fs, preferPlaying);
    } finally {
      for (const [el, style] of restore) {
        if (style === null) el.removeAttribute('style');
        else el.setAttribute('style', style);
      }
    }
  }

  function pickPlayerMedia(media, includeFrames, fs, preferPlaying) {
    let best = null, area = 0, bestPlaying = false;
    for (const v of media) {
      if (v.tagName !== 'VIDEO' && !(includeFrames && v.tagName === 'IFRAME')) continue;
      if (!isPlayerMedia(v, fs)) continue;
      const r = v.getBoundingClientRect();
      const w = Math.min(window.innerWidth, r.right) - Math.max(0, r.left);
      const h = Math.min(window.innerHeight, r.bottom) - Math.max(0, r.top);
      if (w <= 0 || h <= 0) continue;
      // A translated or clipped iframe can have a full-size layout box. Compare
      // the painted media at its visible center, ignoring the player's controls.
      if (includeFrames && v !== fs) {
        const root = v.getRootNode ? v.getRootNode() : document;
        if (root.elementsFromPoint) {
          const stack = root.elementsFromPoint(Math.max(0,r.left) + w/2, Math.max(0,r.top) + h/2);
          const front = stack.find(el => (el.tagName === 'IFRAME' || el.tagName === 'VIDEO')
            && isPlayerMedia(el, fs));
          if (front ? front !== v : getComputedStyle(v).pointerEvents !== 'none') continue;
        }
      }
      const a = w * h;
      const playing = preferPlaying && activePlaying(v);
      if (playing !== bestPlaying ? playing : a > area) {
        area = a;
        best = v;
        bestPlaying = playing;
      }
    }
    return best;
  }

  function activeVideo() {
    const active = largestPlayerMedia(queryAllDeep('video, iframe'), true);
    return active && active.tagName === 'VIDEO' ? active : null;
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

  // Keep gesture feedback above the touch area and clear of captions.
  let badge = null, hideTimer = null;
  function overlayContainer(fs) {
    if (fs && fs.tagName !== 'VIDEO') return fs.shadowRoot || fs;
    if (fs && fs.tagName === 'VIDEO') return document.body || document.documentElement || fs.parentElement;
    return document.body || document.documentElement;
  }

  // A fullscreen VIDEO covers all normal document siblings. Older WebViews
  // can put a transparent dialog in the top layer even without popovers.
  function mountOverlay(el) {
    let dialog = el._imDialog;
    const fs = fullscreenTarget();
    let container = overlayContainer(fs);
    if (fs && fs.tagName === 'VIDEO' && typeof el.showPopover !== 'function') {
      if (!dialog) {
        dialog = el._imDialog = document.createElement('dialog');
        dialog.className = 'im-player-overlay';
        dialog.style.cssText = 'position:fixed;inset:0;margin:0;padding:0;border:0;background:transparent;' +
          'overflow:visible;outline:none;pointer-events:none';
      }
      if (typeof dialog.showModal === 'function') {
        if (dialog.parentNode !== container) container.appendChild(dialog);
        if (!dialog.open) dialog.showModal();
        container = dialog;
      }
    } else if (dialog && dialog.open) dialog.close();
    if (el.parentNode !== container) container.appendChild(el);
  }

  function promoteTopLayer(el, showNow) {
    if (!showNow && el && el._imDialog && el._imDialog.open) el._imDialog.close();
    if (!el || typeof el.showPopover !== 'function') return;
    const fs = fullscreenTarget();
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
      const pad = TV ? '1.8vh 2.8vh' : '9px 16px';
      const font = TV ? '600 clamp(18px,3.3vh,36px) system-ui,sans-serif' : '600 18px system-ui,sans-serif';
      badge.style.cssText = 'position:fixed;inset:auto;top:50%;margin:0;border:none;transform:translateY(-50%);z-index:2147483647;' +
        `pointer-events:none;padding:${pad};border-radius:999px;background:rgba(0,0,0,.55);` +
        `color:#fff;font:${font};transition:opacity .2s;opacity:0`;
    }
    mountOverlay(badge);
    badge.textContent = text;
    if (TV) {
      badge.style.left = side === 'L' ? '22%' : 'auto';
      badge.style.right = side === 'R' ? '22%' : 'auto';
    } else {
      badge.style.top = 'max(12px,env(safe-area-inset-top,0px))';
      badge.style.left = '50%';
      badge.style.transform = 'translateX(-50%)';
      badge.style.background = 'rgba(12,14,19,.84)';
      badge.style.maxWidth = '85vw';
      badge.style.textAlign = 'center';
    }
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
  let gestureSrc, gestureCurrentSrc, gestureObject;
  let holdTimer = null, holding = null, rewindTimer = null, savedRate = 1, rewound = 0;
  let lastTapTime = -Infinity, lastSide = null, seekTotal = 0, wasPlaying = false;
  let tapX = 0, tapY = 0, rewindStart = 0, controlsAtDown = null;

  function sameStream() {
    return video && video.src === gestureSrc && video.currentSrc === gestureCurrentSrc &&
      video.srcObject === gestureObject;
  }

  function watchStreamChanges(root) {
    // A provider can reuse both the element and URL for another episode.
    const reset = e => {
      if (e.target !== video) return;
      video = null;
      cancelGesture();
    };
    root.addEventListener('emptied', reset, true);
    root.addEventListener('loadstart', reset, true);
  }

  function stopHold(commit) {
    if (holding === 'R' && sameStream()) video.playbackRate = savedRate;
    clearInterval(rewindTimer);
    rewindTimer = null;
    if (commit && holding === 'L' && sameStream() && rewound > 0) {
      video.currentTime = Math.max(0, rewindStart - rewound);
    }
    rewound = 0;
    holding = null;
    hide();
  }

  function cancelGesture() {
    clearTimeout(holdTimer);
    if (holding) stopHold(false);
    video = null;
    gestureObject = null;
    lastTapTime = -Infinity;
    lastSide = null;
    seekTotal = 0;
    controlsAtDown = null;
  }

  // VidSrc keeps resetting its idle timer on every touch. Use its own
  // visibility flags, preserving playback, menus and the landing button.
  function dismissPhoneControls(v) {
    const root = controlsAtDown;
    if (!root || !containsDeep(root, v) || root.querySelector('.jw-menu.is-open')) return false;
    if (root.classList.contains('jw')) {
      root.classList.remove('show-ui');
      root.classList.add('mouse-idle');
      return true;
    }
    if (root.controls && typeof root.controls.hide === 'function') {
      root.controls.hide();
      return true;
    }
    return false;
  }

  // CineSrc keeps all settings panels mounted. A language with several tracks
  // opens another panel, while a single track or Off applies in the current one.
  function finishCineSrcChoice(button, menu) {
    const list = button.closest('[data-lenis-prevent]');
    if (!list || !menu.contains(list)) return;
    const panel = list.parentElement;
    const language = button.parentElement === list && panel.querySelector('input[type="file"]');
    const track = button.parentElement.parentElement === list &&
      button.matches('button[aria-pressed]:not([aria-label])') && button.querySelector('span[title]');
    if (!language && !track) return;

    // Let the player apply the selection first. Its dropdown handles Escape
    // at any depth, without navigating back through each settings panel.
    setTimeout(() => {
      if (!button.isConnected || button.closest('[inert], [aria-hidden="true"], [data-closed]')) return;
      dismissSettings(menu);
    }, 0);
  }

  function dismissSettings(menu) {
    menu.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', code: 'Escape', bubbles: true, cancelable: true
    }));
  }

  if (!TV && host !== 'intomovies.vercel.app') {
    document.addEventListener('click', e => {
      const target = e.composedPath ? e.composedPath()[0] : e.target;
      const button = target && target.closest && target.closest('button');
      if (!button || button.disabled) return;
      const menu = button.closest('.notflix-settings-menu');
      if (menu) {
        finishCineSrcChoice(button, menu);
        return;
      }
      // Other providers share player libraries. Use their own controls only
      // if the caption list hasn't already dismissed itself after selection.
      if (button.getAttribute('role') !== 'menuitemradio') return;
      const jw = button.matches('.jw-settings-submenu-captions .jw-settings-content-item');
      if (!jw && !button.closest('[id$="-captions"]')) return;
      const settings = button.closest(jw ? '.jw-settings-menu' : '.plyr__menu');
      if (!settings) return;
      setTimeout(() => {
        if (!settings.isConnected) return;
        const close = settings.querySelector(jw
          ? ':scope[aria-expanded="true"] .jw-settings-close'
          : '[data-plyr="settings"][aria-expanded="true"]');
        if (close) close.click();
      }, 0);
    }, true);
  }

  // Touch gestures (phones/tablets; never interferes with TV remote D-pad).
  if (!TV) {
    watchStreamChanges(document);
    // VidSrc wakes the bar on pointerdown, before the touchstart event.
    const openControls = '#player.jw.show-ui:not(.landing), [data-media-player][data-controls]';
    let beforeTouch;
    window.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') beforeTouch = e.target.closest(openControls);
    }, { capture: true, passive: true });
    // Some embeds consume touch events at window capture before the
    // document sees them. Leave interactive targets to the provider.
    window.addEventListener('touchstart', e => {
      const initialControls = beforeTouch;
      beforeTouch = undefined;
      if (holding || e.touches.length !== 1) { cancelGesture(); return; }
      const previous = sameStream() ? video : null;
      video = null;
      moved = false;
      if (!(inFullscreen || document.fullscreenElement || document.webkitFullscreenElement)) return;
      if (isInteractiveTarget(e)) { cancelGesture(); return; }
      const path = e.composedPath ? e.composedPath() : [e.target];
      const touched = path.find(el => el && el.tagName === 'VIDEO');
      video = touched ? largestPlayerMedia([touched], false) : activeVideo();
      if (!video) return;
      gestureSrc = video.src;
      gestureCurrentSrc = video.currentSrc;
      gestureObject = video.srcObject;
      const t = e.touches[0], r = video.getBoundingClientRect();
      if (t.clientX < r.left || t.clientX > r.right || t.clientY < r.top || t.clientY > r.bottom) {
        video = null;
        return;
      }
      noSelect();
      controlsAtDown = initialControls === undefined ? video.closest(openControls) : initialControls;
      startX = t.clientX; startY = t.clientY;
      const x = (startX - r.left) / r.width;
      side = x < 0.4 ? 'L' : x > 0.6 ? 'R' : null;
      if (!side || previous !== video || side !== lastSide || Math.hypot(tapX - startX, tapY - startY) > 64 ||
          performance.now() - lastTapTime >= DOUBLE_MS) {
        lastTapTime = -Infinity;
        wasPlaying = !video.paused;
      }

      clearTimeout(holdTimer);
      if (!side) return;
      holdTimer = setTimeout(() => {
        if (!sameStream()) { cancelGesture(); return; }
        holding = side;
        if (side === 'R') {
          if (video.paused) {
            holding = 'paused';
            show('Play to use 2×', 'R', true);
            return;
          }
          savedRate = video.playbackRate || 1;
          video.playbackRate = HOLD_RATE;
          show(HOLD_RATE + '×  ▶▶', 'R', true);
        } else {
          rewindStart = video.currentTime;
          rewound = 0;
          show('Rewind to ' + fmtTime(rewindStart), 'L', true);
          rewindTimer = setInterval(() => {
            rewound = Math.min(rewindStart, rewound + 1);
            show('Rewind to ' + fmtTime(rewindStart - rewound), 'L', true);
          }, REWIND_TICK_MS);
        }
      }, HOLD_MS);
    }, { capture: true, passive: true });

    window.addEventListener('touchmove', e => {
      const t = e.touches[0];
      if (t && Math.hypot(t.clientX - startX, t.clientY - startY) > 15) {
        moved = true;
        clearTimeout(holdTimer);
      }
    }, { capture: true, passive: true });

    window.addEventListener('touchend', e => {
      clearTimeout(holdTimer);
      if (!sameStream()) { cancelGesture(); return; }
      if (holding) {
        stopHold(true);
        e.preventDefault(); e.stopPropagation();
        return;
      }
      if (!video) return;
      if (moved) {
        cancelGesture();
        return;
      }
      const now = performance.now();
      if (side && now - lastTapTime < DOUBLE_MS && side === lastSide) {
        const d = side === 'R' ? SEEK : -SEEK;
        const dur = isFinite(video.duration) ? video.duration : Infinity;
        const before = video.currentTime;
        const target = Math.min(dur, Math.max(0, before + d));
        seekTotal += Math.abs(target - before);
        video.currentTime = target;
        const delta = Math.round(seekTotal);
        show(delta ? (side === 'R' ? '+' : '−') + delta + 's  ·  ' + fmtTime(target) :
          (side === 'R' ? 'End' : 'Start'), side, false);
        // The first tap may have toggled playback in the provider's own UI.
        if (wasPlaying && video.paused) video.play().catch(() => {});
        else if (!wasPlaying && !video.paused) video.pause();
        e.preventDefault(); e.stopPropagation();
        lastTapTime = now;
        return;
      }
      seekTotal = 0;
      tapX = startX;
      tapY = startY;
      lastTapTime = now;
      lastSide = side;
      if (dismissPhoneControls(video)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, { capture: true, passive: false });

    window.addEventListener('touchcancel', cancelGesture, true);
  }

  // ---- Netflix-style TV fullscreen OSD ---------------------------------------------------

  let osdState = { visible: false, row: 'buttons', index: 1, ccOpen: false, ccIndex: 0 };
  let osdVideo = null, osdGuide = null;
  let osdServer = '';
  let osdRoot = null, osdTimeEl = null, osdDurEl = null, osdBarWrap = null, osdFill = null,
      osdThumb = null, osdBtns = [], osdCcPanel = null, osdCcList = null, focusedCcRow = null;
  let osdHideTimer = null, osdTickTimer = null, lastCcRenderKey = '';
  let childOsdOpen = false, lastReportedOsdOpen = false;
  const playingChildren = new WeakSet();
  let openChildren = new WeakSet();

  // A player hidden during a server change does not resend its open state on return.
  // Remember each child's state, but let only the current player claim Back.
  function syncChildOsd(active) {
    if (osdVideo && osdVideo !== active) {
      osdState.visible = osdState.ccOpen = false;
      renderOsd(null);
    }
    const open = !!(active && active.tagName === 'IFRAME' && openChildren.has(active.contentWindow));
    if (childOsdOpen === open) return;
    childOsdOpen = open;
    notifyOsdOpen(osdState.visible || open);
    syncPromptHighlight();
  }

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

  // JW can leave the media element empty until its own Play action and
  // render captions separately. Never use its default (possibly hidden) player.
  function jwFor(v) {
    if (typeof window.jwplayer !== 'function') return null;
    const box = v.closest('.jwplayer');
    if (!box || !box.id) return null;
    try {
      const api = window.jwplayer(box.id);
      return api.getContainer() === box ? api : null;
    } catch (e) { return null; }
  }

  function playVideo(v) {
    const jw = jwFor(v);
    if (jw && typeof jw.play === 'function') {
      try { jw.play(true); return; } catch (e) {}
    }
    v.play().catch(() => {});
  }

  const jwCatalogues = new WeakMap();
  function jwTracks(v) {
    const api = jwFor(v);
    if (!api || typeof api.setCurrentCaptions !== 'function') return null;
    try {
      const list = api.getCaptionsList();
      if (!Array.isArray(list) || list.length < 2 || list[0].id !== 'off') return null;
      const selected = api.getCurrentCaptions();
      // Keep row identities between reads so focus survives a redraw. A
      // changed catalogue must be shown before OK can choose a replacement.
      const key = JSON.stringify(list.map(t => [t.id, t.label, t.language]));
      let cached = jwCatalogues.get(v);
      if (!cached || cached.key !== key || cached.api !== api) {
        const tracks = list.slice(1).map(t => ({label:t.label, language:t.language}));
        tracks.select = index => api.setCurrentCaptions(index);
        cached = { key, api, tracks };
        jwCatalogues.set(v, cached);
      }
      cached.tracks.forEach((t,i) => { t.mode = i + 1 === selected ? 'showing' : 'disabled'; });
      return cached.tracks;
    } catch (e) { return null; }
  }

  // VidSrc renders captions in .jw-subs, leaving the browser's TextTrackList
  // empty. Its language selector loads and applies the best match itself.
  const vidSrcOptions = new WeakMap();
  function vidSrcTracks(v) {
    const root = v.closest('#player.jw');
    if (!root) return null;
    const cc = root.querySelector('#ccBtn');
    const off = root.querySelector('.jw-menu .jw-row[data-key="off"]');
    const panel = off && off.closest('.jw-panel');
    const select = panel && panel.querySelector('select.jw-select');
    if (!cc || !select) return null;
    const tracks = [];
    for (const option of select.options) {
      if (!option.value || option.disabled) continue;
      let track = vidSrcOptions.get(option);
      if (!track) {
        track = {option};
        vidSrcOptions.set(option, track);
      }
      track.label = option.textContent.trim();
      track.language = option.value;
      track.mode = option.selected && cc.classList.contains('active') ? 'showing' : 'disabled';
      tracks.push(track);
    }
    if (!tracks.length) return null;
    tracks.select = index => {
      if (!index) return off.click();
      const option = tracks[index - 1].option;
      if (option.selected && cc.classList.contains('active')) return;
      select.value = option.value;
      select.dispatchEvent(new Event('change', {bubbles:true}));
    };
    return tracks;
  }

  function getTracks(v) {
    const provider = TV && v && vidSrcTracks(v);
    if (provider) return provider;
    const jw = v && jwTracks(v);
    if (jw) return jw;
    if (!v || !v.textTracks) return [];
    const out = [];
    for (let i = 0; i < v.textTracks.length; i++) {
      const t = v.textTracks[i];
      if (!t.kind || t.kind === 'subtitles' || t.kind === 'captions') out.push(t);
    }
    return out;
  }

  // A plain <video> can preload a hidden track without drawing its cues.
  // Preserve hidden mode only for players that draw their own captions.
  function usesCustomCaptions(v, tracks) {
    if (v._imTrackMode === 'hidden') return true;
    if (!tracks.some(t => t.mode === 'hidden')) return false;
    if (host === 'cinesrc.st' || host.endsWith('.cinesrc.st')) return true;
    if (tracks.some(t => typeof t.oncuechange === 'function')) return true;
    const root = v.closest('.video-js, .plyr, .jwplayer') || v.parentElement;
    return !!(root && root.querySelector('.vjs-text-track-display, .plyr__captions, .jw-captions, [style*="--subtitle-overlay-bottom"]'));
  }

  let focusedCcTrack = null;
  function refreshTrackFocus(tracks, custom) {
    if (!osdState.ccOpen) {
      focusedCcTrack = null;
      return false;
    }
    const focus = reconcileTrackFocus(tracks, focusedCcTrack, custom);
    osdState.ccIndex = focus.index;
    focusedCcTrack = trackFocus(tracks[focus.index - 1]);
    if (!tracks.length) osdState.ccOpen = false;
    return focus.lost;
  }

  function applyTrackChoice(v, tracks, idx, custom) {
    if (tracks.select) {
      try { tracks.select(idx); } catch (e) {}
      return;
    }
    const onMode = preferredTrackMode(tracks, v._imTrackMode, custom);
    v._imTrackMode = onMode;
    for (let i = 0; i < tracks.length; i++) {
      try { tracks[i].mode = (idx > 0 && i === idx - 1) ? onMode : 'disabled'; } catch (e) {}
    }
    try { v.textTracks.dispatchEvent(new Event('change')); } catch (e) {}
  }

  function audioOptions(v) {
    const api = jwFor(v);
    if (api && typeof api.setCurrentAudioTrack === 'function') {
      try {
        const tracks = api.getAudioTracks();
        if (Array.isArray(tracks) && tracks.length > 1) {
          return {tracks, current:api.getCurrentAudioTrack(), select:i => api.setCurrentAudioTrack(i)};
        }
      } catch (e) {}
    }
    const tracks = Array.from(v.audioTracks || []);
    return {tracks, current:tracks.findIndex(t => t.enabled), select(i) {
      tracks[i].enabled = true;
      if (tracks[i].enabled) tracks.forEach((t, j) => { if (i !== j && t.enabled) t.enabled = false; });
    }};
  }

  function captionOptions(v) {
    const tracks = getTracks(v);
    const custom = usesCustomCaptions(v, tracks);
    return {tracks, current:activeTrackIndex(tracks, custom) - 1,
      select:i => applyTrackChoice(v, tracks, i + 1, custom)};
  }

  // A Wave source can be a single dubbed file with no selectable audio.
  // Only report the selected source, never infer audio from a "sub" label.
  function waveDub() {
    if (host !== 'web.nxsha.app') return '';
    const icon = document.querySelector('button.cinematic-pill[aria-haspopup="dialog"] svg.lucide-video');
    const label = icon && icon.closest('button').textContent.trim();
    return (label && /^([a-z ]{2,30}) dub(?:bed)?\b/i.exec(label) || [])[1] || '';
  }

  // An unlabeled stream is not evidence of a dub. A source label or a
  // complete list of other audio languages is required to leave Wave.
  function missingOriginal(tracks, dub, code) {
    const languages = tracks.map(t => languageCode(t.language || t.lang));
    if (languages.includes(code)) return false;
    if (dub) {
      const name = languageName(code).toLowerCase();
      return name !== code && name !== dub.toLowerCase() && languageCode(dub) !== code;
    }
    return languages.length > 0 && languages.every(Boolean);
  }

  // One startup choice per video. Do not reapply it on pause, seek or recovery.
  // A change while the title lookup is pending takes priority, independently
  // for each menu. Off stays off, and CineSrc owns its saved caption choices.
  const languageDefaults = new WeakMap();
  function preferOriginal(v, playing) {
    if (window === window.top) return;
    let state = languageDefaults.get(v);
    if (!state) {
      state = {src:v.currentSrc, object:v.srcObject, cc:cineSrc};
      languageDefaults.set(v, state);
    }
    if (state.finished || state.src !== v.currentSrc || state.object !== v.srcObject) return;
    // Caption and audio lists can arrive in either order. Give each menu
    // one chance, with a single final check just after playback starts.
    if (playing && !state.started) {
      state.started = true;
      setTimeout(() => {
        if (playbackTarget() === v) preferOriginal(v, false);
        state.finished = true;
        if (state.verifyAudio) state.verifyAudio();
      }, 1200);
    }
    const dub = !state.audio && waveDub();
    const audio = !state.audio && audioOptions(v);
    const cc = !state.cc && captionOptions(v);
    const checkAudio = audio && (dub || audio.tracks.length > 1 ||
      audio.tracks.some(track => languageCode(track.language || track.lang)));
    const checkCc = cc && cc.tracks.length > 1;
    if (!checkAudio && !checkCc) return;
    if (checkAudio) state.audio = true;
    if (checkCc) state.cc = true;
    const channel = new MessageChannel();
    const port = channel.port1;
    const timeout = setTimeout(() => port.close(), 5000);
    const close = () => { clearTimeout(timeout); port.close(); };
    port.onmessage = ({data:code}) => {
      if (typeof code !== 'string' || !/^(?:[a-z]{2})?$/.test(code) ||
          playbackTarget() !== v || v.currentSrc !== state.src || v.srcObject !== state.object) return close();
      function selectAudio() {
        const now = audioOptions(v);
        if (now.current !== audio.current || waveDub() !== dub) return close();
        const index = originalTrack(now.tracks, code, now.current);
        if (index >= 0) {
          if (index !== now.current) {
            try { now.select(index); } catch (e) {}
          }
        } else if (code && !state.finished) {
          // Let late tracks arrive before reporting a mismatch.
          state.verifyAudio = () => {
            state.verifyAudio = null;
            if (playbackTarget() !== v || v.currentSrc !== state.src || v.srcObject !== state.object) return close();
            selectAudio();
          };
          return;
        } else if (code && !document.hidden && !v.paused && !v.seeking && !v.ended &&
                   missingOriginal(now.tracks, dub, code)) {
          port.postMessage('missing');
        }
        close();
      }
      if (checkAudio) selectAudio();
      else close();
      if (!checkCc || cc.current < 0 || osdState.ccOpen) return;
      const captions = captionOptions(v);
      if (captions.current !== cc.current || captions.tracks.length !== cc.tracks.length) return;
      const index = originalTrack(captions.tracks, code, captions.current);
      if (index >= 0 && index !== captions.current) captions.select(index);
    };
    window.parent.postMessage({imLanguage:true}, '*', [channel.port2]);
  }

  function onMetadata(e) {
    if (e.target.tagName === 'VIDEO' && playbackTarget() === e.target) preferOriginal(e.target);
  }

  // CineSrc mounts just the chosen track on the video. Mirror its actual menu
  // in the TV picker so the provider still fetches and remembers each choice.
  let cinePicker = null;
  let cineRequest = 0;
  function cineTrigger(v) {
    const controller = cineSrc && v.closest('media-controller');
    return controller && controller.querySelector('button[aria-label="Subtitle settings"]');
  }

  function cineMenu(picker) {
    return picker.root.querySelector('.notflix-settings-menu:not([data-closed])');
  }

  function closeCinePicker() {
    const picker = cinePicker;
    if (!picker) return;
    cinePicker = null;
    const menu = cineMenu(picker);
    if (menu) {
      picker.dismissed = true;
      dismissSettings(menu);
    }
    picker.root.classList.remove('im-cine-cc');
    osdState.ccOpen = false;
  }

  function openCinePicker(v, trigger) {
    const request = ++cineRequest;
    // The video can be fullscreen by itself while its menu remains in the controller.
    const controller = v.closest('media-controller'), fs = fullscreenTarget();
    const root = fs && containsDeep(fs, controller) ? fs : controller;
    const picker = cinePicker = { v, root, rows: [], busy: true };
    root.classList.add('im-cine-cc');
    osdState.ccOpen = true;
    osdState.ccIndex = 0;
    trigger.click();
    // React commits the panel after the click. Keep the normal TextTrack
    // picker as a fallback if this version of the provider has different UI.
    const deadline = performance.now() + 500;
    setTimeout(function opened() {
      if (picker !== cinePicker) {
        // Back or fullscreen exit can precede the provider's first render.
        // Don't leave its dropdown behind or close a newly opened picker.
        if (request !== cineRequest || picker.dismissed) return;
        const lateMenu = cineMenu(picker);
        if (lateMenu) dismissSettings(lateMenu);
        else if (performance.now() < deadline) setTimeout(opened, 40);
        return;
      }
      if (!refreshCineRows(picker)) {
        if (performance.now() < deadline) { setTimeout(opened, 40); return; }
        closeCinePicker();
        const tracks = getTracks(v);
        osdState.ccOpen = tracks.length > 0;
        osdState.ccIndex = activeTrackIndex(tracks, usesCustomCaptions(v, tracks));
        focusedCcTrack = trackFocus(tracks[osdState.ccIndex - 1]);
      }
      picker.busy = false;
      renderOsd(v);
    }, 0);
  }

  function refreshCineRows(picker) {
    const menu = cineMenu(picker);
    if (!menu) return false;
    const lists = menu.querySelectorAll('.notflix-settings-body [data-lenis-prevent]');
    const list = Array.from(lists).find(el => !el.closest('[inert], [aria-hidden="true"]'));
    if (!list) return false;
    const languages = !!list.parentElement.querySelector('input[type="file"]');
    const buttons = list.querySelectorAll(languages ? ':scope > button' :
      ':scope > div > button[aria-pressed]:not([aria-label])');
    const rows = Array.from(buttons, button => {
      const spans = Array.from(button.querySelectorAll('span'), s => s.textContent.trim()).filter(Boolean);
      if (languages && spans.length > 1 && /^\d+$/.test(spans[spans.length - 1])) spans.pop();
      const label = languages ? spans[spans.length - 1] : spans.join(' · ');
      const selected = languages ? !!button.querySelector('.lucide-check') :
        button.getAttribute('aria-pressed') === 'true';
      return { button, label: label || button.textContent.trim(), selected };
    });
    if (!rows.length || (languages && rows[0].label !== 'Off')) return false;
    const old = picker.rows[osdState.ccIndex];
    const kept = old ? rows.findIndex(r => r.button === old.button && r.label === old.label) : -1;
    picker.rows = rows;
    picker.languages = languages;
    picker.active = rows.findIndex(r => r.selected);
    osdState.ccIndex = kept >= 0 ? kept : Math.max(0, picker.active);
    return true;
  }

  function cinePickerKey(key, picker) {
    if (key.startsWith('media_')) {
      closeCinePicker();
      return false;
    }
    const back = key === 'back' || key === 'left' || key === 'right';
    if (back && (picker.busy || picker.languages)) {
      closeCinePicker();
      return true;
    }
    if (picker.busy) return true;
    const old = picker.rows[osdState.ccIndex];
    if (!refreshCineRows(picker)) { closeCinePicker(); return true; }
    const row = picker.rows[osdState.ccIndex];
    if (key === 'down') osdState.ccIndex = Math.min(picker.rows.length - 1, osdState.ccIndex + 1);
    if (key === 'up') osdState.ccIndex = Math.max(0, osdState.ccIndex - 1);
    if (!back && key !== 'ok') return true;
    // Never apply a new item that moved into the focused row between renders.
    if (!back && (old.button !== row.button || old.label !== row.label)) return true;
    const button = back ? cineMenu(picker).querySelector('[data-settings-back]') : row.button;
    if (!button) { closeCinePicker(); return true; }
    const wasLanguages = picker.languages;
    if (!back && wasLanguages) picker.group = row.label;
    picker.busy = true;
    button.click();
    setTimeout(() => {
      if (cinePicker !== picker) return;
      picker.busy = false;
      // A language with several releases navigates into a track list.
      const navigated = refreshCineRows(picker) && picker.languages !== wasLanguages;
      if (back && navigated) {
        const index = picker.rows.findIndex(r => r.label === picker.group);
        if (index >= 0) osdState.ccIndex = index;
      }
      if (!navigated) {
        closeCinePicker();
        if (!back) osdState.visible = false;
      }
      renderOsd(picker.v);
    }, 0);
    return true;
  }

  function ensureOsd() {
    if (osdRoot) return;
    osdRoot = document.createElement('div');
    osdRoot.style.cssText =
      'position:fixed;top:auto;left:0;right:0;bottom:0;margin:0;border:none;width:auto;' +
      'z-index:2147483646;pointer-events:none;overflow:visible;' +
      'padding:4vh 5vw 4.2vh;background:linear-gradient(transparent,rgba(0,0,0,0.9));' +
      'color:#fff;font-family:system-ui,-apple-system,sans-serif;transition:opacity .18s ease;opacity:0;display:none';

    osdCcPanel = document.createElement('div');
    osdCcPanel.style.cssText =
      'display:none;position:absolute;right:5vw;bottom:100%;min-width:26vw;max-width:44vw;' +
      'background:rgba(20,20,24,0.96);border:2px solid rgba(255,255,255,0.22);' +
      'border-radius:1.4vh;padding:1.2vh;box-shadow:0 1.2vh 4vh rgba(0,0,0,0.85)';
    const heading = document.createElement('div');
    heading.style.cssText = 'padding:0.5vh 1.4vw 1.2vh;font:700 clamp(16px,2.8vh,32px) system-ui,sans-serif';
    heading.textContent = 'Subtitles';
    osdCcPanel.appendChild(heading);
    osdCcList = document.createElement('div');
    osdCcList.style.cssText = 'max-height:40vh;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none';
    osdCcPanel.appendChild(osdCcList);
    const hint = document.createElement('div');
    hint.style.cssText = 'padding:1.2vh 1.4vw 0.5vh;color:#ccc;font:500 clamp(13px,2vh,24px) system-ui,sans-serif';
    hint.textContent = 'OK to select · Back to cancel';
    osdCcPanel.appendChild(hint);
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
        'pointer-events:auto;padding:1.2vh 1.8vw;border-radius:999px;font:600 clamp(15px,2.6vh,28px) system-ui,sans-serif;' +
        'background:rgba(255,255,255,0.14);color:#fff;border:2px solid transparent;white-space:nowrap' +
        (idx === 3 ? ';max-width:20vw;overflow:hidden;text-overflow:ellipsis' : '');
      b.addEventListener('click', event => {
        event.stopPropagation();
        if (!osdState.visible || osdState.ccOpen || !osdVideo || activeVideo() !== osdVideo) return;
        osdState.row = 'buttons';
        osdState.index = idx;
        handleTvKey('ok', true);
      });
      btnRow.appendChild(b);
      return b;
    });
    osdRoot.appendChild(btnRow);
    osdGuide = document.createElement('div');
    osdGuide.style.cssText = 'text-align:center;margin-top:1.7vh;color:#deebff;font:600 clamp(15px,2.25vh,26px) system-ui,sans-serif';
    osdRoot.appendChild(osdGuide);
  }

  function isPromptVisible(el) {
    if (!el || el.disabled || !el.getClientRects || !el.getClientRects().length) return false;
    const fs = fullscreenTarget();
    if (fs && !containsDeep(fs, el)) return false;
    const r = el.getBoundingClientRect();
    const left = Math.max(0, r.left), right = Math.min(window.innerWidth, r.right);
    const top = Math.max(0, r.top), bottom = Math.min(window.innerHeight, r.bottom);
    if (right - left <= 10 || bottom - top <= 10) return false;
    // A clipped or covered button may still have a layout box.
    const root = el.getRootNode ? el.getRootNode() : document;
    if (root.elementFromPoint && !containsDeep(el, root.elementFromPoint((left + right) / 2, (top + bottom) / 2))) {
      return false;
    }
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

  // VidSrc creates the video only after its landing button is activated.
  // Only press a painted, unobstructed player button in the selected leaf.
  let landingPressed = false;
  function pressLandingPlay(automatic = false) {
    if ((!TV && !automatic) || window === window.top || !document.querySelector ||
        (automatic && (landingPressed || document.hidden))) return false;
    const button = document.querySelector('#player.jw.landing button#bigPlay.jw-bigplay[aria-label="Play"]');
    if (!isPromptVisible(button)) return false;
    landingPressed = true;
    button.click();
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

  let promptRetries = [];
  function cancelPromptRetries() {
    promptRetries.forEach(id => clearTimeout(id));
    promptRetries = [];
  }
  function checkPromptSoon() {
    if (!TV || host === 'intomovies.vercel.app' || !promptObserver) return;
    // Pause, ended and child-player updates can arrive in one burst.
    cancelPromptRetries();
    schedulePromptScan();
    promptRetries = [250, 800, 2000].map(ms => setTimeout(schedulePromptScan, ms));
  }

  let promptObserver = null, promptScanRaf = false;
  function schedulePromptScan() {
    if (!promptObserver || promptScanRaf) return;
    promptScanRaf = true;
    requestAnimationFrame(() => {
      promptScanRaf = false;
      if (promptObserver) syncPromptHighlight();
    });
  }
  function syncPromptObserver() {
    if (!TV || host === 'intomovies.vercel.app' || typeof MutationObserver !== 'function') return;
    const fs = !!(inFullscreen || document.fullscreenElement || document.webkitFullscreenElement);
    if (!fs) {
      cancelPromptRetries();
      if (promptObserver) { promptObserver.disconnect(); promptObserver = null; }
      return;
    }
    if (promptObserver || !document.documentElement) return;
    promptObserver = new MutationObserver(schedulePromptScan);
    promptObserver.observe(document.documentElement, { childList: true, subtree: true });
  }

  function onPromptTimeUpdate(e) {
    if (!e.target || e.target.tagName !== 'VIDEO') return;
    const now = performance.now();
    if (now - lastSkipCheck < 400) return;
    lastSkipCheck = now;
    reportPosition(e.target);
    schedulePromptScan();
  }
  function onPromptSeeked(e) {
    if (!e.target || e.target.tagName !== 'VIDEO') return;
    reportPosition(e.target);
    schedulePromptScan();
  }

  // Keep only the current TV title's position in memory. A new provider can
  // take over at the same point if the episode and runtime match. Its own
  // resume position or a viewer's seek always wins.
  let lastPosition = null;
  if (TV && window === window.top && host === 'intomovies.vercel.app') {
    window.__imResumeTime = key => lastPosition && lastPosition.key === key ? fmtTime(lastPosition.at) : '';
  }
  const positions = new WeakMap();
  function reportPosition(v) {
    if (!TV || window === window.top || v.seeking || v.readyState < 2 ||
        !Number.isFinite(v.duration) || v.duration < 120 || !Number.isFinite(v.currentTime)) return;
    const at = Math.floor(v.currentTime);
    const prev = positions.get(v);
    if (prev && prev.src === v.currentSrc && Math.abs(prev.at - at) < 2) return;
    if (playbackTarget() !== v) return;
    const item = {src:v.currentSrc, at};
    positions.set(v, item);
    const data = {imPosition:at, lengthSeconds:Math.round(v.duration)};
    if (at > 4 || (prev && prev.src === item.src)) {
      window.parent.postMessage(data, '*');
      return;
    }
    const channel = new MessageChannel();
    const close = () => channel.port1.close();
    const expiry = setTimeout(close, 2000);
    channel.port1.onmessage = event => {
      clearTimeout(expiry);
      close();
      const resume = event.data;
      if (!Number.isInteger(resume) || resume < 10 || resume >= v.duration - 10 ||
          v.currentSrc !== item.src || v.currentTime > 4 || v.seeking || playbackTarget() !== v) return;
      try { v.currentTime = resume; } catch (e) {}
    };
    window.parent.postMessage(data, '*', [channel.port2]);
  }

  function receivePosition(event) {
    const at = event.data.imPosition, duration = event.data.lengthSeconds;
    const port = event.ports && event.ports[0];
    const frame = playbackTarget();
    if (!frame || frame.tagName !== 'IFRAME' || frame.contentWindow !== event.source ||
        !Number.isInteger(duration) || duration < 120 || at < 0 || at > duration) return;
    if (window !== window.top) {
      window.parent.postMessage({imPosition:at, lengthSeconds:duration}, '*', port ? [port] : []);
      return;
    }
    if (host !== 'intomovies.vercel.app' || !frame.closest('.watch-page .player')) return;
    const path = new URL(frame.src).pathname;
    const match = path.match(/\/(movie\/\d+|tv\/\d+\/\d+\/\d+)\/?$/);
    if (!match) return;
    const key = match[1];
    if (port) {
      const same = lastPosition && lastPosition.key === key && Math.abs(duration - lastPosition.duration) <= 5;
      port.postMessage(same ? lastPosition.at : 0);
      port.close();
    } else {
      lastPosition = at >= 10 && at < duration - 10 ? {key, at, duration} : null;
    }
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

  // Moving the highlight should only restyle two rows, even on players with dozens of tracks.
  function renderCcList(tracks, activeCc) {
    if (!osdState.ccOpen || (!cinePicker && !tracks.length)) {
      osdCcPanel.style.display = 'none';
      return null;
    }
    const opts = cinePicker ? cinePicker.rows.map(row => row.label) :
      ['Off'].concat(tracks.map((t, idx) => t.label || t.language || ('Track ' + (idx + 1))));
    if (cinePicker) activeCc = cinePicker.active;
    if (!opts.length) opts.push('Loading subtitles…');
    const key = activeCc + '|' + opts.join('\0');
    if (key !== lastCcRenderKey) {
      lastCcRenderKey = key;
      focusedCcRow = null;
      osdCcList.textContent = '';
      opts.forEach((name, idx) => {
        const row = document.createElement('div');
        row.textContent = (idx === activeCc ? '✓  ' : '') + name;
        row.style.cssText =
          'pointer-events:auto;padding:1.1vh 1.4vw;border-radius:0.9vh;font:600 clamp(14px,2.4vh,26px) system-ui,sans-serif;' +
          'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;overflow-wrap:anywhere';
        row.addEventListener('click', event => {
          event.stopPropagation();
          if (!osdState.ccOpen || !osdVideo || activeVideo() !== osdVideo || osdCcList.children[idx] !== row) return;
          osdState.ccIndex = idx;
          if (!cinePicker) focusedCcTrack = trackFocus(tracks[idx - 1]);
          handleTvKey('ok', true);
        });
        osdCcList.appendChild(row);
      });
    }
    osdCcPanel.style.display = 'block';
    const next = osdCcList.children[osdState.ccIndex];
    if (next === focusedCcRow) return null;
    if (focusedCcRow) {
      focusedCcRow.style.background = '';
      focusedCcRow.style.color = '';
      focusedCcRow.style.whiteSpace = 'nowrap';
    }
    next.style.background = '#fff';
    next.style.color = '#111';
    next.style.whiteSpace = 'normal';
    focusedCcRow = next;
    return next;
  }

  function renderOsd(v, fromTick) {
    if (!TV) return;
    osdVideo = osdState.visible ? v : null;
    if (cinePicker && (!osdState.visible || cinePicker.v !== v ||
        (fromTick && !cinePicker.busy && !refreshCineRows(cinePicker)))) closeCinePicker();
    ensureOsd();
    if (!osdState.visible || !v) {
      focusedCcTrack = null;
      clearTimeout(osdHideTimer);
      osdHideTimer = null;
      if (osdRoot) {
        promoteTopLayer(osdRoot, false);
        osdRoot.style.opacity = '0';
        osdRoot.style.display = 'none';
      }
      if (document.documentElement) document.documentElement.classList.remove('im-osd-open');
      clearInterval(osdTickTimer);
      osdTickTimer = null;
      notifyOsdOpen(childOsdOpen);
      syncPromptHighlight();
      return;
    }
    notifyOsdOpen(true);
    syncPromptHighlight();

    mountOverlay(osdRoot);
    if (document.documentElement) document.documentElement.classList.add('im-osd-open');

    const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const cur = v.currentTime || 0;
    const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
    const timeText = (osdServer ? osdServer + (onButtons() ? '  ↓ Servers' : '') + '  ·  ' : '') + fmtTime(cur);
    const durText = dur > 0 ? fmtTime(dur) : '--:--';
    if (osdTimeEl.textContent !== timeText) osdTimeEl.textContent = timeText;
    if (osdDurEl.textContent !== durText) osdDurEl.textContent = durText;
    osdFill.style.width = pct + '%';
    osdThumb.style.left = pct + '%';

    const onScrub = osdState.row === 'scrub';
    osdBarWrap.style.height = onScrub ? '1.4vh' : '0.9vh';
    osdBarWrap.style.boxShadow = onScrub ? '0 0 0 0.45vh rgba(255,255,255,0.85)' : 'none';
    osdThumb.style.display = onScrub ? 'block' : 'none';

    const tracks = getTracks(v);
    const custom = usesCustomCaptions(v, tracks);
    if (!cinePicker) refreshTrackFocus(tracks, custom);
    const activeCc = activeTrackIndex(tracks, custom);
    const canChooseCc = tracks.length > 0 || !!cineTrigger(v);
    const ccLabel = activeCc > 0
      ? ('CC: ' + (tracks[activeCc - 1].label || tracks[activeCc - 1].language || 'On'))
      : (canChooseCc ? 'CC: Off' : 'CC unavailable');
    const rate = v.playbackRate || 1;
    const texts = ['↺ 15s', v.paused ? '▶ Play' : '⏸ Pause', '15s ↻', ccLabel, rate + '×', '⛶ Exit'];
    const guide = osdState.ccOpen ? '' : onScrub ? '← → Seek 15 seconds  ·  ↓ Controls' :
      osdState.index === 0 ? 'OK Rewind 15 seconds  ·  ↑ Timeline' :
      osdState.index === 2 ? 'OK Forward 15 seconds  ·  ↑ Timeline' :
      osdState.index === 1 ? '← → Choose  ·  OK Select  ·  ↑ Timeline' :
      'OK Select  ·  Back Close controls';
    if (osdGuide.textContent !== guide) osdGuide.textContent = guide;

    for (let i = 0; i < osdBtns.length; i++) {
      const sel = osdState.row === 'buttons' && !osdState.ccOpen && osdState.index === i;
      const b = osdBtns[i];
      if (b.textContent !== texts[i]) b.textContent = texts[i];
      b.style.background = sel ? '#ffffff' : 'rgba(255,255,255,0.14)';
      b.style.color = sel ? '#111111' : '#ffffff';
      b.style.borderColor = sel ? '#ffffff' : 'rgba(255,255,255,0.18)';
      b.style.transform = sel ? 'scale(1.06)' : 'scale(1)';
      if (i === 3) {
        b.style.opacity = canChooseCc || sel ? '1' : '0.65';
        b.style.pointerEvents = canChooseCc ? 'auto' : 'none';
      }
    }

    const pendingCcScroll = renderCcList(tracks, activeCc);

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
        renderOsd(null);
      }, OSD_HIDE_MS);
    }
    if (!osdTickTimer) {
      osdTickTimer = setInterval(() => {
        if (osdState.visible) {
          const active = largestPlayerMedia(queryAllDeep('video, iframe'), true);
          syncChildOsd(active);
          if (osdState.visible) renderOsd(active, true);
        }
      }, 500);
    }
  }

  // VidSrc restores its saved speed after ratechange. Use the same menu as
  // its own controls, scoped to this video, when the provider exposes it.
  function setTvSpeed(v, rate) {
    const root = v.closest('#player.jw');
    if (root) {
      // The first menu contains subtitles. Locate Settings by its own row.
      const speed = Array.from(root.querySelectorAll('.jw-menu:not(.is-open) .jw-nav .jw-row-label'))
        .find(el => el.textContent.trim() === 'Speed');
      if (speed) speed.click();
      const menu = Array.from(root.querySelectorAll('.jw-menu .jw-menu-back'))
        .find(el => el.textContent.trim() === 'Speed');
      if (menu) {
        const target = rate === 1 ? 'Normal' : rate + '×';
        const panel = menu.closest('.jw-menu');
        const choice = Array.from(panel.querySelectorAll('.jw-results .jw-row-label'))
          .find(el => el.textContent.trim() === target);
        if (choice) choice.click();
        // Choosing another speed can reopen the submenu even when its rows
        // were already present. Close only the provider's speed panel.
        const close = panel.querySelector('.jw-menu-close');
        if (close) close.click();
        if (choice) return;
      }
    }
    v.playbackRate = rate;
  }

  function onButtons() {
    return osdState.visible && osdState.row === 'buttons' && !osdState.ccOpen;
  }

  function requestServers() {
    if (window !== window.top) window.parent.postMessage({imServerRequest:true}, '*');
    else if (window.__imStartup) window.__imStartup.chooseServer();
  }

  function handleTvKey(key, outer, media = queryAllDeep('video, iframe'), active = largestPlayerMedia(media, true)) {
    if (window.__imStartup && window.__imStartup.key(key)) return;
    if (key === 'down' && !childOsdOpen && !osdState.visible && window.__imStartup &&
        window.__imStartup.chooseServer && window.__imStartup.chooseServer()) return;
    if (window.__imStartup && window.__imStartup.serverName) osdServer = window.__imStartup.serverName();
    if (key === 'dismiss_controls' && osdState.visible) {
      osdState.visible = osdState.ccOpen = false;
      renderOsd(null);
    }
    // Validate child windows against the same snapshot used for video selection and relay.
    syncPlaying(active);
    const fs = fullscreenTarget();
    const v = active && active.tagName === 'VIDEO' ? active : null;
    if (!active && (fs || outer || inFullscreen) &&
        (key === 'ok' || key === 'media_play' || key === 'media_toggle') && pressLandingPlay()) return;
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
      if (key === 'down' && osdServer && onButtons()) {
        osdState.visible = false;
        renderOsd(null);
        requestServers();
        return;
      }
      if (cinePicker && cinePickerKey(key, cinePicker)) {
        renderOsd(v);
        return;
      }
      if (key === 'ok' && osdState.visible && !osdState.ccOpen &&
          osdState.row === 'buttons' && osdState.index === 3) {
        const trigger = cineTrigger(v);
        if (trigger) {
          openCinePicker(v, trigger);
          renderOsd(v);
          return;
        }
      }
      const tracks = getTracks(v);
      const custom = usesCustomCaptions(v, tracks);
      const lostTrack = refreshTrackFocus(tracks, custom);
      // Never apply OK to a replacement row before the viewer has seen it.
      if (lostTrack && key === 'ok') {
        renderOsd(v);
        return;
      }
      const promptBtn = key === 'ok' && !osdState.visible ? findPromptButton() : null;
      const prevCcOpen = osdState.ccOpen;
      const step = tvOsdStep(osdState, key, tracks.length, !!promptBtn, !tracks.length && !!cineTrigger(v));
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
        osdState = Object.assign({}, osdState, { ccIndex: activeTrackIndex(tracks, custom) });
      }
      focusedCcTrack = osdState.ccOpen ? trackFocus(tracks[osdState.ccIndex - 1]) : null;
      if (step.action === 'toggle') {
        if (v.paused) playVideo(v); else v.pause();
      } else if (step.action === 'play') {
        playVideo(v);
      } else if (step.action === 'pause') {
        v.pause();
      } else if (step.action === 'fwd15' || step.action === 'back15') {
        const dur = isFinite(v.duration) ? v.duration : Infinity;
        v.currentTime = Math.min(dur, Math.max(0, v.currentTime + (step.action === 'fwd15' ? SEEK : -SEEK)));
      } else if (step.action === 'cc_pick') {
        applyTrackChoice(v, tracks, osdState.ccIndex, custom);
      } else if (step.action === 'speed') {
        const idx = SPEEDS.indexOf(v.playbackRate);
        setTvSpeed(v, SPEEDS[(idx + 1) % SPEEDS.length]);
      }
      renderOsd(v);
    }
    if (active && active.tagName === 'IFRAME') {
      const below = shouldRelayOuter(outer, fs || inFullscreen);
      try { active.contentWindow.postMessage({ imTvKey: key, imOuter: below, imServer: osdServer }, '*'); } catch (e) {}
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
        syncPlaying();
        syncEmbedWaveUi();
      });
    };
    const startEmbWatch = () => {
      syncEmbedWaveUi();
      if (document.body) {
        new MutationObserver(changes => {
          // A temporary hit test restores its styles in the same task. Ignore
          // batches with no net style change to avoid scheduling another probe.
          const seen = new Set();
          for (const change of changes) {
            if (change.attributeName !== 'style') return scheduleEmbUi();
            if (seen.has(change.target)) continue;
            seen.add(change.target);
            if (change.oldValue !== change.target.getAttribute('style')) return scheduleEmbUi();
          }
        }).observe(document.body, {
          childList: true, subtree: true, attributeOldValue: true, attributeFilter: ['style', 'class', 'hidden']
        });
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startEmbWatch);
    else startEmbWatch();
    window.addEventListener('load', syncEmbedWaveUi);
    window.addEventListener('resize', scheduleEmbUi);
  }

  function setFullscreen(on) {
    if (inFullscreen && !on) clearStall();
    inFullscreen = !!on;
    // Native custom views can open or close without Android leaving PiP.
    if (!TV && window === window.top && pipMode !== 'off') {
      setPip(inFullscreen ? 'fullscreen' : 'inline');
    }
    if (!TV && window.imInlinePip) refreshInlinePip();
    if (!inFullscreen) backRequest = null;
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
      hide();
      cancelGesture();
      childOsdOpen = false;
      openChildren = new WeakSet();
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
    if (!TV && window.__imLockSync) {
      window.__imLockSync(inFullscreen ? () => largestPlayerMedia(queryAllDeep('video, iframe'), true) : null);
    }
  }
  window.__imFs = setFullscreen;

  function mediaCommand(cmd, outer) {
    const media = queryAllDeep('video, iframe');
    // Leaving the app must silence even hidden or previously active players.
    if (cmd === 'pause') {
      for (const el of media) {
        try {
          if (el.tagName === 'IFRAME') el.contentWindow.postMessage({ imMedia: cmd }, '*');
          else if (!el.paused) el.pause();
        } catch (e) {}
      }
      return;
    }
    // Follow one visible branch at each level, even when a preview is still mounted.
    const fs = document.fullscreenElement || document.webkitFullscreenElement;
    const v = largestPlayerMedia(media, true);
    const active = shouldRelayOuter(outer, fs || inFullscreen);
    if (!v) {
      if (cmd === 'startLanding') pressLandingPlay(true);
      if (active && (cmd === 'play' || cmd === 'toggle')) pressLandingPlay();
      return;
    }
    if (v.tagName === 'IFRAME') {
      try { v.contentWindow.postMessage({ imMedia: cmd, imOuter: active }, '*'); } catch (e) {}
    } else if (active) {
      if (cmd === 'toggle') { if (v.paused) playVideo(v); else v.pause(); }
      else if (cmd === 'play') playVideo(v);
      else if (cmd === 'pauseActive') v.pause();
      else if (cmd === 'fwd' || cmd === 'back') {
        const dur = isFinite(v.duration) ? v.duration : Infinity;
        v.currentTime = Math.min(dur, Math.max(0, v.currentTime + (cmd === 'fwd' ? SEEK : -SEEK)));
        show(cmd === 'fwd' ? SEEK + 's  ▶▶' : '◀◀  ' + SEEK + 's', cmd === 'fwd' ? 'R' : 'L', false);
      }
    }
  }
  window.__imMedia = mediaCommand;

  // PiP keeps the original media and subtitle selection alive. Remove only the
  // presentation overrides on exit, even if a new cue appeared while minimized.
  const pipCaptions =
    'video::-webkit-media-text-track-container{display:none!important}' +
    'video::cue{color:transparent!important;background:transparent!important;text-shadow:none!important}' +
    '.jw-captions,.jw-text-track-display,.vjs-text-track-display,.plyr__captions,' +
    '.shaka-text-container,[style*="--subtitle-overlay-bottom"]>div{visibility:hidden!important;opacity:0!important}';
  const pipLayout =
    '*{visibility:hidden!important}' +
    '[data-im-pip-path]{transform:none!important;filter:none!important;perspective:none!important;' +
    'backdrop-filter:none!important;animation-duration:0s!important;animation-delay:0s!important;' +
    'transition:none!important;border:0!important;' +
    'contain:none!important;will-change:auto!important;clip-path:none!important;overflow:visible!important}' +
    '[data-im-pip-media]{visibility:visible!important;position:fixed!important;inset:0!important;' +
    'width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;' +
    'min-width:0!important;min-height:0!important;border:0!important;margin:0!important;padding:0!important;' +
    'transform:none!important;object-fit:contain!important;background:black!important;z-index:2147483647!important}';
  let pipMode = 'off', pipMedia = null, inlineReady = false, pipScroll = null;
  const pipStyles = new Map(), pipPath = [];
  let pipCheckPending = false;
  function schedulePipCheck() {
    if (pipCheckPending || pipMode === 'fullscreen') return;
    pipCheckPending = true;
    requestAnimationFrame(() => {
      pipCheckPending = false;
      if (pipMode === 'inline') {
        // Measure the provider's layout, without the rules hiding other servers.
        const media = queryAllDeep('video, iframe');
        const sheets = Array.from(pipStyles.values(), style => style.sheet).filter(Boolean);
        for (const sheet of sheets) sheet.disabled = true;
        let next;
        try { next = inlineTarget(media); }
        finally { for (const sheet of sheets) sheet.disabled = false; }
        if (next !== pipMedia || pipPath.some(el => !el.isConnected)) setPip('inline');
      } else if (pipMode === 'off') {
        if (window === window.top) refreshInlinePip();
        else syncPlaying();
      }
    });
  }

  function observePipMedia(root) {
    if (window === window.top && !window.imInlinePip) return;
    // Embedded documents and shadow trees can scroll independently of the page.
    (root === document ? window : root).addEventListener('scroll', schedulePipCheck, true);
    const affectsPlayer = el => el.nodeType === 1 &&
      (el.matches('iframe,video') || el.shadowRoot || el.querySelector('iframe,video'));
    // A class or style mutation can precede the final painted state by many frames.
    for (const event of ['transitionend', 'transitioncancel', 'animationend', 'animationcancel']) {
      root.addEventListener(event, e => {
        if (affectsPlayer(e.target)) schedulePipCheck();
      }, true);
    }
    new MutationObserver(changes => {
      // Hit testing may briefly enable pointer events and restore the same style.
      const seenStyles = new Set();
      for (const c of changes) {
        if (c.type === 'childList') {
          if ([...c.addedNodes, ...c.removedNodes].some(affectsPlayer)) {
            return schedulePipCheck();
          }
        } else {
          if (c.attributeName === 'style') {
            if (seenStyles.has(c.target)) continue;
            seenStyles.add(c.target);
          }
          if (c.target.getAttribute(c.attributeName) !== c.oldValue && affectsPlayer(c.target)) {
            return schedulePipCheck();
          }
        }
      }
    }).observe(root, {childList:true, subtree:true, attributes:true, attributeOldValue:true,
      attributeFilter:['class', 'style', 'hidden', 'src']});
  }

  function inlineTarget(media) {
    const candidates = window === window.top ? media.filter(inWatchPlayer) : media;
    const visible = largestPlayerMedia(candidates, true, true);
    if (activePlaying(visible)) return visible;
    // A resize can leave only a provider's auxiliary iframe in the viewport.
    // Preserve an offscreen film, but never promote an occluded server over
    // the player that actually covers it.
    const eligible = candidates.filter(el => isPlayerMedia(el, null));
    const playing = eligible.filter(activePlaying);
    const film = playing.length === 1 ? playing[0] : eligible.includes(pipMedia) ? pipMedia : null;
    if (visible && film) {
      const r = film.getBoundingClientRect();
      if (r.top >= window.innerHeight || r.bottom <= 0 || r.left >= window.innerWidth || r.right <= 0) return film;
    }
    return visible || film || (eligible.length === 1 ? eligible[0] : null);
  }

  function stylePipRoot(root) {
    const parent = root === document ? document.head || document.documentElement : root;
    if (!parent || pipStyles.has(root)) return;
    const style = document.createElement('style');
    style.textContent = pipCaptions + (pipMode === 'inline' ? pipLayout : '');
    parent.appendChild(style);
    pipStyles.set(root, style);
  }

  function clearPipLayout() {
    for (const style of pipStyles.values()) style.remove();
    pipStyles.clear();
    for (const el of pipPath) {
      el.removeAttribute('data-im-pip-path');
      el.removeAttribute('data-im-pip-media');
    }
    pipPath.length = 0;
  }

  function relayPip(frame) {
    const mode = pipMode === 'inline' && frame !== pipMedia ? 'off' : pipMode;
    try { frame.contentWindow.postMessage({imPip:mode}, '*'); } catch (e) {}
  }

  function setPip(mode) {
    if (TV || !['inline', 'fullscreen', 'off'].includes(mode)) return;
    if (mode === pipMode && mode !== 'inline') return;
    clearStall();
    clearPipLayout();
    pipMode = mode;
    if (window.__imStartup) window.__imStartup.setPip(mode !== 'off');
    const media = queryAllDeep('video, iframe');
    if (mode === 'inline') {
      if (!pipScroll) pipScroll = [window.scrollX, window.scrollY];
      pipMedia = inlineTarget(media);
      for (let el = pipMedia; el; el = el.parentElement || el.getRootNode().host) {
        el.setAttribute(el === pipMedia ? 'data-im-pip-media' : 'data-im-pip-path', '');
        pipPath.push(el);
      }
    }
    if (mode !== 'off') {
      stylePipRoot(document);
      for (const el of media) stylePipRoot(el.getRootNode());
      for (const el of pipPath) stylePipRoot(el.getRootNode());
    } else {
      if (pipScroll) window.scrollTo(...pipScroll);
      pipScroll = null;
      inlineReady = false;
      if (window === window.top) refreshInlinePip();
      else syncPlaying();
    }
    for (const el of media) if (el.tagName === 'IFRAME') relayPip(el);
  }

  function inWatchPlayer(el) {
    return el.closest('.watch-page .player') && !el.closest('[data-tv-dialog], [role="dialog"]');
  }

  // A sibling can move the watch player across the viewport boundary without
  // a scroll, resize or mutation on the player itself. Keep watching it while
  // offscreen so Home is re-enabled when the layout settles back.
  const clippedMedia = new WeakSet();
  const pipViewport = !TV && (window !== window.top || window.imInlinePip) &&
    typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      // Local rectangles cannot see clipping outside a cross-origin frame.
      for (const entry of entries) {
        if (entry.intersectionRatio === 0) clippedMedia.add(entry.target);
        else clippedMedia.delete(entry.target);
      }
      if (pipMode === 'off') schedulePipCheck();
    }, {threshold:[0, 0.00001]}) : null;
  const observedMedia = new Set();
  function watchPipCandidates(media) {
    if (!pipViewport) return;
    for (const el of observedMedia) {
      if (!el.isConnected) {
        pipViewport.unobserve(el);
        clippedMedia.delete(el);
        observedMedia.delete(el);
      }
    }
    // A film may start below the fold and have no visible winner yet.
    for (const el of media) {
      if (observedMedia.has(el) || (window === window.top && !inWatchPlayer(el))) continue;
      observedMedia.add(el);
      pipViewport.observe(el);
    }
  }

  function refreshInlinePip(active) {
    if (TV || pipMode !== 'off') return;
    if (active === undefined || (window === window.top && active && !inWatchPlayer(active))) {
      const player = document.querySelector('.watch-page .player');
      const media = player ? queryAllDeep('video, iframe', player).filter(inWatchPlayer) : [];
      active = playbackTarget(media);
    }
    // Retain the last playing element across a transient zero-size resize,
    // but disarm Android whenever the film is no longer visible.
    if (activePlaying(active) && (window !== window.top || inWatchPlayer(active))) pipMedia = active;
    else if (pipMedia && !pipMedia.isConnected) pipMedia = null;
    if (window !== window.top || !window.imInlinePip) return;
    const ready = !!(!inFullscreen && activePlaying(active) && inWatchPlayer(active));
    if (ready !== inlineReady) {
      inlineReady = ready;
      window.imInlinePip.postMessage(ready ? 'playing' : 'idle');
    }
  }

  if (!TV) {
    if (window === window.top) window.__imPip = setPip;
    observePipMedia(document);
    if (window === window.top && window.imInlinePip) {
      window.addEventListener('resize', schedulePipCheck);
      window.addEventListener('pageshow', schedulePipCheck);
      window.addEventListener('pagehide', () => refreshInlinePip(null));
    }
  }

  // Report video play/pause up to parent frames so embedwave.cc hides its server picker when playing.
  const startedStreams = new WeakSet();
  function activePlaying(active) {
    if (!active) return false;
    if (active.tagName === 'IFRAME') return playingChildren.has(active.contentWindow);
    // play() clears paused before a frame exists. Preserve a started stream
    // across temporary buffering, but never arm Home for an empty source.
    if (!TV && (active.error || (active.readyState < 2 && !startedStreams.has(active)))) return false;
    return !active.paused && !active.ended;
  }
  function playbackTarget(media = queryAllDeep('video, iframe')) {
    watchPipCandidates(media);
    const candidates = pipViewport && pipMode === 'off' && !inFullscreen
      ? media.filter(el => !clippedMedia.has(el)) : media;
    return largestPlayerMedia(candidates, true, !TV && !inFullscreen);
  }

  function syncPlaying(active = playbackTarget()) {
    if (pipMode === 'inline') schedulePipCheck();
    // Switching a retained server need not produce another controls event.
    if (TV) syncChildOsd(active);
    const playing = activePlaying(active);
    if (!TV) refreshInlinePip(active);
    if (playing !== isPlaying) notifyPlaying(playing);
  }
  function notifyPlaying(playing) {
    isPlaying = !!playing;
    if (host === 'embedwave.cc') {
      syncEmbedWaveUi();
    }
    if (window.parent && window.parent !== window) {
      try { window.parent.postMessage({ imPlaying: !!playing }, '*'); } catch (e) {}
    }
  }
  // 'play' can fire before the provider has fetched any media. Only forward
  // 'playing' along the active frame chain to finish the watch-page timer.
  function reportStarted(active) {
    if (window !== window.top) window.parent.postMessage({imStarted:true}, '*');
    else if (window.__imStartup) window.__imStartup.started(active);
  }
  function onMediaPlayEvent(e) {
    if (!e.target || e.target.tagName !== 'VIDEO') return;
    if (!TV && e.type === 'playing') startedStreams.add(e.target);
    const active = playbackTarget();
    syncPlaying(active);
    if (e.type === 'playing' && active === e.target) {
      reportStarted(active);
      preferOriginal(active, true);
    }
    if (TV && e.type === 'playing' && active === e.target) reportPosition(active);
  }
  function onMediaPauseEvent(e) {
    if (stall && stall.video === e.target) clearStall();
    if (e.target && e.target.tagName === 'VIDEO' && (!TV || !e.target.seeking)) {
      syncPlaying();
      checkPromptSoon();
    }
  }
  function onMediaEndedEvent(e) {
    if (stall && stall.video === e.target) clearStall();
    if (e.target && e.target.tagName === 'VIDEO') {
      syncPlaying();
      checkPromptSoon();
    }
  }
  // Streams sometimes stop at a tiny discontinuity between segments.
  // Arm only on media events, with one bounded retry per stalled position.
  let stall = null;
  function clearStall() {
    if (!stall) return;
    clearTimeout(stall.timer);
    if (stall.port) {
      // The same port identifies the exact notice to dismiss after progress.
      if (stall.noticePending) stall.port.postMessage('clear');
      stall.port.close();
    }
    if (stall.visibility) stall.visibility.disconnect();
    stall.video.removeEventListener('timeupdate', stall.progress);
    if (stall.notice && badge && badge.textContent === stall.notice) hide();
    stall = null;
  }

  function stillStuck(s, afterRetry = false) {
    const v = s.video;
    return stall === s && !document.hidden && s.visible && pipMode === 'off' &&
      v.currentSrc === s.src && v.srcObject === s.object && !v.paused && !v.ended &&
      (afterRetry || !v.seeking) && Math.abs(v.currentTime - s.at) < 0.75 && activeVideo() === v;
  }

  // Intersection alone cannot detect a server behind another iframe. Each
  // parent must see the request coming from its painted player before the
  // top frame can approve this particular action through its dedicated port.
  function checkStallPath(port, at, frame) {
    if (window === window.top) {
      if (Number.isFinite(at) && at > 0 && window.__imStartup &&
          window.__imStartup.buffering(frame, fmtTime(at), port)) {
        port.postMessage('offered');
        return;
      }
      port.postMessage(true);
      port.close();
    } else {
      window.parent.postMessage({imStallCheck:true, at}, '*', [port]);
    }
  }

  function onActiveStream(s, afterRetry, action) {
    if (stall !== s) return;
    if (!stillStuck(s, afterRetry)) { clearStall(); return; }
    if (window === window.top) { action(); return; }
    const channel = new MessageChannel();
    s.port = channel.port1;
    // Progress may resume while the offer is still travelling up the frame chain.
    s.noticePending = afterRetry;
    s.timer = setTimeout(() => { if (stall === s) clearStall(); }, 1500);
    s.port.onmessage = event => {
      if (stall !== s) return;
      clearTimeout(s.timer);
      if (event.data === 'offered') {
        if (!stillStuck(s, true)) clearStall();
        return;
      }
      s.port.close();
      s.port = null;
      if (event.data === true && stillStuck(s, afterRetry)) action();
      else clearStall();
    };
    checkStallPath(channel.port2, afterRetry ? s.at : undefined);
  }

  function retryBuffer(s) {
    const v = s.video, at = v.currentTime;
    // Never reload the provider, jump a missing scene or rebuild its MediaSource.
    // A same-position seek can also restart a pending request on a seekable stream.
    try {
      let target = null;
      const ranges = v.buffered;
      for (let i = 0; i < ranges.length; i++) {
        const start = ranges.start(i);
        if (start > at && start - at <= 0.5 && ranges.end(i) > start + 0.05) {
          target = start + 0.05;
          break;
        }
      }
      if (target === null && v.readyState < 3) {
        const seekable = v.seekable;
        for (let i = 0; i < seekable.length; i++) {
          if (seekable.start(i) <= at && at < seekable.end(i)) target = at;
        }
      }
      if (target !== null) v.currentTime = target;
    } catch (e) { /* The provider may have removed a buffered range. */ }
    s.timer = setTimeout(() => onActiveStream(s, true, () => {
      const back = TV && (inFullscreen || fullscreenTarget()) ? 'Press Back and try' : 'Try';
      s.notice = 'Buffering at ' + fmtTime(at) + '. ' + back + ' another server.';
      show(s.notice, 'L', true);
      hideTimer = setTimeout(hide, 8000);
    }), 10000);
  }

  function watchBuffering(root) {
    const waiting = e => {
      const v = e.target;
      if (!v || v.tagName !== 'VIDEO' || v.paused || v.ended || v.seeking || !(v.currentTime > 0) ||
          document.hidden || pipMode !== 'off') return;
      if (!inFullscreen && !fullscreenTarget() && window === window.top && !inWatchPlayer(v)) return;
      if (stall && stall.video === v && stall.src === v.currentSrc && stall.object === v.srcObject &&
          Math.abs(v.currentTime - stall.at) < 0.75) return;
      if (activeVideo() !== v) return;
      clearStall();
      const s = stall = {video:v, at:v.currentTime, src:v.currentSrc, object:v.srcObject};
      // A provider may leave a previous server playing in an offscreen iframe.
      // Observe only during the stall, including clipping by parent frames.
      s.visible = !!(inFullscreen || fullscreenTarget());
      if (typeof IntersectionObserver === 'function') {
        s.visibility = new IntersectionObserver(entries => {
          s.visible = entries[entries.length - 1].intersectionRatio > 0;
        });
        s.visibility.observe(v);
      }
      s.progress = () => {
        if (stall === s && Math.abs(v.currentTime - s.at) >= 0.75) clearStall();
      };
      v.addEventListener('timeupdate', s.progress);
      s.timer = setTimeout(() => onActiveStream(s, false, () => retryBuffer(s)), 12000);
    };
    const capture = root === document ? window : root;
    capture.addEventListener('waiting', waiting, true);
    capture.addEventListener('stalled', waiting, true);
    if (!TV) root.addEventListener('seeked', onMediaPlayEvent, true);
    const reset = e => {
      if (e.target.tagName !== 'VIDEO') return;
      if (stall && stall.video === e.target) clearStall();
      if (!TV) {
        startedStreams.delete(e.target);
        syncPlaying();
      }
    };
    root.addEventListener('emptied', reset, true);
    root.addEventListener('error', reset, true);
  }
  watchBuffering(document);
  window.addEventListener('pagehide', clearStall);
  document.addEventListener('play', onMediaPlayEvent, true);
  window.addEventListener('loadedmetadata', onMetadata, true);
  // VidSrc can consume 'playing' before it reaches document on phones.
  window.addEventListener('playing', onMediaPlayEvent, true);
  document.addEventListener('pause', onMediaPauseEvent, true);
  document.addEventListener('ended', onMediaEndedEvent, true);
  document.addEventListener('fullscreenchange', () => { syncPromptObserver(); syncPromptHighlight(); }, true);
  document.addEventListener('webkitfullscreenchange', () => { syncPromptObserver(); syncPromptHighlight(); }, true);
  window.addEventListener('load', () => { activeVideo(); syncPromptObserver(); syncPromptHighlight(); });

  // Ask parent for current fullscreen state when a nested frame finishes loading.
  if (window.parent && window.parent !== window) {
    const queryFs = () => {
      const active = playbackTarget();
      if (TV) syncChildOsd(active);
      isPlaying = activePlaying(active);
      if (!TV) refreshInlinePip(active);
      syncEmbedWaveUi();
      const osdOpen = !!(osdState.visible || childOsdOpen);
      try {
        window.parent.postMessage({ imFsQuery: true, imPlaying: isPlaying, imOsdOpen: osdOpen }, '*');
      } catch (e) {}
    };
    queryFs();
    window.addEventListener('load', queryFs);
    // A retained player can become visible again without another play event.
    if (host !== 'embedwave.cc') window.addEventListener('resize', () => syncPlaying());
    window.addEventListener('pagehide', () => { notifyOsdOpen(false); notifyPlaying(false); });
    setTimeout(queryFs, 500);
    setTimeout(queryFs, 1500);
    setTimeout(queryFs, 3000);
  }

  function isFromChild(source, frames = queryAllDeep('iframe'), controlsOnly = false) {
    return !!childFrame(source, frames, controlsOnly, document.fullscreenElement || document.webkitFullscreenElement);
  }

  // A cached open flag can lag a server switch. Route Back to the painted
  // leaf and return its answer up the same chain before Android exits.
  let backRequest = null;
  function answerBack(handled) {
    backRequest.result = handled;
    if (window !== window.parent) {
      window.parent.postMessage({imBackReply:backRequest.id, handled}, '*');
    }
  }

  function routeBack(id) {
    if (window.__imStartup && window.__imStartup.key('back')) return true;
    const media = queryAllDeep('video, iframe');
    const active = largestPlayerMedia(media, true);
    syncChildOsd(active);
    const request = backRequest = {id, result:null};
    if (active && active.tagName === 'IFRAME' && active.contentWindow) {
      request.child = active.contentWindow;
      request.child.postMessage({imBackRequest:id}, '*');
    } else {
      const open = !!(active && osdState.visible);
      if (open) handleTvKey('back', true, media, active);
      answerBack(open);
    }
    return request.result;
  }

  window.__imTvOsdBack = routeBack;
  window.__imTvBackResult = id => backRequest && backRequest.id === id ? backRequest.result : null;

  window.addEventListener('message', e => {
    if (!e.data) return;
    if (e.source === window.parent) {
      // VidSrc wrappers forward messages to their own children. Only our relay
      // should route remote presses, once per WebView key and to the active frame.
      if (window !== window.parent && (typeof e.data.imTvKey === 'string' ||
          typeof e.data.imMedia === 'string' || Number.isInteger(e.data.imBackRequest))) {
        e.stopImmediatePropagation();
      }
      if (!TV && window.parent !== window && typeof e.data.imPip === 'string') {
        setPip(e.data.imPip);
        return;
      }
      if (TV && window.parent !== window && Number.isInteger(e.data.imBackRequest)) {
        routeBack(e.data.imBackRequest);
        return;
      }
      if (typeof e.data.imMedia === 'string') {
        mediaCommand(e.data.imMedia, e.data.imOuter === true);
      }
      if (typeof e.data.imTvKey === 'string') {
        if (typeof e.data.imServer === 'string') osdServer = e.data.imServer.slice(0, 32);
        handleTvKey(e.data.imTvKey, e.data.imOuter === true);
      }
      if (typeof e.data.imFs === 'boolean') {
        setFullscreen(e.data.imFs);
      }
      return;
    }
    if (e.data.imLanguage === true && e.ports && e.ports.length === 1) {
      const port = e.ports[0];
      const frame = playbackTarget();
      if (frame && frame.tagName === 'IFRAME' && frame.contentWindow === e.source) {
        if (window !== window.top) window.parent.postMessage({imLanguage:true}, '*', [port]);
        else if (window.__imStartup) window.__imStartup.replyLanguage(frame, port);
        else port.close();
      } else port.close();
      return;
    }
    if (TV && e.data.imServerRequest === true) {
      const frame = playbackTarget();
      if (frame && frame.tagName === 'IFRAME' && frame.contentWindow === e.source) requestServers();
      return;
    }
    if (TV && Number.isInteger(e.data.imPosition)) {
      receivePosition(e);
      return;
    }
    if (TV && backRequest && backRequest.result === null && backRequest.child === e.source &&
        e.data.imBackReply === backRequest.id && typeof e.data.handled === 'boolean') {
      const active = largestPlayerMedia(queryAllDeep('video, iframe'), true);
      // Never exit a replacement player on a late reply from the old one.
      answerBack(!active || active.contentWindow !== e.source || e.data.handled);
      return;
    }
    if (e.data.imStallCheck === true && e.ports && e.ports.length === 1) {
      const port = e.ports[0];
      const active = largestPlayerMedia(queryAllDeep('video, iframe'), true);
      if (active && active.tagName === 'IFRAME' && active.contentWindow === e.source &&
          !document.hidden && pipMode === 'off' &&
          (window !== window.top || inFullscreen || fullscreenTarget() || inWatchPlayer(active))) {
        checkStallPath(port, e.data.at, active);
      } else {
        port.postMessage(false);
        port.close();
      }
      return;
    }
    const reportsState = e.data.imStarted === true ||
      typeof e.data.imOsdOpen === 'boolean' || typeof e.data.imPlaying === 'boolean'
      || e.data.imExitFs === true;
    // Providers also post time, buffering and analytics messages. Only our
    // frame protocol needs a walk through the page and its shadow roots.
    if (!reportsState && e.data.imFsQuery !== true) return;
    const media = reportsState ? queryAllDeep('video, iframe') : undefined;
    if (isFromChild(e.source, media)) {
      // Selection prefers playing frames. Apply this report before ranking
      // siblings, since a provider may send only one notification per change.
      if (e.data.imPlaying === true) playingChildren.add(e.source);
      else if (e.data.imPlaying === false) playingChildren.delete(e.source);
      const active = reportsState ? playbackTarget(media) : null;
      if (e.data.imStarted === true) {
        // The watch player may be scrolled offscreen before the first frame.
        // At the top level the timer is tied to the exact server iframe.
        if (window === window.top && window.__imStartup) {
          window.__imStartup.started(childFrame(e.source, media, false));
        } else if (active && active.contentWindow === e.source) {
          reportStarted(active);
        }
      }
      if (e.data.imFsQuery === true) {
        if (pipMode !== 'off') {
          const frame = childFrame(e.source, media, false);
          if (frame) relayPip(frame);
        }
        const fs = !!(inFullscreen || document.fullscreenElement || document.webkitFullscreenElement);
        try { e.source.postMessage({ imFs: fs }, '*'); } catch (err) {}
      }
      if (typeof e.data.imOsdOpen === 'boolean') {
        if (e.data.imOsdOpen) openChildren.add(e.source);
        else openChildren.delete(e.source);
        syncChildOsd(active);
      }
      if (typeof e.data.imPlaying === 'boolean') {
        syncPlaying(active);
        if (!isPlaying) checkPromptSoon();
      }
      if (e.data.imExitFs === true && active && active.contentWindow === e.source) {
        requestExitFullscreen();
      }
    }
  }, true);

  // ---- Phone voice + predictive search (top frame of intomovies.vercel.app) ----------------
  if (!TV && host === 'intomovies.vercel.app' && window === window.top) {
    hideCss.textContent +=
      '.search-box.im-drafting input:not(.im-phone-draft),.search-box.im-drafting button[aria-label="Clear search"]{display:none!important}' +
      '.movie-grid .poster-button:focus{outline:3px solid #fff;outline-offset:-3px}' +
      '.search-box.im-has-voice{gap:4px;padding:6px 4px 6px 8px}' +
      '.search-box.im-has-voice input{flex:1;min-width:0}' +
      '.search-box.im-has-voice button{flex-shrink:0}' +
      '.search-box.im-has-voice button[aria-label="Clear search"]{width:28px;height:28px}' +
      '@media(max-width:540px){' +
      '.search-box.im-has-voice>svg{display:none}' +
      '.site-header:has(.search-box:focus-within) .brand{display:none}' +
      '.site-header:has(.search-box:focus-within) .header-tools{grid-column:1/-1;grid-row:1;width:100%}' +
      '.site-header:has(.search-box:focus-within) .search-box{flex:1;width:auto;transition:none}' +
      '}' +
      '.im-phone-suggest{box-sizing:border-box;position:fixed;z-index:2147483640;display:none;flex-direction:column;gap:2px;' +
      'padding:6px;border-radius:14px;background:rgba(18,18,22,0.97);' +
      'border:1px solid rgba(255,255,255,0.16);box-shadow:0 12px 32px rgba(0,0,0,0.65);' +
      'max-height:45vh;overflow-y:auto;overscroll-behavior:contain}' +
      '.im-phone-suggest.open{display:flex}' +
      '.im-phone-suggest-item{display:flex;align-items:center;justify-content:space-between;gap:12px;' +
      'width:100%;min-height:46px;padding:11px 14px;border:none;border-radius:10px;background:transparent;' +
      'color:#f5f5f7;font:500 14px system-ui,-apple-system,sans-serif;text-align:left;cursor:pointer}' +
      '.im-phone-suggest-item:active,.im-phone-suggest-item:focus{background:rgba(255,255,255,0.14)}' +
      '.im-phone-suggest-title{min-width:0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;' +
      '-webkit-box-orient:vertical;overflow-wrap:anywhere}' +
      '.im-phone-suggest-meta{flex-shrink:0;font-size:12px;color:rgba(245,245,247,0.62)}';

    const MIC_SVG =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>' +
      '<path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>';

    let suggestDrop = null, activeSearchBox = null, pendingPhoneResults = null;
    function hidePhoneSuggest() {
      if (window.__imSearch) window.__imSearch.cancel();
      pendingPhoneResults = null;
      activeSearchBox = null;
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
      const w = Math.min(Math.max(r.width, 360), vw - 24);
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

    function applyPhoneResults() {
      if (!pendingPhoneResults) return false;
      const render = pendingPhoneResults;
      pendingPhoneResults = null;
      render();
      return true;
    }

    function showPhoneSuggest(items, input, searchBox, onBlur) {
      if (!suggestDrop) {
        suggestDrop = document.createElement('div');
        suggestDrop.className = 'im-phone-suggest';
        suggestDrop.setAttribute('role', 'group');
        suggestDrop.setAttribute('aria-label', 'Search suggestions');
      }
      if (suggestDrop.parentNode !== document.body && document.body) document.body.appendChild(suggestDrop);
      suggestDrop.innerHTML = '';
      if (!items.length || !input || !input.isConnected) {
        suggestDrop.classList.remove('open');
        return;
      }
      activeSearchBox = searchBox;
      // The keyboard may leave no space until it closes. Keep the results ready.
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
        // Keep the chosen row under the user's finger if a response arrives mid-tap.
        row.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          if (window.__imSearch) window.__imSearch.cancel();
        });
        row.addEventListener('mousedown', (e) => e.preventDefault());
        row.addEventListener('blur', onBlur);
        row.addEventListener('keydown', e => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (row.nextElementSibling) row.nextElementSibling.focus();
            else if (applyPhoneResults()) {
              if (suggestDrop.classList.contains('open')) suggestDrop.children[0].focus();
              else input.focus();
            }
          } else if (e.key === 'ArrowUp' || e.key === 'Escape') {
            e.preventDefault();
            if (e.key === 'ArrowUp' && row.previousElementSibling) row.previousElementSibling.focus();
            else input.focus();
            if (e.key === 'Escape') hidePhoneSuggest();
          }
        });
        row.addEventListener('click', () => {
          if (!input.isConnected) return;
          commitPhoneSearch(input, it.title);
          if (window.__imSearch) window.__imSearch.followSelection(it, false);
        });
        suggestDrop.appendChild(row);
      });
      if (positionPhoneSuggest(searchBox)) suggestDrop.classList.add('open');
    }

    // The site's controlled input is rewritten during React updates (including
    // scroll). Give a speech draft its own field until the viewer commits it.
    function endDraft(draft) {
      const box = draft.closest('.search-box');
      if (!box) return null;
      clearTimeout(draft._imTypingTimer);
      draft.remove();
      box.classList.remove('im-drafting');
      return box.querySelector('input');
    }

    function commitPhoneSearch(input, value) {
      const field = input.classList.contains('im-phone-draft') ? endDraft(input) : input;
      if (field && field.isConnected) {
        if (field.value !== value) setReactInputValue(field, value);
        field.blur();
      }
      hidePhoneSuggest();
    }

    function bindPhoneInput(input, searchBox) {
      const draft = input.classList.contains('im-phone-draft');
      input.dataset.imPred = '1';
      let guesses;
      const schedule = (alternatives) => {
        guesses = alternatives;
        hidePhoneSuggest();
        if (!window.__imSearch || document.activeElement !== input) return;
        window.__imSearch.schedule(input.value, alternatives, items => {
          if (!input.isConnected) return;
          const render = () => showPhoneSuggest(items, input, searchBox, onBlur);
          if (document.activeElement === input) render();
          else if (activeSearchBox === searchBox && suggestDrop.contains(document.activeElement)) {
            // Keep Enter bound to the chosen row until the viewer leaves the list.
            pendingPhoneResults = render;
          }
        });
      };
      input._imLoadSuggest = schedule;
      input.addEventListener('input', e => {
        if (!draft && searchBox.classList.contains('im-drafting')) return;
        schedule();
        if (draft && input._imTyped) {
          // The watch page animates away on the first edit. Keep typing in the
          // independent field until the site can accept the whole search.
          clearTimeout(input._imTypingTimer);
          if (!e.isComposing) input._imTypingTimer = setTimeout(() => {
            const original = searchBox.querySelector('input:not(.im-phone-draft)');
            if (original && input.isConnected && document.activeElement === input) {
              setReactInputValue(original, input.value);
            }
          }, 220);
        }
      });
      // A tap can refocus the window before pointerdown reaches a visible row.
      // Rebuilding the menu then would let the tap through to the page behind it.
      const reopen = () => {
        if (activeSearchBox === searchBox && suggestDrop.classList.contains('open')) return;
        if (input.value.trim().length >= 2 || (guesses && guesses.length)) schedule(guesses);
      };
      if (draft) {
        input.addEventListener('click', reopen);
        input.addEventListener('focus', applyPhoneResults);
      } else {
        input.addEventListener('focus', () => {
          if (applyPhoneResults()) return;
          if (document.querySelector('.watch-page')) startPhoneDraft(input.value, undefined, true);
          else reopen();
        });
      }
      const submit = () => {
        if (draft && input.isConnected) commitPhoneSearch(input, input.value);
        else hidePhoneSuggest();
      };
      input.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'ArrowDown' && activeSearchBox === searchBox &&
            suggestDrop.classList.contains('open') && suggestDrop.children.length) {
          e.preventDefault();
          suggestDrop.children[0].focus();
        } else if (e.key === 'Escape') {
          if (draft) {
            e.preventDefault();
            endDraft(input);
          }
          hidePhoneSuggest();
        } else if (e.key === 'Enter' || e.keyCode === 13 || e.key === 'Search') {
          if (draft) e.preventDefault();
          submit();
        }
      });
      // Clearing a search field also fires 'search'. Keep an empty draft editable.
      input.addEventListener('search', () => { if (input.value) submit(); });
      // The buttons live under body, but focus inside the list is still editing.
      function onBlur() {
        setTimeout(() => {
          if (!input.isConnected || document.activeElement === input) return;
          if (activeSearchBox === searchBox && suggestDrop.contains(document.activeElement)) return;
          if (!draft && searchBox.classList.contains('im-drafting')) return;
          submit();
        }, 120);
      }
      input.addEventListener('blur', onBlur);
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
          'width:40px;height:40px;margin-block:-6px;order:1;' +
          'border-radius:999px;border:none;background:transparent;color:rgba(245,245,247,0.85);' +
          'display:inline-flex;align-items:center;justify-content:center;cursor:pointer;z-index:2;padding:0';
        // A cancelled retry produces no voice callback. Keep the current draft
        // focused until Android actually returns a replacement transcript.
        btn.addEventListener('pointerdown', e => e.preventDefault());
        btn.addEventListener('click', () => {
          hidePhoneSuggest();
          try { window.imVoice.postMessage('mic'); } catch (e) {}
        });
        searchBox.appendChild(btn);
      }

      const input = searchBox.querySelector('input:not(.im-phone-draft)');
      if (input && input.dataset.imPred !== '1') {
        bindPhoneInput(input, searchBox);
        searchBox.addEventListener('click', (e) => {
          if (e.target && e.target.closest('button:not(.im-phone-voice)')) hidePhoneSuggest();
        }, true);
      }
    }

    // A navigation click must win over the delayed blur submission, including
    // when reduced motion makes the destination appear immediately.
    document.addEventListener('click', e => {
      const t = e.target;
      if (!t.closest || t.closest('.im-phone-voice') || (suggestDrop && suggestDrop.contains(t))) return;
      if (!t.closest('a,button,[role="button"]')) return;
      const draft = document.querySelector('.search-box .im-phone-draft');
      if (draft) {
        endDraft(draft);
        hidePhoneSuggest();
      }
    }, true);
    document.addEventListener('pointerdown', (e) => {
      if (!suggestDrop || !suggestDrop.classList.contains('open')) return;
      const t = e.target;
      if (t && (suggestDrop.contains(t) || (t.closest && t.closest('.search-box')))) return;
      hidePhoneSuggest();
    }, true);
    const repositionOpenSuggest = () => {
      if (!activeSearchBox || !suggestDrop || !suggestDrop.children.length) return;
      if (!activeSearchBox.isConnected) hidePhoneSuggest();
      else if (positionPhoneSuggest(activeSearchBox)) suggestDrop.classList.add('open');
    };
    window.addEventListener('scroll', hidePhoneSuggest, { passive: true });
    window.addEventListener('resize', repositionOpenSuggest);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', repositionOpenSuggest);

    function startPhoneDraft(query, alternatives, typed) {
      hidePhoneSuggest();
      if (window.__imSearch) window.__imSearch.cancelPoster();
      const box = document.querySelector('.header-tools .search-box');
      const original = box && box.querySelector('input:not(.im-phone-draft)');
      if (!original) return;
      let draft = box.querySelector('.im-phone-draft');
      if (!draft) {
        draft = document.createElement('input');
        draft.type = 'search';
        draft.maxLength = 100;
        draft.className = 'im-phone-draft';
        draft.placeholder = original.placeholder;
        draft.setAttribute('aria-label', original.getAttribute('aria-label') || 'Search titles');
        box.classList.add('im-drafting');
        box.insertBefore(draft, original);
        bindPhoneInput(draft, box);
      }
      clearTimeout(draft._imTypingTimer);
      draft._imTyped = typed;
      draft.value = String(query || '').slice(0, 100);
      draft.focus();
      try { draft.setSelectionRange(draft.value.length, draft.value.length); } catch (e) {}
      draft._imLoadSuggest(typed ? undefined : (alternatives || []));
      return true;
    }
    window.__imVoiceSearch = (query, alternatives) => startPhoneDraft(query, alternatives, false);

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
