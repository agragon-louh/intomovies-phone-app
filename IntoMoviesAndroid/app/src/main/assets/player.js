// Runs in every frame (including the nested video-player frames) before the page's own scripts.
// Adds YouTube-style touch gestures on phones, Netflix-style D-pad OSD in TV fullscreen,
// subtitle/server-bar fixes, and phone voice-search button wiring on the top frame.
(() => {
  const INTERACTIVE_SELECTOR =
    'button, a, input, select, textarea, [role="button"], [role="slider"], [role="menu"], ' +
    '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="dialog"], ' +
    '[role="listbox"], [role="option"], .jw-menu, .jw-controls, .notflix-settings-menu, media-control-bar, ' +
    'media-time-range, media-volume-range, .notflix-controlbar, .notflix-custom-time-range, ' +
    '.vjs-control-bar, .vf-progress, .vf-button, .vf-menu, .art-controls, .plyr__controls, .emb-bar, .emb-menu';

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

  function releaseEpisode(name) {
    const ep = /(?:^|[^a-z0-9])(?:s(\d{1,3})[ ._-]*e(\d{1,4})|(\d{1,3})x(\d{1,3}))(?!\d)/i.exec(name);
    return ep ? Number(ep[1] || ep[3]) + '/' + Number(ep[2] || ep[4]) : '';
  }

  // VidSrc's release score is a name match. Two cuts can tie even when
  // only one has the right runtime. Require evidence before changing files.
  function matchingRelease(file, duration, choices) {
    const stem = name => String(name || '').toLowerCase().replace(/\.(mkv|mp4|avi|srt|ass|vtt|ssa|sub)$/, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
    const source = name => /\b(web(?: ?dl| ?rip)?|hdtv|blu ?ray|b[dr]rip)\b/.exec(stem(name))?.[1]
      ?.replace(/^web.*$/, 'web').replace(/^(?:blu ?ray|b[dr]rip)$/, 'disc');
    const video = stem(file), cut = source(file);
    const runtimeError = item => item.ms > 0 ? Math.abs(item.ms / 1000 - duration) : null;
    const current = choices[0];
    if (!current || !Number.isFinite(duration) || duration <= 0) return 0;
    const year = name => /\b(?:19|20)\d{2}\b/.exec(stem(name))?.[0];
    const edition = name => /\b(director(?: ?s)? cut|theatrical|extended|uncut|unrated|final cut)\b/
      .exec(stem(name))?.[1]?.replace(/^director.*$/, 'director');
    const partial = item => item.forced || /\b(forced|foreign (?:(?:parts|dialogue) )?only|signs only|signs (?:and )?songs|songs (?:and )?signs|commentary)\b/.test(stem(item.name));
    // Releases from another title or a multi-episode file can have both
    // the same source label and a deceptively close duration.
    const title = name => stem(String(name || '').replace(/^\s*\[[^\]]+\]/,''))
      .match(/^(.+?) (?:s\d{1,3} ?e\d+|\d{1,3}x\d+|(?:19|20)\d\d)\b/)?.[1];
    // S02E03E04, S02E03-04 and S02E03-S02E04 all end on episode 4.
    const endEpisode = name => {
      const range = /\b(?:s\d+[ .-]*e|\d+x)\d+(?:[ .-]*(?:s\d+e|e|\d+x)|x|\s*-\s*)(\d{1,3})\b/i
        .exec(String(name || '').replace(/_/g,' '));
      return range ? Number(range[1]) : null;
    };
    const disc = name => /\b(?:cd|disc|disk) ?(\d+)\b/.exec(stem(name))?.[1];
    const expectedTitle = title(file) || title(current.name);
    const expectedDisc = disc(file) || disc(current.name);
    const expectedEnd = endEpisode(file || current.name);
    const episode = releaseEpisode(file) || current.episode || releaseEpisode(current.name);
    const expectedYear = year(file) || year(current.name);
    const expectedEdition = edition(file) || edition(current.name);
    const gap = runtimeError(current);
    if (video && video === stem(current.name) && (gap === null || gap <= 5)) return 0;
    let best = 0, rank = 0;
    choices.forEach((item, index) => {
      const error = runtimeError(item);
      if (!index || !item.name || (error !== null && error > 5)) return;
      // Two nearby episodes can have identical runtimes. Never trade a full
      // track for a signs-only file or a conflicting episode, edition or year.
      const ep = releaseEpisode(item.name);
      if ((episode && ((ep && episode !== ep) || (item.episode && item.episode !== episode))) ||
          (expectedTitle && title(item.name) && expectedTitle !== title(item.name)) ||
          endEpisode(item.name) !== expectedEnd || disc(item.name) !== expectedDisc ||
          (expectedYear && year(item.name) && expectedYear !== year(item.name)) ||
          (expectedEdition && edition(item.name) && expectedEdition !== edition(item.name)) ||
          (item.lang && current.lang && item.lang !== current.lang) || !!partial(item) !== !!partial(current)) return;
      const exact = video && video === stem(item.name);
      if (gap !== null && gap <= 3 && item.score < current.score && (error === null || error > gap)) return;
      const time = gap !== null && gap > 10 && error !== null && error <= 3 && item.score >= current.score;
      const format = cut && cut === source(item.name) && source(current.name) && cut !== source(current.name);
      if (!exact && !time && !(format && item.score >= current.score && (gap === null || gap > 5))) return;
      const score = (exact ? 1000 : 0) + (time ? 300 : 0) + (format ? 150 : 0) + item.score;
      if (score > rank) { rank = score; best = index; }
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
      matchingRelease,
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
  const vidFast = host === 'player.vidfast.vc' && window !== window.top;
  if (vidFast) {
    // Avoid a second Play screen during autoplay. Keep the loader and
    // errors visible, and return manual controls if autoplay doesn't start.
    hideCss.textContent += 'html:not(.im-started):not(.im-vf-manual) [data-vf-player] ' +
      ':is(.vf-controls,.vf-center-play){display:none!important}';
    const manual = () => document.documentElement?.classList.add('im-vf-manual');
    window.addEventListener('pointerdown', manual, {capture:true,once:true});
    setTimeout(manual, 2000);
  }
  if (host === 'web.nxsha.app') {
    hideCss.textContent += '.im-restore-cc aside[aria-label="Subtitles"],.im-restore-cc aside[aria-label="Subtitle Appearance"]' +
      '{opacity:0!important;pointer-events:none!important}';
  }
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
      'html.im-fs.im-osd-open{--im-cc-edge:25vh}' +
      '#player.jw.im-cc-background .jw-subs span{background-color:var(--im-cc-background)}' +
      '#player.jw.im-cc-shadow .jw-subs{text-shadow:var(--im-cc-shadow)}' +
      'html.im-fs #player.jw .jw-subs{bottom:max(var(--im-cc-edge),var(--im-cc-lift,0px))!important;top:auto!important;' +
      'margin-bottom:0!important;transform:none!important;left:0!important;right:0!important;text-align:center!important}';
    if (!TV) hideCss.textContent +=
      'html.im-fs:not(.im-cine-style){--subtitle-lift:0px!important}' +
      'html.im-fs [style*="--subtitle-overlay-bottom"]>div,html.im-fs .plyr__captions,' +
      'html.im-fs .jw-captions,html.im-fs .shaka-text-container,html.im-fs [data-media-captions]{' +
      'bottom:var(--im-cc-edge)!important;margin-bottom:0!important;padding-bottom:0!important;text-align:center!important}' +
      'html.im-fs [style*="--subtitle-overlay-bottom"]>div{transform:none!important;top:auto!important}' +
      'html.im-fs .video-js .vjs-text-track-display{inset:0 0 var(--im-cc-edge)!important;' +
      (host === 'web.nxsha.app' ? '' : 'transform:none!important') + '}' +
      'html.im-fs .vjs-text-track-display>div{margin-bottom:0!important}' +
      (host === 'web.nxsha.app' ? '' : 'html.im-fs video::-webkit-media-text-track-container{transform:none!important}');
  }
  // Cinesrc subtitle fixes + pin TV subtitles to very bottom-center across players.
  if (cineSrc) {
    hideCss.textContent += '.im-restore-cc .notflix-settings-menu{opacity:0!important;pointer-events:none!important}';
    hideCss.textContent += 'video::-webkit-media-text-track-container{transform:none!important}';
    let hasCustomized = false, savedPosition = false;
    try {
      const raw = localStorage.getItem('cinesrc-subtitle-display');
      if (raw) {
        const settings = JSON.parse(raw);
        hasCustomized = settings.hasCustomizedSubtitles === true;
        // CineSrc saves a default lift even if only the color was changed.
        const lift = settings.textLift;
        savedPosition = TV && hasCustomized && Number.isFinite(lift) &&
          ((lift !== 100 && lift !== -25) || localStorage.getItem('im-cine-position') === String(lift));
      }
    } catch (e) {}
    // Keep the default TV sizing until the viewer makes a style choice.
    // CineSrc writes the live values to CSS variables on the document root.
    const customStyle = () => {
      document.documentElement?.classList.add('im-cine-style');
      if (savedPosition) document.documentElement?.classList.add('im-cine-position');
    };
    if (hasCustomized) {
      if (document.documentElement) customStyle();
      else document.addEventListener('DOMContentLoaded', customStyle);
    }
    hideCss.textContent +=
      'html.im-fs.' + (TV ? 'im-cine-position' : 'im-cine-style') + ' [style*="--subtitle-overlay-bottom"]>div{' +
      'bottom:max(var(--im-cc-edge),var(--subtitle-lift,0px))!important}';
    if (TV) {
      hideCss.textContent +=
        '.im-cine-cc .notflix-settings-menu{opacity:0!important;pointer-events:none!important}' +
        ':root:not(.im-cine-position){--subtitle-lift:0px!important}' +
        '[style*="--subtitle-overlay-bottom"]>div{bottom:2.5vh!important;top:auto!important;margin-bottom:0!important;transform:none!important}' +
        ':root.im-osd-open [style*="--subtitle-overlay-bottom"]>div{bottom:25vh!important}';
      if (!hasCustomized) {
        hideCss.textContent +=
          ':root:not(.im-cine-style){--subtitle-glass-font-size:clamp(1.4rem,4.5vh,3.2rem)!important;' +
          '--subtitle-font-size-preferred:2.5vw!important;--subtitle-font-size-max:3.2rem!important}';
      }
    } else if (!hasCustomized) {
      hideCss.textContent +=
        ':root.im-cinesrc-lift:not(.im-fs):not(.im-cine-style){--subtitle-lift:20px!important}' +
        '@media (max-width:500px){:root:not(.im-cine-style){--subtitle-glass-font-size:clamp(0.95rem,3.8vw,1.25rem)!important}}';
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
    if (!TV) document.addEventListener('input', e => {
      if (e.target.closest?.('.notflix-settings-body [data-slot="slider"]')) customStyle();
    }, true);
  }
  // In TV fullscreen, replace built-in mouse/touch bars with our Netflix OSD, pin Video.js/native
  // subtitles to the very bottom-center, and highlight Skip Intro so OK clicks it directly.
  if (TV && host !== 'intomovies.vercel.app') {
    // The outer VidSrc server strip and the inner transport bar otherwise
    // wake independently of the TV remote overlay.
    if (/^(?:[\w-]+\.)*vidsrc\.(to|sh)$/.test(host)) {
      hideCss.textContent += 'html.im-fs #vs-bar{display:none!important}';
    }
    hideCss.textContent +=
      'html.im-fs #player.jw:not(.landing) :is(.jw-controls,.jw-center,.jw-gradient,.jw-menu),' +
      'html.im-fs [data-media-player] [data-media-controls]{display:none!important}' +
      'html.im-fs .cinematic-player .controls-bg-target,' +
      '.im-cine-cc aside[aria-label="Subtitles"],.im-cine-cc aside[aria-label="Subtitle Appearance"]' +
      '{opacity:0!important;pointer-events:none!important}' +
      'html.im-fs .notflix-controlbar,html.im-fs media-control-bar,html.im-fs .vjs-control-bar,' +
      'html.im-fs .notflix-center-btn,html.im-fs .art-video-player .art-bottom,' +
      'html.im-fs .plyr .plyr__controls,' +
      'html.im-fs.im-started [data-vf-player] :is(.vf-controls,.vf-center-play),' +
      'html.im-fs.im-started .art-video-player .art-state,' +
      'html.im-fs.im-started .plyr .plyr__control--overlaid{display:none!important}' +
      'html.im-fs [data-vf-player] .vf-controls:not(:has(.vf-center-play)){display:none!important}' +
      (host === 'web.nxsha.app' ? '' : 'video::-webkit-media-text-track-container{transform:none!important}') +
      ':root.im-osd-open video::-webkit-media-text-track-container{transform:translateY(-25vh)!important}' +
      ':root.im-osd-open .jw-captions,:root.im-osd-open [data-media-captions]{bottom:25vh!important}' +
      '.video-js .vjs-text-track-display{inset:0 0 2.5vh!important;bottom:2.5vh!important}' +
      ':root.im-osd-open .video-js .vjs-text-track-display{inset:0 0 25vh!important;bottom:25vh!important}' +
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
        ':host-context(:root.im-osd-open) video::-webkit-media-text-track-container{transform:translateY(-25vh)!important}' +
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
    if (host !== 'intomovies.vercel.app') {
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
    if (captionSessions.get(menu.closest?.('media-controller')?.querySelector('video'))?.applying) return;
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
      if (host === 'web.nxsha.app') {
        const wave = button.closest('aside[aria-label="Subtitles"]');
        if (wave && button.parentElement?.classList.contains('custom-scrollbar') &&
            (button.textContent.trim() === 'Off' || button.querySelector('span.truncate'))) {
          const close = wave.querySelector('button[aria-label="Close menu"]');
          if (badge?.textContent?.startsWith('Loading ')) hide();
          if (close && button.querySelector('.lucide-check')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            close.click();
          } else if (button.textContent.trim() !== 'Off') {
            show('Loading ' + button.textContent.trim() + '…');
          }
          return;
        }
      }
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
  let osdCcHeading, osdCcHint;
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
    if (TV && vidFast && v.readyState < 2 && !startedStreams.has(v) && pressLandingPlay()) return;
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
  // empty. A language search populates a separate list of timed releases.
  const vidSrcOptions = new WeakMap();
  const vidSearches = new WeakMap();
  const lastVidFile = new WeakMap();
  function vidResultLanguage(jw, row) {
    return jw?.SUB?.results?.[row.dataset?.idx]?.SubLanguageID;
  }
  function sameLanguage(a, b) {
    return !a || !b || a === b || (languageCode(a) && languageCode(a) === languageCode(b));
  }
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
    tracks.panel = panel;
    tracks.cc = cc;
    tracks.select = (index, refresh = false) => {
      if (!index) return off.click();
      const option = tracks[index - 1].option;
      if (!refresh && option.selected && cc.classList.contains('active')) return;
      // The remote, the original-language preference and a server switch
      // all use this same search. A check mark can precede the actual cues.
      const files = panel.querySelectorAll?.('.jw-results .jw-result') || [];
      vidSearches.set(v, {src:v.currentSrc, language:option.value,
        old:new Map(Array.from(files, node => [node,node.textContent])),
        previousCue:window.__JW?.state?.currentCues?.[0], deadline:performance.now() + 6000});
      lastVidFile.delete(v);
      select.value = option.value;
      select.dispatchEvent(new Event('change', {bubbles:true}));
    };
    return tracks;
  }

  // File names often repeat the show and episode. Keep the release notes
  // (cut, source, group) and a stable number even for identical names.
  function releaseName(row, index) {
    const name = row.querySelector('.jw-r-name');
    const file = (name || row).textContent.trim().replace(/\.(srt|ass|vtt|ssa|sub)$/i, '');
    const detail = file.replace(/^.*?\b(s\d+e\d+|\d+x\d+)\b[\s._-]*/i, '$1 ')
      .replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
    const score = row.querySelector('.jw-r-score')?.textContent.trim();
    return (index + 1) + '  ·  ' + (detail || file || 'Subtitles') +
      (score && /^\d+%$/.test(score) ? '  ·  ' + score + ' match' : '');
  }

  // A loaded VidSrc default has both a selected row and parsed cues. Its
  // check mark alone also appears during a download, before it can fail.
  const vidStarts = new WeakMap();
  // A viewer can pick the first file on the landing screen before the
  // first playing event. Its check mark looks identical to an auto default.
  function noteEarlyVidChoice(event) {
    const control = event.target?.closest?.('.jw-result, .jw-sync, .jw-select, .jw-row[data-key="off"], .jw-style-reset, .jw-style');
    const root = (control || event.target?.closest?.('.jw-menu'))?.closest?.('#player.jw');
    const v = root?.querySelector?.('video');
    if (!v || languageDefaults.get(v)?.selecting || captionSessions.get(v)?.applying) return;
    const session = captionSession(v);
    // VidSrc's appearance panel changes CSS properties after the event.
    // Ignore automatic style writes and opening the language dropdown.
    if (!control || control.matches?.('.jw-style, .jw-style-reset')) {
      session.styleInput = performance.now();
      watchVidAppearance(v,root,session);
    }
    if (!control || (control.matches?.('.jw-select') && event.type !== 'change')) return;
    session.edited = true;
    session.editDuringLoad = session.watching && !session.applied;
    if (control.matches?.('.jw-result, .jw-select, .jw-row[data-key="off"]')) {
      session.languageEdited = true;
      session.vidLanguage = control.matches('.jw-row[data-key="off"]') ? 'off' :
        control.matches('.jw-select') ? control.value : vidSrcTracks(v)?.find(t=>t.option.selected)?.language;
    }
    const timing = control.matches?.('.jw-sync') ||
      (control.matches?.('.jw-style-reset') && control.textContent.trim() === 'Reset timing');
    if (timing) session.timingEdited = true;
    queueCaptionUpdate(v,{language:control.matches?.('.jw-result, .jw-select, .jw-row[data-key="off"]'),timing});
    if (vidStarts.has(v)) return;
    vidStarts.set(v, {src:v.currentSrc, cancelled:true});
  }
  window.addEventListener('click', noteEarlyVidChoice, true);
  window.addEventListener('change', noteEarlyVidChoice, true);
  window.addEventListener('input', noteEarlyVidChoice, true);
  function matchVidSrc(v) {
    const root = v.closest('#player.jw');
    const prior = vidStarts.get(v);
    if (!root || (prior && (!prior.src || prior.src === v.currentSrc))) return;
    const start = {src:v.currentSrc, deadline:performance.now() + 12000};
    vidStarts.set(v, start);
    // The subtitle panel may mount after the video starts. Observe the
    // player's pointer and keyboard selections throughout this short wait.
    const onChoice = event => {
      if (!languageDefaults.get(v)?.selecting && !captionSessions.get(v)?.applying &&
          event.target.closest?.('#ccBtn, .jw-menu')) start.cancelled = true;
    };
    const watch = () => {
      root.addEventListener('click', onChoice, true);
      root.addEventListener('change', onChoice, true);
    };
    const stop = () => {
      root.removeEventListener('click', onChoice, true);
      root.removeEventListener('change', onChoice, true);
    };
    const cancelled = () => start.cancelled || document.hidden || v.ended || v.currentSrc !== start.src ||
      vidStarts.get(v) !== start || chosenCaptions.has(v) || osdState.ccOpen;
    const retry = () => setTimeout(inspect, 350);
    function inspect() {
      if (cancelled() || performance.now() > start.deadline) return stop();
      const jw = window.__JW, sub = jw?.SUB, state = jw?.state;
      if (state?.subOffset || (jw?.video && jw.video !== v)) return stop();
      if (!sub || jw.video !== v || !Array.isArray(sub.results) || !state?.currentCues?.length) return retry();
      const current = root.querySelector('.jw-results .jw-result.active');
      if (!current || !root.querySelector('#ccBtn')?.classList.contains('active')) return retry();
      const rows = Array.from(root.querySelectorAll('.jw-results .jw-result'));
      // A saved non-default release and any manual adjustments take priority.
      if (current !== rows[0] || playbackTarget() !== v) return stop();
      if (rows.length < 2 || rows.some(row => !sub.results[row.dataset.idx])) return retry();
      // The automatic language change can leave the old list and cues in
      // place until the new default finishes loading.
      const search = vidSearches.get(v);
      if (search && search.src === v.currentSrc && (search.previousCue === state.currentCues[0] ||
          !sameLanguage(vidResultLanguage(jw,current), search.language))) return retry();
      stop();
      const choices = rows.map(row => {
        const item = sub.results[row.dataset.idx];
        return {name:item?.SubFileName || item?.MovieReleaseName, ms:Number(item?.MovieTimeMS),
          episode:Number(item?.SeriesEpisode) > 0 && Number(item.SeriesSeason) >= 0 ?
            Number(item.SeriesSeason) + '/' + Number(item.SeriesEpisode) : '',
          lang:item?.SubLanguageID, forced:String(item?.SubForeignPartsOnly) === '1',
          score:parseInt(row.querySelector('.jw-r-score')?.textContent,10) || 0};
      });
      const index = matchingRelease(sub.fileName, v.duration, choices);
      if (!index || !rows[index].isConnected) return;
      const previous = sub.results[current.dataset.idx];
      const previousCue = state.currentCues[0];
      const clickRelease = row => {
        const session = captionSession(v);
        session.applying = true;
        try { row.click(); } finally { session.applying = false; }
      };
      clickRelease(rows[index]);
      // A failed download can leave CC entirely off. Restore the previously
      // working file once, only if the viewer and the result list stayed put.
      watch();
      const deadline = performance.now() + 10000;
      setTimeout(function checkDownload() {
        const cue = jw.state?.currentCues?.[0];
        if (cancelled() || jw !== window.__JW || jw.video !== v || jw.state?.subOffset ||
            (cue && cue !== previousCue) || playbackTarget() !== v || !current.isConnected ||
            jw.SUB?.results?.[current.dataset.idx] !== previous ||
            root.querySelectorAll('.jw-results .jw-result')[0] !== current) return stop();
        const active = root.querySelector('.jw-results .jw-result.active');
        const cc = root.querySelector('#ccBtn');
        if (active === rows[index] && performance.now() < deadline) return setTimeout(checkDownload, 500);
        stop();
        if (!cue && !active && cc && !cc.classList.contains('active')) clickRelease(current);
      }, 1000);
    }
    watch();
    setTimeout(inspect, 600);
  }

  function vidTiming(tracks) {
    const group = tracks.panel.closest?.('.jw-menu')?.querySelector('.jw-sync');
    const value = group?.querySelector('.jw-sync-val');
    const buttons = group?.querySelectorAll('.jw-sync-btn');
    if (!value || buttons.length !== 2) return null;
    const reset = group.closest('.jw-results')?.querySelector('.jw-style-reset');
    const rows = [{label:'Timing   ‹  ' + value.textContent.trim() + '  ›',
      adjust:delta => buttons[delta < 0 ? 0 : 1].click()}];
    if (reset?.textContent.trim() === 'Reset timing') rows.push({label:'Reset timing', reset:() => reset.click()});
    return rows;
  }

  let vidPicker = null;
  function refreshVidPicker(tracks) {
    const picker = vidPicker;
    if (!picker || !tracks.panel) return;
    picker.tracks = tracks;
    const timing = vidTiming(tracks);
    if (picker.tuning && timing) {
      picker.rows = timing;
      picker.active = -1;
      osdState.ccIndex = Math.min(osdState.ccIndex, timing.length - 1);
      return;
    }
    picker.tuning = false;
    const language = tracks.find(t => t.option.selected);
    const selected = tracks.cc.classList.contains('active');
    const jw = window.__JW?.video === picker.v ? window.__JW : null;
    const files = Array.from(tracks.panel.querySelectorAll('.jw-results .jw-result'))
      .filter(row => sameLanguage(vidResultLanguage(jw,row), language?.language));
    const old = picker.rows[osdState.ccIndex];
    // Never offer the previous search's files under a newly chosen language.
    const search = vidSearches.get(picker.v);
    let loading = false;
    if (search && search.src === picker.v.currentSrc && search.language === language?.language) {
      picker.deadline = search.deadline;
      const cues = jw?.state?.currentCues;
      const pending = Array.isArray(cues) && (!cues.length || cues[0] === search.previousCue);
      loading = files.some(node => search.old.has(node) && search.old.get(node) === node.textContent &&
        !vidResultLanguage(jw,node)) || (performance.now() < search.deadline &&
        (pending || !files.some(node => node.classList.contains('active'))));
    }
    if (search && !loading) vidSearches.delete(picker.v);
    // On a language change VidSrc lists results before applying its default.
    // That late completion can override a quick second choice. Keep the
    // loading state until it settles, with a deadline if the file fails.
    const versions = loading ? [] : files;
    const rows = [{label:'Off', button:null, selected:!selected}];
    if (picker.languages) {
      tracks.forEach(t => rows.push({label:t.label, button:t.option, selected:t.mode === 'showing'}));
      picker.heading = 'Subtitle language';
    } else {
      versions.forEach((button, i) => rows.push({button, label:releaseName(button,i),
        selected:selected && button.classList.contains('active')}));
      const label = language ? language.label.split(' — ')[0] : 'Subtitles';
      picker.heading = label + (versions.length ? '  ·  ' + versions.length +
        (versions.length === 1 ? ' version' : ' versions') :
        performance.now() < picker.deadline ? '  ·  Loading…' : '  ·  No versions found');
      rows.push({label:'Change language  →', languages:true});
      if (timing) rows.push({label:'←  Subtitle timing', timing:true});
    }
    const active = rows.findIndex(row => row.selected);
    // VidSrc can redraw the list without its active marker. Restore the
    // viewer's place, but reserve the check mark for a confirmed selection.
    let previous = -1;
    if (!picker.languages && active < 0 && language) {
      const last = lastVidFile.get(picker.v);
      if (last && last.src === picker.v.currentSrc && last.language === language.language) {
        previous = rows.findIndex(row => row.button && row.label === last.label);
        if (previous > 0) rows[previous].label += ' · Last choice';
      }
    }
    const kept = old ? rows.findIndex(row => row.button === old.button && row.label === old.label) : -1;
    picker.rows = rows;
    picker.active = active;
    osdState.ccIndex = kept >= 0 && !(picker.waiting && versions.length) ? kept :
      active >= 0 ? active : previous > 0 ? previous : 1;
    picker.waiting = !picker.languages && !versions.length && (selected || loading);
  }

  function vidPickerKey(key, tracks) {
    const picker = vidPicker;
    const old = picker.rows[osdState.ccIndex];
    refreshVidPicker(tracks);
    const row = picker.rows[osdState.ccIndex];
    if (picker.tuning) {
      tuningKey(key, picker);
      return;
    }
    if (!picker.languages && ((key === 'left' && picker.rows.some(r => r.timing)) ||
        (key === 'ok' && old?.timing && row.timing))) {
      picker.tuning = true;
      osdState.ccIndex = 0;
      refreshVidPicker(tracks);
      return;
    }
    const switchPage = languages => {
      picker.languages = languages;
      picker.rows = [];
      refreshVidPicker(tracks);
    };
    if (key === 'up' || key === 'down') {
      picker.waiting = false;
      osdState.ccIndex = Math.max(0, Math.min(picker.rows.length - 1, osdState.ccIndex + (key === 'up' ? -1 : 1)));
    } else if (key === 'right' && !picker.languages) switchPage(true);
    else if ((key === 'back' || key === 'left') && picker.languages) switchPage(false);
    else if (key === 'left' || key === 'back') osdState.ccOpen = false;
    else if (key === 'ok' && old && old.button === row.button && old.label === row.label) {
      if (row.languages) return switchPage(true);
      if (row.timing) return;
      if (picker.languages && row.button) {
        if (!row.button.selected || !tracks.cc.classList.contains('active')) {
          tracks.select(osdState.ccIndex);
        }
        // The provider loads its default file even if the viewer backs out
        // without choosing a particular release. Carry that language too.
        rememberCaptions(picker.v, tracks[osdState.ccIndex - 1]);
        return switchPage(false);
      }
      const language = row.button && tracks.find(t => t.option.selected);
      if (row.button) {
        if (language) lastVidFile.set(picker.v, {src:picker.v.currentSrc, language:language.language,
          label:releaseName(row.button,osdState.ccIndex - 1)});
        if (!row.selected) row.button.click();
      } else {
        lastVidFile.delete(picker.v);
        tracks.select(0);
      }
      rememberCaptions(picker.v, language);
      osdState.visible = osdState.ccOpen = false;
    }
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
      if (!checkCc || cc.current < 0 || osdState.ccOpen || chosenCaptions.has(v) ||
          captionSessions.get(v)?.saved?.language || vidStarts.get(v)?.cancelled) return;
      const captions = captionOptions(v);
      if (captions.current !== cc.current || captions.tracks.length !== cc.tracks.length) return;
      const index = originalTrack(captions.tracks, code, captions.current);
      if (index < 0 || index === captions.current) return;
      state.selecting = true;
      try { captions.select(index); } finally { state.selecting = false; }
    };
    window.parent.postMessage({imLanguage:true}, '*', [channel.port2]);
  }

  function onMetadata(e) {
    if (e.target.tagName === 'VIDEO' && playbackTarget() === e.target) preferOriginal(e.target);
  }

  // Wave and CineSrc mount at most the selected subtitle on the video.
  // Use their actual menu buttons so they load and remember each choice.
  const waveCaptions = new WeakMap();
  if (cineSrc) {
    // Wave movies have a separate language list, release list and Customize
    // panel. The player commits color, scale and sync after the input event.
    function movieChoice(event) {
      const target = event.target?.closest?.('button,input');
      const menu = target?.closest?.('.notflix-settings-menu');
      if (!menu) return;
      const repeat = /^(Earlier|Later)/.test(target.title);
      if (event.type.startsWith('pointer') && !repeat) return;
      const v = menu.closest('media-controller')?.querySelector('video') || playbackTarget();
      if (v?.tagName !== 'VIDEO' || captionSessions.get(v)?.applying) return;
      const session = captionSession(v);
      const list = target.closest('[data-lenis-prevent]');
      const edit = {};
      if (list && event.type === 'click' && (target.parentElement === list ||
          (target.parentElement.parentElement === list && target.querySelector('span[title]')))) {
        if (target.parentElement === list && list.parentElement.querySelector('input[type="file"]')) {
          const row = movieRow(target,true);
          session.group = row.label;
          if (row.multiple) return;
        } else if (!target.matches('button[aria-pressed]:not([aria-label])') || !session.group) return;
        session.waveLanguage = session.group;
        edit.language = true;
      } else if (repeat || /^(Click to reset|Reset sync)/.test(target.title) ||
                 target.textContent.trim().startsWith('Apply suggested sync')) {
        edit.timing = session.timingEdited = true;
      } else if (event.type === 'input' || target.textContent.trim() === 'Reset All Settings' ||
                 target.style.backgroundColor || target.hasAttribute('aria-pressed') ||
                 list?.querySelector('[aria-label="Live subtitle appearance preview"]')) {
        edit.appearance = session.movieStyleEdited = true;
        const reset = target.textContent.trim() === 'Reset All Settings';
        if (reset) edit.timing = session.timingEdited = true;
        if (reset || target.title === 'Reset position') {
          document.documentElement.classList.remove('im-cine-position');
          try { localStorage.removeItem('im-cine-position'); } catch (e) {}
        } else if (target.type === 'range' && Number(target.max) === 200) {
          try { localStorage.setItem('im-cine-position',target.value); } catch (e) {}
        }
      } else return;
      session.edited = true;
      queueCaptionUpdate(v,edit);
      clearTimeout(session.commit);
      session.commit = setTimeout(() => queueCaptionUpdate(v,edit),150);
    }
    for (const event of ['click','input','pointerdown','pointerup']) window.addEventListener(event,movieChoice,true);
  }
  if (host === 'web.nxsha.app') {
    // Capture before the provider closes its menu. TV and phone operate the
    // same buttons, and the checked class changes after the click handler.
    function waveChoice(event) {
      const target = event.target?.closest?.('button,input');
      const root = target?.closest?.('.cinematic-player');
      const v = root?.querySelector?.('video');
      if (!v || captionSessions.get(v)?.applying) return;
      if (target.getAttribute('aria-label') === 'Open subtitles menu') {
        const session = captionSessions.get(v);
        if (session?.menu) {
          // Give a viewer opening CC the provider menu immediately.
          session.edited = true;
          const shown = cineMenu(session.menu);
          session.menu = null;
          root.classList.remove('im-restore-cc');
          if (shown) {
            event.preventDefault();
            event.stopImmediatePropagation();
          }
        }
        return;
      }
      const menu = target.closest('aside[role="dialog"]');
      if (!menu) return;
      const session = captionSession(v);
      const edit = {};
      if (menu.getAttribute('aria-label') === 'Subtitles') {
        if (target.textContent.trim() !== 'Off' && !target.querySelector('span.truncate')) {
          const checked = menu.querySelector('.custom-scrollbar .lucide-check')?.closest('button');
          if (checked) waveCaptions.set(v,checked.textContent.trim());
          return;
        }
        session.waveLanguage = target.querySelector('span.truncate')?.textContent.trim() || 'off';
        edit.language = true;
      } else if (menu.getAttribute('aria-label') === 'Subtitle Appearance') {
        const rows = readCaptionSettings({wave:true},menu);
        if (!rows?.length) return;
        const wave = session.wave || (session.wave = {});
        for (const row of rows) {
          if (!row.field) continue;
          const clicked = row.buttons?.indexOf(target);
          const value = clicked >= 0 ? clicked : row.value;
          if (clicked >= 0 || (event.type === 'input' && row.input === target)) {
            if (row.field === 'Timing') edit.timing = true;
            else edit.appearance = true;
          }
          if (row.field === 'Timing') {
            if (target.tagName === 'INPUT' && row.input === target || !session.saved) session.timing = value;
          }
          else if (value >= 0) wave[row.field] = value;
          if (row.field === 'Edge') wave.edgeStyle = row.buttons[value]?.textContent.trim();
          if (clicked >= 0 || !session.saved?.vid) {
            if (row.field === 'Size') session.scale = waveScale(row.buttons[value],value);
            if (row.field === 'Color') session.color = waveColor(row.buttons[value],value);
          }
        }
      } else return;
      if (!edit.language && !edit.appearance && !edit.timing) return;
      session.edited = true;
      queueCaptionUpdate(v,edit);
    }
    window.addEventListener('click', waveChoice, true);
    window.addEventListener('input', waveChoice, true);
  }
  const captionMenuWait = 2500;
  let cinePicker = null;
  let cineRequest = 0;
  function cineTrigger(v) {
    if (host === 'web.nxsha.app') {
      const wave = v.closest('.cinematic-player');
      return wave && wave.querySelector('button[aria-label="Open subtitles menu"]');
    }
    const controller = cineSrc && v.closest('media-controller');
    return controller && controller.querySelector('button[aria-label="Subtitle settings"]');
  }

  function cineMenu(picker) {
    if (picker.wave) return picker.root.querySelector('aside[role="dialog"][aria-label="Subtitles"]') ||
      picker.root.querySelector('aside[role="dialog"][aria-label="Subtitle Appearance"]');
    return picker.root.querySelector('.notflix-settings-menu:not([data-closed])');
  }

  function dismissCaptionMenu(picker, menu) {
    if (!picker.wave) dismissSettings(menu);
    else menu.querySelector('button[aria-label="Close menu"]')?.click();
  }

  function closeCinePicker() {
    const picker = cinePicker;
    if (!picker) return;
    cinePicker = null;
    const menu = cineMenu(picker);
    if (menu) {
      picker.dismissed = true;
      dismissCaptionMenu(picker, menu);
    }
    picker.root.classList.remove('im-cine-cc');
    osdState.ccOpen = false;
  }

  function openCinePicker(v, trigger) {
    closeWaveRestore(captionSessions.get(v));
    const request = ++cineRequest;
    // The video can be fullscreen by itself while its menu remains in the controller.
    const wave = host === 'web.nxsha.app';
    const controller = v.closest(wave ? '.cinematic-player' : 'media-controller'), fs = fullscreenTarget();
    const root = fs && containsDeep(fs, controller) ? fs : controller;
    const picker = cinePicker = { v, root, wave, trigger, rows: [], moves: [], busy: true };
    root.classList.add('im-cine-cc');
    osdState.ccOpen = true;
    osdState.ccIndex = 0;
    if (!wave || trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
    // React commits the panel after the click. Keep the normal TextTrack
    // picker as a fallback if this version of the provider has different UI.
    const deadline = performance.now() + captionMenuWait;
    setTimeout(function opened() {
      if (picker !== cinePicker) {
        // Back or fullscreen exit can precede the provider's first render.
        // Don't leave its dropdown behind or close a newly opened picker.
        if (request !== cineRequest || picker.dismissed) return;
        const lateMenu = cineMenu(picker);
        if (lateMenu) dismissCaptionMenu(picker, lateMenu);
        else if (performance.now() < deadline + 1000) setTimeout(opened, 80);
        return;
      }
      if (!refreshCineRows(picker)) {
        if (performance.now() < deadline) { setTimeout(opened, 40); return; }
        closeCinePicker();
        if (!picker.dismissed) setTimeout(opened, 80);
        const tracks = getTracks(v);
        osdState.ccOpen = tracks.length > 0;
        osdState.ccIndex = activeTrackIndex(tracks, usesCustomCaptions(v, tracks));
        focusedCcTrack = trackFocus(tracks[osdState.ccIndex - 1]);
      }
      resumeCinePicker(picker);
      renderOsd(v);
    }, 0);
  }

  function refreshCineRows(picker) {
    const menu = cineMenu(picker);
    if (!menu) return false;
    if (picker.tuning) return captionSettings(picker, menu);
    if (picker.wave) {
      const list = menu.querySelector('.custom-scrollbar');
      if (!list) return false;
      const buttons = Array.from(list.querySelectorAll(':scope > button'));
      const rows = buttons
        .filter(b => b.textContent.trim() === 'Off' || b.querySelector('span.truncate'))
        .map(button => ({button, label:button.textContent.trim(), selected:!!button.querySelector('.lucide-check')}));
      if (!rows.length || rows[0].label !== 'Off') return false;
      const checked = rows.find(row => row.selected);
      if (checked) waveCaptions.set(picker.v, checked.label);
      picker.appearance = buttons.find(b => b.textContent.trim() === 'Subtitle appearance');
      if (picker.appearance) rows.push({button:picker.appearance, label:'Timing & appearance  →'});
      return setProviderRows(picker, rows, true);
    }
    const lists = menu.querySelectorAll('.notflix-settings-body [data-lenis-prevent]');
    const list = Array.from(lists).find(el => !el.closest('[inert], [aria-hidden="true"]'));
    if (!list) return false;
    const languages = !!list.parentElement.querySelector('input[type="file"]');
    const buttons = list.querySelectorAll(languages ? ':scope > button' :
      ':scope > div > button[aria-pressed]:not([aria-label])');
    const rows = Array.from(buttons, button => movieRow(button,languages));
    if (!rows.length || (languages && rows[0].label !== 'Off')) return false;
    picker.appearance = Array.from(menu.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Customize');
    if (picker.appearance) rows.push({button:picker.appearance, label:'Timing & appearance  →'});
    return setProviderRows(picker, rows, languages);
  }

  function movieRow(button, languages) {
    const spans = Array.from(button.querySelectorAll('span'), s => s.textContent.trim()).filter(Boolean);
    const count = languages && spans.length > 1 && /^\d+$/.test(spans[spans.length - 1]) ? Number(spans.pop()) : 0;
    const label = languages ? spans[spans.length - 1] : spans.join(' · ');
    const selected = languages ? !!button.querySelector('.lucide-check') :
      button.getAttribute('aria-pressed') === 'true';
    return {button, label:label || button.textContent.trim(), selected, multiple:count > 1};
  }

  function setProviderRows(picker, rows, languages) {
    if (picker.restoring) {
      picker.rows = rows;
      picker.languages = languages;
      return true;
    }
    const old = picker.rows[osdState.ccIndex];
    // Some menus mount Off and the settings shortcut before supplying any
    // tracks. Keep the first Down at row 1 as languages fill in above it.
    const firstLanguage = languages && picker.rows.length === 2 && rows.length > 2 &&
      osdState.ccIndex === 1 && rows[rows.length-1].button === picker.appearance;
    const kept = firstLanguage ? 1 : old ? rows.findIndex(r => r.button === old.button && r.label === old.label) : -1;
    picker.rows = rows;
    picker.languages = languages;
    picker.active = rows.findIndex(r => r.selected);
    osdState.ccIndex = kept >= 0 ? kept : Math.max(0, picker.active);
    return true;
  }

  // Wave uses different players for movies and series. Adjust the actual
  // controls so each player can redraw the captions and save the settings.
  function captionSettings(picker, menu) {
    const rows = readCaptionSettings(picker, menu);
    if (!rows?.length) return false;
    picker.active = -1;
    picker.rows = rows;
    osdState.ccIndex = Math.min(osdState.ccIndex, rows.length - 1);
    return true;
  }

  function readCaptionSettings(picker, menu) {
    const rows = [];
    const panel = picker.wave ? menu : menu.querySelector('.notflix-settings-body section[aria-hidden="false"]');
    if (!panel) return false;
    const labels = Array.from(panel.querySelectorAll(picker.wave ? 'label' : 'span'));
    const group = name => {
      const label = labels.find(el => picker.wave ? el.textContent.trim().startsWith(name) : el.textContent.trim() === name);
      return picker.wave ? label?.parentElement : label?.parentElement?.parentElement;
    };
    function slider(name, title, suffix, scale = 1) {
      const input = group(name)?.querySelector('input[type="range"]');
      if (!input) return;
      const position = !picker.wave && name === 'Position';
      const step = Number(input.step) || 1;
      const value = position && TV && !picker.restoring && !document.documentElement.classList.contains('im-cine-position')
        ? Math.round(window.innerHeight * 0.025) : Number(input.value);
      const set = n => {
        if (!picker.wave) document.documentElement.classList.add('im-cine-style');
        // React observes changes to the native input value on the input event.
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        const min = position && TV && !picker.restoring ? step : Number(input.min);
        setter.call(input, String(Math.max(min, Math.min(Number(input.max), n))));
        if (position) {
          document.documentElement.classList.add('im-cine-position');
          try { localStorage.setItem('im-cine-position', input.value); } catch (e) {}
        }
        input.dispatchEvent(new Event('input', {bubbles:true}));
      };
      const display = scale === 1 ? value : Math.round(value * scale);
      rows.push({field:title, value, set, input,
        label:title + '   ‹  ' + (value > 0 && suffix === 's' ? '+' : '') + display + suffix + '  ›',
        adjust:delta => set(value + delta * step)});
      if (suffix === 's') rows.push({label:'Reset timing', reset:() => set(0)});
    }
    function options(name, title, names) {
      const section = group(name);
      if (!section) return;
      const buttons = Array.from(section.querySelectorAll('button:not([aria-label^="Reset "])'));
      const index = buttons.findIndex(b => b.classList.contains('border-yellow-500') ||
        b.classList.contains('ring-yellow-500') || b.classList.contains('ring-2') ||
        b.getAttribute('aria-pressed') === 'true' || !!b.querySelector('.lucide-check'));
      if (!buttons.length) return;
      const choice = buttons[index]?.textContent.trim() || buttons[index]?.title || names?.[index] || 'Default';
      rows.push({field:title, value:index, buttons, set:n => buttons[n]?.click(),
        label:title + '   ‹  ' + choice + '  ›',
        adjust:delta => {
          if (!picker.wave) document.documentElement.classList.add('im-cine-style');
          buttons[(Math.max(0,index) + delta + buttons.length) % buttons.length].click();
        }});
    }
    if (picker.wave) {
      slider('Subtitle Timing', 'Timing', 's');
      options('Text Size','Size');
      options('Text Color','Color',['White','Yellow','Red','Green','Cyan','Blue','Purple']);
      options('Background Window','Background',['Clear','50% black','75% black','Black','White','Blue']);
      options('Edge Style','Edge');
      slider('Bottom Padding','Lift','%');
    } else {
      const earlier = panel.querySelector('button[title^="Earlier"]');
      const later = panel.querySelector('button[title^="Later"]');
      const reset = panel.querySelector('button[title="Click to reset"]');
      const value = reset?.querySelector('span')?.textContent.trim();
      if (!earlier || !later || !value) return false;
      rows.push({field:'Timing',value:parseFloat(value.replace('−','-')),label:'Timing   ‹  ' + value + '  ›', adjust:delta => {
        const button = delta < 0 ? earlier : later;
        for (const type of ['pointerdown','pointerup']) {
          button.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true}));
        }
      }}, {label:'Reset timing', reset:() => reset.click()});
      slider('Font size','Size','%',100);
      options('Subtitle color','Color');
      slider('Background','Background','%',100);
      options('Font','Font');
      slider('Position','Lift','px');
      if (picker.restoring) {
        options('Font weight','Weight');
        options('Background style','Window');
      }
    }
    return rows;
  }

  function tuningKey(key, picker) {
    const row = picker.rows[osdState.ccIndex];
    if (key === 'up' || key === 'down') {
      osdState.ccIndex = Math.max(0, Math.min(picker.rows.length - 1, osdState.ccIndex + (key === 'up' ? -1 : 1)));
    } else if (key === 'left' || key === 'right') {
      row.adjust?.(key === 'left' ? -1 : 1);
    } else if (key === 'ok' && row.reset) row.reset();
    else if (key === 'ok' || key === 'back') {
      if (picker === cinePicker) closeCinePicker();
      else osdState.ccOpen = false;
      if (key === 'ok') osdState.visible = false;
    }
  }

  function resumeCinePicker(picker) {
    picker.busy = false;
    while (cinePicker === picker && !picker.busy && picker.moves.length) {
      const key = picker.moves.shift();
      if (key === 'up' || key === 'down' || picker.tuning || picker.appearance) cinePickerKey(key, picker);
    }
  }

  function cinePickerKey(key, picker) {
    if (key.startsWith('media_')) {
      closeCinePicker();
      return false;
    }
    if (picker.busy) {
      // Preserve deliberate movement while React mounts a panel. Never
      // confirm an unseen row or carry pending keys into a reopened menu.
      if (key === 'back') closeCinePicker();
      else if (picker.moves.length < 12 && ['left','right','up','down'].includes(key)) picker.moves.push(key);
      return true;
    }
    if (picker.tuning) {
      if (!refreshCineRows(picker)) closeCinePicker();
      else {
        tuningKey(key, picker);
        // React can commit the new slider or button label after the input
        // event returns. Show it on the next frame, ahead of the clock tick.
        if (cinePicker === picker && !picker.repaint && ['left','right','ok'].includes(key)) {
          picker.repaint = true;
          requestAnimationFrame(() => {
            picker.repaint = false;
            if (cinePicker === picker && refreshCineRows(picker)) renderOsd(picker.v);
          });
        }
      }
      return true;
    }
    // On Wave, moving the highlight only needs the existing rows. OK
    // revalidates them against the provider, including after a slow load.
    if (key === 'up' || key === 'down') {
      osdState.ccIndex = Math.max(0, Math.min(picker.rows.length - 1, osdState.ccIndex + (key === 'up' ? -1 : 1)));
      return true;
    }
    if (picker.appearance && (key === 'right' ||
        (key === 'ok' && picker.rows[osdState.ccIndex]?.button === picker.appearance))) {
      if (picker.appearance.isConnected === false && (!refreshCineRows(picker) || !picker.appearance)) return true;
      picker.busy = picker.tuning = true;
      picker.appearance.click();
      picker.rows = [];
      osdState.ccIndex = 0;
      const deadline = performance.now() + captionMenuWait;
      setTimeout(function settingsReady() {
        if (cinePicker !== picker) return;
        if (!refreshCineRows(picker)) {
          if (performance.now() < deadline) return setTimeout(settingsReady, 40);
          closeCinePicker();
        }
        resumeCinePicker(picker);
        renderOsd(picker.v);
      }, 0);
      return true;
    }
    const back = key === 'back' || key === 'left' || key === 'right';
    if (back && picker.languages) {
      closeCinePicker();
      return true;
    }
    const old = picker.rows[osdState.ccIndex];
    if (!refreshCineRows(picker)) { closeCinePicker(); return true; }
    const row = picker.rows[osdState.ccIndex];
    if (!back && key !== 'ok') return true;
    // Never apply a new item that moved into the focused row between renders.
    if (!back && (old.button !== row.button || old.label !== row.label)) return true;
    const button = back ? cineMenu(picker).querySelector('[data-settings-back]') : row.button;
    if (!button) { closeCinePicker(); return true; }
    const wasLanguages = picker.languages;
    if (!back && wasLanguages) picker.group = row.label;
    if (picker.wave || (!back && row.selected && (!wasLanguages || row.label === 'Off'))) {
      if (badge?.textContent?.startsWith('Loading ')) hide();
      if (picker.wave) waveCaptions.set(picker.v, row.label);
      if (!row.selected) button.click();
      closeCinePicker();
      osdState.visible = false;
      rememberCaptions(picker.v, wasLanguages ? osdState.ccIndex && row : {label:picker.group});
      if (!row.selected && osdState.ccIndex) show('Loading ' + row.label + '…', 'R');
      return true;
    }
    picker.busy = true;
    button.click();
    setTimeout(() => {
      if (cinePicker !== picker) return;
      // A language with several releases navigates into a track list.
      const navigated = refreshCineRows(picker) && picker.languages !== wasLanguages;
      if (back && navigated) {
        const index = picker.rows.findIndex(r => r.label === picker.group);
        if (index >= 0) osdState.ccIndex = index;
      }
      if (!navigated) {
        closeCinePicker();
        if (!back) {
          rememberCaptions(picker.v, picker.group !== 'Off' && {label:picker.group});
          osdState.visible = false;
        }
      }
      resumeCinePicker(picker);
      renderOsd(picker.v);
    }, 0);
    return true;
  }

  // Keep playback icons consistent on TVs with limited font support.
  // Only static paths go into SVG.
  const transportIcons = {
    back15:'<path d="M4 4v6h6 M4 10a8.5 8.5 0 1 1 1 7"/>',
    fwd15:'<path d="M20 4v6h-6 M20 10a8.5 8.5 0 1 0-1 7"/>',
    play:'<path d="M6 4l13 8-13 8Z" fill="currentColor"/>',
    pause:'<path d="M8 5v14M16 5v14" stroke-width="4"/>',
    exit_fs:'<path d="M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3"/>'
  };
  function labelTransport(button, index, text, paused) {
    if (button._imText === text) return;
    button._imText = text;
    const action = TV_OSD_BUTTONS[index];
    const icon = transportIcons[action === 'play' && !paused ? 'pause' : action];
    const name = index === 0 ? 'Rewind 15 seconds' : index === 2 ? 'Forward 15 seconds' :
      index === 4 ? 'Speed ' + text : index === 5 ? 'Exit fullscreen' : text;
    button.title = name;
    button.setAttribute('aria-label',name);
    if (!icon) { button.textContent = text; return; }
    button.innerHTML = '<svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + icon + '</svg>';
    const label = document.createElement('span');
    label.textContent = text;
    button.appendChild(label);
  }

  function ensureOsd() {
    if (osdRoot) return;
    osdRoot = document.createElement('div');
    osdRoot.style.cssText =
      'position:fixed;top:auto;left:0;right:0;bottom:0;margin:0;border:none;width:auto;' +
      'z-index:2147483646;pointer-events:none;overflow:visible;' +
      'padding:4vh 5vw 4.2vh;background:linear-gradient(transparent,#03070ea8 24%,#03070ef5);' +
      'color:#fff;font-family:system-ui,-apple-system,sans-serif;transition:opacity .18s ease;opacity:0;display:none';

    osdCcPanel = document.createElement('div');
    osdCcPanel.style.cssText =
      'display:none;position:absolute;right:5vw;bottom:100%;min-width:26vw;max-width:44vw;' +
      'background:linear-gradient(145deg,#152438fa,#0d111afa 60%);border:2px solid #b6d8ff45;' +
      'border-radius:1.4vh;padding:1.2vh;box-shadow:0 1.2vh 4vh rgba(0,0,0,0.85)';
    const heading = osdCcHeading = document.createElement('div');
    heading.style.cssText = 'padding:0.5vh 1.4vw 1.2vh;font:700 clamp(16px,2.8vh,32px) system-ui,sans-serif';
    heading.textContent = 'Subtitles';
    osdCcPanel.appendChild(heading);
    osdCcList = document.createElement('div');
    osdCcList.style.cssText = 'max-height:40vh;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none';
    osdCcPanel.appendChild(osdCcList);
    const hint = osdCcHint = document.createElement('div');
    hint.style.cssText = 'padding:1.2vh 1.4vw 0.5vh;color:#bfdeff;font:500 clamp(13px,2vh,24px) system-ui,sans-serif';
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
    osdFill.style.cssText = 'height:100%;width:0%;border-radius:999px;background:#46abff';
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
    osdBtns = TV_OSD_BUTTONS.map((action, idx) => {
      const b = document.createElement('div');
      b.setAttribute('role','button');
      b.style.cssText =
        'pointer-events:auto;padding:1.2vh 1.8vw;border-radius:999px;font:600 clamp(15px,2.6vh,28px) system-ui,sans-serif;' +
        'background:rgba(255,255,255,0.14);color:#fff;border:2px solid transparent;white-space:nowrap' +
        (transportIcons[action] ? ';display:inline-flex;align-items:center;gap:.4em' : '') +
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
  // VidFast uses autoplay, with a manual TV fallback for the center button.
  let landingPressed = false, lastLandingPress = -Infinity;
  function pressLandingPlay(automatic = false) {
    if ((!TV && !automatic) || window === window.top || !document.querySelector ||
        (automatic && (landingPressed || document.hidden))) return false;
    if (vidFast && !automatic) document.documentElement?.classList.add('im-vf-manual');
    const button = vidFast && !automatic
      ? document.querySelector('[data-vf-player] button.vf-center-play[aria-label="Play" i]')
      : document.querySelector('#player.jw.landing button#bigPlay.jw-bigplay[aria-label="Play"]');
    if (!isPromptVisible(button)) return false;
    // A loading landing page may still accept OK while it creates a new
    // player frame. Allow a deliberate retry if it never appears.
    if (performance.now() - lastLandingPress < 1500) return true;
    landingPressed = true;
    lastLandingPress = performance.now();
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

  // The site adds a history card on opening a player. Keep verified progress
  // alongside its device history, separate from subtitle preferences.
  let lastPosition = null;
  const progress = new Map();
  const progressKey = 'im-playback-v1';
  const titleId = key => key.split('/').slice(0,2).join('-');
  function playbackKey(src) {
    const path = new URL(src).pathname;
    const regular = /\/(movie\/\d+|tv\/\d+\/\d+\/\d+)\/?$/.exec(path);
    if (regular) return regular[1];
    // HiAnime may use a MAL id while VidNest and AnimePahe use AniList.
    // The catalogue watch id stays the same across these providers.
    const anime = /\/(?:stream\/(?:mal|ani)|anime|animepahe)\/\d+\/(\d+)\/(?:sub|dub)\/?$/.exec(path);
    const title = anime && /[?&]watch=anime-(\d+)(?:&|$)/.exec(location.search);
    return title ? 'anime/' + title[1] + '/' + anime[1] : '';
  }
  function persistProgress() {
    try {
      if (progress.size) localStorage.setItem(progressKey, JSON.stringify([...progress]));
      else localStorage.removeItem(progressKey);
    } catch (e) {}
  }
  function saveProgress(key, item) {
    const id = titleId(key);
    progress.delete(id);
    if (item) progress.set(id, item);
    if (progress.size > 40) progress.delete(progress.keys().next().value);
    persistProgress();
  }
  if (window === window.top && host === 'intomovies.vercel.app') {
    try {
      const history = JSON.parse(localStorage.getItem('intomovies-history') || '[]');
      const keys = new Set(history.map(({media,season,episode}) =>
        media.media_type === 'tv' ? 'tv/' + media.id + '/' + season + '/' + episode :
          media.media_type === 'anime' ? 'anime/' + media.id + '/' + episode : 'movie/' + media.id));
      for (const [id,item] of JSON.parse(localStorage.getItem(progressKey) || '[]')) {
        if (keys.has(item.key) && titleId(item.key) === id &&
            Number.isInteger(item.at) && Number.isInteger(item.duration)) progress.set(id,item);
      }
      persistProgress();
    } catch (e) {}
    window.__imResumeTime = key => {
      const item = progress.get(titleId(key));
      return item && item.key === key && item.at >= 10 ? fmtTime(item.at) : '';
    };
    window.__imPlaybackKey = playbackKey;
    window.__imServerStatus = (src, started) => {
      const key = playbackKey(src);
      if (!key) return;
      const item = progress.get(titleId(key));
      const saved = item && item.key === key ? item : {key,at:0,duration:0};
      saveProgress(key, {...saved, retry:!started});
      if (window.__imRefreshHistory) window.__imRefreshHistory();
    };
    hideCss.textContent +=
      'html.im-history footer,html.im-history .closing-note{display:none}' +
      'html:not(.im-history) .catalog .section-heading .section-eyebrow{display:none}' +
      '.watch-page .server-bar .segmented-thumb{background:#104c82;border:1px solid #66bafa;border-radius:9px}' +
      '.watch-page .server-bar button[aria-checked="true"]{color:white;font-weight:700}' +
      '.watch-page .server-bar button[aria-checked="false"]{color:#d2d8e1}' +
      '.continue-card .card-pill.pill-accent{background:#075aa8;color:white;font-size:12px;box-shadow:0 2px 8px #0008}' +
      '.tv-mode .continue-card .card-pill.pill-accent{font-size:clamp(16px,1vw,22px);padding:5px 11px;inset:12px 12px auto auto}' +
      '.continue-card.im-retry .card-pill.pill-accent{background:#913d0b}' +
      '.im-confirm-clear{display:flex;align-items:center;gap:12px;flex-wrap:wrap;width:100%;padding:16px;margin-bottom:20px;' +
      'border-radius:16px;background:#19191c;color:#fff;border:1px solid #48484e}' +
      '.im-confirm-clear strong{flex:1 0 220px;font-size:1.1em}' +
      '.im-confirm-clear button{border:0;border-radius:32px;min-height:46px;padding:10px 20px;' +
      'background:#39393d;color:white;font:inherit;font-weight:650;cursor:pointer}' +
      '.im-confirm-clear button:last-child{background:#ffaaa5;color:#340403}' +
      '.im-confirm-clear button:focus-visible,.tv-mode .im-confirm-clear button:focus{outline:3px solid white;outline-offset:3px}' +
      '@media(max-width:600px){.im-confirm-clear button{flex:1}}';
    let confirming, approved;
    function cancelClear(focus) {
      if (!confirming) return false;
      const {panel, heading, button} = confirming;
      confirming = null;
      panel.remove();
      heading.style.removeProperty('display');
      if (focus) button.focus();
      return true;
    }
    window.__imCancelClear = () => cancelClear(true);
    function confirmClear(button) {
      const heading = button.closest('.section-heading');
      if (!heading || confirming) return;
      const panel = document.createElement('div');
      panel.className = 'im-confirm-clear';
      panel.setAttribute('role','group');
      panel.setAttribute('aria-labelledby','im-clear-question');
      panel.innerHTML = '<strong id="im-clear-question">Clear history and resume times on this device?</strong>' +
        '<button type="button">Cancel</button><button type="button">Clear all</button>';
      confirming = {panel,heading,button};
      heading.after(panel);
      heading.style.display = 'none';
      const [cancel, clear] = panel.querySelectorAll('button');
      cancel.onclick = () => cancelClear(true);
      clear.onclick = () => {
        cancelClear(false);
        if (!button.isConnected) return;
        approved = button;
        try { button.click(); } finally { approved = null; }
        document.querySelector('.nav-pills [aria-current="page"]')?.focus();
      };
      panel.addEventListener('focusout', e => {
        if (e.relatedTarget && !panel.contains(e.relatedTarget)) cancelClear(false);
      });
      cancel.focus();
    }
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && cancelClear(true)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
    window.addEventListener('click', e => {
      if (confirming && !confirming.panel.contains(e.target)) cancelClear(false);
      const button = e.target.closest?.('.clear-history-button,.continue-card .remove-button');
      if (!button) return;
      if (button.matches('.clear-history-button') && approved !== button) {
        e.preventDefault();
        e.stopImmediatePropagation();
        confirmClear(button);
        return;
      }
      const poster = button.closest('.continue-card')?.querySelector('.poster-button');
      const id = poster?.getAttribute('data-focus-key')?.replace(/^(continue|hist)-/,'');
      setTimeout(() => {
        if (button.isConnected) return;
        if (id) progress.delete(id);
        else progress.clear();
        forgetCaptionTiming(id);
        if (!id || (lastPosition && titleId(lastPosition.key) === id)) lastPosition = null;
        persistProgress();
      }, 200);
    }, true);
    const sectionTitles = new Map([
      ['Watch History.', 'Watch history'], ['Your next-watch list.', 'My List'],
      ['One more episode.', 'TV shows'], ['Your next anime obsession.', 'Anime'],
      ['Make it a movie night.', 'Movies'], ['Explore all titles.', 'Browse all']
    ]);
    window.__imHistoryCards = () => {
      const section = document.querySelector('.catalog .section-heading h2');
      const title = section && sectionTitles.get(section.textContent);
      if (title) section.textContent = title;
      const eyebrow = document.querySelector('.section-heading .section-eyebrow');
      if (eyebrow && eyebrow.textContent === 'Saved locally in this browser') eyebrow.textContent = 'On this device';
      const here = document.querySelector('.nav-pills [aria-current="page"]')?.textContent.trim() === 'History';
      document.documentElement.classList.toggle('im-history', here);
      const empty = here && document.querySelector('.empty-state p');
      if (empty && empty.textContent.includes('saved locally in this browser')) {
        empty.textContent = 'Movies and episodes you open will appear here on this device.';
      }
      if (confirming && (!here || !confirming.button.isConnected)) cancelClear(false);
      for (const poster of document.querySelectorAll('.continue-card .poster-button[data-focus-key]')) {
        const card = poster.closest('.movie-card');
        const id = poster.getAttribute('data-focus-key').replace(/^(continue|hist)-/, '');
        const item = progress.get(id);
        const resume = item && item.at >= 10 && item.duration > item.at;
        card.classList.toggle('im-retry', !!item?.retry);
        const bar = card.querySelector('.resume-progress');
        if (bar) {
          bar.style.display = resume && !item.retry ? 'block' : 'none';
          if (resume && bar.firstElementChild) bar.firstElementChild.style.width = (100 * item.at / item.duration) + '%';
        }
        const pill = card.querySelector('.card-pill');
        if (!pill) continue;
        if (!pill._imOriginal) pill._imOriginal = pill.textContent;
        const parts = item?.key.split('/');
        const episode = parts?.[0] === 'tv' ? 'S' + parts[2] + ' E' + parts[3] + ' · ' :
          parts?.[0] === 'anime' ? 'E' + parts[2] + ' · ' : '';
        const label = item?.retry ? episode + 'Try again' : resume ? (episode || 'Resume ') + fmtTime(item.at) :
          pill._imOriginal === 'Continue' ? 'Open' : pill._imOriginal;
        if (pill.textContent !== label) pill.textContent = label;
        const original = poster._imTitle || (poster._imTitle = poster.getAttribute('aria-label'));
        const name = original + (item?.retry || resume ? ', ' + (resume && episode && !item.retry ? 'Resume ' : '') + label : '');
        if (original && poster.getAttribute('aria-label') !== name) poster.setAttribute('aria-label',name);
        poster._imHistory = resume || item?.retry ? label : '';
      }
    };
  }
  const positions = new WeakMap(), chosenCaptions = new WeakMap();
  function rememberCaptions(v, track) {
    const session = captionSession(v);
    session.edited = session.languageEdited = true;
    session.editDuringLoad = session.watching && !session.applied;
    chosenCaptions.set(v, track ? languageCode(track.language) || track.label : 'off');
    queueCaptionUpdate(v,{language:true});
    reportPosition(v, true);
  }

  // Both switching servers and autoplay can replace a nested iframe. The
  // caption handoff is independent of runtime, playback position and pause.
  const captionSessions = new WeakMap();
  function captionSession(v) {
    let session = captionSessions.get(v);
    if (!session || (session.src && session.src !== v.currentSrc) || session.object !== v.srcObject) {
      session?.styleObserver?.disconnect();
      session = {src:v.currentSrc, object:v.srcObject};
      captionSessions.set(v, session);
    }
    if (!session.src) session.src = v.currentSrc;
    return session;
  }

  // Wave exposes named presets. VidSrc exposes a multiplier and CSS color.
  // Retain the exact presets as well, so a round trip is lossless.
  const waveColors = ['#ffffff','#ffff00','#ff0000','#00ff00','#00ffff','#0000ff','#800080'];
  function waveColor(button, index) {
    return button?.style?.backgroundColor || waveColors[index];
  }
  function waveScale(button, index) {
    const label = button?.textContent.trim().toLowerCase();
    const sizes = {'extra small':0.6,small:0.8,normal:1,medium:1,large:1.5,larger:1.75,'extra large':2};
    return sizes[label] || (label?.endsWith('%') && parseFloat(label)/100) || [0.8,1,1.5,2][index];
  }
  function colorKey(value) {
    const rgb = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i.exec(value);
    if (rgb) return '#' + rgb.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
    const name = String(value).toLowerCase();
    return waveColors[['white','yellow','red','green','cyan','blue','purple'].indexOf(name)] || name;
  }
  function sharedStyle(row, vid) {
    if (row.field === 'Size' && Number(vid?.['--sub-scale']) > 0) {
      const scale = Number(vid['--sub-scale']);
      if (!row.buttons) return scale;
      let closest, gap = Infinity;
      row.buttons.forEach((button,i) => {
        const delta = Math.abs(waveScale(button,i) - scale);
        if (delta < gap) { gap = delta; closest = i; }
      });
      return closest;
    }
    if (row.field === 'Color' && vid?.['--sub-color']) {
      const key = colorKey(vid['--sub-color']);
      const i = row.buttons.findIndex((b,i) => colorKey(waveColor(b,i)) === key);
      if (i >= 0) return i;
    }
    if (row.field === 'Font' && vid?.['--sub-family']) {
      const family = vid['--sub-family'].split(',')[0].replace(/["']/g,'').trim().toLowerCase().replace(/-/g,' ');
      const i = row.buttons.findIndex(b => b.textContent.trim().toLowerCase() === (family === 'inherit' ? 'default' : family));
      if (i >= 0) return i;
    }
  }

  // Provider events fire before the new menu values are committed. Collect
  // one update per turn, even for paused videos that receive no timeupdate.
  function queueCaptionUpdate(v, edit) {
    if (window === window.top) return;
    const session = captionSession(v);
    if (session.applying) return;
    if (edit && (edit.language || edit.timing || edit.appearance)) {
      const pending = session.edits || (session.edits = {});
      for (const field of ['language','timing','appearance']) {
        if (edit[field]) pending[field] = session[field + 'Edited'] = true;
      }
      // Some menus work before playback. Ask for the remaining preferences
      // before reporting the first edit and replacing the episode snapshot.
      if (!session.asked) requestEpisodeCaptions(v);
    }
    // Off is known during the click, before a provider repaints its menu.
    // Send it before a quick close can discard the pending timer.
    const off = edit?.language && (session.vidLanguage === 'off' || session.waveLanguage === 'off');
    if (session.pending && !off) return;
    function send() {
      session.pending = null;
      if (captionSessions.get(v) !== session || v.currentSrc !== session.src ||
          v.srcObject !== session.object || v.ended || playbackTarget() !== v) return;
      const prefs = episodeSnapshot(v);
      if (!prefs) return;
      if (!session.edited && !session.saved && !prefs.language) return;
      // A new timing edit or Off takes priority even when a language
      // request is still in flight. Keep the other pending style choices.
      if (session.editDuringLoad) session.saved = prefs;
      const edits = session.edits;
      session.edits = null;
      // Identical values can mean different things. Confirming the current
      // default should be remembered, while simply seeing it should not.
      const key = JSON.stringify([prefs,edits || null]);
      if (session.sent === key) return;
      session.sent = key;
      window.parent.postMessage({imCaptionUpdate:prefs,imCaptionEdits:edits}, '*');
    }
    if (off) {
      clearTimeout(session.pending);
      send();
    } else session.pending = setTimeout(send, 0);
  }

  function vidAppearance(root) {
    const style = root.style, values = {};
    for (let i = 0; i < style?.length; i++) {
      const key = style.item(i);
      if (key.startsWith('--sub-')) values[key] = style.getPropertyValue(key).trim();
    }
    return values;
  }

  function cleanEpisodeCaptions(value) {
    if (!value || typeof value !== 'object') return;
    const prefs = {};
    for (const field of ['language','label']) {
      const s = value[field];
      if (typeof s === 'string' && s.length <= 80 && s.trim() &&
          !/[\\/\x00-\x1f]|\.(srt|ass|vtt|ssa|sub)$/i.test(s.trim())) prefs[field] = s.trim();
    }
    if (Number.isFinite(value.timing) && Math.abs(value.timing) <= 60) prefs.timing = value.timing;
    if (Number.isFinite(value.liftPx) && value.liftPx >= -50 && value.liftPx <= 200) prefs.liftPx = value.liftPx;
    if (Number.isFinite(value.opacity) && value.opacity >= 0 && value.opacity <= 1) prefs.opacity = value.opacity;
    if ([400,600,700].includes(value.weight)) prefs.weight = value.weight;
    if (['default','glass'].includes(value.windowStyle)) prefs.windowStyle = value.windowStyle;
    const wave = {}, vid = {};
    for (const key of ['Size','Color','Background','Edge','Lift']) {
      const n = value.wave?.[key];
      if (Number.isInteger(n) && n >= 0 && n <= 100) wave[key] = n;
    }
    if (['Outline','Shadow','Drop Shadow','None'].includes(value.wave?.edgeStyle)) wave.edgeStyle = value.wave.edgeStyle;
    if (Object.keys(wave).length) prefs.wave = wave;
    // Only allow simple subtitle display values. Never copy URLs, CSS
    // expressions, file IDs, caption text or a provider's whole style.
    for (const key of Object.keys(value.vid || {}).slice(0,20)) {
      const s = value.vid[key];
      if (/^--sub-[a-z-]{1,24}$/.test(key) && typeof s === 'string' && s.length <= 100 &&
          /^(?:(?:rgba?|hsla?)\([\d.,% /]+\)|[\w .,'"#%-]+)$/i.test(s)) vid[key] = s;
    }
    if (Object.keys(vid).length) prefs.vid = vid;
    if (Object.keys(prefs).length) return prefs;
  }

  // Only the catalogue owns durable preferences. A provider may choose a
  // different default or lack a language, so persist only explicit edits.
  const captionKey = 'im-subtitles-v1';
  let captionDefaults;
  const captionTiming = new Map();
  function loadCaptionDefaults() {
    if (captionDefaults) return;
    captionDefaults = {};
    try {
      const data = JSON.parse(localStorage.getItem(captionKey));
      captionDefaults = cleanEpisodeCaptions(data?.defaults) || {};
      delete captionDefaults.timing;
      if (Array.isArray(data?.timing)) {
        for (const row of data.timing.slice(-40)) {
          if (Array.isArray(row) && typeof row[0] === 'string' && /^(movie|tv|anime)-\d+$/.test(row[0]) &&
              Number.isFinite(row[1]) && Math.abs(row[1]) <= 60) captionTiming.set(row[0],row[1]);
        }
      }
    } catch (e) {}
  }
  function saveCaptionDefaults() {
    try {
      localStorage.setItem(captionKey, JSON.stringify({defaults:captionDefaults,timing:[...captionTiming]}));
    } catch (e) {}
  }
  function forgetCaptionTiming(id) {
    loadCaptionDefaults();
    if (!captionTiming.size) return;
    if (id) captionTiming.delete(id);
    else captionTiming.clear();
    saveCaptionDefaults();
  }
  function captionPreferences(src, edits, prefs) {
    if (window !== window.top || host !== 'intomovies.vercel.app' ||
        !/^https:\/\/(embedwave\.cc|vidsrc\.to|web\.nxsha\.app|(?:[\w-]+\.)*cinesrc\.st)\//.test(src)) return;
    const key = playbackKey(src);
    if (!key) return;
    const id = titleId(key);
    loadCaptionDefaults();
    if (!edits) {
      // Some players remember their last delay across unrelated titles.
      const timing = captionTiming.size ? captionTiming.get(id) ?? 0 : undefined;
      return cleanEpisodeCaptions({...captionDefaults,timing});
    }
    if (edits.language && prefs.language) {
      captionDefaults.language = prefs.language;
      if (prefs.label && prefs.language !== 'off') captionDefaults.label = prefs.label;
      else delete captionDefaults.label;
    }
    if (edits.appearance) {
      for (const field of ['wave','vid','liftPx','opacity','weight','windowStyle']) {
        if (prefs[field] != null) captionDefaults[field] = prefs[field];
        else delete captionDefaults[field];
      }
    }
    if (edits.timing && prefs.timing != null) {
      captionTiming.delete(id);
      captionTiming.set(id,prefs.timing);
      if (captionTiming.size > 40) captionTiming.delete(captionTiming.keys().next().value);
    }
    saveCaptionDefaults();
  }

  function updateSharedStyle(prefs, vid) {
    // A newer size or color from either player supersedes the old Wave
    // preset. Keep the preset if only its CSS representation changed.
    if (prefs.wave && prefs.vid) {
      prefs.wave = {...prefs.wave};
      if (vid['--sub-scale'] && Number(vid['--sub-scale']) !== Number(prefs.vid['--sub-scale'])) delete prefs.wave.Size;
      if (colorKey(vid['--sub-color']) !== colorKey(prefs.vid['--sub-color'])) delete prefs.wave.Color;
    }
    prefs.vid = vid;
  }

  function episodeSnapshot(v) {
    const session = captionSession(v);
    const prefs = {...session.saved};
    const tracks = vidSrcTracks(v);
    if (tracks) {
      const option = tracks.find(t => t.option.selected);
      if (!prefs.language || session.languageEdited) {
        if (session.vidLanguage === 'off' || (!session.vidLanguage && !tracks.cc.classList.contains('active'))) {
          prefs.language = 'off';
          delete prefs.label;
        }
        else if (option) {
          prefs.language = session.vidLanguage || option.language;
          prefs.label = option.label.split(' — ')[0];
        }
      }
      const jw = window.__JW;
      if ((prefs.timing == null || session.timingEdited) && jw?.video === v &&
          Number.isFinite(jw.state?.subOffset)) prefs.timing = jw.state.subOffset;
      const vid = vidAppearance(v.closest('#player.jw'));
      if (Object.keys(vid).length && !(session.editDuringLoad && !session.applied && prefs.vid && !session.appearanceEdited)) {
        updateSharedStyle(prefs,vid);
      }
    } else {
      const selected = session.waveLanguage || chosenCaptions.get(v);
      if (selected) {
        prefs.language = selected === 'Off' ? 'off' : selected;
        delete prefs.label;
      } else if (!prefs.language) {
        const list = getTracks(v);
        const active = list[activeTrackIndex(list,usesCustomCaptions(v,list)) - 1];
        const label = waveCaptions.get(v) || active?.label;
        prefs.language = label === 'Off' ? 'off' : active?.language || label;
        prefs.label = label;
      }
      if (session.wave) prefs.wave = session.wave;
      if (session.timing != null) prefs.timing = session.timing;
      if (session.scale || session.color) {
        prefs.vid = {...prefs.vid};
        if (session.scale) prefs.vid['--sub-scale'] = String(session.scale);
        if (session.color) prefs.vid['--sub-color'] = session.color;
      }
      if (cineSrc) {
        try {
          const timing = localStorage.getItem('cinesrc-subtitle-sync');
          if (timing != null && (session.timingEdited || prefs.timing == null)) prefs.timing = Number(timing);
          const style = JSON.parse(localStorage.getItem('cinesrc-subtitle-display'));
          if (style && (session.movieStyleEdited || (!prefs.vid && style.hasCustomizedSubtitles))) {
            prefs.opacity = style.bgOpacity;
            prefs.weight = style.fontWeight;
            prefs.windowStyle = localStorage.getItem('cinesrc-subtitle-style');
            prefs.liftPx = ![100,-25].includes(style.textLift) || localStorage.getItem('im-cine-position') === String(style.textLift) ?
              style.textLift : undefined;
            updateSharedStyle(prefs,{...prefs.vid,'--sub-color':style.subtitleColor,'--sub-scale':String(style.fontSize),
              '--sub-family':style.subtitleFont === 'default' ? 'inherit' : style.subtitleFont});
          }
        } catch (e) {}
      }
    }
    return cleanEpisodeCaptions(prefs);
  }

  // Use exact provider codes and labels first, including region variants.
  // Only fall back to a language code if there is one unambiguous match.
  function episodeTrack(tracks, prefs) {
    if (prefs.language === 'off') return 0;
    const label = t => String(t.label || '').split(' — ')[0].trim().toLowerCase();
    const exact = tracks.findIndex(t => t.language === prefs.language);
    if (exact >= 0) return exact + 1;
    const name = (prefs.label || prefs.language).toLowerCase();
    const named = tracks.findIndex(t => label(t) === name);
    if (named >= 0) return named + 1;
    const code = languageCode(prefs.language);
    const matches = tracks.filter(t => {
      const lang = languageCode(t.language);
      return (code && (lang === code || label(t) === languageName(code).toLowerCase())) ||
        (lang && languageName(lang).toLowerCase() === name);
    });
    return matches.length === 1 ? tracks.indexOf(matches[0]) + 1 : -1;
  }

  function watchVidAppearance(v,root,session) {
    if (root && !session.styleObserver) {
      // Some VidSrc options change only the player's inline CSS variables.
      let lastStyle = JSON.stringify(vidAppearance(root));
      session.styleObserver = new MutationObserver(() => {
        const next = JSON.stringify(vidAppearance(root));
        if (lastStyle === next) return;
        lastStyle = next;
        const edited = performance.now() - session.styleInput < 600;
        if (edited || session.edited || session.applied || session.fresh) queueCaptionUpdate(v,{appearance:edited});
      });
      session.styleObserver.observe(root,{attributes:true,attributeFilter:['style']});
    }
  }
  function requestEpisodeCaptions(v) {
    if (window === window.top) return;
    const session = captionSession(v);
    const root = v.closest('#player.jw');
    watchVidAppearance(v,root,session);
    if (session.asked) return;
    session.asked = true;
    const channel = new MessageChannel(), port = channel.port1;
    // A replacement iframe can still be fading in on the first request.
    // Retry a dropped channel once, never a successful empty response.
    const expiry = setTimeout(() => {
      port.close();
      if (session.reasked || captionSessions.get(v) !== session || v.currentSrc !== session.src ||
          v.srcObject !== session.object || v.ended || playbackTarget() !== v) return;
      session.reasked = true;
      session.asked = false;
      requestEpisodeCaptions(v);
    },session.reasked ? 4000 : 650);
    port.onmessage = event => {
      clearTimeout(expiry);
      port.close();
      const prefs = cleanEpisodeCaptions(event.data);
      if (captionSessions.get(v) !== session || v.currentSrc !== session.src ||
          v.srcObject !== session.object || playbackTarget() !== v || v.ended) return;
      if (session.edited && !session.languageEdited && !session.timingEdited && !session.appearanceEdited) return;
      if (!prefs) {
        session.fresh = true;
        // A provider may have already loaded a saved choice without a click
        // in this document. Ignore the empty menu while files are loading.
        if (root || cineSrc || host === 'web.nxsha.app') {
          const sample = () => {
            if (session.sent || session.edited || captionSessions.get(v) !== session || v.ended) return;
            if (root && !root.querySelector('#ccBtn')?.classList.contains('active') &&
                !root.querySelector('.jw-row[data-key="off"].active')) return;
            queueCaptionUpdate(v);
          };
          setTimeout(sample,550);
          setTimeout(sample,2500);
        }
        return;
      }
      session.saved = prefs;
      if (session.edited || session.appearanceEdited) {
        session.editDuringLoad = true;
        session.saved = episodeSnapshot(v) || prefs;
        queueCaptionUpdate(v);
      }
      session.deadline = performance.now() + 10000;
      restoreEpisodeCaptions(v, session);
    };
    window.parent.postMessage({imEpisodeCaptions:true}, '*', [channel.port2]);
  }

  function restoreEpisodeCaptions(v, session) {
    const prefs = session.saved;
    let again = false;
    try {
      if (captionSessions.get(v) !== session || (!session.editDuringLoad && (session.edited || chosenCaptions.has(v))) ||
          v.currentSrc !== session.src || v.srcObject !== session.object || v.ended ||
          performance.now() >= session.deadline || playbackTarget() !== v) return;
      if (osdState.ccOpen) {
        again = true;
        return;
      }
      session.applying = true;
      if (host === 'web.nxsha.app') {
        again = restoreWaveCaptions(v, session);
      } else if (cineSrc) {
        again = !cineTrigger(v) || restoreMovieCaptions(v, session);
      } else if (v.closest('#player.jw')) {
        again = restoreVidCaptions(v, session);
      } else if (prefs.language) {
        const tracks = getTracks(v);
        if (tracks.length) {
          const index = episodeTrack(tracks, prefs);
          const custom = usesCustomCaptions(v, tracks);
          if (index >= 0 && index !== activeTrackIndex(tracks, custom)) applyTrackChoice(v,tracks,index,custom);
          again = index < 0;
        } else again = true;
      }
    } finally {
      if (again) setTimeout(() => restoreEpisodeCaptions(v,session), session.menu ? 80 : 250);
      else closeWaveRestore(session);
      session.applying = false;
    }
  }

  function closeWaveRestore(session) {
    if (!session?.menu) return;
    const picker = session.menu;
    session.menu = null;
    const menu = cineMenu(picker);
    if (menu) dismissCaptionMenu(picker,menu);
    picker.root.classList.remove('im-restore-cc');
  }

  function restoreMovieCaptions(v, session) {
    const prefs = session.saved;
    const picker = session.menu || {root:v.closest('media-controller'),restoring:true};
    const menu = cineMenu(picker);
    if (!session.menu) {
      if (menu) return false;
      session.menu = picker;
      picker.root.classList.add('im-restore-cc');
      cineTrigger(v).click();
      return true;
    }
    if (!menu) return true;
    if (!picker.customizing) {
      if (!refreshCineRows(picker)) return true;
      const choices = picker.rows.filter(row => row.button !== picker.appearance);
      if (prefs.language && !session.selected) {
        if (picker.languages) {
          const index = episodeTrack(choices.slice(1),prefs);
          // CineSrc initially checks Off in an otherwise empty list.
          // Let the first automatic track settle before choosing a row.
          if (index < 0 || choices.length === 1) {
            if (!picker.waitUntil) picker.waitUntil = performance.now() + captionMenuWait;
            if (performance.now() < picker.waitUntil) return true;
          } else if (choices[0].selected && !picker.ready && !picker.attempts) {
            picker.ready = true;
            return true;
          } else if (!choices[index].selected && (picker.attempts || 0) < 2) {
            picker.attempts = (picker.attempts || 0) + 1;
            choices[index].button.click();
            return true;
          }
        } else if (picker.attempts && !choices.some(row => row.selected)) {
          choices[0].button.click();
        }
        session.selected = true;
      }
      if (!picker.appearance || (!prefs.vid && prefs.timing == null && prefs.liftPx == null && prefs.opacity == null)) return false;
      picker.customizing = true;
      picker.appearance.click();
      return true;
    }
    const rows = readCaptionSettings(picker,menu);
    if (!rows?.length) return true;
    for (const row of rows) {
      if (row.field === 'Timing' && prefs.timing != null) {
        const steps = Math.round(prefs.timing * 10) - Math.round(row.value * 10);
        if (steps && (picker.steps || 0) < 100) {
          const count = Math.min(5, Math.abs(steps));
          for (let i=0; i<count; i++) row.adjust(Math.sign(steps));
          picker.steps = (picker.steps || 0) + count;
          return true;
        }
      }
      let n = sharedStyle(row,prefs.vid);
      if (row.field === 'Lift') n = prefs.liftPx;
      if (row.field === 'Background') n = prefs.opacity;
      if (row.field === 'Weight' && prefs.weight) n = row.buttons.findIndex(b=>Number(b.style.fontWeight) === prefs.weight);
      if (row.field === 'Window' && prefs.windowStyle) n = row.buttons.findIndex(b=>b.textContent.trim().toLowerCase() === prefs.windowStyle);
      if (row.field === 'Color' && n == null && prefs.vid?.['--sub-color'] && !picker.Color) {
        const input = menu.querySelector('input[type="color"]');
        const hex = colorKey(prefs.vid['--sub-color']);
        if (input && /^#[a-f0-9]{6}$/i.test(hex) && input.value !== hex) {
          picker.Color = true;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,hex);
          input.dispatchEvent(new Event('input',{bubbles:true}));
          return true;
        }
      }
      if (n == null || (n === row.value && row.field !== 'Lift') || picker[row.field]) continue;
      picker[row.field] = true;
      if (row.field !== 'Timing') document.documentElement.classList.add('im-cine-style');
      row.set(n);
      return true;
    }
    return false;
  }

  function restoreWaveCaptions(v, session) {
    const prefs = session.saved;
    const root = v.closest('.cinematic-player'), trigger = cineTrigger(v);
    if (!trigger) return true;
    const picker = session.menu || {wave:true,root};
    const menu = cineMenu(picker);
    if (!session.menu) {
      if (menu || trigger.getAttribute('aria-expanded') === 'true') return false;
      session.menu = picker;
      root.classList.add('im-restore-cc');
    }
    if (!menu) {
      if (!picker.opening) {
        picker.opening = true;
        trigger.click();
      }
      return true;
    }
    picker.opening = false;
    const list = menu.getAttribute?.('aria-label') !== 'Subtitle Appearance' && menu.querySelector('.custom-scrollbar');
    const buttons = list && Array.from(list.querySelectorAll(':scope > button'));
    if (!session.selected && prefs.language) {
      if (!buttons) return true;
      const options = buttons.filter(b => b.querySelector('span.truncate'))
        .map(button => ({button,label:button.querySelector('span.truncate').textContent || button.textContent}));
      const index = episodeTrack(options,prefs);
      const choice = index === 0 ? buttons.find(b => b.textContent.trim() === 'Off') : options[index-1]?.button;
      // Missing translations should not also lose size, color and timing.
      // Retain the requested language for the following episode.
      if (!choice || !options.length) {
        if (!picker.waitUntil) picker.waitUntil = performance.now() + captionMenuWait;
        if (performance.now() < picker.waitUntil) return true;
      }
      session.selected = true;
      if (choice) waveCaptions.set(v,choice.textContent.trim());
      if (choice && !choice.querySelector('.lucide-check')) {
        choice.click();
        return !!(prefs.wave || prefs.vid) || prefs.timing != null;
      }
    }
    if (!prefs.wave && !prefs.vid && prefs.timing == null) return false;
    if (buttons) {
      const settings = buttons.find(b => b.textContent.trim() === 'Subtitle appearance');
      if (!picker.openedSettings && settings) {
        picker.openedSettings = true;
        settings.click();
      }
      return true;
    }
    const rows = readCaptionSettings(picker,menu);
    if (!rows?.length) return true;
    // Let React commit each change before reading the next setting.
    for (const row of rows) {
      const n = row.field === 'Timing' ? prefs.timing : prefs.wave?.[row.field] ?? sharedStyle(row,prefs.vid);
      if (n == null || row.value === n || picker[row.field]) continue;
      picker[row.field] = true;
      row.set(n);
      return true;
    }
    return false;
  }

  function restoreVidCaptions(v, session) {
    const prefs = session.saved, tracks = vidSrcTracks(v);
    if (!tracks) return true;
    const enabled = tracks.cc.classList.contains('active');
    const index = prefs.language ? episodeTrack(tracks,prefs) : -1;
    if (prefs.language && index < 0) {
      if (!session.waitUntil) session.waitUntil = performance.now() + captionMenuWait;
      if (performance.now() < session.waitUntil) return true;
    }
    // The first default download can finish after the restored choice. Watch
    // only the subtitle controls during startup, and correct that race once.
    if (!session.watching && (index >= 0 || prefs.timing != null)) {
      session.watching = true;
      const observer = new MutationObserver(() => {
        if (!session.settled || (session.edited && !session.editDuringLoad) || session.retried) return;
        session.settled = false;
        restoreEpisodeCaptions(v,session);
      });
      observer.observe(tracks.cc,{attributes:true,attributeFilter:['class']});
      observer.observe(tracks.panel,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
      setTimeout(() => observer.disconnect(),10000);
    }
    if (index === 0 && enabled) {
      if (session.disabled) {
        if (session.retried) return false;
        session.retried = true;
      }
      session.disabled = true;
      session.applied = false;
      tracks.select(0);
      return true;
    }
    if (!session.selected && index > 0) {
      session.selected = true;
      if (!enabled || !tracks[index-1].option.selected) {
        tracks.select(index);
        return true;
      }
    }
    const jw = window.__JW?.video === v ? window.__JW : null;
    // A language change can leave the old cues playing until the new file
    // arrives. VidSrc resets its offset when it installs the new file.
    if (index > 0) {
      const track = tracks[index-1];
      const cues = jw?.state?.currentCues;
      const search = vidSearches.get(v);
      const active = v.closest('#player.jw').querySelector('.jw-results .jw-result.active');
      const mismatch = active && !sameLanguage(vidResultLanguage(jw,active), track.language);
      if (session.applied && enabled && (mismatch || !track.option.selected) && !session.retried) {
        session.retried = true;
        tracks.select(index,true);
        return true;
      }
      if (!enabled || !track.option.selected ||
          (Array.isArray(cues) && (!cues.length || search?.previousCue === cues[0])) ||
          mismatch) return true;
    }
    if (session.applied && session.cue === jw?.state?.currentCues?.[0]) {
      session.settled = true;
      return false;
    }
    const root = v.closest('#player.jw'), style = root.style;
    session.styleInput = undefined;
    for (const [key,value] of Object.entries(prefs.vid || {})) {
      if (style?.getPropertyValue(key).trim() !== value) style?.setProperty(key,value);
    }
    // Keep room for the controls in fullscreen. Apply a background to text
    // lines only, never to the full-width transparent subtitle container.
    if (prefs.wave?.Lift != null) style.setProperty?.('--im-cc-lift',prefs.wave.Lift + 'vh');
    else if (prefs.liftPx) style.setProperty?.('--im-cc-lift',prefs.liftPx + 'px');
    if (!session.presentation && (prefs.wave || prefs.opacity != null)) {
      const background = ['transparent','rgba(0,0,0,.5)','rgba(0,0,0,.75)','black','white','blue'][prefs.wave?.Background] ||
        (prefs.opacity != null ? 'rgba(0,0,0,' + prefs.opacity + ')' : '');
      const shadow = {Shadow:'0 2px 3px black','Drop Shadow':'0 2px 3px black',None:'none',
        Outline:'-1px -1px black,1px -1px black,-1px 1px black,1px 1px black'}[prefs.wave?.edgeStyle];
      if (background) {
        style.setProperty?.('--im-cc-background',background);
        root.classList.add('im-cc-background');
      }
      if (shadow) {
        style.setProperty?.('--im-cc-shadow',shadow);
        root.classList.add('im-cc-shadow');
      }
      session.presentation = true;
    }
    // Even without a preferred language, installing the first file can
    // reset the offset. Wait for those cues before adjusting the delay.
    if (index < 0 && prefs.timing != null && Array.isArray(jw?.state?.currentCues) &&
        !jw.state.currentCues.length) return true;
    if (prefs.timing != null && Number.isFinite(jw?.state?.subOffset) && jw.state.subOffset !== prefs.timing) {
      const timing = vidTiming(tracks);
      if (!timing) return true;
      if (prefs.timing === 0 && timing[1]) timing[1].reset();
      else {
        // Let the provider update the sync label and rendered cues together.
        for (let i=0; i<80; i++) {
          const before = prefs.timing - jw.state.subOffset;
          if (Math.abs(before) < 0.01) break;
          timing[0].adjust(Math.sign(before));
          const after = prefs.timing - jw.state.subOffset;
          if (before * after < 0 && Math.abs(after) > Math.abs(before)) timing[0].adjust(-Math.sign(before));
          if (Math.abs(after) >= Math.abs(before) || before * after < 0) break;
        }
      }
    }
    session.settled = session.applied = true;
    session.cue = jw?.state?.currentCues?.[0];
    return false;
  }

  function restoreCaptions(v, src, caption, deadline) {
    if (v.currentSrc !== src || chosenCaptions.has(v) || captionSessions.get(v)?.saved ||
        osdState.ccOpen || playbackTarget() !== v) return;
    const tracks = getTracks(v);
    const idx = caption === 'off' ? 0 : tracks.findIndex(t =>
      languageCode(t.language) === caption || t.label === caption) + 1;
    if (tracks.length && (idx || caption === 'off')) {
      chosenCaptions.set(v, caption);
      applyTrackChoice(v, tracks, idx, usesCustomCaptions(v, tracks));
    } else if (performance.now() < deadline) {
      setTimeout(() => restoreCaptions(v, src, caption, deadline), 250);
    }
  }
  function reportPosition(v, force = false) {
    if (window === window.top || v.seeking || v.readyState < 2 ||
        !Number.isFinite(v.duration) || v.duration < 120 || !Number.isFinite(v.currentTime)) return;
    const at = Math.floor(v.currentTime);
    const prev = positions.get(v);
    const paused = TV && !!v.paused;
    if (!force && prev && prev.src === v.currentSrc && prev.paused === paused && Math.abs(prev.at - at) < 2) return;
    if (playbackTarget() !== v) return;
    const item = {src:v.currentSrc, at, paused};
    positions.set(v, item);
    const data = {imPosition:at, lengthSeconds:Math.round(v.duration)};
    if (paused) data.paused = true;
    if (chosenCaptions.has(v)) data.caption = chosenCaptions.get(v);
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
      const state = event.data;
      const resume = Number.isInteger(state) ? state : state && state.at;
      if (!Number.isInteger(resume) || resume >= v.duration - 10 || v.currentSrc !== item.src ||
          v.currentTime > 4 || v.seeking || playbackTarget() !== v) return;
      if (state.caption) restoreCaptions(v, item.src, state.caption, performance.now() + 6000);
      if (resume >= 10) try { v.currentTime = resume; } catch (e) {}
      if (state.paused === true) v.pause();
    };
    window.parent.postMessage(data, '*', [channel.port2]);
  }

  function receivePosition(event) {
    const at = event.data.imPosition, duration = event.data.lengthSeconds;
    const port = event.ports && event.ports[0];
    const frame = playbackTarget();
    if (!frame || frame.tagName !== 'IFRAME' || frame.contentWindow !== event.source ||
        !Number.isInteger(duration) || duration < 120 || at < 0 || at > duration) return;
    const caption = typeof event.data.caption === 'string' ? event.data.caption.slice(0,64) : '';
    const paused = event.data.paused === true;
    if (window !== window.top) {
      window.parent.postMessage({imPosition:at, lengthSeconds:duration, caption, paused}, '*', port ? [port] : []);
      return;
    }
    if (host !== 'intomovies.vercel.app' || !frame.src || !frame.closest('.watch-page .player')) return;
    const key = playbackKey(frame.src);
    if (!key) return;
    if (port) {
      const saved = lastPosition?.key === key ? lastPosition : progress.get(titleId(key));
      const same = saved && saved.key === key && Math.abs(duration - saved.duration) <= 5;
      const legacyCaption = window.__imStartup?.episodeCaptions?.(frame) ? undefined : saved?.caption;
      const transfer = same && saved.server !== frame.src && (legacyCaption || saved.paused);
      port.postMessage(transfer ? {at:saved.at, caption:legacyCaption, paused:saved.paused} : same ? saved.at : 0);
      port.close();
    } else {
      lastPosition = at < duration - 10 && (at >= 10 || caption || paused)
        ? {key, at, duration, server:frame.src, caption, paused} : null;
      saveProgress(key, lastPosition ? {key,at,duration} : null);
    }
  }

  if (host !== 'intomovies.vercel.app') {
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
    const picker = vidPicker || cinePicker;
    const heading = picker?.tuning ? (vidPicker ? 'Subtitle timing' : 'Timing & appearance') :
      vidPicker ? vidPicker.heading : 'Subtitles';
    const hint = picker?.tuning ? picker.rows[osdState.ccIndex]?.reset ? 'OK Reset timing  ·  Back Close' :
      osdState.ccIndex === 0 ? '← Earlier  ·  → Later  ·  ↑ ↓ Options  ·  OK Done' : '← → Adjust  ·  ↑ ↓ Options  ·  OK Done' :
      cinePicker?.appearance ? 'OK Select  ·  → Timing & appearance' :
      !vidPicker ? 'OK to select · Back to cancel' : vidPicker.languages ?
      'OK Switch language  ·  ← Versions' : vidPicker.rows.some(r => r.timing) ?
      '← Timing  ·  → Languages  ·  OK Select' : 'OK Select  ·  → Languages  ·  Back Cancel';
    if (osdCcHeading.textContent !== heading) osdCcHeading.textContent = heading;
    if (osdCcHint.textContent !== hint) osdCcHint.textContent = hint;
    const opts = picker ? picker.rows.map(row => row.label) :
      ['Off'].concat(tracks.map((t, idx) => t.label || t.language || ('Track ' + (idx + 1))));
    if (picker) activeCc = picker.active;
    if (!opts.length) opts.push('Loading subtitles…');
    const key = activeCc + '|' + opts.join('\0');
    if (key !== lastCcRenderKey) {
      lastCcRenderKey = key;
      focusedCcRow = null;
      osdCcList.textContent = '';
      // Some providers expose several tracks with exactly the same label.
      const counts = new Map(), seen = new Map();
      for (const name of opts) counts.set(name, (counts.get(name) || 0) + 1);
      opts.forEach((name, idx) => {
        const row = document.createElement('div');
        seen.set(name, (seen.get(name) || 0) + 1);
        const suffix = counts.get(name) > 1 ? ' · ' + seen.get(name) + ' of ' + counts.get(name) : '';
        row.textContent = (idx === activeCc ? '✓  ' : '') + name + suffix;
        row.style.cssText =
          'pointer-events:auto;padding:1.1vh 1.4vw;border-radius:0.9vh;font:600 clamp(14px,2.4vh,26px) system-ui,sans-serif;' +
          'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;overflow-wrap:anywhere';
        row.addEventListener('click', event => {
          event.stopPropagation();
          if (!osdState.ccOpen || !osdVideo || activeVideo() !== osdVideo || osdCcList.children[idx] !== row) return;
          osdState.ccIndex = idx;
          if (!cinePicker && !vidPicker) focusedCcTrack = trackFocus(tracks[idx - 1]);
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

  function renderOsd(v, fromTick, cachedTracks) {
    if (!TV) return;
    osdVideo = osdState.visible ? v : null;
    if (!osdState.ccOpen || !osdState.visible || vidPicker && vidPicker.v !== v) vidPicker = null;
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

    const tracks = cachedTracks || getTracks(v);
    const custom = usesCustomCaptions(v, tracks);
    if (vidPicker && !tracks.panel) { vidPicker = null; osdState.ccOpen = false; }
    if (vidPicker) {
      if (!cachedTracks) refreshVidPicker(tracks);
    }
    else if (!cinePicker) refreshTrackFocus(tracks, custom);
    const activeCc = activeTrackIndex(tracks, custom);
    const canChooseCc = tracks.length > 0 || !!cineTrigger(v);
    const ccLabel = activeCc > 0
      ? ('CC: ' + (tracks[activeCc - 1].label || tracks[activeCc - 1].language || 'On'))
      : canChooseCc ? 'CC: ' + (waveCaptions.get(v) || 'Off') : osdServer ? 'CC: No tracks' : 'CC unavailable';
    const rate = v.playbackRate || 1;
    const texts = ['15s', v.paused ? 'Play' : 'Pause', '15s', ccLabel, rate + '×', 'Exit'];
    const guide = osdState.ccOpen ? '' : onScrub ? '← → Seek 15 seconds  ·  ↓ Controls' :
      osdState.index === 0 ? 'OK Rewind 15 seconds  ·  ↑ Timeline' :
      osdState.index === 2 ? 'OK Forward 15 seconds  ·  ↑ Timeline' :
      osdState.index === 1 ? '← → Choose  ·  OK Select  ·  ↑ Timeline' :
      osdState.index === 3 && !canChooseCc && osdServer ? 'No selectable subtitles here  ·  OK Choose another server' :
      'OK Select  ·  Back Close controls';
    if (osdGuide.textContent !== guide) osdGuide.textContent = guide;

    for (let i = 0; i < osdBtns.length; i++) {
      const sel = osdState.row === 'buttons' && !osdState.ccOpen && osdState.index === i;
      const b = osdBtns[i];
      labelTransport(b,i,texts[i],v.paused);
      b.style.boxShadow = sel ? '0 0 0 .35vh #2997ff' : 'none';
      b.style.background = sel ? '#ffffff' : 'rgba(255,255,255,0.14)';
      b.style.color = sel ? '#111111' : '#ffffff';
      b.style.borderColor = sel ? '#ffffff' : 'rgba(255,255,255,0.18)';
      b.style.transform = sel ? 'scale(1.06)' : 'scale(1)';
      if (i === 3) {
        b.style.opacity = canChooseCc || sel ? '1' : '0.65';
        b.style.pointerEvents = canChooseCc || osdServer ? 'auto' : 'none';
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
    if (v.paused) {
      clearTimeout(osdHideTimer);
      osdHideTimer = null;
    } else if (!osdHideTimer) {
      osdHideTimer = setTimeout(() => {
        osdHideTimer = null;
        osdState = Object.assign({}, osdState, { visible: false, ccOpen: false });
        renderOsd(null);
      }, osdState.ccOpen ? 20000 : OSD_HIDE_MS);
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

  function handleTvKey(key, outer, media, active) {
    // Players mount hundreds of visible and hidden menu nodes. While scrolling
    // its light-DOM list, check the video stack without walking every node for
    // shadow roots. Selection and transport still recheck the whole tree.
    if (!media) {
      const picker = cinePicker || vidPicker;
      const scrolling = picker && !picker.tuning && (key === 'up' || key === 'down') &&
        picker.v.getRootNode?.() === document;
      media = scrolling ? document.querySelectorAll('video, iframe') : queryAllDeep('video, iframe');
    }
    if (active === undefined) active = largestPlayerMedia(media, true);
    if (window.__imStartup && window.__imStartup.key(key)) return;
    if (key === 'down' && !childOsdOpen && !osdState.visible && window.__imStartup &&
        window.__imStartup.chooseServer && window.__imStartup.chooseServer()) return;
    if (window.__imStartup && window.__imStartup.serverName) osdServer = window.__imStartup.serverName();
    if (key === 'dismiss_controls' && osdState.visible) {
      osdState.visible = osdState.ccOpen = false;
      renderOsd(null);
    }
    // Validate child windows against the same snapshot used for video selection and relay.
    syncPlaying(active, media);
    const fs = fullscreenTarget();
    const v = active && active.tagName === 'VIDEO' ? active : null;
    if (v && soundPrompt?.video === v && key === 'ok' && !osdState.visible && !childOsdOpen) {
      soundPrompt.enable();
      return;
    }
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
        reportPosition(v, true);
        osdState.visible = false;
        renderOsd(null);
        requestServers();
        return;
      }
      if (cinePicker && cinePickerKey(key, cinePicker)) {
        renderOsd(v);
        return;
      }
      // Moving through a loaded VidSrc list only changes the highlight.
      // OK still checks the current row and the language before applying it.
      if (vidPicker?.v === v && vidPicker.tracks && !vidPicker.waiting && !vidPicker.tuning &&
          (key === 'up' || key === 'down')) {
        osdState.ccIndex = Math.max(0, Math.min(vidPicker.rows.length - 1, osdState.ccIndex + (key === 'up' ? -1 : 1)));
        renderOsd(v, false, vidPicker.tracks);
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
      // Keep CC at the same remote position even while a server is
      // missing tracks. OK should never accidentally change speed.
      if (key === 'ok' && onButtons() && osdState.index === 3 && !tracks.length && osdServer) {
        reportPosition(v, true);
        osdState.visible = false;
        renderOsd(null);
        requestServers();
        return;
      }
      if (vidPicker && !key.startsWith('media_')) {
        if (tracks.panel) vidPickerKey(key, tracks);
        else osdState.ccOpen = false;
        renderOsd(v);
        return;
      }
      const lostTrack = refreshTrackFocus(tracks, custom);
      // Never apply OK to a replacement row before the viewer has seen it.
      if (lostTrack && key === 'ok') {
        renderOsd(v);
        return;
      }
      const promptBtn = key === 'ok' && !osdState.visible ? findPromptButton() : null;
      const prevCcOpen = osdState.ccOpen;
      const step = tvOsdStep(osdState, key, tracks.length, !!promptBtn, !tracks.length && !!(osdServer || cineTrigger(v)));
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
        if (tracks.panel && tracks.panel.querySelectorAll) {
          vidPicker = {v, rows:[], languages:!tracks.some(t => t.option.selected),
            deadline:performance.now() + 6000};
        }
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
        rememberCaptions(v, tracks[osdState.ccIndex - 1]);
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
    // An Android exit callback from episode N can arrive after episode N+1
    // has mounted. Keep the new site's expanded view and its remote controls.
    if (!on && window.__imStartup?.keepingExpanded?.()) return;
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
        const frame = document.querySelector('.watch-page .player iframe');
        setTimeout(() => {
          // An automatic episode change can already have opened a new player.
          if (!inFullscreen && !window.__imStartup?.keepingExpanded?.() &&
              document.querySelector('.watch-page .player iframe') === frame) ensureExitSiteFullscreen();
        }, 150);
      }
    }
    const frames = queryAllDeep('iframe');
    for (let i = 0; i < frames.length; i++) {
      try { frames[i].contentWindow.postMessage({ imFs: inFullscreen }, '*'); } catch (e) {}
    }
    if (inFullscreen) silenceOtherPlayers();
    if (!TV && window.__imLockSync) {
      window.__imLockSync(inFullscreen ? () => largestPlayerMedia(queryAllDeep('video, iframe'), true) : null);
    }
  }
  window.__imFs = setFullscreen;

  // A scripted Play after a series transition can only enter the site's
  // expanded view on some WebViews. Android sends ordinary keys in that view.
  if (TV && window === window.top && host === 'intomovies.vercel.app') {
    window.addEventListener('keydown', event => {
      if (!inFullscreen || fullscreenTarget() || event.defaultPrevented ||
          !document.querySelector('[data-tv-fullscreen]') || document.querySelector('[data-tv-dialog]')) return;
      const key = {ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',
        Enter:'ok',Escape:'back',MediaPlayPause:'media_toggle',MediaPlay:'media_play',MediaPause:'media_pause'}[event.key];
      if (!key) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // The old player may have left focus on the page body. In that
      // case the site's watch-page handler never receives a Back key.
      if (key === 'back' && !childOsdOpen && !osdState.visible) {
        if (!window.__imStartup?.key?.(key)) ensureExitSiteFullscreen();
        return;
      }
      handleTvKey(key, true);
    }, true);
  }

  function mediaCommand(cmd, outer) {
    const media = queryAllDeep('video, iframe');
    // Leaving the app must silence even hidden or previously active players.
    if (cmd === 'pause') {
      if (window === window.top) window.__imStartup?.setPaused?.(true);
      for (const el of media.concat(queryAllDeep('audio'))) {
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
  const pendingStarts = new WeakSet();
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

  // An embed can retain an old video or an entire sibling server under
  // the new picture. Pause that branch, including late starts, without
  // seeking or resuming the foreground player.
  function silenceOtherPlayers(media = queryAllDeep('video, iframe'), active = playbackTarget(media)) {
    if (!active || media.length < 2 || (!inFullscreen && window === window.top &&
        !active.closest('.watch-page .player'))) return;
    for (const item of media) {
      if (item === active || !activePlaying(item)) continue;
      if (item.tagName === 'IFRAME') {
        item.contentWindow.postMessage({imMedia:'pause'}, '*');
      } else item.pause();
    }
  }
  function syncPlaying(active, media = queryAllDeep('video, iframe')) {
    if (active === undefined) active = playbackTarget(media);
    if (pipMode === 'inline') schedulePipCheck();
    // Switching a retained server need not produce another controls event.
    if (TV) syncChildOsd(active);
    if (active) silenceOtherPlayers(media, active);
    const playing = activePlaying(active);
    if (!TV) refreshInlinePip(active);
    if (playing !== isPlaying) notifyPlaying(playing);
    if (playing) confirmStart(active);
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
  // Browsers that require an extra gesture can synchronously pause a muted
  // autoplay when unmuted. Keep playback going and offer one explicit action.
  let soundPrompt = null;
  function offerSound(v) {
    soundPrompt?.remove();
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = TV ? 'Press OK for sound' : 'Tap for sound';
    button.style.cssText = 'position:fixed;inset:6% auto auto 50%;transform:translateX(-50%);margin:0;' +
      'z-index:2147483647;padding:.55em 1em;min-height:44px;border:1px solid #ffffff55;border-radius:24px;' +
      'background:#10141cee;color:white;font:600 clamp(15px,2.5vh,28px) system-ui;pointer-events:auto';
    const src = v.currentSrc, object = v.srcObject;
    function remove() {
      if (soundPrompt?.video !== v) return;
      soundPrompt = null;
      for (const event of ['ended','emptied','error']) v.removeEventListener(event, remove);
      v.removeEventListener('volumechange', check);
      promoteTopLayer(button,false);
      button.remove();
      button._imDialog?.remove();
    }
    function check() {
      if (!v.muted || v.currentSrc !== src || v.srcObject !== object) remove();
    }
    function enable() {
      check();
      if (soundPrompt?.video !== v || document.hidden || playbackTarget() !== v) return;
      v.muted = false;
      remove();
    }
    button.onclick = e => { e.stopPropagation(); enable(); };
    soundPrompt = {video:v,enable,remove};
    for (const event of ['ended','emptied','error']) v.addEventListener(event, remove);
    v.addEventListener('volumechange', check);
    mountOverlay(button);
    promoteTopLayer(button,true);
  }

  // Some providers use muted autoplay even after the viewer pressed Play.
  // Ask the watch page via the same visible chain as the first frame.
  // Never set device volume or keep enforcing sound on pause/resume.
  let soundRequested = false, soundChosen = false, touchedDuringStart = false;
  const soundEvents = ['pointerdown','click','input','keydown'];
  function stopWatchingSound() {
    for (const name of soundEvents) window.removeEventListener(name, noticeSoundChoice, true);
  }
  function noticeSoundChoice(e) {
    if (!e.isTrusted || soundChosen) return;
    if (soundRequested) touchedDuringStart = true;
    // Custom controls can retarget a tap from the real button to its host.
    const path = e.composedPath?.() || [e.target];
    if (/^(m|AudioVolumeMute)$/i.test(e.key) || path.some(node => {
      const button = node?.closest?.('button,[role="button"]');
      return /^\s*(un)?mute(?: (audio|sound|video))?\s*$/i.test(button?.textContent) ||
        node?.closest?.('[aria-label*="mute" i],[aria-label*="volume" i],[title*="mute" i],' +
          '[title*="volume" i],[data-plyr="mute"],[data-plyr="volume"],.jw-icon-volume,' +
          '.art-volume,.vjs-volume-panel,media-mute-button,media-volume-range');
    })) {
      soundChosen = true;
      stopWatchingSound();
    }
  }
  if (window !== window.top) {
    for (const name of soundEvents) window.addEventListener(name, noticeSoundChoice, true);
  }
  function startupSound(v, childPort) {
    if (soundRequested || soundChosen || document.hidden || window === window.top) {
      childPort?.close();
      return;
    }
    soundRequested = true;
    const child = v.contentWindow, src = child ? v.src : v.currentSrc, object = v.srcObject;
    let volume = v.volume || 0.5;
    const {port1, port2} = new MessageChannel();
    const close = () => {
      clearTimeout(expiry);
      stopWatchingSound();
      port1.close();
      childPort?.close();
    };
    const expiry = setTimeout(close, 3500);
    const current = () => !soundChosen && !document.hidden && pipMode === 'off' &&
      (child ? v.contentWindow === child && v.src === src && playingChildren.has(child)
        : !v.paused && !v.ended && v.currentSrc === src && v.srcObject === object) && playbackTarget() === v;
    let approved = false;
    port1.onmessage = e => {
      const settling = e.data === 'settled' && approved && !touchedDuringStart;
      const first = e.data === true && !approved;
      if ((!first && !settling) || !current()) return close();
      approved = true;
      // Recheck each wrapper on the return trip. It may have switched
      // players or received a manual mute while waiting for fullscreen.
      if (childPort) childPort.postMessage(e.data);
      else {
        if (v.volume === 0) v.volume = volume;
        else volume = v.volume;
        if (v.muted) {
          v.muted = false;
          // Only recover a pause caused by this exact assignment. Never
          // resume a viewer pause or retry a blocked unmute in a loop.
          if (v.paused && !v.ended && !v.error) {
            close();
            v.muted = true;
            v.play().then(() => {
              if (v.muted && current()) offerSound(v);
            }).catch(() => {});
            return;
          }
        }
      }
      if (settling) close();
    };
    return port2;
  }

  // During a fade-in, a wrapper can temporarily have no visible child.
  // Wait only for the reporting frame, never for a competing player.
  function childStarted(frame, active, port) {
    const source = frame.contentWindow, src = frame.src;
    let left = 25;
    function relay(target) {
      if (target === frame) {
        reportStarted(frame, port && startupSound(frame, port));
      } else if (!target && left-- > 0 && !document.hidden) {
        setTimeout(() => {
          if (frame.isConnected === false || frame.contentWindow !== source ||
              frame.src !== src || !playingChildren.has(source)) return port?.close();
          const current = playbackTarget();
          if (current === frame) syncPlaying(current);
          relay(current);
        }, 100);
      } else port?.close();
    }
    relay(active);
  }
  // 'play' can fire before the provider has fetched any media. Only forward
  // 'playing' along the active frame chain to finish the watch-page timer.
  function reportStarted(active, port) {
    if (window !== window.top) {
      if (TV || vidFast) document.documentElement?.classList.add('im-started');
      window.parent.postMessage({imStarted:true}, '*', port ? [port] : []);
    } else if (window.__imStartup) {
      window.__imStartup.started(active, port, () => playbackTarget() === active);
    }
  }
  // On phones a new episode can start while the site is still fading its
  // iframe in. Deliver that first 'playing' once the picture becomes visible.
  function confirmStart(v) {
    if (!pendingStarts.delete(v)) return;
    if (soundRequested) touchedDuringStart = true;
    reportStarted(v, startupSound(v));
    requestEpisodeCaptions(v);
    matchVidSrc(v);
    preferOriginal(v, true);
    reportPosition(v);
  }
  function onMediaPlayEvent(e) {
    if (!e.target || e.target.tagName !== 'VIDEO') return;
    if (e.type === 'playing') {
      startedStreams.add(e.target);
      pendingStarts.add(e.target);
    }
    const media = queryAllDeep('video, iframe');
    const active = playbackTarget(media);
    syncPlaying(active, media);
    if (active === e.target) confirmStart(active);
  }
  function onMediaPauseEvent(e) {
    if (soundRequested && e.target?.tagName === 'VIDEO') touchedDuringStart = true;
    if (stall && stall.video === e.target) clearStall();
    if (e.target && e.target.tagName === 'VIDEO' && (!TV || !e.target.seeking)) {
      syncPlaying();
      if (TV && !e.target.ended && startedStreams.has(e.target)) reportPosition(e.target);
      checkPromptSoon();
    }
  }
  function onMediaEndedEvent(e) {
    const v = e.target;
    if (stall && stall.video === v) clearStall();
    if (!v || v.tagName !== 'VIDEO') return;
    pendingStarts.delete(v);
    const media = queryAllDeep('video, iframe'), active = playbackTarget(media);
    syncPlaying(active, media);
    checkPromptSoon();
    // A paused, stalled or replaced stream must never advance the watch page.
    // Ignore short prerolls as well as live streams with no definite end.
    if (!startedStreams.delete(v) || v !== active || !v.ended || v.error || v.seeking ||
        v.loop || !Number.isFinite(v.duration) || v.duration < 120 ||
        !(Math.abs(v.currentTime - v.duration) < 2) || document.hidden || pipMode !== 'off') return;
    if (window !== window.top) {
      // An unavailable provider control must never prevent autoplay.
      let captions;
      try { captions = episodeSnapshot(v); } catch (e) {}
      window.parent.postMessage({imEnded:true,captions}, '*');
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
      startedStreams.delete(e.target);
      pendingStarts.delete(e.target);
      if (!TV) syncPlaying();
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
  window.addEventListener('ended', onMediaEndedEvent, true);
  document.addEventListener('fullscreenchange', () => { syncPromptObserver(); syncPromptHighlight(); }, true);
  document.addEventListener('webkitfullscreenchange', () => { syncPromptObserver(); syncPromptHighlight(); }, true);
  window.addEventListener('load', () => { activeVideo(); syncPromptObserver(); syncPromptHighlight(); });

  // Ask parent for current fullscreen state when a nested frame finishes loading.
  if (window.parent && window.parent !== window) {
    const queryFs = () => {
      const active = playbackTarget();
      if (TV) syncChildOsd(active);
      isPlaying = activePlaying(active);
      if (isPlaying) confirmStart(active);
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
    if (e.data.imCaptionUpdate) {
      const frame = playbackTarget();
      if (frame?.tagName !== 'IFRAME' || frame.contentWindow !== e.source) return;
      const prefs = cleanEpisodeCaptions(e.data.imCaptionUpdate);
      if (!prefs) return;
      const edit = e.data.imCaptionEdits;
      const edits = edit && {language:edit.language === true, timing:edit.timing === true, appearance:edit.appearance === true};
      if (window !== window.top) window.parent.postMessage({imCaptionUpdate:prefs,imCaptionEdits:edits}, '*');
      else if (window.__imStartup?.updateCaptions?.(frame,prefs) && (edits?.language || edits?.timing || edits?.appearance)) {
        captionPreferences(frame.src,edits,prefs);
      }
      return;
    }
    if (e.data.imEpisodeCaptions === true && e.ports?.length === 1) {
      const port = e.ports[0], frame = playbackTarget();
      if (frame?.tagName !== 'IFRAME' || frame.contentWindow !== e.source) return port.close();
      if (window !== window.top) window.parent.postMessage({imEpisodeCaptions:true}, '*', [port]);
      else {
        const prefs = window.__imStartup?.episodeCaptions?.(frame, () => captionPreferences(frame.src) || null);
        if (prefs !== undefined) port.postMessage(prefs);
        port.close();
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
    if (Number.isInteger(e.data.imPosition)) {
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
    const reportsState = e.data.imStarted === true || e.data.imEnded === true ||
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
      if (e.data.imEnded === true && !document.hidden && pipMode === 'off' &&
          active && active.tagName === 'IFRAME' && active.contentWindow === e.source) {
        const captions = cleanEpisodeCaptions(e.data.captions);
        if (window !== window.top) window.parent.postMessage({imEnded:true,captions}, '*');
        else window.__imStartup?.ended(active, captions);
      }
      if (e.data.imStarted === true) {
        // The watch player may be scrolled offscreen before the first frame.
        // At the top level the timer is tied to the exact server iframe.
        if (window === window.top && window.__imStartup) {
          reportStarted(childFrame(e.source, media, false), e.ports?.[0]);
        } else if (window !== window.top) {
          childStarted(childFrame(e.source, media, false), active, e.ports?.[0]);
        }
      }
      // VidSrc can replace the landing document after the last load query.
      // Synchronize its new frame when the first picture arrives as well.
      if (e.data.imFsQuery === true || (TV && inFullscreen && e.data.imStarted === true &&
          active && active.contentWindow === e.source)) {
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
        syncPlaying(active, media);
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
      '.search-box button[aria-label="Clear search"]{width:44px;height:44px;margin:-10px -8px;flex:none;' +
      'color:white;background:transparent}.search-box input{min-width:0}' +
      '.search-box.im-has-voice button[aria-label="Clear search"]{margin-right:0}' +
      '.nav-pills button{min-height:44px}.movie-card .save-button{width:44px;height:44px;background:#101116d9}' +
      'html .site-header{background:#08090de6}html .nav-pills button:not(.active),.site-header .brand-light{color:#d2d4dc}' +
      '.watch-page .server-bar{background:#10151e}.watch-page .server-bar .segmented{background:#ffffff0f}' +
      '.watch-page .server-bar .server-label{flex:1;justify-content:space-between}' +
      '.watch-page .server-bar .server-pulse{display:none}.watch-page .server-bar .server-hint{flex-basis:auto}' +
      '.watch-page .server-bar .segmented button{min-height:44px}' +
      '.watch-page .episode-controls{background:#10151e;border-color:#accfff29}' +
      '.watch-page .episode-controls label{color:#bfdeff}' +
      '.watch-page .back-button{background:#0c1019c9;border:1px solid #ffffff38}' +
      '.site-header .search-box input::placeholder{color:#c4c5ce}.site-header .nav-pills .nav-thumb{background:#41434b}' +
      '.continue-shelf:has(.continue-empty){display:none}.hero-content{text-shadow:0 1px 6px #000}' +
      '.watch-page .im-phone-title{text-shadow:0 1px 5px #000}' +
      'html .hero .hero-content>p{color:#e1e5ee}html .hero .hero-meta{color:#d1d9e4}' +
      '.watch-page .im-phone-title{display:none}.movie-card.im-retry .resume-progress{display:none}' +
      '@media(max-width:760px),(orientation:landscape) and (max-height:500px){.watch-page .im-phone-title{display:inline-block;vertical-align:middle;' +
      'width:calc(100% - 92px);margin:0 0 18px 14px;font:700 18px/1.25 system-ui;overflow-wrap:anywhere}' +
      '.watch-page .back-button{vertical-align:middle}.im-phone-title small{display:block;color:#bfdeff;font-size:14px;margin-top:4px}' +
      '.watch-page:has(.im-phone-title) .detail-main>h1{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}' +
      '.watch-page .server-hint{color:#c2c3cd}}' +
      '@media(orientation:landscape) and (max-height:500px){' +
      'html .site-header{position:relative;padding-block:6px;row-gap:6px;background:#090a0e}' +
      'html .hero{min-height:calc(100svh - 68px);padding-top:0;margin-top:0}' +
      'html .hero-content{padding-block:14px 56px}html .hero-bottom{bottom:24px}' +
      'html .hero h1{font-size:clamp(28px,9vh,40px);margin:7px 0 10px}' +
      'html .hero-content>p{margin:8px 0 14px;-webkit-line-clamp:2;font-size:14px}' +
      'body:has(.watch-page) .site-header{display:none}' +
      'html .watch-page{padding-top:8px}.watch-page .back-button,.watch-page .im-phone-title{margin-bottom:8px}' +
      '.watch-page .im-phone-title>span,.watch-page .im-phone-title small{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}' +
      '.watch-page .player-shell .detail-art{max-height:calc(100svh - 68px);background-position:center}' +
      '.watch-page .server-bar{padding:6px 12px;gap:14px;flex-wrap:nowrap}' +
      '.watch-page .server-bar .server-label{flex:none}.watch-page .server-bar .server-hint{display:none}' +
      '.watch-page .server-controls{flex:1;flex-wrap:nowrap}' +
      '.watch-page .server-controls .segmented{grid-template-columns:repeat(var(--count),minmax(0,1fr))}' +
      '.watch-page .server-controls button{min-height:44px;padding:6px 2px}' +
      '}' +
      '@media(orientation:landscape) and (max-height:500px) and (max-width:610px){' +
      '.watch-page .server-bar .server-label{display:none}.watch-page .server-controls button{font-size:12px}' +
      '}' +
      '@media(orientation:landscape) and (max-height:500px) and (min-width:680px){' +
      'html .site-header{grid-template-columns:auto minmax(0,1fr) auto;gap:10px;padding-inline:12px}' +
      '.site-header .brand{font-size:16px}.site-header .brand-icon,.site-header .nav-pills svg{display:none}' +
      '.site-header .nav-pills{order:0;grid-column:2;grid-row:1}.site-header .nav-pills button{font-size:12px;padding:6px 2px}' +
      '.site-header .header-tools{grid-column:3}.site-header .search-box{width:136px}' +
      '.site-header:has(.search-box:focus-within) .nav-pills{display:none}' +
      '.site-header:has(.search-box:focus-within) .header-tools{grid-column:2/-1}' +
      '.site-header:has(.search-box:focus-within) .search-box{width:min(480px,80%)}' +
      '}' +
      '@media(max-width:460px){' +
      '.site-header .nav-pills{display:flex;overflow-x:auto;scrollbar-width:none;margin-inline:-8px;padding:3px;gap:2px}' +
      '.site-header .nav-pills::-webkit-scrollbar,.site-header .nav-thumb{display:none}' +
      '.site-header .nav-pills button{flex:1 0 auto;font-size:clamp(12px,3.33vw,14px);padding:6px;border-radius:32px}' +
      '.site-header .nav-pills button.active{background:#41434b;color:white}' +
      '}' +
      '@media(max-width:350px){' +
      'html .hero-actions{gap:8px}.hero-actions button:not(:last-child){padding-inline:8px;gap:6px;white-space:nowrap}' +
      'html .shelf-head{gap:6px}.shelf-head h2{font-size:16px;gap:5px}' +
      'html .shelf-head .shelf-link{font-size:12px;padding-inline:2px;min-height:44px;white-space:nowrap}' +
      '.site-header .nav-pills button{padding-inline:4px;font-size:11.5px}' +
      '}' +
      '@media(max-width:540px){' +
      '.section-heading .clear-history-button{white-space:nowrap;font-size:13px;min-height:44px;padding:8px 12px;gap:5px}' +
      '.section-heading:has(.clear-history-button){gap:8px}.section-heading:has(.clear-history-button) h2{font-size:22px}' +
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

    function phoneDetails() {
      const hint = document.querySelector('.server-bar .server-hint');
      if (hint?.textContent === 'Buffering or not playing? Switch servers.') hint.textContent = 'Switch if playback stalls';
      if (hint?.textContent === 'Not playing? Try another server, or switch Sub/Dub.') hint.textContent = 'Try another server or audio';
      const recent = document.querySelector('.continue-shelf h2');
      if (recent) for (const node of recent.childNodes) {
        if (node.nodeType === 3 && node.nodeValue.trim() === 'Continue Watching') node.nodeValue = 'Recently opened';
      }
      const heading = document.querySelector('.watch-page .detail-main h1');
      const back = document.querySelector('.watch-page .back-button');
      if (heading && back) {
        let title = document.querySelector('.watch-page .im-phone-title');
        if (!title) {
          title = document.createElement('span');
          title.className = 'im-phone-title';
          title.setAttribute('aria-hidden','true');
          title.append(document.createElement('span'), document.createElement('small'));
          back.insertAdjacentElement('afterend',title);
        }
        const episode = Array.from(document.querySelectorAll('.episode-controls select'),
          field => field.selectedOptions[0]?.textContent).filter(Boolean).join(' · ');
        if (title.firstChild.textContent !== heading.textContent) title.firstChild.textContent = heading.textContent;
        if (title.lastChild.textContent !== episode) title.lastChild.textContent = episode;
      }
      const tag = document.querySelector('.watch-page .history-tag');
      if (tag) for (const node of tag.childNodes) {
        if (node.nodeType === 3 && /Watched/.test(node.nodeValue)) node.nodeValue = node.nodeValue.replace('Watched','Opened');
      }
      window.__imHistoryCards();
    }
    function ensurePhoneSearchUi() {
      phoneDetails();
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
          'width:44px;height:44px;margin-block:-6px;order:1;' +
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
      window.__imRefreshHistory = schedulePhoneSearchUi;
      ensurePhoneSearchUi();
      document.addEventListener('change', schedulePhoneSearchUi, true);
      // A server tap below the landscape player can otherwise leave only
      // a sliver of the new video visible. Keep automatic recovery hands-off.
      document.addEventListener('click', event => {
        if (!event.isTrusted || window.innerHeight > 500 || window.innerWidth <= window.innerHeight ||
            !event.target.closest?.('.watch-page .server-bar button[role="radio"]')) return;
        requestAnimationFrame(() => {
          if (inFullscreen || document.fullscreenElement || document.webkitFullscreenElement) return;
          const player = document.querySelector('.watch-page .player-shell .player');
          if (player) player.scrollIntoView({block:'start',behavior:'instant'});
        });
      }, true);
      if (document.body) {
        new MutationObserver(schedulePhoneSearchUi).observe(document.body, { childList: true, subtree: true });
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootPhoneSearch);
    else bootPhoneSearch();
  }
})();
