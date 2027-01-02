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

  // CineSrc saves a device default even when only the text color changed.
  function hasCinePosition(lift, explicit) {
    return Number.isFinite(lift) && (![100,-25].includes(lift) || explicit === String(lift));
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
    const partial = item => item.forced ||
      /\b(?:forced|foreign (?:parts?|dialogue|only)|signs? ?(?:only|(?:and ?)?songs?)|songs? ?(?:only|(?:and ?)?signs?)|commentary|partial|trailer$)\b/.test(stem(item.name));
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

  // CineSrc rejects headerless minute timestamps, short fractions and SRT
  // files with a single hour digit. Repair only complete, recognizable cues.
  function repairCineCaptions(text) {
    if (!text || text.length > 2000000 || text.trimStart().startsWith('WEBVTT') ||
        /\d\d:\d\d:\d\d[,.]\d{3}\s+-->\s+\d\d:\d\d:\d\d[,.]\d{3}/.test(text)) return null;
    const cues = [];
    function time(value) {
      const m = /^(?:(\d{1,2}):)?([0-5]\d):([0-5]\d)[,.](\d{1,3})$/.exec(value);
      if (m) return (m[1] || '0').padStart(2,'0') + ':' + m[2] + ':' + m[3] + '.' + m[4].padEnd(3,'0');
    }
    for (const block of text.trim().replace(/\r\n?/g,'\n').split(/\n(?:[ \t]*\n)+/)) {
      const lines = block.split('\n');
      if (/^\d+$/.test(lines[0].trim())) lines.shift();
      const range = lines.shift()?.split('-->');
      if (range?.length !== 2 || !lines.length || lines.some(line => line.includes('-->'))) return null;
      const start = time(range[0].trim()), end = time(range[1].trim());
      if (!start || !end || end <= start) return null;
      cues.push(start + ' --> ' + end + '\n' + lines.join('\n'));
    }
    return 'WEBVTT\n\n' + cues.join('\n\n') + '\n';
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      hasCinePosition,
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
      repairCineCaptions,
      containsDeep
    };
  }

  if (typeof window === 'undefined' || !window.document) return;
  if (window.__imGestures) return;
  window.__imGestures = true;

  // No popups from any frame.
  try { Object.defineProperty(window, 'open', { value: () => null, writable: false, configurable: false }); }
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
  const vidFast = (host === 'player.vidfast.vc' || host === 'vidfast.vc') && window !== window.top;
  const inKeepFast = window !== window.top && Array.from(location.ancestorOrigins || []).includes('https://keepfast.st');
  const vidFastRoot = ':is([data-vf-player],.vf-player)';
  if (vidFast) {
    // Avoid a second Play screen during autoplay. Keep the loader and
    // errors visible, and return manual controls if autoplay doesn't start.
    hideCss.textContent += 'html:not(.im-started):not(.im-vf-manual) ' + vidFastRoot + ' ' +
      ':is(.vf-controls,.vf-center-play){display:none!important}';
    if (TV) hideCss.textContent += 'html.im-fs.im-started ' + vidFastRoot +
      ' :is(.vf-control-top,.vf-center-controls,.vf-center-play,.vf-control-shelf,.vf-control-bottom,.vf-next-episode){display:none!important}' +
      ':root.im-osd-open ' + vidFastRoot + ' .vf-subtitles{transform:translateY(-25vh)!important}';
    const manual = () => document.documentElement?.classList.add('im-vf-manual');
    window.addEventListener('pointerdown', manual, {capture:true,once:true});
    setTimeout(manual, 2000);
    let vfPending = null;
    const vfWatched = new WeakSet();
    function watchVfTracks(v) {
      const list = v?.textTracks;
      if (!list?.addEventListener || vfWatched.has(list)) return;
      vfWatched.add(list);
      list.addEventListener('change', () => {
        const pending = vfPending;
        if (!pending || pending.v !== v || performance.now() > pending.until || captionSessions.get(v)?.applying) return;
        const tracks = getTracks(v);
        const active = tracks[activeTrackIndex(tracks, true) - 1];
        let stored = '';
        try { stored = localStorage.getItem('language') || ''; } catch (err) {}
        const activeChanged = !!active && active !== pending.beforeActive;
        const storedChanged = !!stored && stored !== pending.beforeStored;
        if (!activeChanged && !storedChanged) return;
        vfPending = null;
        const track = (activeChanged && active) || (storedChanged ? {language: stored, label: pending.label} : null);
        if (track) rememberCaptions(v, track);
      });
    }
    window.addEventListener('click', e => {
      const item = e.target?.closest?.('.vf-menu-item,[role="menuitem"],[role="menuitemradio"]');
      const dialog = item?.closest?.('[role="dialog"]');
      if (!item || !dialog || item.classList?.contains('vf-menu-back')) return;
      const headText = (dialog.querySelector?.('.vf-menu-back')?.textContent || dialog.firstElementChild?.textContent || '').trim();
      if (/^(?:Settings|Playback speed|Audio|Quality|Aspect ratio|Customize|Servers?|Source)\b/i.test(headText)) return;
      const label = item.textContent.trim();
      if (!label || /^(?:Customize|Upload Subtitles|OpenSubtitles)$/i.test(label)) return;
      const v = activeVideo() || document.querySelector('video');
      if (!v || captionSessions.get(v)?.applying) return;
      if (/^Turn off subtitles$/i.test(label) || (/^Off$/i.test(label) && /^Subtitles\b/i.test(headText))) {
        vfPending = null;
        rememberCaptions(v, null);
        return;
      }
      watchVfTracks(v);
      const beforeTracks = getTracks(v);
      const beforeActive = beforeTracks[activeTrackIndex(beforeTracks, true) - 1];
      let beforeStored = '';
      try { beforeStored = localStorage.getItem('language') || ''; } catch (err) {}
      const pending = vfPending = {v, beforeActive, beforeStored, label, until: performance.now() + 8000};
      const directCode = /^Subtitles\b/i.test(headText) ? captionCode(label) :
        item.getAttribute?.('role') === 'menuitemradio' ? captionCode(headText) : '';
      setTimeout(() => {
        if (vfPending !== pending || captionSessions.get(v)?.applying) return;
        const tracks = getTracks(v);
        const active = tracks[activeTrackIndex(tracks, true) - 1];
        let stored = '';
        try { stored = localStorage.getItem('language') || ''; } catch (err) {}
        const activeChanged = !!active && active !== beforeActive;
        const storedChanged = !!stored && stored !== beforeStored;
        if (!activeChanged && !storedChanged && !directCode) return;
        vfPending = null;
        const track = (activeChanged && active) || (storedChanged ? {language: stored, label} : null) ||
          (directCode ? {language: directCode, label} : null);
        if (track) rememberCaptions(v, track);
      }, 150);
    }, true);
  }
  if (host === 'web.nxsha.app') {
    hideCss.textContent += '.im-restore-cc aside[aria-label="Subtitles"],.im-restore-cc aside[aria-label="Subtitle Appearance"]' +
      '{opacity:0!important;pointer-events:none!important}';
  }
  // HiAnime delegates these two local seeks to a document click handler.
  // Their inert link must not navigate, but the click must reach that handler.
  function megaSeek(link) {
    return host === 'megaplay.buzz' && link.getAttribute('href') === 'javascript:;' &&
      !link.hasAttribute('target') && !link.hasAttribute('download') &&
      link.matches('#megaplay-player #overlay-control-megaplay a:is(#skip-intro-megaplay,#skip-outro-megaplay)');
  }
  let protectShadow, formPolicy;
  if (window !== window.top && host !== 'intomovies.vercel.app') {
    // An outbound link over the controls can eat the first tap even when the
    // navigation fails. Keep local controls and blob/data downloads usable.
    const adBoxes = '[data-ad-slot],[data-ad-client],[data-ad-zone],' +
      '.ad-overlay,.ads-overlay,.ad-banner,.ad-container,.popunder,.popunder-overlay';
    const hiddenAds = adBoxes + ',' +
      'a[href][target="_blank" i]:not([download]),a[href][target="_top" i],a[href][target="_parent" i],' +
      'a[href^="https://" i]:not([href^="' + location.origin + '/" i]),' +
      'a[href^="//"]:not([href^="//' + location.host + '/" i]),a[href^="http://" i],' +
      'a[rel~="sponsored" i],ins.adsbygoogle,' +
      'iframe[title="Advertisement" i],iframe[title="Player layer" i],iframe[id^="google_ads_iframe"]';
    const adCss = hiddenAds + '{display:none!important;pointer-events:none!important}';
    hideCss.textContent += adCss;

    // A hidden modal still blocks input. Watch open dialogs for late ad
    // markers inside them and on ancestors, including slots and shadow hosts.
    const roots = new WeakMap();
    function parentOf(el) {
      if (el.assignedSlot) return el.assignedSlot;
      // A closed shadow root conceals assignedSlot from its light DOM children.
      const root = roots.get(el.parentNode);
      if (root?.mode === 'closed') {
        for (const slot of root.querySelectorAll('slot')) {
          if (slot.assignedNodes().includes(el)) return slot;
        }
      }
      return el.parentNode || el.host;
    }
    const watched = new Map();
    const attrs = ['class','data-ad-slot','data-ad-client','data-ad-zone','slot','name','title','id','rel','href','target','download'];
    // Follow simple wrappers only. A modal with other controls or text is not
    // an ad-only modal, even if the provider also places an ad inside it.
    function adOnly(el, watcher) {
      if (!el.children.length || Array.from(el.childNodes || []).some(n => n.nodeType === 3 && n.textContent.trim())) return false;
      return Array.from(el.children).every(child => {
        watcher.observe(child, {childList:true, attributeFilter:attrs});
        if (child.matches?.(hiddenAds)) return true;
        return ['DIV','SECTION','SPAN'].includes(child.tagName) && adOnly(child, watcher);
      });
    }
    const watchDialog = dialog => {
      if (dialog.tagName !== 'DIALOG' || !dialog.open || watched.has(dialog)) return;
      const watcher = new MutationObserver(check);
      let pending;
      function check() {
        watcher.disconnect();
        watched.delete(dialog);
        if (!dialog.open || !dialog.isConnected) {
          clearTimeout(pending);
          return;
        }
        for (let el = dialog; el && el !== document; el = parentOf(el)) {
          if (el.matches?.(hiddenAds)) {
            clearTimeout(pending);
            watcher.disconnect();
            dialog.close();
            return;
          }
          // Rebuild after a move, or disconnect when the dialog is removed.
          watcher.observe(el, {childList:true, attributeFilter:['open', ...attrs]});
        }
        // Settings can mount their controls just after an ad placeholder.
        // Give the player a moment to finish rendering, then check again.
        if (!adOnly(dialog, watcher)) {
          clearTimeout(pending);
          pending = null;
        } else if (!pending) {
          pending = setTimeout(() => {
            pending = null;
            if (dialog.open && dialog.isConnected && adOnly(dialog, watcher)) dialog.close();
          }, 150);
        }
        watched.set(dialog, check);
      }
      check();
    };
    const dialogs = new MutationObserver(changes => {
      for (const change of changes) watchDialog(change.target);
    });
    const watchDialogs = root => {
      dialogs.observe(root, {subtree:true, attributes:true, attributeFilter:['open']});
      for (const dialog of root.querySelectorAll('dialog[open]')) watchDialog(dialog);
    };
    watchDialogs(document);

    // innerHTML redraws remove injected styles. Watch only the root's direct
    // children, without scanning the whole player on each control update.
    const guarded = new WeakSet();
    protectShadow = root => {
      if (guarded.has(root)) return;
      guarded.add(root);
      roots.set(root.host, root);
      root.addEventListener('slotchange', () => {
        for (const check of Array.from(watched.values())) check();
      });
      watchDialogs(root);
      const style = document.createElement('style');
      style.textContent = adCss;
      root.appendChild(style);
      new MutationObserver(() => {
        if (style.parentNode !== root) root.appendChild(style);
      }).observe(root, {childList:true});
    };
    // Attaching a root to an existing host triggers no DOM mutation. Let the
    // component finish its initial render before adding our style.
    const attach = window.Element?.prototype.attachShadow;
    if (attach) window.Element.prototype.attachShadow = function(init) {
      const root = attach.call(this, init);
      // An already queued mutation may report a slotted modal before our
      // style task runs. Its closed root must be discoverable immediately.
      roots.set(this, root);
      Promise.resolve().then(() => protectShadow(root));
      return root;
    };

    // VidSrc's KeepFast fallback inserts an ad next to the real #pf iframe.
    // Disconnect it before it can run scripts, request focus or report media.
    if (host === 'keepfast.st') {
      new MutationObserver(changes => {
        for (const change of changes) for (const node of change.addedNodes) {
          if (node.tagName === 'IFRAME' && (node.id === 'ly' || node.title === 'Player layer')) node.remove();
        }
      }).observe(document, {childList:true, subtree:true});
    }

    // The inner KeepFast player can acquire a full-size ad iframe before
    // the first playing event. It sits above a randomly named DIV, directly
    // over the real video. Check that exact stack without querying the ad.
    if (inKeepFast) {
      let stream;
      const removed = new WeakMap();
      const keepFastVideo = 'media-player media-provider video,#vl-player video,.vl-player video';
      // The VL ad loads while its wrapper is still offscreen. Block the
      // known wrapper before paint, then disconnect it without waiting for
      // its animation or a pause. Leave containers with player controls alone.
      const vlAd = 'div:is(.D1BnW,#D1BnW) div.notranslate';
      hideCss.textContent += vlAd + ':has(>iframe:only-child){display:none!important;pointer-events:none!important}' +
        'body>div[style*="2147483647"]:has(>iframe:only-child:is(:not([src]),[src=""])){display:none!important;pointer-events:none!important}';
      function discardAdSlot(slot) {
        let cover = slot;
        for (let i=0;i<2;i++) {
          const parent = cover.parentElement;
          if (parent?.tagName !== 'DIV' || parent.childElementCount !== 1 || parent.textContent.trim()) break;
          cover = parent;
        }
        cover.remove();
      }
      function inspectCover() {
        const v = document.querySelector(keepFastVideo);
        for (const ad of document.querySelectorAll(vlAd + '>iframe:only-child')) {
          discardAdSlot(ad.parentElement);
          if (v) removed.set(v,{at:performance.now()});
        }
        for (const box of document.querySelectorAll('body>div[style*="2147483647"]')) {
          const adFrame = box.childElementCount === 1 && box.firstElementChild?.tagName === 'IFRAME' ? box.firstElementChild : null;
          if (adFrame && !adFrame.getAttribute('src') && !box.hasAttribute('role') &&
              !box.querySelector('video,audio,media-player,button,input,form,[role],[contenteditable]')) {
            box.remove();
            if (v) removed.set(v,{at:performance.now()});
          }
        }
        if (!v || v.ended || document.hidden) return;
        const r = v.getBoundingClientRect();
        if (r.width < 120 || r.height < 75) return;
        // A replacement ad can reuse the original DIV. Include that DIV
        // in the hit test, then restore touch access to the video.
        const previous = removed.get(v)?.slot;
        previous?.setAttribute('data-im-inspect','');
        const stack = document.elementsFromPoint(r.left+r.width/2,r.top+r.height/2);
        previous?.removeAttribute('data-im-inspect');
        const [frame,slot] = stack;
        if (frame?.tagName !== 'IFRAME' || slot?.tagName !== 'DIV' || slot.hasAttribute('role') ||
            slot.querySelector('video,audio,media-player,button,input,form,[role],[contenteditable]')) return;
        const sibling = stack[2] === v && frame.parentElement === document.body &&
          slot.parentElement === document.body && [slot.id,...slot.classList].some(name=>/^[a-z0-9]{7}$/.test(name));
        // Some episodes use the VL player. Its ad is the sole child of
        // a notranslate container, inside two wrappers above the video.
        const nested = v.closest('#vl-player,.vl-player') && frame.parentElement === slot &&
          slot.classList.contains('notranslate') && slot.childElementCount === 1 &&
          stack.indexOf(v) >= 2 && stack.indexOf(v) <= 4;
        if (!sibling && !nested) return;
        const box = frame.getBoundingClientRect();
        if (Math.min(box.right,r.right)-Math.max(box.left,r.left) < r.width*.8 ||
            Math.min(box.bottom,r.bottom)-Math.max(box.top,r.top) < r.height*.8) return;
        if (nested) {
          discardAdSlot(slot);
        } else {
          frame.remove();
          slot.setAttribute('data-im-filtered','');
        }
        removed.set(v,{at:performance.now(),slot:sibling ? slot : null});
      }
      hideCss.textContent += 'body>div[data-im-filtered]:not([data-im-inspect]){pointer-events:none!important}';
      let queued = false;
      new MutationObserver(records=>{
        if (!records.some(rec=>rec.target.tagName === 'IFRAME' || rec.target === document.body ||
            rec.target.matches?.('div.notranslate,div.D1BnW,div#D1BnW') ||
            Array.from(rec.addedNodes).some(n=>n.tagName === 'IFRAME' || n.tagName === 'VIDEO' ||
              n.tagName === 'DIV' && n.querySelector('div.notranslate>iframe')))) return;
        inspectCover();
        if (!queued) {
          queued = true;
          requestAnimationFrame(()=>{queued = false; inspectCover();});
        }
      }).observe(document,{childList:true,subtree:true,attributeFilter:['hidden','class','style','id']});
      window.addEventListener('playing',e=>{
        const v = e.target;
        if (v.tagName !== 'VIDEO' || !v.matches(keepFastVideo)) return;
        if (stream?.video !== v || stream.src !== v.currentSrc || stream.object !== v.srcObject) {
          stream = {video:v,src:v.currentSrc,object:v.srcObject,start:performance.now()};
        }
        inspectCover();
      },true);

      // Recover once only when the overlay interrupted startup. A gesture,
      // remote command or background transition cancels recovery.
      const cancel = () => { if (stream) stream.cancelled = true; };
      for (const type of ['pointerdown','touchstart','keydown','visibilitychange','pagehide']) {
        window.addEventListener(type,cancel,true);
      }
      window.addEventListener('message',e=>{
        if (e.source === window.parent && (e.data?.imMedia || e.data?.imTvKey || e.data?.imBackRequest)) cancel();
      });
      window.addEventListener('pause',e=>{
        const s = stream, v = e.target;
        if (v !== s?.video) return;
        const pause = performance.now();
        inspectCover();
        requestAnimationFrame(()=>{
          if (s !== stream || !v.paused) return;
          inspectCover();
          const cover = removed.get(v)?.at;
          if (cover == null || s.cancelled || pause-s.start > 12000 || performance.now()-pause > 600 ||
              (Math.abs(cover-pause) > 300 && !(cover <= s.start && s.start-cover < 4000 && pause-s.start < 500)) ||
              !v.isConnected || v.ended || v.error || v.seeking || document.hidden || pipMode !== 'off' ||
              v.currentSrc !== s.src || v.srcObject !== s.object || playbackTarget() !== v) return;
          s.cancelled = true;
          v.play().catch(()=>{});
        });
      },true);
    }

    // Hidden forms can call submit() directly without dispatching a submit event.
    formPolicy = document.createElement('meta');
    formPolicy.httpEquiv = 'Content-Security-Policy';
    formPolicy.content = "form-action 'self'";
    const blockRedirect = event => {
      const selector = 'a[href],area[href]';
      const link = event.composedPath?.()[0]?.closest?.(selector) || event.target?.closest?.(selector);
      if (!link || link.protocol === 'blob:' || link.protocol === 'data:') return;
      if (megaSeek(link)) {
        if (event.type === 'click' || event.type === 'auxclick') event.preventDefault();
        return;
      }
      if (link.origin === location.origin && !/^_(blank|top|parent)$/i.test(link.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    for (const type of ['pointerdown','mousedown','click','auxclick']) {
      window.addEventListener(type, blockRedirect, true);
    }
  }
  const cineSrc = host === 'cinesrc.st' || host.endsWith('.cinesrc.st');
  if ((host === 'vidnest.org' || host === 'vidnest.fun') &&
      /^\/animepahe\/\d+\/\d+\/(?:sub|dub)\/?$/.test(location.pathname)) {
    // Artplayer reads the showing TextTrack to render its own subtitles.
    // Suppress the browser copy only while Artplayer has a line on screen.
    const layer = '.art-video-player.art-subtitle-show:has(.art-subtitle .art-subtitle-line) video';
    hideCss.textContent += layer + '::-webkit-media-text-track-container{display:none!important}' +
      layer + '::cue{color:transparent!important;background:transparent!important;text-shadow:none!important}';
  }
  if (cineSrc && window !== window.top && window.Response?.prototype.text) {
    // CineSrc reads the chosen file as text before it creates a track.
    // Keep fetch, cancellation and the player's own subtitle selection intact.
    const read = window.Response.prototype.text;
    window.Response.prototype.text = async function() {
      const text = await read.call(this);
      if (!this.ok || !this.url) return text;
      const type = (this.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (type === 'text/html' || type === 'application/json') return text;
      if (type !== 'text/vtt' && type !== 'application/x-subrip' &&
          !/\.(srt|vtt)$/i.test(this.url.split(/[?#]/,1)[0])) return text;
      return repairCineCaptions(text) ?? text;
    };
  }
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
      'media-captions.vds-captions[aria-hidden="true"],[data-media-captions][aria-hidden="true"]{display:none!important}' +
      '#player.jw.im-cc-background .jw-subs span{background-color:var(--im-cc-background)}' +
      '#player.jw.im-cc-shadow .jw-subs{text-shadow:var(--im-cc-shadow)}' +
      '.im-session-captions{position:absolute;inset:auto 4% max(2.5vh,6px);text-align:center;' +
      'pointer-events:none;white-space:pre-line;color:white;font:600 clamp(16px,4.3vh,42px)/1.25 sans-serif;' +
      'text-shadow:0 1px 3px black,0 0 5px black;z-index:15;overflow-wrap:anywhere}' +
      '#player.jw.show-ui .im-session-captions{bottom:min(82px,18vh)}' +
      'html.im-fs .im-session-captions{bottom:var(--im-cc-edge)!important}' +
      '.im-vid-language{position:absolute;z-index:25;left:12px;top:12px;max-width:50%;padding:8px;' +
      'font:600 14px sans-serif;background:#121922ed;color:white;border:1px solid #ffffff50;border-radius:7px}' +
      'html.im-fs #player.jw .jw-subs{bottom:max(var(--im-cc-edge),var(--im-cc-lift,0px))!important;top:auto!important;' +
      'margin-bottom:0!important;transform:none!important;left:0!important;right:0!important;text-align:center!important}';
    if (!TV) hideCss.textContent +=
      'html.im-fs:not(.im-cine-style){--subtitle-lift:0px!important}' +
      'html.im-fs [style*="--subtitle-overlay-bottom"]>div,html.im-fs .plyr__captions,' +
      'html.im-fs .jw-captions,html.im-fs .shaka-text-container,html.im-fs :is([data-media-captions],.vds-captions){' +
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
        savedPosition = hasCustomized && hasCinePosition(settings.textLift,localStorage.getItem('im-cine-position'));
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
      ':root:not(.im-cine-position){--subtitle-lift:0px!important}' +
      'html.im-fs.im-cine-position [style*="--subtitle-overlay-bottom"]>div{' +
      'bottom:max(var(--im-cc-edge),var(--subtitle-lift,0px))!important}';
    if (TV) {
      hideCss.textContent +=
        '.im-cine-cc .notflix-settings-menu{opacity:0!important;pointer-events:none!important}' +
        '[style*="--subtitle-overlay-bottom"]>div{bottom:2.5vh!important;top:auto!important;margin-bottom:0!important;transform:none!important}' +
        ':root.im-osd-open [style*="--subtitle-overlay-bottom"]>div{bottom:25vh!important}';
      if (!hasCustomized) {
        hideCss.textContent +=
          ':root:not(.im-cine-style){--subtitle-glass-font-size:clamp(1.4rem,4.5vh,3.2rem)!important;' +
          '--subtitle-font-size-preferred:2.5vw!important;--subtitle-font-size-max:3.2rem!important}';
      }
    } else {
      // The first child contains dialogue. Leave explicitly positioned
      // signs alone. The inline player has no fullscreen visibility relay.
      hideCss.textContent +=
        'html:not(.im-fs) media-controller:not([userinactive]):not([user-inactive]){--im-cine-clearance:min(80px,16vh)}' +
        'html:not(.im-fs) [style*="--subtitle-overlay-bottom"]>div:first-child{' +
        'bottom:max(4px,2.5vh,var(--im-cine-clearance,0px),var(--subtitle-lift,0px))!important}' +
        'html.im-fs.im-controls-open .notflix-controller{--im-cc-edge:max(min(108px,18vh),env(safe-area-inset-bottom,0px))}' +
        '@media (max-width:500px){:root:not(.im-cine-style){--subtitle-glass-font-size:clamp(0.95rem,3.8vw,1.25rem)!important}}';
      document.addEventListener('input', e => {
        if (e.target.closest?.('.notflix-settings-body [data-slot="slider"]')) {
          document.documentElement.classList.add('im-cine-style');
        }
      }, true);
    }
  }
  // In TV fullscreen, replace built-in mouse/touch bars with our Netflix OSD, pin Video.js/native
  // subtitles to the very bottom-center, and highlight Skip Intro so OK clicks it directly.
  if (TV && host !== 'intomovies.vercel.app') {
    // The outer VidSrc server strip and the inner transport bar otherwise
    // wake independently of the TV remote overlay.
    if (/^(?:[\w-]+\.)*vidsrc\.(to|sh)$/.test(host)) {
      hideCss.textContent += 'html.im-fs #vs-bar{display:none!important}';
    }
    if (host === 'keepfast.st') {
      hideCss.textContent += 'html.im-fs :is(#sv,#sh,#pk,#nx){display:none!important}';
    }
    if (inKeepFast) {
      hideCss.textContent += 'html.im-fs :is(#r.resume,.snd){display:none!important}' +
        'html.im-fs #player.player.layout-labeled>:is(.top-bar,.bottom-bar,.center-toggle,.panel){display:none!important}';
    }
    if (inKeepFast || host === 'vidrock.net') {
      hideCss.textContent += 'html.im-fs #root .relative>:is(.top-3.right-3,.bottom-0.left-0):has(button){display:none!important}';
    }
    hideCss.textContent +=
      'html.im-fs #player.jw:not(.landing) :is(.jw-controls,.jw-center,.jw-gradient,.jw-menu),' +
      'html.im-fs [data-media-player] :is([data-media-controls],media-controls,.vds-controls),' +
      'html.im-fs [data-media-player]>:is([role="group"],[class*="video-layout_controls__"]):not(.im-osd),' +
      'html.im-fs [data-media-player]>div:not(.im-osd):has(>[class*="_cluster_"]),' +
      'html.im-fs [data-media-player]>div:not(.im-osd):has(>button[aria-label^="Seek "]),' +
      'html.im-fs [class*="Controls-module__"][class*="__controls"],' +
      'html.im-fs .vidy-container :is(.pointer-events-auto,button):not(.im-sound-btn):not(.im-osd):not(.im-osd *):not(.im-skip-hl),' +
      'html.im-fs .vc-player .ui-overlay,' +
      'html.im-fs .vl-player>:is(.cz-titlebar,.bottom-0:has(button)){display:none!important}' +
      'html.im-fs .cinematic-player .controls-bg-target,' +
      '.im-cine-cc aside[aria-label="Subtitles"],.im-cine-cc aside[aria-label="Subtitle Appearance"]' +
      '{opacity:0!important;pointer-events:none!important}' +
      'html.im-fs .notflix-controlbar,html.im-fs media-control-bar,html.im-fs .vjs-control-bar,' +
      'html.im-fs .notflix-center-btn,html.im-fs .art-video-player .art-bottom,' +
      'html.im-fs .plyr .plyr__controls,' +
      'html.im-fs.im-started .art-video-player .art-state,' +
      'html.im-fs.im-started .plyr .plyr__control--overlaid{display:none!important}' +
      (host === 'web.nxsha.app' ? '' : 'video::-webkit-media-text-track-container{transform:none!important}') +
      ':root.im-osd-open video::-webkit-media-text-track-container{transform:translateY(-25vh)!important}' +
      ':root.im-osd-open .jw-captions,:root.im-osd-open :is([data-media-captions],.vds-captions){bottom:25vh!important}' +
      ':root.im-osd-open [data-media-player] :is([class*="captions_captions__"],[class*="_captions_"]){bottom:25vh!important}' +
      ':root.im-osd-open [class*="VideoLayout-module__"][class*="__captions"]{bottom:25vh!important}' +
      '.video-js .vjs-text-track-display{inset:0 0 2.5vh!important;bottom:2.5vh!important}' +
      ':root.im-osd-open .video-js .vjs-text-track-display{inset:0 0 25vh!important;bottom:25vh!important}' +
      '.im-skip-hl{outline:4px solid #fff!important;outline-offset:4px!important;' +
      'box-shadow:0 0 0 8px rgba(41,151,255,0.92),0 10px 28px rgba(0,0,0,0.85)!important;' +
      'transform:scale(1.08)!important;z-index:2147483645!important}';
  }

  hideCss.textContent +=
    '@keyframes im-intro-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}' +
    '.im-intro-relative{position:relative!important}' +
    '.im-intro-countdown::after{content:"";position:absolute;pointer-events:none;left:0;right:0;bottom:0;' +
    'height:4px;border-radius:2px;background:#71caff;box-shadow:0 0 3px #072145;' +
    'transform-origin:left;animation:im-intro-fill 5s linear both}';

  // Next.js hydrates <html> as its React root, which can drop styles injected into <html> before
  // <head> existed. Keep hideCss inside <head> and re-attach if hydration removes it.
  let headObserver = null;
  function ensureStyle() {
    const head = document.head;
    if (!head) return;
    if (hideCss.parentNode !== head) head.appendChild(hideCss);
    if (formPolicy && formPolicy.parentNode !== head) head.appendChild(formPolicy);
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
    protectShadow?.(sr);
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
      badge.style.left = side === 'L' ? '22%' : side === 'R' ? 'auto' : '50%';
      badge.style.right = side === 'R' ? '22%' : 'auto';
      badge.style.transform = side === 'L' || side === 'R' ? 'translateY(-50%)' : 'translate(-50%,-50%)';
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
    if (typeof sticky === 'number') hideTimer = setTimeout(hide, sticky);
    else if (!sticky) hideTimer = setTimeout(hide, 650);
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
    if (TV && vidFast && v.paused && v.readyState < 2 && !startedStreams.has(v) && pressLandingPlay()) return;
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

  function vidstackTracks(v) {
    const mp = v.closest?.('media-player, [data-media-player]');
    const list = mp?.textTracks;
    if (!list || list === v.textTracks || !list.length) return null;
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!t.kind || t.kind === 'subtitles' || t.kind === 'captions') out.push(t);
    }
    if (!out.length) return null;
    out.vidstack = true;
    out.select = index => {
      if (!index) {
        try { mp.remoteControl?.disableCaptions?.(); } catch (e) {}
        for (let i = 0; i < out.length; i++) {
          try { out[i].mode = 'disabled'; } catch (e) {}
        }
        return;
      }
      const target = out[index - 1];
      const rawIndex = target ? Array.prototype.indexOf.call(list, target) : -1;
      if (rawIndex >= 0 && typeof mp.remoteControl?.changeTextTrackMode === 'function') {
        try { mp.remoteControl.changeTextTrackMode(rawIndex, 'showing'); } catch (e) {}
      }
      if (!target || target.mode !== 'showing') {
        for (let i = 0; i < out.length; i++) {
          try { out[i].mode = (i === index - 1) ? 'showing' : 'disabled'; } catch (e) {}
        }
      }
    };
    return out;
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
    const rows = [{label:'Off', button:null, selected:!selected && !tracks.appCaption}];
    if (picker.languages) {
      tracks.forEach(t => rows.push({label:t.label, button:t.option, selected:tracks.appCaption ?
        captionLanguageMatches(t.language,tracks.appCaption) : t.mode === 'showing'}));
      picker.heading = 'Subtitle language';
    } else {
      versions.forEach((button, i) => rows.push({button, label:releaseName(button,i),
        selected:!tracks.appCaption && selected && button.classList.contains('active')}));
      const label = language ? language.label.split(' — ')[0] : 'Subtitles';
      picker.heading = label + (versions.length ? '  ·  ' + versions.length +
        (versions.length === 1 ? ' version' : ' versions') :
        performance.now() < picker.deadline ? '  ·  Loading…' : '  ·  No versions found');
      if (tracks.appCaption) picker.heading = languageName(tracks.appCaption) + '  ·  App subtitles';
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
        } else if (performance.now() >= picker.deadline &&
            !tracks.panel.querySelectorAll('.jw-results .jw-result').length &&
            !(window.__JW?.video === picker.v && window.__JW.state?.currentCues?.length)) {
          // A checked language can outlive a failed search. Let OK retry
          // only after the search settled and left no selectable files.
          tracks.select(osdState.ccIndex,true);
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
      if (picker.v.paused) show('Paused · Press OK to play', null, 2800);
    }
  }

  function getTracks(v) {
    const provider = TV && v && vidSrcTracks(v);
    if (provider) return provider;
    const jw = v && jwTracks(v);
    if (jw) return jw;
    const vs = v && vidstackTracks(v);
    if (vs) return vs;
    if (!v || !v.textTracks) return [];
    const out = [];
    for (let i = 0; i < v.textTracks.length; i++) {
      const t = v.textTracks[i];
      if (appCaptionTracks.has(t)) continue;
      if (!t.kind || t.kind === 'subtitles' || t.kind === 'captions') out.push(t);
    }
    return out;
  }

  // A plain <video> can preload a hidden track without drawing its cues.
  // Preserve hidden mode only for players that draw their own captions.
  function usesCustomCaptions(v, tracks) {
    if (v._imTrackMode === 'hidden') return true;
    if (!tracks.some(t => t.mode === 'hidden')) return false;
    if (host === 'cinesrc.st' || host.endsWith('.cinesrc.st') || vidFast) return true;
    if (tracks.some(t => typeof t.oncuechange === 'function')) return true;
    const root = v.closest('.video-js, .plyr, .jwplayer, .vf-player, [data-vf-player]') || v.parentElement;
    return !!(root && root.querySelector('.vjs-text-track-display, .plyr__captions, .jw-captions, .vf-subtitles, [style*="--subtitle-overlay-bottom"]'));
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
    // VidFast keeps its active track hidden but watches for 'showing' to switch.
    const vidFastTracks = vidFast || !!v.closest?.(vidFastRoot);
    const onMode = vidFastTracks ? 'showing' : preferredTrackMode(tracks, v._imTrackMode, custom);
    if (!vidFastTracks) v._imTrackMode = onMode;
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
      // VidFast receives the caption choice in its URL. Keep original
      // audio selection separate from the viewer's subtitle language.
      state = {src:v.currentSrc, object:v.srcObject, cc:cineSrc || vidFast};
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
    // A rejected startup file never reaches the video's track list. CineSrc
    // reports the error in its notification area after clearing the selection.
    const seen = new WeakSet();
    const toastSelector = '[data-sonner-toast][data-type="error"]';
    new MutationObserver(changes => {
      for (const change of changes) for (const node of change.addedNodes) {
        if (node.nodeType !== 1) continue;
        const toast = node.matches?.(toastSelector) ? node :
          node.closest?.(toastSelector) || node.querySelector?.(toastSelector);
        if (!toast || seen.has(toast)) continue;
        const title = toast.querySelector('[data-title]');
        if (title?.textContent.trim() !== 'Unsupported or malformed subtitle response') continue;
        seen.add(toast);
        const v = playbackTarget();
        if (v?.tagName === 'VIDEO') retryCineCaptions(v, title);
      }
    }).observe(document, {childList:true, subtree:true});

    // Wave movies have a separate language list, release list and Customize
    // panel. The player commits color, scale and sync after the input event.
    function movieChoice(event) {
      const target = event.target?.closest?.('button,input');
      if (!cinePicker && event.type === 'click' && target?.getAttribute?.('aria-label') === 'Subtitle settings') {
        const v = target.closest('media-controller')?.querySelector('video') || playbackTarget();
        const session = captionSessions.get(v);
        if (session?.applying) return;
        ++cineRequest;
        const syncDirect = () => {
          const direct = session?.direct;
          if (!direct) return;
          const openMenu = document.querySelector?.('.notflix-settings-menu:not([data-closed])');
          if (openMenu) {
            const lists = openMenu.querySelectorAll?.('.notflix-settings-body [data-lenis-prevent]') || [];
            const list = Array.from(lists).find(el => !el.closest?.('[inert], [aria-hidden="true"]') &&
              el.parentElement?.querySelector?.('input[type="file"]'));
            const rows = list ? Array.from(list.querySelectorAll?.(':scope > button') || [], b => movieRow(b, true)) : [];
            if (rows.length > 1 && rows[0].label === 'Off') {
              direct.missingEnglish = !rows.some(r => captionLanguageMatches(r.language || r.label, 'en'));
            }
          }
          direct.reveal?.();
        };
        setTimeout(syncDirect, 0);
        setTimeout(syncDirect, 120);
        if (session?.retry && stopCineRetry(session,true)) {
          // The hidden dropdown is already open. Give it to the viewer
          // instead of letting another toggle close it.
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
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
          session.groupCode = row.language || '';
          if (row.multiple) return;
        } else if (!target.matches('button[aria-pressed]:not([aria-label])') || !session.group) return;
        const normLang = session.group === 'Off' ? 'off' : session.groupCode || captionCode(session.group) || session.group;
        session.waveLanguage = normLang;
        if (session.direct) {
          session.vidLanguage = normLang;
          setDirectMenu(session.direct.menu, normLang === 'off' ? 'off' : vidLanguage(v, session));
          setTimeout(() => session.direct?.reveal?.(), 0);
        }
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
          document.documentElement.classList.add('im-cine-position');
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
    const session = captionSessions.get(v);
    if (session?.retry) stopCineRetry(session);
    closeWaveRestore(session);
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
    if (languages && !picker.wave && rows.length > 1) {
      const s = captionSessions.get(picker.v);
      if (s?.direct) s.direct.missingEnglish = !rows.some(r => captionLanguageMatches(r.language || r.label, 'en'));
    }
    if (languages && !picker.restoring && !picker.wave) {
      const session = captionSessions.get(picker.v);
      if (session?.direct) {
        const appLang = vidLanguage(picker.v, session);
        const preferred = appLang && appLang !== 'off' ? appLang : '';
        const hasRow = code => rows.some(r => captionLanguageMatches(r.language || r.label, code));
        const code = (session.rendering || session.direct.failed) ? (preferred || 'en')
          : (preferred && !hasRow(preferred)) ? preferred
          : (session.direct.file?.language || 'en');
        if (code && !hasRow(code)) {
          rows.splice(1, 0, {button: null, appLanguage: code,
            label: (session.direct.failed === code ? 'Retry ' : '') + languageName(code) + ' · App',
            selected: !!session.rendering});
          if (session.rendering && rows[0]) rows[0].selected = false;
        }
      }
    }
    picker.appearance = Array.from(menu.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Customize');
    if (picker.appearance) rows.push({button:picker.appearance, label:'Timing & appearance  →'});
    return setProviderRows(picker, rows, languages);
  }

  function movieRow(button, languages) {
    const spans = Array.from(button.querySelectorAll('span'), s => s.textContent.trim()).filter(Boolean);
    const count = languages && spans.length > 1 && /^\d+$/.test(spans[spans.length - 1]) ? Number(spans.pop()) : 0;
    const raw = (languages ? spans[spans.length - 1] : spans.join(' · ')) || button.textContent.trim();
    const iso = languages && /^[a-z]{2,3}$/i.test(raw) && raw.toLowerCase() !== 'off' ? raw.toLowerCase() : '';
    const label = iso ? languageName(iso) : raw;
    const selected = languages ? !!button.querySelector('.lucide-check') :
      button.getAttribute('aria-pressed') === 'true';
    return {button, label, language: iso || undefined, selected, multiple:count > 1};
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
    if (!button && (back || !row.appLanguage)) { closeCinePicker(); return true; }
    const wasLanguages = picker.languages;
    if (!back && row.appLanguage) {
      const session = captionSession(picker.v);
      const offBtn = picker.rows[0]?.label === 'Off' && picker.rows[0].button;
      if (offBtn && (providerHasCaptions(picker.v) || (!picker.rows[0].selected && !session.rendering))) {
        if (session.direct) session.direct.native = null;
        session.applying = true;
        try { offBtn.click(); } finally { session.applying = false; }
      }
      session.waveLanguage = row.appLanguage;
      if (session.direct) session.vidLanguage = row.appLanguage;
      closeCinePicker();
      osdState.visible = false;
      rememberCaptions(picker.v, {language: row.appLanguage, label: languageName(row.appLanguage)});
      if (picker.v.paused) show('Paused · Press OK to play', null, 2800);
      return true;
    }
    if (!back && wasLanguages) { picker.group = row.label; picker.groupCode = row.language || ''; }
    if (picker.wave || (!back && row.selected && (!wasLanguages || row.label === 'Off'))) {
      if (badge?.textContent?.startsWith('Loading ')) hide();
      if (picker.wave) waveCaptions.set(picker.v, row.label);
      else if (wasLanguages && row.label === 'Off') captionSession(picker.v).waveLanguage = 'off';
      if (!row.selected) button.click();
      closeCinePicker();
      osdState.visible = false;
      rememberCaptions(picker.v, wasLanguages ? osdState.ccIndex && row : {language: picker.groupCode || undefined, label: picker.group});
      if (!row.selected && osdState.ccIndex) show('Loading ' + row.label + '…', 'R');
      else if (!back && picker.v.paused) show('Paused · Press OK to play', null, 2800);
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
          if (picker.group === 'Off') captionSession(picker.v).waveLanguage = 'off';
          rememberCaptions(picker.v, picker.group !== 'Off' && {language: picker.groupCode || undefined, label: picker.group});
          osdState.visible = false;
          if (picker.v.paused) show('Paused · Press OK to play', null, 2800);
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
    osdRoot.className = 'im-osd';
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
  // VidFast uses autoplay, with a manual TV fallback before the first frame.
  let landingPressed = false, lastLandingPress = -Infinity;
  function pressLandingPlay(automatic = false) {
    if ((!TV && !automatic) || window === window.top || !document.querySelector ||
        (automatic && (landingPressed || document.hidden))) return false;
    let button;
    if (vidFast) {
      if (automatic || document.documentElement?.classList.contains('im-started')) return false;
      document.documentElement?.classList.add('im-vf-manual');
      // The newer layout keeps a hidden center button beside a Play/Pause
      // toggle. Only press a visible, explicitly labeled Play control.
      const controls = document.querySelectorAll(vidFastRoot + ' button:is(.vf-center-play,.vf-play-button)');
      button = Array.from(controls).find(b => /^play$/i.test(b.getAttribute('aria-label')) &&
        b.getAttribute('aria-disabled') !== 'true' && isPromptVisible(b));
      if (!button) return false;
    } else {
      button = document.querySelector('#player.jw.landing button#bigPlay.jw-bigplay[aria-label="Play"]');
      if (!isPromptVisible(button)) return false;
    }
    // A loading landing page may still accept OK while it creates a new
    // player frame. Allow a deliberate retry if it never appears.
    if (performance.now() - lastLandingPress < 1500) return true;
    landingPressed = true;
    lastLandingPress = performance.now();
    button.click();
    return true;
  }

  // Resolve series numbers at the catalogue, including when the video sits
  // inside another provider frame. Anime embeds only carry episode numbers.
  function canSkipOpening(frame) {
    if (host !== 'intomovies.vercel.app' || !inWatchPlayer(frame)) return false;
    const key = playbackKey(frame.src);
    const tv = /^tv\/(\d+)\/(\d+)\/(\d+)$/.exec(key);
    const anime = /^anime\/(\d+)\/(\d+)$/.exec(key);
    const watch = new URLSearchParams(location.search).get('watch');
    if (tv) return watch === 'tv-'+tv[1] && +tv[2] > 0 && +tv[3] > 0 && (+tv[2] > 1 || +tv[3] > 1);
    return !!anime && watch === 'anime-'+anime[1] && +anime[2] > 1;
  }

  function openingControl(b) {
    if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true' || b.closest('form,[inert]')) return false;
    if (b.tagName === 'A') return b.id === 'skip-intro-megaplay' && megaSeek(b);
    if (b.closest('a,[href]') || b.form) return false;
    const label = cleanPromptLabel(b.getAttribute('aria-label') || b.textContent);
    return /^skip\s*(intro|opening|op)(?:\s*(?:\(?\d+s?\)?|now))?$/i.test(label);
  }

  let intro, introChild;
  function stopIntro() {
    if (!intro) return;
    clearTimeout(intro.timer);
    intro.port?.close();
    intro.button.classList.remove('im-intro-relative','im-intro-countdown');
    intro = null;
  }
  function introInput() {
    if (introChild) {
      const child = introChild;
      introChild = null;
      if (child.frame.contentWindow === child.source && child.frame.src === child.src &&
          performance.now()-child.start < 7000) child.source.postMessage({imIntroCancel:true},'*');
    }
    if (intro) intro.session.introSeen = true;
    stopIntro();
  }
  for (const type of ['pointerdown','pointermove','touchstart','touchmove','click','wheel','keydown']) {
    window.addEventListener(type,e=>{
      if (!e.isTrusted || (type === 'pointermove' && !e.movementX && !e.movementY && e.pointerType === 'mouse')) return;
      introInput();
    },{capture:true,passive:true});
  }
  window.addEventListener('pagehide',stopIntro);
  document.addEventListener('visibilitychange',stopIntro);
  for (const type of ['pause','seeking','waiting','ended','emptied','error']) {
    window.addEventListener(type,e=>{ if (intro?.video === e.target) stopIntro(); },true);
  }

  function introCurrent(s) {
    const v = s.video;
    return intro === s && !document.hidden && pipMode === 'off' && !osdState.visible && !childOsdOpen &&
      v.isConnected && !v.paused && !v.ended && !v.seeking && !v.error && v.readyState >= 2 &&
      s.src === v.currentSrc && s.object === v.srcObject && s.button.isConnected &&
      openingControl(s.button) && isPromptVisible(s.button) && playbackTarget() === v;
  }
  function skipOpening(s) {
    const v = s.video;
    // Use the same intro boundary as HiAnime's manual button when exposed.
    // Do not enable the provider setting that also jumps over the outro.
    if (host === 'megaplay.buzz' && s.button.id === 'skip-intro-megaplay') {
      const start = Number(window.intro?.start), end = Number(window.intro?.end);
      if (start >= 0 && start <= v.currentTime && end > v.currentTime && end < v.duration) {
        const player = jwFor(v);
        if (typeof player?.seek === 'function') {
          try { player.seek(end); return; } catch (e) {}
        }
        v.currentTime = end;
        return;
      }
    }
    s.button.click();
  }
  function checkIntro(s, finish) {
    if (!introCurrent(s)) return stopIntro();
    // Recheck the selected episode and each parent frame just before acting.
    const channel = new MessageChannel();
    s.port = channel.port1;
    s.timer = setTimeout(stopIntro,900);
    s.port.onmessage = event => {
      if (s !== intro) return;
      clearTimeout(s.timer);
      s.port.close();
      if (event.data !== true) s.session.introSeen = true;
      if (event.data !== true || !introCurrent(s)) return stopIntro();
      if (finish) {
        stopIntro();
        if (s.video.currentTime > s.at && performance.now()-s.since < 6100) skipOpening(s);
        return;
      }
      s.at = s.video.currentTime;
      s.session.introSeen = true;
      s.since = performance.now();
      if (getComputedStyle(s.button).position === 'static') s.button.classList.add('im-intro-relative');
      s.button.classList.add('im-intro-countdown');
      s.timer = setTimeout(()=>{ if (intro === s) checkIntro(s,true); },5000);
    };
    window.parent.postMessage({imIntroCheck:true,finish},'*',[channel.port2]);
  }
  function watchIntro(v, session) {
    if (intro && !introCurrent(intro)) stopIntro();
    if (intro || !session || session.introSeen || window === window.top || v.paused || v.ended ||
        v.seeking || v.readyState < 2 || osdState.visible || childOsdOpen || document.hidden || pipMode !== 'off') return;
    const root = v.getRootNode?.() || document;
    const selector = host === 'megaplay.buzz' ? '#skip-intro-megaplay' : 'button,[role="button"]';
    for (const b of root.querySelectorAll(selector)) {
      if (!openingControl(b) || !isPromptVisible(b)) continue;
      // Input cancels for this opening, even if the player rebuilds the button.
      intro = {video:v,button:b,src:v.currentSrc,object:v.srcObject,session};
      checkIntro(intro,false);
      break;
    }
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
    const session = captionSessions.get(e.target);
    if (session?.direct) syncNativeCaptions(e.target,session);
    if (session?.sessionTrack) drawSessionTrack(e.target,session);
    const now = performance.now();
    if (now - lastSkipCheck < 400) return;
    lastSkipCheck = now;
    watchIntro(e.target,session);
    if (session?.direct) findVidCaptions(e.target,session);
    reportPosition(e.target);
    if (session && shareEpisodeTrack) shareEpisodeTrack(e.target,session);
    schedulePromptScan();
  }
  function onPromptSeeked(e) {
    if (!e.target || e.target.tagName !== 'VIDEO') return;
    offscreenStarts.delete(e.target);
    const position = positions.get(e.target);
    if (position?.pending && position.deferred) position.cancelled = true;
    const session = captionSessions.get(e.target);
    if (session?.sessionTrack) drawSessionTrack(e.target,session);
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
    const url = new URL(src), path = url.pathname;
    // The current CineSrc series embed carries the episode in its query.
    const cineSeries = url.hostname === 'cinesrc.st' && /^\/embed\/(tv\/\d+)$/.exec(path);
    if (cineSeries) {
      const season = url.searchParams.get('s'), episode = url.searchParams.get('e');
      if (/^\d+$/.test(season) && /^\d+$/.test(episode)) return cineSeries[1] + '/' + season + '/' + episode;
    }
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
    window.__imVidFastSub = (src,language) => {
      const choice = language || captionPreferences(src)?.language;
      if (!choice) return 'en';
      const code = captionCode(choice);
      return code && /^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(code) ? code : '';
    };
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
    let exitTab;
    window.addEventListener('click', e => {
      if (confirming && !confirming.panel.contains(e.target)) cancelClear(false);
      const tab = e.target.closest?.('.nav-pills button,.site-header .brand');
      if ((!TV && e.target.closest?.('.watch-page .back-button')) ||
          (tab && document.querySelector('.watch-page'))) {
        // A tab change or phone Back would push a second home entry above
        // the dismissed title. Let the catalogue process popstate first.
        const url = new URL(window.location.href);
        if (!url.searchParams.has('watch')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (tab) {
          const pending = {tab};
          const leaving = !!exitTab;
          exitTab = pending;
          setTimeout(() => { if (exitTab === pending) exitTab = null; }, 2000);
          if (leaving) return;
        }
        if (window.history.state?.intomoviesWatch && window.history.length > 1) {
          window.history.back();
        } else {
          // A direct watch link has no previous catalogue entry to return to.
          url.searchParams.delete('watch');
          window.history.replaceState(null, '', url);
          window.dispatchEvent(new window.PopStateEvent('popstate'));
        }
        return;
      }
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
      // A partially rendered card may lack its title ID. Only the confirmed
      // Clear all action can remove other titles' positions and delays.
      if (!id && button !== approved) return;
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
    function captionCredit() {
      const main = document.querySelector('main');
      if (!main?.querySelector?.('.catalog') || main.querySelector('.im-subtitle-credit')) return;
      const credit = document.createElement('p');
      credit.className = 'im-subtitle-credit';
      credit.style.cssText = 'margin:32px 5%;text-align:center;color:#b7c6d8;font-size:14px;line-height:1.6';
      credit.textContent = 'This product uses the TSDB API but is not endorsed by or affiliated with TSDB. ';
      const link = document.createElement('a');
      link.href = 'https://thesubtitledb.org/';
      link.style.cssText = 'color:#acd6ff;text-decoration:underline;padding:8px 0';
      link.textContent = 'thesubtitledb.org';
      // The catalogue cannot navigate away. Keep the address available
      // without opening an external browser from the WebView.
      link.title = 'Copy subtitle source address';
      link.addEventListener('click', async event => {
        event.preventDefault();
        try {
          await navigator.clipboard.writeText(link.href);
          link.textContent = 'Address copied';
          setTimeout(()=>{link.textContent='thesubtitledb.org';},2000);
        } catch (e) { link.textContent = link.href; }
      });
      credit.appendChild(link);
      main.appendChild(credit);
    }
    window.__imHistoryCards = () => {
      captionCredit();
      // The site can unmount the watch page after an exit transition.
      // Select the requested tab once it can no longer push a watch exit.
      if (exitTab && !document.querySelector('.watch-page')) {
        const {tab} = exitTab;
        exitTab = null;
        if (tab.isConnected) {
          tab.focus({preventScroll:true});
          tab.click();
        }
      }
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
    const code = track ? captionCode(track.language || track.label) || track.language || track.label : 'off';
    chosenCaptions.set(v, code);
    if (session.waveLanguage) session.waveLanguage = code;
    if (session.direct) {
      session.vidLanguage = code;
      setDirectMenu(session.direct.menu, code === 'off' ? 'off' : vidLanguage(v, session));
    }
    queueCaptionUpdate(v,{language:true});
    if (session.sessionTrack) drawSessionTrack(v,session);
    reportPosition(v, true);
  }

  // Both switching servers and autoplay can replace a nested iframe. The
  // caption handoff is independent of runtime, playback position and pause.
  const captionSessions = new WeakMap();
  // Keep the selected, already-loaded cues in the watch page's episode
  // record. Never put dialogue, provider URLs or file names in preferences.
  let privateCaptions = false;
  if (cineSrc) document.addEventListener('change', event => {
    // A local upload can have a plain filename and the usual language code.
    if (event.target?.type === 'file' && event.target.files?.length) privateCaptions = true;
  }, true);
  const shareEpisodeTrack = window !== window.top && window.parent === window.top &&
    ['cinesrc.st','vidlink.pro','player.vidfast.vc','vidfast.vc'].includes(host) && function(v,session) {
      if (privateCaptions || !location.href || v.ended || v.currentSrc !== session.src ||
          !Number.isFinite(v.duration) || v.duration < 120 || session.waveLanguage === 'off') return;
      const tracks = Array.from(v.textTracks || []).filter(t => t.kind === 'captions' || t.kind === 'subtitles');
      const track = tracks.find(t=>t.mode === 'showing') || tracks.find(t=>t.mode === 'hidden' && t.activeCues?.length);
      if (!track?.cues?.length || track.cues.length > 6000 || /upload|local file/i.test(track.label) ||
          (session.shared === track && session.cueCount === track.cues.length) || playbackTarget() !== v) return;
      const key = playbackKey(location.href);
      if (!key.startsWith('tv/')) return;
      const language = track.language || session.waveLanguage || track.label;
      if (!language || language.length > 60) return;
      const cues = [];
      let size = 0;
      for (const cue of Array.from(track.cues)) {
        if (typeof cue.text !== 'string' || cue.endTime <= cue.startTime) continue;
        const text = cue.text.replace(/<[^>]*>/g,'').trim();
        if (!text || text.length > 1000) continue;
        if ((size += text.length) > 500000) return;
        cues.push([cue.startTime,cue.endTime,text]);
      }
      if (!cues.length) return;
      session.shared = track;
      session.cueCount = track.cues.length;
      window.parent.postMessage({imSessionTrack:{language,duration:v.duration,cues},key},'https://intomovies.vercel.app');
    };

  function validSessionTrack(file) {
    if (!file || typeof file.language !== 'string' || !file.language || file.language.length > 60 ||
        !Number.isFinite(file.duration) || file.duration < 120 || !Array.isArray(file.cues) ||
        !file.cues.length || file.cues.length > 6000) return false;
    let size = 0;
    return file.cues.every(c => Array.isArray(c) && c.length === 3 &&
      Number.isFinite(c[0]) && c[0] >= 0 && Number.isFinite(c[1]) && c[1] > c[0] &&
      typeof c[2] === 'string' && c[2].length <= 1000 && (size += c[2].length) <= 500000);
  }

  const subtitleLanguages = 'en es fr de pt it nl pl tr ru uk ar fa hi bn ta te ur id ms fil th vi ko ja zh sv da no fi el ro hu cs he'.split(' ');
  let captionNames;
  function captionNorm(value) {
    return String(value || '').trim().normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '').toLowerCase();
  }
  // Keep a provider's regional choice across both labelled menus
  // (Portuguese (BR)) and native or standalone tracks (pt-BR).
  function captionCode(value) {
    const text = String(value || '').trim();
    if (!text || text.toLowerCase() === 'off') return;
    const region = /(?:[-_]([a-z]{2})|\s+\(([a-z]{2})\))$/i.exec(text);
    const name = region ? text.slice(0,region.index) : text;
    let code = languageCode(name);
    if (!code) {
      if (!captionNames) {
        captionNames = new Map();
        for (const c of subtitleLanguages) {
          captionNames.set(captionNorm(languageName(c)), c);
          const native = captionNorm(languageName(c, c));
          if (native && !captionNames.has(native)) captionNames.set(native, c);
        }
      }
      code = captionNames.get(captionNorm(name));
    }
    if (code) return region ? code + '-' + (region[1] || region[2]).toUpperCase() : code;
  }

  function captionLanguageMatches(a,b) {
    const left = captionCode(a), right = captionCode(b);
    if (!left || !right) return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    return left === right || left.split('-')[0] === right || right.split('-')[0] === left;
  }

  function vidLanguage(v, session) {
    const value = session.vidLanguage || chosenCaptions.get(v) || session.saved?.language ||
      (fitsSession(v,session.sessionTrack) && session.sessionTrack.language) ||
      vidSrcTracks(v)?.find(t=>t.option.selected)?.language || 'en';
    if (value === 'off') return value;
    const code = captionCode(value);
    if (code && /^(?:[a-z]{2}(?:-[A-Z]{2})?|fil)$/.test(code)) return code;
  }

  const appCaptionTracks = new WeakSet();
  function nativeCaptions(v) {
    return Array.from(v.textTracks || []).filter(t=>!appCaptionTracks.has(t) &&
      /^(subtitles|captions)$/.test(t.kind));
  }
  function activeNativeCaptions(v,tracks=nativeCaptions(v)) {
    if (vidFast || cineSrc) return tracks.find(t=>t.mode === 'showing' || t.mode === 'hidden');
    const loaded = tracks.filter(t=>t.cues?.length);
    return loaded.find(t=>t.mode === 'showing') ||
      (usesCustomCaptions(v,loaded) && loaded.find(t=>t.mode === 'hidden'));
  }

  function syncNativeCaptions(v,session) {
    if (v.currentSrc !== session.src || v.srcObject !== session.object || session.applying || v.ended) return;
    const direct = session.direct, previous = direct.native;
    const vs = vidstackTracks(v);
    if (!vs && !v.textTracks?.length && !previous) return;
    const tracks = vs || nativeCaptions(v);
    direct.native = vs ? vs.find(t=>t.mode === 'showing') : activeNativeCaptions(v,tracks);
    // Follow the native controls through a language switch, including
    // Off then On. Ignore initial defaults and tracks removed on a reload.
    const left = previous?.mode === 'disabled' && tracks.includes(previous);
    if (!direct.native && (left || direct.disabled || previous?.mode === 'showing')) {
      // A newly selected native track can still be fetching its cues.
      direct.native = tracks.find(t=>t.mode === 'showing');
    }
    if (direct.native && (left || direct.disabled?.includes(direct.native))) {
      rememberCaptions(v,direct.native);
      setDirectMenu(direct.menu, vidLanguage(v,session));
    } else if (left) {
      rememberCaptions(v,null);
      if (direct.menu) direct.menu.value = 'off';
    }
    direct.disabled = !direct.native && (session.vidLanguage || session.saved?.language) === 'off'
      ? tracks.filter(t=>t.mode === 'disabled') : null;
  }

  function providerHasCaptions(v) {
    if (activeNativeCaptions(v)) return true;
    if (vidstackTracks(v)?.some(t => t.mode === 'showing')) return true;
    if (cineSrc && document.querySelector?.('[style*="--subtitle-overlay-bottom"]')?.textContent?.trim()) return true;
    if (v.closest?.('[data-media-player]')?.querySelector?.('[class*="_captions_"]')?.textContent?.trim()) return true;
    const cues = window.__JW?.video === v && window.__JW.state?.currentCues;
    if (cues?.length) return true;
    const root = v.closest('#player.jw');
    if (!root) return false;
    if (root.querySelector('.jw-subs')?.textContent?.trim()) return true;
    if (!root.querySelector('.jw-results .jw-result')) return false;
    // A list of releases may remain after the selected file failed.
    const direct = captionSessions.get(v)?.direct;
    return !direct || performance.now() < direct.waitForFile ||
      (!Array.isArray(cues) && !!root.querySelector('.jw-results .jw-result.active'));
  }

  // Some KeepFast layouts expose no track list to the browser. Keep the
  // app's language selector separate from the player's actual TextTracks.
  function directOptions(v, session) {
    const direct = session.direct, current = vidLanguage(v,session);
    if (!direct.options) {
      const languages = new Set(subtitleLanguages);
      if (current && current !== 'off') languages.add(current);
      direct.options = Array.from(languages,language=>({language,name:languageName(language)}));
      direct.options.select = index => {
        const track = direct.options[index-1];
        session.vidLanguage = track?.language || 'off';
      };
    }
    for (const track of direct.options) {
      const failed = track.language === direct.failed;
      track.mode = !failed && track.language === current ? 'showing' : 'disabled';
      track.label = (failed ? 'Retry ' : '') + track.name;
    }
    return direct.options;
  }

  function osdTracks(v) {
    const native = getTracks(v), session = captionSessions.get(v);
    if (!session?.direct || providerHasCaptions(v) || vidFast) return native;
    if (native.panel) {
      if (session.rendering) native.appCaption = vidLanguage(v,session);
      return native;
    }
    if (!native.length) return directOptions(v,session);
    const options = directOptions(v,session);
    if (native.vidstack) {
      const hasLang = code => native.some(t => captionLanguageMatches(t.language || t.label, code));
      const activeExtra = options.find(t => (session.rendering && t.mode === 'showing') || t.language === session.direct.failed);
      const extra = options.filter(t => t !== activeExtra && !hasLang(t.language));
      const tracks = activeExtra ? [activeExtra,...native,...extra] : [...native,...extra];
      tracks.provider = native;
      tracks.select = index => {
        const providerIndex = native.indexOf(tracks[index-1]) + 1;
        native.select(providerIndex);
      };
      return tracks;
    }
    const usable = native.vidstack || usesCustomCaptions(v, native)
      ? native : native.filter(t => t.mode !== 'hidden' || t.cues?.length);
    if (!usable.length) return directOptions(v,session);
    // Keep the current app language (or its retry) next to Off, then
    // provider tracks and all other languages. A disabled placeholder
    // must not strand the viewer after an unsuccessful search.
    const first = options.find(t=>t.mode === 'showing' || t.language === session.direct.failed) ||
      session.direct.lastOption || options[0];
    session.direct.lastOption = first;
    const tracks = [first,...usable,...options.filter(t=>t !== first)];
    tracks.provider = usable;
    tracks.select = index => {
      const providerIndex = native.indexOf(tracks[index-1]) + 1;
      const custom = usesCustomCaptions(v,native);
      if (providerIndex || activeTrackIndex(native,custom)) applyTrackChoice(v,native,providerIndex,custom);
    };
    return tracks;
  }

  function setDirectMenu(menu, value) {
    if (!menu) return;
    const v = value || 'unavailable';
    if (!menu.options) { menu.value = v; return; }
    const opts = Array.from(menu.options);
    let match = opts.find(o => o.value === v);
    if (!match && v !== 'off' && v !== 'unavailable') {
      match = opts.find(o => o.dataset?.imExtra);
      if (!match) {
        match = document.createElement('option');
        match.dataset.imExtra = '1';
        menu.appendChild(match);
      }
      match.value = v;
      match.textContent = 'CC · ' + languageName(v);
    }
    menu.value = match ? match.value : 'unavailable';
  }

  function installVidLanguages(v,session) {
    if (TV || !v.parentElement || vidSrcTracks(v) || vidstackTracks(v) || vidFast) return;
    const menu = document.createElement('select');
    menu.className = 'im-vid-language';
    menu.setAttribute('aria-label','VidSrc subtitles');
    menu.hidden = true;
    const tracks = directOptions(v,session);
    const unavailable = document.createElement('option');
    unavailable.disabled = true;
    unavailable.hidden = true;
    unavailable.value = 'unavailable';
    unavailable.textContent = 'CC · Unavailable';
    menu.appendChild(unavailable);
    session.direct.menu = menu;
    for (const track of [{language:'off',label:'Off'},...tracks]) {
      const option = document.createElement('option');
      option.value = track.language;
      option.textContent = 'CC · ' + track.label;
      menu.appendChild(option);
    }
    setDirectMenu(menu, vidLanguage(v,session) || 'off');
    menu.addEventListener('change', () => {
      if (cineSrc) {
        session.direct.native = null;
        session.applying = true;
        try { for (const t of nativeCaptions(v)) t.mode = 'disabled'; } finally { session.applying = false; }
      }
      const index = tracks.findIndex(t=>t.language === menu.value);
      if (index >= 0) tracks.select(index+1);
      else session.vidLanguage = menu.value && menu.value !== 'unavailable' ? menu.value : 'off';
      const track = tracks[index] || (menu.value && menu.value !== 'off' && menu.value !== 'unavailable'
        ? {language: menu.value, label: languageName(menu.value)} : null);
      rememberCaptions(v, track);
    });
    menu.addEventListener('click',event=>event.stopPropagation());
    let timer;
    const root = v.parentElement;
    const reveal = () => {
      clearTimeout(timer);
      const cineOpen = cineSrc && !!document.querySelector?.('.notflix-settings-menu:not([data-closed])');
      menu.hidden = v.ended || cineOpen || !!vidstackTracks(v) ||
        (!cineSrc && providerHasCaptions(v)) ||
        (cineSrc && !session.rendering && !session.direct?.file && !session.direct?.failed && !session.direct?.missingEnglish) ||
        pipMode !== 'off';
      if (!v.paused) timer = setTimeout(()=>{menu.hidden=true;},3200);
    };
    session.direct.reveal = reveal;
    root.appendChild(menu);
    placeVidCaptions(v,session);
    root.addEventListener('pointerdown',reveal,true);
    v.addEventListener('pause',reveal);
    v.addEventListener('playing',reveal);
    session.direct.cleanup = () => {
      clearTimeout(timer);
      root.removeEventListener('pointerdown',reveal,true);
      v.removeEventListener('pause',reveal);
      v.removeEventListener('playing',reveal);
      menu.remove?.();
    };
    reveal();
  }

  function fitsSession(v,file) {
    return file && Number.isFinite(v.duration) && Math.abs(file.duration - v.duration) <= Math.max(3,file.duration*.02);
  }

  function findVidCaptions(v, session) {
    const direct = session.direct;
    if (!direct || performance.now() < direct.after || v.ended || document.hidden ||
        v.currentSrc !== session.src || v.srcObject !== session.object || !Number.isFinite(v.duration) ||
        v.duration < 120 || pipMode !== 'off') return;
    const language = vidLanguage(v,session);
    if (!language || language === 'off' || direct.requested === language ||
        providerHasCaptions(v) || playbackTarget() !== v) return;
    if (fitsSession(v,session.sessionTrack) && captionLanguageMatches(session.sessionTrack.language,language)) {
      drawSessionTrack(v,session);
      direct.reveal?.();
      return;
    }
    const vs = !direct.vsTried && vidstackTracks(v);
    if (vs) {
      const match = episodeTrack(vs, {language});
      if (match > 0) {
        direct.vsTried = true;
        vs.select(match);
        return;
      }
    }
    direct.requested = language;
    direct.failed = null;
    direct.port?.close();
    const channel = new MessageChannel(), port = direct.port = channel.port1;
    const failed = () => {
      port.close();
      if (port !== direct.port || language !== vidLanguage(v,session)) return;
      direct.failed = language;
      if (direct.menu) direct.menu.value = 'unavailable';
      direct.reveal?.();
    };
    const expiry = setTimeout(failed,16000);
    port.onmessage = ({data:file}) => {
      clearTimeout(expiry);
      port.close();
      if (port !== direct.port || captionSessions.get(v) !== session || v.currentSrc !== session.src ||
          v.srcObject !== session.object || v.ended || language !== vidLanguage(v,session)) return;
      // Do not attach a reply to a hidden player. A short player transition
      // can make the same video active again on the next timeupdate.
      if (playbackTarget() !== v) {
        if (direct.interrupted) return failed();
        direct.interrupted = true;
        direct.requested = null;
        return;
      }
      if (providerHasCaptions(v)) return;
      if (!validSessionTrack(file) || file.language !== language) return failed();
      session.sessionTrack = file;
      direct.file = file;
      session.trackWait = 0;
      drawSessionTrack(v,session);
      direct.reveal?.();
    };
    window.parent.postMessage({imFindCaptions:{language,duration:Math.round(v.duration)}},'*',[channel.port2]);
  }

  // In element fullscreen a VIDEO covers its siblings. A manual popover
  // keeps CC above it without making the underlying controls inert.
  function placeVidCaptions(v,session) {
    const layer = session.layer, menu = session.direct?.menu;
    const full = fullscreenTarget() === v;
    if (full && !layer && (menu || session.overlay)) {
      const box = document.createElement('div');
      if (typeof box.showPopover === 'function') {
        box.style.cssText = 'position:fixed;inset:0;margin:0;padding:0;border:0;background:transparent;' +
          'width:100%;height:100%;pointer-events:none;overflow:visible';
        (v.parentElement || document.body).appendChild(box);
        promoteTopLayer(box,true);
        if (box.matches(':popover-open')) session.layer = box;
        else box.remove();
      }
    }
    if (!full && layer) {
      layer.remove();
      session.layer = null;
    }
    const root = session.layer || session.captionRoot;
    if (root && session.overlay && session.overlay.parentNode !== root) root.appendChild(session.overlay);
    const parent = session.layer || v.parentElement;
    if (menu && parent && menu.parentNode !== parent) {
      menu.style.pointerEvents = 'auto';
      parent.appendChild(menu);
    }
    // Older WebViews can draw a cue directly on the video. Keep this
    // temporary track out of provider detection and remove it on exit.
    const text = session.overlay?.textContent;
    if (!full || session.layer || !text || !window.VTTCue) {
      session.fullTrack?.remove();
      session.fullTrack = null;
    } else if (session.fullTrack?.line !== text) {
      try {
        if (!session.fullTrack) {
          const node = document.createElement('track');
          node.kind = 'subtitles';
          node.label = 'App subtitles';
          appCaptionTracks.add(node.track);
          session.fullTrack = v.appendChild(node);
          node.track.mode = 'showing';
        }
        const node = session.fullTrack;
        if (node.cue) node.track.removeCue(node.cue);
        node.cue = new window.VTTCue(0,v.duration,text.replace(/&/g,'&amp;').replace(/</g,'&lt;'));
        node.track.addCue(node.cue);
        node.line = text;
      } catch (e) {
        session.fullTrack?.remove();
        session.fullTrack = null;
      }
    }
  }

  function refreshCaptionLayers() {
    for (const v of queryAllDeep('video')) {
      const session = captionSessions.get(v);
      if (session?.direct || session?.overlay) placeVidCaptions(v,session);
    }
  }

  function drawSessionTrack(v,session) {
    const file = session.sessionTrack;
    // The current KeepFast player and the older VidSrc player have
    // different menus. The active watch page verifies the VidSrc route.
    const legacy = v.closest('#player.jw');
    const root = legacy || v.closest('.jwplayer,.plyr,.video-js,[data-media-player],media-controller') || v.parentElement;
    const jw = window.__JW?.video === v ? window.__JW : null;
    const language = session.vidLanguage || chosenCaptions.get(v) || session.saved?.language;
    let text = '';
    session.rendering = false;
    if (root && !v.ended && v.currentSrc === session.src && v.srcObject === session.object &&
        fitsSession(v,file) &&
        performance.now() >= session.trackWait && performance.now() >= (vidSearches.get(v)?.deadline || 0) &&
        language !== 'off' && (language ? captionLanguageMatches(file.language,language) :
          session.direct || !root.querySelector('.jw-row[data-key="off"].active')) &&
        !providerHasCaptions(v) &&
        !root.querySelector('.jw-subs')?.textContent?.trim() && pipMode === 'off') {
      const selected = vidSrcTracks(v)?.find(t=>t.option.selected);
      if (language || session.direct || !selected || captionLanguageMatches(file.language,selected.language)) {
        session.rendering = true;
        const time = v.currentTime - (session.timingEdited ? jw?.state?.subOffset || 0 :
          session.direct?.file === file ? session.saved?.timing || 0 : 0);
        text = file.cues.filter(c=>c[0] <= time && time < c[1]).slice(0,3).map(c=>c[2]).join('\n');
      }
    }
    if (!session.overlay && text) {
      session.overlay = document.createElement('div');
      session.overlay.className = 'im-session-captions';
      session.captionRoot = root;
    }
    if (session.overlay && session.overlay.textContent !== text) {
      session.overlay.textContent = text;
      placeVidCaptions(v,session);
    }
  }

  function captionSession(v) {
    let session = captionSessions.get(v);
    if (!session || (session.src && session.src !== v.currentSrc) || session.object !== v.srcObject) {
      session?.styleObserver?.disconnect();
      session?.recovery?.disconnect();
      session?.direct?.port?.close();
      session?.direct?.unwatch?.();
      session?.direct?.cleanup?.();
      session?.overlay?.remove?.();
      session?.layer?.remove();
      session?.fullTrack?.remove();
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
      if (edit.language && session.overlay) {
        session.overlay.textContent = '';
        session.rendering = false;
        placeVidCaptions(v,session);
      }
      if (edit.language && session.direct) {
        session.direct.disabled = null;
        session.direct.vsTried = false;
        session.direct.port?.close();
        session.direct.port = null;
        session.direct.requested = null;
        session.direct.interrupted = false;
        session.direct.failed = null;
        session.direct.waitForFile = performance.now() + 6500;
        session.direct.after = performance.now() + 350;
        setTimeout(()=>{if(captionSessions.get(v) === session) findVidCaptions(v,session);},400);
      }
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
  let timingManaged = false;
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
      timingManaged = captionTiming.size > 0 || data?.timingManaged === true;
    } catch (e) {}
  }
  function saveCaptionDefaults() {
    try {
      localStorage.setItem(captionKey, JSON.stringify({defaults:captionDefaults,timing:[...captionTiming],timingManaged}));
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
        !/^https:\/\/(embedwave\.cc|vidsrc\.to|vidlink\.pro|(?:player\.)?vidfast\.vc|web\.nxsha\.app|(?:[\w-]+\.)*cinesrc\.st)\//.test(src)) return;
    const key = playbackKey(src);
    if (!key) return;
    const id = titleId(key);
    loadCaptionDefaults();
    if (!edits) {
      // After the last removal keep sending zero, otherwise the player's
      // global delay can reappear on a different title after restart.
      const timing = timingManaged ? captionTiming.get(id) ?? 0 : undefined;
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
      timingManaged = true;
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
      const selected = session.waveLanguage || session.vidLanguage || chosenCaptions.get(v);
      if (selected) {
        prefs.language = selected === 'Off' ? 'off' : captionCode(selected) || selected;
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
            prefs.liftPx = hasCinePosition(style.textLift,localStorage.getItem('im-cine-position')) ?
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
    const tag = captionCode(prefs.language);
    if (tag?.includes('-')) {
      const regional = tracks.findIndex(t => captionCode(t.language) === tag || captionCode(label(t)) === tag);
      if (regional >= 0) return regional + 1;
    } else if (tag) {
      const byTag = tracks.findIndex(t => t.language === tag);
      if (byTag >= 0) return byTag + 1;
    }
    const name = (prefs.label || prefs.language).toLowerCase();
    const named = tracks.findIndex(t => label(t) === name);
    if (named >= 0) return named + 1;
    const code = languageCode(prefs.language);
    const endonym = code && captionNorm(languageName(code, code));
    const matches = tracks.filter(t => {
      const lang = languageCode(t.language);
      return (code && (lang === code || label(t) === languageName(code).toLowerCase() ||
        (endonym && captionNorm(label(t)) === endonym))) ||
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
      if (event.data?.directCaptions === true) {
        session.direct = {after:performance.now()+(cineSrc ? 3500 : 2500),waitForFile:performance.now()+6500};
        const list = v.textTracks;
        const mpList = v.closest?.('media-player, [data-media-player]')?.textTracks;
        const changed = () => {
          if (captionSessions.get(v) !== session) return;
          syncNativeCaptions(v,session);
          if (session.sessionTrack) drawSessionTrack(v,session);
        };
        list?.addEventListener?.('change',changed);
        list?.addEventListener?.('removetrack',changed);
        if (mpList && mpList !== list) {
          mpList.addEventListener?.('mode-change',changed);
          mpList.addEventListener?.('change',changed);
        }
        session.direct.unwatch = () => {
          list?.removeEventListener?.('change',changed);
          list?.removeEventListener?.('removetrack',changed);
          if (mpList && mpList !== list) {
            mpList.removeEventListener?.('mode-change',changed);
            mpList.removeEventListener?.('change',changed);
          }
        };
        setTimeout(() => {
          if (captionSessions.get(v) === session && v.currentSrc === session.src) {
            syncNativeCaptions(v,session);
            installVidLanguages(v,session);
          }
        },0);
      }
      if (prefs?.language !== 'off' && validSessionTrack(event.data?.sessionTrack)) {
        session.sessionTrack = event.data.sessionTrack;
        session.trackWait = performance.now() + 6000;
        if (root) {
          const recovery = new MutationObserver(() => {
            if (session.overlay?.textContent && providerHasCaptions(v)) {
              session.overlay.textContent = '';
              session.rendering = false;
              placeVidCaptions(v,session);
            }
          });
          recovery.observe(root,{childList:true,subtree:true});
          session.recovery = recovery;
        }
      }
      if (!prefs) {
        session.fresh = true;
        // A provider may have already loaded a saved choice without a click
        // in this document. Ignore the empty menu while files are loading.
        if (root || cineSrc || host === 'web.nxsha.app') {
          const sample = () => {
            if (session.sent || session.edited || captionSessions.get(v) !== session || v.ended) return;
            if (session.direct && !providerHasCaptions(v)) return;
            if (root && !root.querySelector('#ccBtn')?.classList.contains('active') &&
                !root.querySelector('.jw-row[data-key="off"].active')) return;
            queueCaptionUpdate(v);
          };
          setTimeout(sample,550);
          setTimeout(sample,2500);
        }
        return;
      }
      if (session.retry?.menu) stopCineRetry(session);
      session.saved = prefs;
      if (session.edited || session.appearanceEdited) {
        session.editDuringLoad = true;
        session.saved = episodeSnapshot(v) || prefs;
        queueCaptionUpdate(v);
      }
      session.deadline = performance.now() + 10000;
      restoreEpisodeCaptions(v, session);
    };
    window.parent.postMessage({imEpisodeCaptions:true,needSessionTrack:true}, '*', [channel.port2]);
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
          const custom = usesCustomCaptions(v, tracks);
          const active = activeTrackIndex(tracks, custom);
          if (vidFast && prefs.language !== 'off' && active > 0 &&
              captionLanguageMatches(tracks[active - 1].language || tracks[active - 1].label, prefs.language)) {
            return;
          }
          const index = episodeTrack(tracks, prefs);
          if (index >= 0 && index !== active) applyTrackChoice(v,tracks,index,custom);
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

  function stopCineRetry(session, handOff = false) {
    const state = session.retry;
    session.retry = null;
    const picker = state.menu;
    if (!picker) return false;
    if (handOff) {
      picker.root.classList.remove('im-restore-cc');
      if (picker.group) session.group = picker.group;
      return !!cineMenu(picker);
    }
    const pending = !cineMenu(picker) && !picker.rows;
    closeWaveRestore(state);
    if (pending) {
      // A slow initial render may complete after the retry timed out.
      const deadline = performance.now() + 1000;
      setTimeout(function dismissLate() {
        if (picker.request !== cineRequest || session.menu || cinePicker) return;
        const menu = cineMenu(picker);
        if (menu) dismissCaptionMenu(picker,menu);
        else if (performance.now() < deadline) setTimeout(dismissLate,80);
      },80);
    }
    return false;
  }

  // Retry once through the same player's language menu. Never change a
  // manual choice, force captions on, or retry once the source has changed.
  function retryCineCaptions(v, title) {
    const session = captionSession(v);
    const root = v.closest('media-controller');
    if (!root || session.retriedFile || session.edited || chosenCaptions.has(v)) return;
    session.retriedFile = true;
    const deadline = performance.now() + captionMenuWait;
    const state = session.retry = {retryTitle:title};
    setTimeout(function retry() {
      if (session.retry !== state) return;
      let again = false;
      try {
        if (captionSessions.get(v) !== session || v.currentSrc !== session.src ||
            v.srcObject !== session.object || v.ended || session.edited || chosenCaptions.has(v) ||
            document.hidden || osdState.ccOpen || performance.now() >= deadline ||
            playbackTarget() !== v || session.saved?.language === 'off' ||
            (!state.selected && getTracks(v).some(t => t.mode !== 'disabled'))) return;
        if (session.menu || (session.asked && !session.fresh && !session.saved) || !cineTrigger(v)) {
          again = true;
          return;
        }
        if (!state.saved) {
          if (cineMenu({root})) return;
          try {
            const params = location.href && new URL(location.href).searchParams;
            if (params?.get('subtitles')?.toLowerCase() === 'off') return;
            const explicit = params?.get('subtitlelang') || params?.get('subtitlelanguage');
            const settings = JSON.parse(localStorage?.getItem('cinesrc_player_settings') || '{}');
            const preferred = JSON.parse(localStorage?.getItem('cinesrc-subtitle-preference') || '{}');
            if (settings.subtitlesEnabled === false || preferred.forced) return;
            // A remembered file takes priority over the first release. Its
            // identity isn't exposed by the picker, so leave that case to CC.
            if (location.href) {
              const [,id,season,episode] = playbackKey(location.href).split('/');
              if (id && localStorage?.getItem(`cinesrc-subtitle-selection:${id}:${season || 'movie'}:${episode || ''}`)) return;
            }
            // The provider's fresh-profile default is English.
            const language = session.saved?.language || explicit || preferred.language || settings.preferredSubtitleLanguage || 'English';
            if (typeof language !== 'string' || /^off$/i.test(language)) return;
            state.saved = {language, timing:session.saved?.timing};
            state.sdh = preferred.sdh === true;
          } catch (e) { return; }
        }
        session.applying = true;
        again = restoreMovieCaptions(v, state);
      } finally {
        session.applying = false;
        if (again) setTimeout(retry,80);
        else if (session.retry === state) stopCineRetry(session);
      }
    },250);
  }

  function restoreMovieCaptions(v, session) {
    const prefs = session.saved;
    const picker = session.menu || {v,root:v.closest('media-controller'),restoring:true};
    const menu = cineMenu(picker);
    if (!session.menu) {
      if (menu) return false;
      picker.request = ++cineRequest;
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
          } else if (session.retryTitle && (!choices[index].multiple || choices[index].selected ||
              !choices[0].selected)) return false;
          else if (session.retryTitle && picker.attempts) return true;
          else if (choices[0].selected && !picker.ready && !picker.attempts) {
            picker.ready = true;
            return true;
          } else if (!choices[index].selected && (picker.attempts || 0) < 2) {
            picker.attempts = (picker.attempts || 0) + 1;
            picker.group = choices[index].label;
            choices[index].button.click();
            return true;
          }
        } else if (picker.attempts && !choices.some(row => row.selected)) {
          let choice = choices[0];
          if (session.retryTitle) {
            // The automatic choice uses the first matching release. Skip
            // duplicate rows and partial tracks, including signs and songs.
            const full = choices.filter(row => !row.button.disabled &&
              !/\b(forced|commentary|signs\s*(?:and|&)\s*songs|signs only|foreign parts)\b/i.test(row.label) &&
              /\b(sdh|hearing.impaired)\b/i.test(row.label) === session.sdh);
            choice = full.find(row => row.label && row.label !== full[0].label);
            if (!choice) return false;
            session.retryTitle.textContent = 'Trying another subtitle file…';
          }
          choice.button.click();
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
    const idx = episodeTrack(tracks,{language:caption});
    if (tracks.length && idx >= 0) {
      chosenCaptions.set(v, caption);
      applyTrackChoice(v, tracks, idx, usesCustomCaptions(v, tracks));
    } else if (performance.now() < deadline) {
      setTimeout(() => restoreCaptions(v, src, caption, deadline), 250);
    }
  }
  const offscreenStarts = new WeakMap();
  function reportPosition(v, force = false) {
    if (window === window.top || v.seeking || v.readyState < 2 ||
        !Number.isFinite(v.duration) || v.duration < 120 || !Number.isFinite(v.currentTime)) return;
    const at = Math.floor(v.currentTime);
    const prev = positions.get(v);
    const sameSource = prev && prev.src === v.currentSrc && prev.object === v.srcObject;
    const paused = TV && !!v.paused;
    // A frame can become visible just before its queued resume lookup runs.
    // Don't overwrite the saved time with its first couple of seconds.
    if (sameSource && prev.pending && !prev.cancelled &&
        (at <= 4 || (prev.deferred && Math.abs(prev.at - at) <= 4))) return;
    if (!force && sameSource && prev.paused === paused && Math.abs(prev.at - at) < 2) return;
    if (playbackTarget() !== v) return;
    // If playback started at the beginning while clipped, the first
    // visible update may be past the normal four-second resume window.
    const start = offscreenStarts.get(v);
    offscreenStarts.delete(v);
    const deferred = at > 4 && start && start.src === v.currentSrc && start.object === v.srcObject;
    const item = {src:v.currentSrc, object:v.srcObject, at, paused, deferred};
    positions.set(v, item);
    const data = {imPosition:at, lengthSeconds:Math.round(v.duration)};
    if (paused) data.paused = true;
    if (chosenCaptions.has(v)) data.caption = chosenCaptions.get(v);
    if ((at > 4 && !deferred) || sameSource) {
      window.parent.postMessage(data, '*');
      return;
    }
    const channel = new MessageChannel();
    item.pending = true;
    const wasPaused = v.paused;
    const close = () => { item.pending = false; channel.port1.close(); };
    const expiry = setTimeout(close, 3000);
    channel.port1.onmessage = event => {
      clearTimeout(expiry);
      close();
      const state = event.data;
      const resume = Number.isInteger(state) ? state : state && state.at;
      if (!Number.isInteger(resume) || resume >= v.duration - 10 || v.currentSrc !== item.src ||
          item.cancelled || v.srcObject !== item.object || positions.get(v) !== item || document.hidden ||
          v.ended || (!wasPaused && v.paused) || v.seeking || playbackTarget() !== v ||
          (deferred ? Math.abs(v.currentTime - at) > 4 || resume <= v.currentTime : v.currentTime > 4)) return;
      if (state.caption) restoreCaptions(v, item.src, state.caption, performance.now() + 6000);
      if (resume >= 10) try { v.currentTime = resume; } catch (e) {}
      if (state.paused === true) v.pause();
    };
    window.parent.postMessage(data, '*', [channel.port2]);
  }

  function receivePosition(event, frame) {
    const at = event.data.imPosition, duration = event.data.lengthSeconds;
    const port = event.ports && event.ports[0];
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
      ['Off'].concat(tracks.map((t, idx) => (t.label || t.language || ('Track ' + (idx + 1))) +
        (tracks.provider?.includes(t) ? ' · Player' : '')));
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

    const tracks = cachedTracks || osdTracks(v);
    const custom = usesCustomCaptions(v, tracks);
    if (vidPicker && !tracks.panel) { vidPicker = null; osdState.ccOpen = false; }
    if (vidPicker) {
      if (!cachedTracks) refreshVidPicker(tracks);
    }
    else if (!cinePicker) refreshTrackFocus(tracks, custom);
    const activeCc = activeTrackIndex(tracks, custom);
    const canChooseCc = tracks.length > 0 || !!cineTrigger(v);
    const session = captionSessions.get(v);
    const appCc = tracks.appCaption || (session?.rendering && !providerHasCaptions(v) ? vidLanguage(v, session) : '');
    const ccLabel = appCc ? 'CC: ' + languageName(appCc) : activeCc > 0
      ? ('CC: ' + (tracks[activeCc - 1].label || tracks[activeCc - 1].language || 'On'))
      : canChooseCc ? 'CC: ' + (waveCaptions.get(v) || 'Off') : osdServer ? 'CC: No tracks' : 'CC unavailable';
    const rate = v.playbackRate || 1;
    const texts = ['15s', v.paused ? 'Play' : 'Pause', '15s', ccLabel, rate + '×', 'Exit'];
    const guide = osdState.ccOpen ? '' : onScrub ? '← → Seek 15 seconds  ·  ↓ Controls' :
      osdState.index === 0 ? 'OK Rewind 15 seconds  ·  ↑ Timeline' :
      osdState.index === 2 ? 'OK Forward 15 seconds  ·  ↑ Timeline' :
      osdState.index === 1 ? '← → Choose  ·  OK Select  ·  ↑ Timeline' + (osdServer ? '  ·  ↓ Switch server' : '') :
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
    introInput();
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
      const tracks = osdTracks(v);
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
        if (v.paused) show('Paused · Press OK to play', null, 2800);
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
    refreshCaptionLayers();
    syncPromptObserver();
    syncPromptHighlight();
    // A fast failure can put focus on Retry before Android confirms fullscreen.
    // Keep the remote on the selected prompt or server picker button.
    const focused = document.activeElement;
    if (inFullscreen && typeof focused?.blur === 'function' &&
        !(TV && window === window.top && focused.closest?.('.im-startup'))) {
      focused.blur();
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
  document.addEventListener('fullscreenchange',refreshCaptionLayers,true);
  document.addEventListener('webkitfullscreenchange',refreshCaptionLayers,true);

  // A scripted Play after a series transition can only enter the site's
  // expanded view on some WebViews. Android sends ordinary keys in that view.
  if (TV && window === window.top && host === 'intomovies.vercel.app') {
    function expandedKey(key) {
      if (!inFullscreen || fullscreenTarget() || !document.querySelector('[data-tv-fullscreen]') ||
          document.querySelector('[data-tv-dialog]')) return false;
      if (key === 'back' && !childOsdOpen && !osdState.visible) {
        if (!window.__imStartup?.key?.(key)) ensureExitSiteFullscreen();
      } else handleTvKey(key, true);
      return true;
    }
    // Pointer taps can leave focus in a child frame. Android can still call
    // the top window directly, even when Escape would go only to that frame.
    window.__imExpandedBack = () => expandedKey('back');
    window.addEventListener('keydown', event => {
      if (event.defaultPrevented) return;
      const key = {ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',
        Enter:'ok',Escape:'back',MediaPlayPause:'media_toggle',MediaPlay:'media_play',MediaPause:'media_pause',
        MediaFastForward:'media_fwd',MediaRewind:'media_back'}[event.key];
      if (!key || !expandedKey(key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }

  function mediaCommand(cmd, outer) {
    introInput();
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
    '.im-session-captions,.im-vid-language,.art-subtitle,.jw-subs,[data-media-captions],.vds-captions,.vf-subtitles,' +
    '[class*="captions_captions__"],[data-media-player] [class*="_captions_"],' +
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
    // A fullscreen episode can be held by the page after Android's custom
    // view closes. Only the playing replacement can opt back into PiP.
    const pagePlayer = !inFullscreen || document.documentElement.classList.contains('im-phone-fullscreen');
    const ready = !!(pagePlayer && activePlaying(active) && inWatchPlayer(active));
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
    button.className = 'im-sound-btn';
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
  function whenChildVisible(frame, active, port, deliver) {
    const source = frame.contentWindow, src = frame.src;
    let left = 25;
    function relay(target) {
      if (target === frame) {
        deliver(frame);
      } else if (!target && left-- > 0 && !document.hidden) {
        setTimeout(() => {
          if (document.hidden || frame.isConnected === false || frame.contentWindow !== source ||
              frame.src !== src || !playingChildren.has(source)) return port?.close();
          const current = playbackTarget();
          if (current === frame) syncPlaying(current);
          relay(current);
        }, 100);
      } else port?.close();
    }
    relay(active);
  }

  // The first picture, resume lookup and subtitle lookup travel separately.
  // Give requests the same fade window. Ordinary progress writes never wait.
  function routeStartupRequest(event, deliver) {
    const port = event.ports?.[0];
    const media = queryAllDeep('video, iframe');
    const active = playbackTarget(media);
    if (active?.tagName === 'IFRAME' && active.contentWindow === event.source) return deliver(active);
    if (!active && port && playingChildren.has(event.source)) {
      const child = childFrame(event.source, media, false);
      if (child) return whenChildVisible(child, active, port, deliver);
    }
    port?.close();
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
    if (badge?.textContent === 'Paused · Press OK to play') hide();
    if (e.type === 'playing') {
      startedStreams.add(e.target);
      pendingStarts.add(e.target);
    }
    const media = queryAllDeep('video, iframe');
    const active = playbackTarget(media);
    if (!TV && e.type === 'playing' && active !== e.target && e.target.currentTime <= 4) {
      offscreenStarts.set(e.target,{src:e.target.currentSrc,object:e.target.srcObject});
    }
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
      if (e.data.imIntroCancel === true) {
        introInput();
        return;
      }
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
    if (e.data.imSessionTrack && window === window.top && host === 'intomovies.vercel.app') {
      const frame = playbackTarget();
      if (e.isTrusted && frame?.tagName === 'IFRAME' && frame.contentWindow === e.source &&
          validSessionTrack(e.data.imSessionTrack)) {
        window.__imStartup?.storeSessionTrack?.(frame,e.origin,e.data.key,e.data.imSessionTrack);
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
    if (e.data.imFindCaptions && e.isTrusted && e.ports?.length === 1) {
      const port = e.ports[0];
      routeStartupRequest(e,frame => {
        const {language,duration} = e.data.imFindCaptions;
        if (window !== window.top) {
          window.parent.postMessage({imFindCaptions:{language,duration}},'*',[port]);
        } else if ((e.origin === 'https://vidsrc.to' || e.origin === 'https://cinesrc.st') && window.__imStartup?.lookupVidCaptions) {
          window.__imStartup.lookupVidCaptions(frame,{language,duration})
            .then(file=>port.postMessage(file)).finally(()=>port.close());
        } else port.close();
      });
      return;
    }
    if (e.data.imEpisodeCaptions === true && e.ports?.length === 1) {
      const port = e.ports[0];
      routeStartupRequest(e, frame => {
        const needSessionTrack = e.data.needSessionTrack === true;
        if (window !== window.top) window.parent.postMessage({imEpisodeCaptions:true,needSessionTrack}, '*', [port]);
        else {
          const prefs = window.__imStartup?.episodeCaptions?.(frame, () => captionPreferences(frame.src) || null);
          const captionOrigin = needSessionTrack && e.isTrusted && (e.origin === 'https://vidsrc.to' || e.origin === 'https://cinesrc.st');
          const file = captionOrigin && window.__imStartup?.sessionTrack?.(frame);
          const directCaptions = !!(captionOrigin && window.__imStartup?.vidCaptionKey?.(frame));
          if (file && (!prefs?.language || captionLanguageMatches(file.language,prefs.language))) {
            port.postMessage({...prefs,sessionTrack:file,directCaptions});
          } else if (directCaptions) {
            port.postMessage({...prefs,directCaptions});
          } else if (prefs !== undefined) port.postMessage(prefs);
          port.close();
        }
      });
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
      routeStartupRequest(e, frame => receivePosition(e,frame));
      return;
    }
    if (TV && backRequest && backRequest.result === null && backRequest.child === e.source &&
        e.data.imBackReply === backRequest.id && typeof e.data.handled === 'boolean') {
      const active = largestPlayerMedia(queryAllDeep('video, iframe'), true);
      // Never exit a replacement player on a late reply from the old one.
      answerBack(!active || active.contentWindow !== e.source || e.data.handled);
      return;
    }
    if (e.data.imIntroCheck === true && e.isTrusted && e.ports?.length === 1) {
      const port = e.ports[0], finish = e.data.finish === true;
      const active = playbackTarget();
      const child = introChild;
      introChild = null;
      if (!document.hidden && pipMode === 'off' && active?.tagName === 'IFRAME' &&
          active.contentWindow === e.source && (!finish || (child?.source === e.source &&
          child.frame === active && child.src === active.src && performance.now()-child.start < 7000))) {
        if (!finish) introChild = {frame:active,source:e.source,src:active.src,start:performance.now()};
        if (window !== window.top) {
          window.parent.postMessage({imIntroCheck:true,finish},'*',[port]);
          return;
        }
        port.postMessage(canSkipOpening(active));
      } else port.postMessage(false);
      port.close();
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
          const port = e.ports?.[0];
          whenChildVisible(childFrame(e.source, media, false), active, port,
            frame => reportStarted(frame, port && startupSound(frame, port)));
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
          commitPhoneSearch(input, it.title, true, it);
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

    // Once the keyboard is down, Android Back should dismiss search before
    // leaving the page. Remove the draft before a pending blur can submit it.
    window.__imCancelPhoneSearch = () => {
      window.__imSearch?.cancelPoster?.();
      const draft = document.querySelector('.search-box .im-phone-draft');
      if (!draft && !suggestDrop?.classList.contains('open')) return false;
      if (draft) endDraft(draft);
      hidePhoneSuggest();
      return true;
    };

    function commitPhoneSearch(input, value, explicit, choice) {
      const field = input.classList.contains('im-phone-draft') ? endDraft(input) : input;
      let back;
      if (field?.isConnected) {
        if (field.value !== value) setReactInputValue(field, value);
        else if (explicit && value.trim()) back = document.querySelector('.watch-page .back-button');
        field.blur();
      }
      hidePhoneSuggest();
      // A remake can share the current query. React ignores an unchanged
      // input, so return to the existing results before following its ID.
      if (back) {
        if (choice?.focusKey === new URL(window.location.href).searchParams.get('watch')) return;
        back.click();
      }
      if (choice) window.__imSearch?.followSelection(choice, false);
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
      const submit = (explicit = false) => {
        if (draft && input.isConnected) commitPhoneSearch(input, input.value, explicit);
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
          submit(true);
        }
      });
      // Clearing a search field also fires 'search'. Keep an empty draft editable.
      input.addEventListener('search', () => { if (input.value) submit(true); });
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
