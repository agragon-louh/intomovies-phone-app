// Only the watch page owns the timeout. A provider may hang before it even creates a video.
(() => {
  'use strict';
  if (window !== window.top || location.hostname !== 'intomovies.vercel.app' || window.__imStartup) return;

  const tv = window.__imTv === true;
  const selector = '.watch-page .player iframe';
  const playerOrigin = /^https:\/\/(?:cinesrc\.st|embedwave\.cc|vidlink\.pro|(?:player\.)?vidfast\.vc|vidsrc\.to|megaplay\.buzz|vidnest\.(?:fun|org))\//;
  let attempt = null;
  let panel = null;
  let inPip = false;
  let appPaused = false;
  let advancing = null;
  let expanded = false;
  let expandTimer = null;
  // A series shares its language across episodes and servers. Only use the
  // site's own title ID, and only when the embedded player's path agrees.
  let titleKey, language;
  function originalLanguage(frame) {
    const watch = /[?&]watch=(movie|tv)-(\d+)(?:&|$)/.exec(location.search);
    if (!watch) return null;
    const key = watch[1] + '/' + watch[2];
    const path = /^https:\/\/[^/?#]+\/(?:embed\/)?((?:movie|tv)\/\d+)(?:[/?#]|$)/.exec(frame.src);
    if (!path || path[1] !== key) return null;
    if (key !== titleKey) {
      titleKey = key;
      language = fetch('/api/tmdb?path=' + encodeURIComponent(key))
        .then(response => response.ok ? response.json() : null)
        .then(data => data && String(data.id) === watch[2] && /^[a-z]{2}$/.test(data.original_language)
          ? data.original_language : '')
        .catch(() => '')
        .then(code => {
          // Allow the next server to retry a failed lookup.
          if (!code && titleKey === key) titleKey = null;
          return code;
        });
    }
    return language;
  }
  // Remember successes on this watch page only, separately for each episode.
  const played = new WeakMap();
  function episodeState(frame) {
    const page = frame.closest('.watch-page');
    const id = window.__imPlaybackKey?.(frame.src) ||
      (frame.src.match(/\/(movie\/\d+|tv\/\d+\/\d+\/\d+)(?:[/?#]|$)/) || [])[1] || frame.src;
    let record = played.get(page);
    if (!record || record.id !== id) {
      record = {id, names:new Set()};
      played.set(page, record);
    }
    return record;
  }

  function currentFrame() {
    const frames = document.querySelectorAll(selector);
    if (frames.length < 2) return frames[0] || null;
    for (const frame of frames) {
      const rect = frame.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      // A loading notice catches taps. Look beneath it when the site keeps
      // two server frames mounted during a switch.
      const top = document.elementsFromPoint
        ? document.elementsFromPoint(x,y).find(el => el !== attempt?.loading)
        : document.elementFromPoint(x,y);
      if (top === frame) return frame;
    }
    return null;
  }

  function configurePlayer(frame, captions) {
    // The catalogue grants fullscreen to the iframe's source origin.
    // Starting at the redirect destination preserves that grant on both
    // routes, without changing the chosen provider, episode or audio.
    if (/^https:\/\/vidnest\.fun\/(?:animepahe|anime)\/\d+\/\d+\/(?:sub|dub)\/?(?:[?#]|$)/.test(frame.src)) {
      frame.src = frame.src.replace('https://vidnest.fun/', 'https://vidnest.org/');
      return;
    }
    // Both catalogue routes redirect through VidFast's landing page.
    if (!/^https:\/\/(?:vidfast\.pro(?:\/embed)?|(?:player\.)?vidfast\.vc)\/(?:movie\/\d+|tv\/\d+\/\d+\/\d+)\/?(?:[?#]|$)/.test(frame.src)) return;
    const url = new URL(frame.src);
    if (url.hostname === 'vidfast.pro') url.hostname = 'player.vidfast.vc';
    url.pathname = url.pathname.replace(/^\/embed\//, '/');
    // Use VidFast's startup option once. Its controls own later changes.
    if (!url.searchParams.has('sub')) {
      const language = window.__imVidFastSub?.(url.href,captions?.language) ?? 'en';
      if (language) url.searchParams.set('sub',language);
    }
    url.searchParams.set('autoPlay', 'true');
    url.searchParams.set('poster', 'false');
    url.searchParams.set('title', 'false');
    // IntoMovies owns the episode transition and its fullscreen handoff.
    url.searchParams.set('nextButton', 'false');
    url.searchParams.set('autoNext', 'false');
    if (url.href !== frame.src) frame.src = url.href;
  }

  const hasFrame = node => node.nodeType === 1 && (node.tagName === 'IFRAME' || node.querySelector('iframe'));
  const frameChanged = change => change.type === 'attributes' ? change.target.tagName === 'IFRAME' :
    Array.from(change.addedNodes).some(hasFrame) || Array.from(change.removedNodes).some(hasFrame);

  // The late script runs only on the watch page. Without first-frame
  // reports a loading cover could block the user's only playback controls.
  if (window.__imLegacyPlayer) {
    if (window.__imLegacyWatch) return;
    const configure = () => {
      const frame = currentFrame();
      if (frame) configurePlayer(frame);
    };
    window.__imLegacyWatch = new MutationObserver(changes => {
      if (changes.some(frameChanged)) configure();
    });
    window.__imLegacyWatch.observe(document, {childList:true, subtree:true, attributeFilter:['src']});
    configure();
    return;
  }

  // A TV fullscreen transition can briefly leave no painted iframe even
  // though the first picture has arrived. Keep the original request tied
  // to that exact frame and attempt while the layout settles.
  function allowStartupSound(item, port, visible, retries = 25, settling = false) {
    const frame = item.frame;
    if (item === attempt && frame.isConnected && frame.src === item.src &&
        !document.hidden && !appPaused && !inPip && frame === currentFrame() &&
        playerOrigin.test(frame.src) &&
        window.__imPlaybackKey?.(frame.src)) {
      if (visible()) {
        if (!settling) {
          port.postMessage(true);
          // Recheck the same frame once for players that restore a muted
          // autoplay default just after their first picture.
          setTimeout(() => allowStartupSound(item, port, visible, 0, true), 400);
          return;
        }
        port.postMessage('settled');
      } else if (retries) {
        setTimeout(() => allowStartupSound(item, port, visible, retries - 1), 100);
        return;
      }
    }
    port.close();
  }

  // Anime has another radio group for Sub and Dub in the same bar.
  function serverButtons(frame) {
    const radios = frame.closest('.watch-page').querySelectorAll('.server-bar button[role="radio"]');
    return Array.from(radios).filter(b => !b.closest?.('[aria-label="Audio language"]'));
  }

  function serverName() {
    const frame = currentFrame();
    if (!frame) return '';
    const servers = serverButtons(frame);
    for (const button of servers) {
      if (button.getAttribute('aria-checked') === 'true') return button.textContent.trim();
    }
    return '';
  }

  function nextServer(frame) {
    const servers = serverButtons(frame);
    const index = servers.findIndex(button => button.getAttribute('aria-checked') === 'true');
    if (index < 0) return null;
    const available = b => !b.disabled && b.getAttribute('aria-disabled') !== 'true';
    const others = servers.slice(index + 1).concat(servers.slice(0,index)).filter(available);
    return others[0] || null;
  }

  function clearLoading(item) {
    if (!item.loading) return;
    item.loading.remove();
    item.loading = null;
  }

  function showLoading(item, text) {
    if (document.hidden || appPaused || inPip || panel || !playerOrigin.test(item.src)) return;
    // Keep the iframe painted for media selection and the provider's own
    // Play hit test. Cover only this player, never the server switcher.
    const note = item.loading = document.createElement(tv ? 'div' : 'button');
    note.className = 'im-loading';
    if (tv) note.setAttribute('role','status');
    else note.type = 'button';
    const hint = tv ? 'Press Up for controls · Down for servers' : 'Tap to show controls';
    note.setAttribute('data-hint', hint);
    note.setAttribute('aria-label', text + ' ' + hint);
    note.textContent = text;
    note.onclick = e => {
      e.stopPropagation();
      if (item.loading === note) clearLoading(item);
    };
    item.frame.closest('.player').appendChild(note);
  }

  // Only leave Wave on the first attempt for this episode. Once the viewer
  // tries another server, returning to Wave is an explicit choice.
  function switchFromWave(item) {
    const frame = item.frame, record = item.episode;
    if (attempt !== item || item.src !== frame.src || !frame.isConnected ||
        currentFrame() !== frame || document.hidden || appPaused || inPip || panel || record.triedOther ||
        !/^https:\/\/embedwave\.cc\//.test(frame.src) || serverName() !== 'Wave') return;
    const servers = serverButtons(frame);
    const server = nextServer(frame);
    if (!server) return;
    record.triedOther = true;
    clearLoading(item);
    if (tv && servers.includes(document.activeElement)) server.focus({preventScroll:true});
    // The site's click handler also synchronously saves a global default.
    // Keep this automatic choice local to playback. Later manual clicks persist.
    const key = record.id.startsWith('tv/') ? 'intomovies-tv-server' : 'intomovies-server';
    let previous;
    try { previous = localStorage.getItem(key); } catch (e) {}
    server.click();
    try {
      if (previous !== undefined && localStorage.getItem(key) === server.textContent.trim().toLowerCase()) {
        if (previous === null) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
      }
    } catch (e) {}
    return true;
  }

  // Wave can load its wrapper but never create a playable video. This path
  // must work without a media event or an audio-language result.
  function startupDeadline(item) {
    if (!isCurrent(item)) return;
    clearLoading(item);
    item.due = true;
    if (!item.started && switchFromWave(item)) return;
    show(item);
  }

  // VidSrc sometimes waits at a Play screen. Only activate its landing
  // button, never toggle an existing video or resume one the viewer paused.
  function startLanding(item, remaining) {
    if (!isCurrent(item) || item.due) return;
    if (!document.hidden && !appPaused && !inPip && !panel && serverName() === 'VidSrc') {
      item.frame.contentWindow.postMessage({imMedia:'startLanding'}, '*');
      remaining--;
    }
    // Suspended attempts still end at the normal startup deadline.
    if (remaining > 0) item.landingTimer = setTimeout(() => startLanding(item, remaining), 1000);
  }

  function hide() {
    if (!panel) return;
    const previous = panel.previous;
    const restore = panel.element.contains(document.activeElement);
    panel.element.remove();
    panel = null;
    if (restore && tv && !document.fullscreenElement && !document.webkitFullscreenElement &&
        previous && previous.tagName === 'IFRAME' && window.__imRestoreFocus) window.__imRestoreFocus();
    else if (restore && previous && previous.isConnected) previous.focus({preventScroll:true});
  }

  function finish(keepPicker) {
    if (!attempt) return;
    clearTimeout(attempt.timer);
    clearTimeout(attempt.landingTimer);
    clearLoading(attempt);
    if (attempt.port) {
      attempt.port.close();
      attempt.port = null;
    }
    attempt.done = true;
    if (!(keepPicker === true && panel && panel.buttons)) hide();
  }

  function isCurrent(item) {
    return attempt === item && !item.done && item.frame.isConnected &&
      item.frame.src === item.src && currentFrame() === item.frame;
  }

  function show(item) {
    if (!isCurrent(item) || document.hidden || inPip || panel || !item.due) return;
    const frame = item.frame;
    // Offer the next available server so a slow or broken provider never loops.
    // Fall back to retrying the same player only when no alternative exists.
    const server = nextServer(frame);
    const retry = !server && !item.started && playerOrigin.test(item.src);
    if ((!retry && !server) || !frame.getClientRects().length) return;

    const fullscreen = document.fullscreenElement || document.webkitFullscreenElement;
    // When the provider itself is fullscreen, keep the buttons above its iframe.
    const useDialog = fullscreen === frame;
    const element = document.createElement(useDialog ? 'dialog' : 'div');
    element.className = 'im-startup';
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', item.failed ? 'Server unavailable' : 'Playback is taking longer than expected');
    const label = document.createElement('div');
    label.setAttribute('role', 'status');
    const name = serverName() || 'This server';
    label.textContent = item.failed ? name + ' is unavailable.' :
      item.at ? name + ' · Buffering at ' + item.at + '.' :
      name + ' · Taking too long?';
    if (!retry) label.textContent += ' Try another server.';
    const wait = document.createElement('button');
    const change = document.createElement('button');
    wait.type = change.type = 'button';
    wait.textContent = item.failed ? 'Dismiss' : 'Keep waiting';
    change.textContent = retry ? 'Retry ' + name : 'Try ' + server.textContent.trim();
    element.append(label, wait, change);
    wait.onclick = () => {
      if (!panel || panel.element !== element) return;
      if (!item.failed && !item.at) {
        item.due = false;
        hide();
        item.timer = setTimeout(() => startupDeadline(item), 20000);
      } else finish();
    };
    change.onclick = () => {
      if (!panel || panel.element !== element || !isCurrent(item)) return;
      if (retry) {
        if (appPaused || document.hidden || inPip) return;
        // A rapid same-URL assignment can leave the failed document in place.
        // Reattach the site's own iframe in the same spot for a fresh context.
        // Detaching a fullscreen iframe would also exit fullscreen.
        finish();
        attempt = null;
        if (useDialog) frame.src = item.src;
        else frame.parentNode.insertBefore(frame, frame.nextSibling);
        sync();
        return;
      }
      if (nextServer(frame) !== server) {
        hide();
        show(item);
        return;
      }
      // Consume the choice before the site synchronously replaces the frame.
      finish();
      // A programmatic click does not move focus. Don't leave OK on the failed server.
      if (tv && !fullscreen) server.focus({preventScroll:true});
      selectServer(frame, item.src, server, tv && useDialog);
      if (tv && !fullscreen && server.scrollIntoView) {
        requestAnimationFrame(() => {
          if (document.activeElement === server) server.scrollIntoView({block:'center',behavior:'instant'});
        });
      }
    };

    const container = frame.closest('.player');
    // Give the two choices exclusive focus, including over a paused video.
    if (tv && window.__imTvKey) window.__imTvKey('dismiss_controls');
    panel = {element, previous:document.activeElement, wait, change};
    if (useDialog && typeof element.showModal === 'function') {
      element.addEventListener('cancel', finish);
      document.body.appendChild(element);
      element.showModal();
    } else if (tv && !fullscreen && document.body) {
      // The inline player can extend below the viewport when fullscreen
      // closes. Keep recovery in the same place above the remote hints.
      element.style.position = 'fixed';
      element.style.bottom = '10%';
      document.body.appendChild(element);
    } else {
      container.appendChild(element);
    }
    // Waiting is safe during slow starts. A refused request cannot recover by waiting.
    if (tv) {
      (item.failed ? change : wait).focus({preventScroll:true});
    }
  }

  // Replacing a provider's fullscreen iframe would also exit fullscreen.
  // Return to the shell underneath, or expand the stable player first.
  async function selectServer(frame, src, server, providerFullscreen) {
    if (providerFullscreen && currentFrame() === frame && frame.src === src) {
      const player = frame.closest('.player');
      const shell = frame.closest('.player-shell');
      try {
        if (player.matches(':fullscreen') || shell?.matches(':fullscreen')) {
          await document.exitFullscreen();
        } else if (!shell?.hasAttribute('data-tv-fullscreen')) {
          const toggle = shell?.querySelector('.tv-fullscreen-toggle');
          if (toggle) toggle.click();
          else await player.requestFullscreen();
        }
      } catch (e) {
        // A WebView can decline fullscreen without a gesture. The selected
        // server should still open in its normal inline player.
      }
    }
    if (currentFrame() === frame && frame.src === src && server.isConnected && !server.disabled &&
        server.getAttribute('aria-disabled') !== 'true') server.click();
  }

  // The site's radio buttons remain the source of truth. Opening the picker
  // never changes providers or interrupts playback until the viewer confirms.
  function chooseServer() {
    const frame = currentFrame();
    const fullscreen = document.fullscreenElement || document.webkitFullscreenElement ||
      (expanded && frame?.closest('[data-tv-fullscreen]'));
    if (!tv || !frame || panel || !fullscreen || !(fullscreen === frame || fullscreen.contains(frame))) return false;
    const options = serverButtons(frame)
      .filter(b => !b.disabled && b.getAttribute('aria-disabled') !== 'true');
    const current = options.findIndex(b => b.getAttribute('aria-checked') === 'true');
    if (current < 0 || options.length < 2) return false;
    // Keep startup covered behind the picker. Back may return to a server
    // that is still waiting for its first picture.
    // Only a modal dialog can sit above a provider's fullscreen iframe.
    const useDialog = fullscreen === frame;
    const element = document.createElement(useDialog ? 'dialog' : 'div');
    if (useDialog && typeof element.showModal !== 'function') return false;
    element.className = 'im-startup im-servers';
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', 'Choose server');
    const label = document.createElement('div');
    label.textContent = 'Choose server · ← → Move · OK Select · Back Cancel';
    element.append(label);
    const src = frame.src;
    const previous = episodeState(frame).names;
    const buttons = options.map((server, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      const name = server.textContent.trim();
      button.textContent = (i === current ? '✓ ' : '') + name;
      if (i !== current && previous.has(name)) {
        const status = document.createElement('small');
        status.textContent = 'Played here';
        button.append(status);
      }
      button.onclick = () => {
        if (!panel || panel.element !== element) return;
        if (i === current) { refresh(); return; }
        hide();
        selectServer(frame, src, server, useDialog);
      };
      element.append(button);
      return button;
    });
    panel = {element, previous:document.activeElement, buttons};
    if (useDialog) {
      element.addEventListener('cancel', refresh);
      document.body.appendChild(element);
      element.showModal();
    } else frame.closest('.player').appendChild(element);
    buttons[current].focus({preventScroll:true});
    return true;
  }

  // The site's anime Next button keeps playing. Its series pickers instead
  // close the player and render a fresh Play button after the transition.
  const episodeField = (page, name) => page.querySelector(
    '.episode-controls select[aria-label="' + name + '"],.episode-controls button.tv-select[aria-label^="' + name + ':"]');
  const fieldLabel = field => field?.tagName === 'SELECT' ? field.value : field?.textContent.trim();
  const episodeNumber = label => Number(/^(?:Episode\s+)?(\d+)\b/.exec(label || '')?.[1]);
  const waitForRender = (delay = 40) => new Promise(resolve => setTimeout(resolve, delay));

  // Series temporarily replace the player with the watch page while a
  // season loads. Cover that gap without exposing the underlying buttons.
  function showEpisodeWait(item, season) {
    if (!document.body || !(phoneFullscreen || (tv && (document.fullscreenElement ||
        document.webkitFullscreenElement || item.frame.closest('[data-tv-fullscreen]'))))) return;
    const note = item.wait = document.createElement('div');
    note.className = 'im-episode-wait';
    note.setAttribute('role','status');
    note.textContent = season ? 'Loading next season…' : 'Loading next episode…';
    document.body.appendChild(note);
  }

  function hideEpisodeWait(item) {
    if (!item?.wait) return;
    item.wait.remove();
    item.wait = null;
  }

  function cancelEpisodeWait() {
    if (!advancing?.wait) return false;
    hideEpisodeWait(advancing);
    advancing = null;
    return true;
  }

  // WebView removes its native fullscreen view along with the old iframe.
  // Keep the phone in the same immersive mode and expand the site's player
  // shell, which survives while the next episode and its controls load.
  let phoneFullscreen = null;
  function restoreInlinePlayer() {
    if (tv || inPip || phoneFullscreen || document.fullscreenElement || document.webkitFullscreenElement) return;
    const frame = currentFrame();
    if (!frame?.scrollIntoView) return;
    // The landscape scroll position can crop the top of the inline player
    // when Android switches back to portrait after Back.
    const align = () => {
      if (frame !== currentFrame() || phoneFullscreen || inPip ||
          document.fullscreenElement || document.webkitFullscreenElement) return;
      // The shell includes the player and its server bar.
      const shell = frame.closest('.player-shell') || frame;
      const box = shell.getBoundingClientRect();
      if (box.top < -1 && box.height <= window.innerHeight) {
        shell.scrollIntoView({block:'start',behavior:'instant'});
      }
    };
    requestAnimationFrame(align);
    window.addEventListener('resize', align, {once:true});
    setTimeout(() => window.removeEventListener('resize', align), 700);
  }

  function clearPhoneFullscreen() {
    if (!phoneFullscreen) return;
    hideEpisodeWait(phoneFullscreen.pending);
    clearTimeout(phoneFullscreen.timer);
    phoneFullscreen = null;
    document.documentElement.classList.remove('im-phone-fullscreen');
  }

  function releasePhoneFullscreen() {
    if (!phoneFullscreen) return;
    clearPhoneFullscreen();
    try { window.imEpisodeFullscreen?.postMessage('exit'); } catch (e) {}
  }

  async function keepPhoneFullscreen(item) {
    const bridge = window.imEpisodeFullscreen;
    if (!phoneFullscreen) {
      if (!bridge) return;
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (!fs || !(fs === item.frame || fs.contains(item.frame))) return;
      const screen = phoneFullscreen = {page:item.page, search:location.search};
      // Wait for Android to arm the handoff before changing the iframe.
      // Losing the bridge must never block ordinary autoplay.
      const ready = await new Promise(resolve => {
        const timeout = setTimeout(() => resolve(false), 500);
        try {
          bridge.onmessage = event => {
            clearTimeout(timeout);
            resolve(event.data === 'ready');
          };
          bridge.postMessage('hold');
        } catch (e) {
          clearTimeout(timeout);
          resolve(false);
        }
      });
      try { bridge.onmessage = null; } catch (e) {}
      if (phoneFullscreen !== screen) return;
      if (!ready) return releasePhoneFullscreen();
      document.documentElement.classList.add('im-phone-fullscreen');
    }
    phoneFullscreen.pending = item;
  }

  function playNext(item, number, button) {
    item.nextEpisode = number;
    // Start the missing-player timeout only once the season is ready.
    if (phoneFullscreen?.pending === item) {
      phoneFullscreen.timer = setTimeout(releasePhoneFullscreen, 10000);
    }
    button.click();
  }

  async function advanceEpisode(frame, captions) {
    const item = attempt;
    if (!item?.started || item.advanced || item.frame !== frame || frame.src !== item.src ||
        currentFrame() !== frame || !frame.isConnected || document.hidden || appPaused || inPip || panel ||
        document.querySelector('[data-tv-dialog]')) return;
    const page = frame.closest('.watch-page');
    const watch = /[?&]watch=(tv|anime)-(\d+)(?:&|$)/.exec(location.search);
    const parts = item.episode.id.split('/');
    if (!page || !watch || watch[1] !== parts[0] || watch[2] !== parts[1]) return;
    const episode = episodeField(page, 'Episode');
    if (!episode || episode.disabled || episodeNumber(fieldLabel(episode)) !== Number(parts[parts.length-1])) return;
    item.advanced = true;
    // The old iframe can disappear while the next season loads. Keep only
    // the subtitle choices here, independent of the ended video's progress.
    item.nextCaptions = captions || item.episode.captions;
    const search = location.search;
    const valid = () => advancing === item && page.isConnected && location.search === search &&
      !document.hidden && !appPaused && !inPip && !panel && (!attempt || attempt === item && frame.src === item.src);
    item.page = page;
    advancing = item;
    // Stop on a deliberate selection, navigation or another playback attempt.
    const cancel = e => {
      if (e.isTrusted && advancing === item && e.target !== item.wait) advancing = null;
    };
    const events = ['pointerdown','keydown','pagehide'];
    events.forEach(name => window.addEventListener(name, cancel, true));
    try {
      if (parts[0] === 'anime') {
        const next = Array.from(page.querySelectorAll('.episode-steps button')).find(b => b.textContent.trim() === 'Next');
        if (!next || next.disabled || next.getAttribute('aria-disabled') === 'true') return;
        if (!tv) await keepPhoneFullscreen(item);
        if (!valid() || currentFrame() !== frame || next.disabled || next.isConnected === false) return;
        playNext(item, Number(parts[2]) + 1, next);
        return;
      }
      const season = episodeField(page, 'Season');
      if (!season || season.disabled || (season.tagName === 'SELECT' && season.value !== parts[2])) return;
      let expectedSeason = fieldLabel(season), expectedEpisode;
      for (const name of ['Episode','Season']) {
        const field = episodeField(page, name);
        if (!valid() || !field || field.disabled || document.querySelector('[data-tv-dialog]')) return;
        const native = field.tagName === 'SELECT';
        let selected, dialog;
        if (native) selected = field.options[field.selectedIndex];
        else {
          field.click();
          await waitForRender();
          const list = document.querySelector('[data-tv-dialog] [role="listbox"][aria-label="' + name + '"]');
          if (!list || field.getAttribute('aria-expanded') !== 'true') return;
          dialog = list.closest('[data-tv-dialog]');
          selected = list.querySelector('[role="option"][aria-selected="true"]');
        }
        if (!valid()) return;
        const next = selected?.nextElementSibling;
        if (!next || next.disabled || next.getAttribute('aria-disabled') === 'true') {
          if (dialog) {
            dialog.querySelector('.tv-dialog-close')?.click();
            await waitForRender();
          }
          if (!selected || next || name === 'Season') return;
          continue;
        }
        const value = native ? next.value : next.textContent.trim();
        if (name === 'Season') expectedSeason = value;
        else expectedEpisode = value;
        if (!tv) {
          await keepPhoneFullscreen(item);
          if (!valid() || currentFrame() !== frame || next.isConnected === false ||
              selected.nextElementSibling !== next || (native && field.options[field.selectedIndex] !== selected)) return;
        }
        showEpisodeWait(item, name === 'Season');
        if (native) {
          field.value = value;
          field.dispatchEvent(new Event('change', {bubbles:true}));
        } else next.click();
        break;
      }
      // Season changes also fetch the episode list. Wait for that list
      // and the matching selection instead of guessing an episode URL.
      // Respond quickly to local changes, then allow a slow season request
      // the same 20 seconds as a player startup. Stop on a reported error.
      for (let n = 0; n < 108; n++) {
        await waitForRender(n < 10 ? 40 : 200);
        if (!valid() || document.querySelector('[data-tv-dialog]')) return;
        const play = page.querySelector('.detail-art .big-play');
        const choice = episodeField(page, 'Episode');
        if (!play || play.disabled || !choice || choice.disabled || currentFrame() ||
            fieldLabel(episodeField(page, 'Season')) !== expectedSeason) {
          if (page.querySelector('.error-text')?.textContent?.trim()) return;
          continue;
        }
        const label = fieldLabel(choice);
        if (!episodeNumber(label) || (expectedEpisode && label !== expectedEpisode)) return;
        playNext(item, episodeNumber(label), play);
        if (item.wait) await waitForRender();
        return;
      }
    } finally {
      hideEpisodeWait(item);
      events.forEach(name => window.removeEventListener(name, cancel, true));
      if (advancing === item && !item.nextEpisode) advancing = null;
      if (!item.nextEpisode && phoneFullscreen?.pending === item) releasePhoneFullscreen();
    }
  }

  // Keep update prompts out of the whole expanded view, including the wait
  // for native fullscreen and iframe changes between episodes.
  let expandedShell = null;
  function reportTvExpansion() {
    const shell = document.querySelector('[data-tv-fullscreen]');
    if (!!shell !== !!expandedShell) {
      try { window.imEpisodeFullscreen?.postMessage(shell ? 'expanded' : 'inline'); } catch (e) {}
    }
    expandedShell = shell;
    return shell;
  }

  // Expanded view belongs to the watch page. A quick server fallback can
  // replace the iframe before we know whether native fullscreen was granted.
  function syncExpanded() {
    if (!tv || !window.__imFs) return;
    const shell = reportTvExpansion();
    const native = document.fullscreenElement || document.webkitFullscreenElement;
    if (native || !shell) {
      clearTimeout(expandTimer);
      expandTimer = null;
      const leaving = expanded && !native;
      expanded = false;
      if (leaving) window.__imFs(false);
      return;
    }
    if (expanded || expandTimer) return;
    expandTimer = setTimeout(() => {
      expandTimer = null;
      if (document.fullscreenElement || document.webkitFullscreenElement ||
          !currentFrame()?.closest('[data-tv-fullscreen]')) return;
      expanded = true;
      window.__imFs(true);
    }, 300);
  }

  // Only the catalogue knows the selected episode. A nested player can
  // request a language, never supply a title ID or a download address.
  function vidCaptionKey(frame) {
    if (!frame || attempt?.frame !== frame || frame.src !== attempt.src ||
        frame !== currentFrame() || !frame.isConnected) return;
    let key = /^https:\/\/vidsrc\.to\/(?:embed\/)?(tv\/\d+\/\d+\/\d+|movie\/\d+)\/?(?:[?#]|$)/.exec(frame.src)?.[1];
    if (!key && /^https:\/\/cinesrc\.st\/embed\/(?:movie\/\d+|tv\/\d+)(?:[/?#]|$)/.test(frame.src)) {
      const u = new URL(frame.src);
      const movie = /^\/embed\/(movie\/\d+)\/?$/.exec(u.pathname);
      const tvShow = /^\/embed\/(tv\/\d+)\/?$/.exec(u.pathname);
      const s = u.searchParams.get('s'), e = u.searchParams.get('e');
      key = movie ? movie[1] : (tvShow && /^\d+$/.test(s) && /^\d+$/.test(e) ? tvShow[1] + '/' + s + '/' + e : '');
    }
    const title = /[?&]watch=(tv|movie)-(\d+)(?:&|$)/.exec(location.search);
    if (key && title && key === attempt.episode.id &&
        key.split('/').slice(0,2).join('/') === title[1] + '/' + title[2]) return key;
  }

  async function lookupVidCaptions(frame, request) {
    const key = vidCaptionKey(frame), item = attempt;
    const lang = request?.language, duration = request?.duration;
    if (!key || !item.started || appPaused || document.hidden || inPip ||
        item.episode.captions?.language === 'off' || typeof window.__imSubtitleLookup !== 'function' ||
        typeof lang !== 'string' || !/^(?:fil|[a-z]{2}(?:-[A-Z]{2})?)$/.test(lang) ||
        !Number.isFinite(duration) || duration < 120 || duration > 43200) return null;
    const last = item.lookup;
    if (last?.lang === lang && Math.abs(last.duration - duration) < 3 &&
        !last.controller.signal.aborted) return last.promise;
    last?.controller.abort();
    const controller = new AbortController();
    const lookup = item.lookup = {lang,duration,controller};
    const timeout = setTimeout(() => controller.abort(),14000);
    lookup.promise = (async () => {
      try {
        const file = await window.__imSubtitleLookup(key,lang,duration,controller.signal);
        if (file && !controller.signal.aborted && item === attempt && key === vidCaptionKey(frame) &&
            item.episode.captions?.language !== 'off') return file;
      } catch (e) {
        // A subtitle outage must not affect the video or the provider's CC menu.
      } finally {
        clearTimeout(timeout);
      }
      if (item.lookup === lookup) item.lookup = null;
      return null;
    })();
    return lookup.promise;
  }

  function sync() {
    const frame = currentFrame();
    if (attempt && frame === attempt.frame && frame.src === attempt.src) return;
    attempt?.lookup?.controller.abort();
    finish();
    attempt = null;
    if (!frame || !frame.src || frame.src === 'about:blank') {
      if (!phoneFullscreen?.pending) releasePhoneFullscreen();
      return;
    }
    const record = episodeState(frame);
    const autoNext = advancing && advancing.page === frame.closest('.watch-page') &&
      record.id.startsWith(advancing.episode.id.split('/').slice(0,2).join('/') + '/') &&
      record.id.endsWith('/' + advancing.nextEpisode);
    if (autoNext) record.captions = advancing.nextCaptions;
    configurePlayer(frame,record.captions);
    const item = attempt = {frame, src:frame.src, episode:record, done:false, due:false};
    if (window.__imServerStatus) window.__imServerStatus(frame.src, false);
    if (phoneFullscreen) {
      if (autoNext && phoneFullscreen.pending === advancing) {
        clearTimeout(phoneFullscreen.timer);
        phoneFullscreen.pending = null;
        phoneFullscreen.episode = record.id;
      } else if (phoneFullscreen.episode !== record.id || phoneFullscreen.page !== frame.closest('.watch-page')) {
        releasePhoneFullscreen();
      }
      if (phoneFullscreen) window.__imFs(true);
    }
    advancing = null;
    syncExpanded();
    const wave = /^https:\/\/embedwave\.cc\//.test(frame.src);
    const firstWave = wave && !record.triedOther;
    const server = serverName();
    showLoading(item, server ? 'Starting ' + server + '…' : 'Starting playback…');
    if (/^https:\/\/vidsrc\.to\//.test(frame.src)) {
      item.landingTimer = setTimeout(() => startLanding(item, 12), 750);
    }
    if (!wave) record.triedOther = true;
    item.language = originalLanguage(frame);
    item.timer = setTimeout(() => startupDeadline(item), firstWave ? 12000 : 20000);
  }

  function refresh() {
    hide();
    if (attempt) show(attempt);
  }

  function key(name) {
    if (name === 'back' && cancelEpisodeWait()) return true;
    if (!panel && attempt?.loading && ['ok','media_play','media_toggle'].includes(name)) {
      clearLoading(attempt);
      // The same key still reaches the selected player's manual Play action.
    }
    if (!panel || !panel.element.isConnected) return false;
    if (panel.buttons) {
      const buttons = panel.buttons;
      const index = Math.max(0, buttons.indexOf(document.activeElement));
      if (name === 'back' || name === 'up' || name === 'down') refresh();
      else if (name === 'left') buttons[Math.max(0, index - 1)].focus({preventScroll:true});
      else if (name === 'right') buttons[Math.min(buttons.length - 1, index + 1)].focus({preventScroll:true});
      else if (name === 'ok') buttons[index].click();
      else return false;
      return true;
    }
    const {wait, change} = panel;
    if (name === 'back') finish();
    else if (name === 'left' || name === 'up') wait.focus({preventScroll:true});
    else if (name === 'right' || name === 'down') change.focus({preventScroll:true});
    else if (name === 'ok') (document.activeElement === change ? change : wait).click();
    else return false;
    return true;
  }

  window.__imStartup = {
    key,
    vidCaptionKey,
    lookupVidCaptions,
    cancelEpisodeWait,
    ended:advanceEpisode,
    exitPhoneFullscreen() {
      cancelEpisodeWait();
      clearPhoneFullscreen();
      restoreInlinePlayer();
    },
    keepingExpanded:() => !!((expanded || expandTimer) && !document.fullscreenElement &&
      !document.webkitFullscreenElement && attempt?.frame.closest('[data-tv-fullscreen]')),
    setPaused(paused) {
      appPaused = paused;
      if (paused) {
        hideEpisodeWait(advancing);
        advancing = null;
      }
    },
    serverName,
    chooseServer,
    // Keep the latest choice while the server iframe is replaced. The
    // record belongs to this watch page and this movie or episode only.
    updateCaptions(frame, prefs) {
      if (attempt?.frame === frame && attempt.src === frame.src && frame === currentFrame()) {
        if (prefs.language && prefs.language !== attempt.episode.captions?.language) {
          attempt.lookup?.controller.abort();
        }
        attempt.episode.captions = prefs;
        if (prefs.language === 'off') delete attempt.episode.sessionTrack;
        return true;
      }
      return false;
    },
    // The record belongs to this watch page and episode. It is never
    // serialized to history or carried forward by next-episode playback.
    storeSessionTrack(frame, origin, key, track) {
      if (attempt?.frame !== frame || attempt.src !== frame.src || frame !== currentFrame() ||
          !/^https:\/\/(cinesrc\.st|vidlink\.pro|(?:player\.)?vidfast\.vc)$/.test(origin)) return;
      const frameOrigin = new URL(frame.src).origin;
      const vidFastOrigin = /^https:\/\/(?:player\.)?vidfast\.vc$/;
      if ((frameOrigin !== origin && !(vidFastOrigin.test(frameOrigin) && vidFastOrigin.test(origin))) ||
          key !== attempt.episode.id ||
          !/^tv\/\d+\/\d+\/\d+$/.test(key) ||
          /[?&]watch=tv-(\d+)(?:&|$)/.exec(location.search)?.[1] !== key.split('/')[1]) return;
      attempt.episode.sessionTrack = track;
    },
    sessionTrack(frame) {
      if (attempt?.frame === frame && attempt.src === frame.src && frame === currentFrame() &&
          /^https:\/\/vidsrc\.to\/(?:embed\/)?tv\/\d+\/\d+\/\d+\/?(?:[?#]|$)/.test(frame.src) &&
          attempt.episode.captions?.language !== 'off') return attempt.episode.sessionTrack;
    },
    episodeCaptions(frame, defaults) {
      if (attempt?.frame === frame && attempt.src === frame.src && frame === currentFrame()) {
        if (!attempt.episode.captions && defaults) attempt.episode.captions = defaults();
        return attempt.episode.captions;
      }
    },
    async replyLanguage(frame, port) {
      const item = attempt;
      const code = item && item.frame === frame && item.language ? await item.language : null;
      // Metadata may arrive after playback starts, or after switching servers.
      if (item && item === attempt && item.frame === frame && item.src === frame.src &&
          frame === currentFrame() && code !== null) {
        port.postMessage(code);
        if (code && !item.episode.triedOther) {
          // The reply port binds this result to the exact lookup and player.
          const expiry = setTimeout(() => port.close(), 6000);
          port.onmessage = event => {
            clearTimeout(expiry);
            port.close();
            if (event.data === 'missing' && item.started) switchFromWave(item);
          };
          return;
        }
      }
      port.close();
    },
    failed(src) {
      const item = attempt;
      if (!item || item.due || !isCurrent(item)) return;
      // VidNest redirects to .org. VidSrc loads its movie or episode inside
      // KeepFast. Match only the corresponding player, including the full path.
      if (item.src !== src &&
          item.src.replace(/^https:\/\/vidnest\.fun\//, 'https://vidnest.org/') !== src &&
          item.src.replace(/^https:\/\/player\.vidfast\.vc\//, 'https://vidfast.vc/') !== src &&
          item.src.replace(/^https:\/\/vidfast\.vc\//, 'https://player.vidfast.vc/') !== src &&
          item.src.replace(/^https:\/\/vidsrc\.to\/embed\//, 'https://keepfast.st/embed/') !== src) return;
      clearTimeout(item.timer);
      clearTimeout(item.landingTimer);
      item.failed = true;
      const name = serverName();
      item.episode.names.delete(name);
      if (tv && window.__imServerStatus) window.__imServerStatus(item.src, false);
      startupDeadline(item);
    },
    started(frame, port, visible) {
      if (attempt && attempt.frame === frame && frame.src === attempt.src) {
        if (port && !attempt.started) allowStartupSound(attempt, port, visible);
        else port?.close();
        // The viewer may restart the episode while a picker or Android's
        // fullscreen reply is pending. The next real end can advance again.
        if (attempt.advanced && !attempt.nextEpisode) {
          if (advancing === attempt) advancing = null;
          attempt.advanced = false;
        }
        attempt.started = true;
        const name = serverName();
        attempt.episode.names.add(name);
        if (window.__imServerStatus) window.__imServerStatus(frame.src, true);
        finish(true);
      } else port?.close();
    },
    // The player has already tried one recovery and checked the visible frame chain.
    // Use the existing text badge if the site has no usable server selector.
    buffering(frame, at, port) {
      const item = attempt;
      // Keep OK on the viewer's chosen server if a stall report arrives mid-selection.
      if (!item || item.frame !== frame || frame.src !== item.src || item.port || panel?.buttons) return false;
      finish();
      item.done = false;
      item.failed = false;
      item.due = true;
      item.at = at;
      show(item);
      if (!panel) {
        finish();
        return false;
      }
      item.port = port;
      port.onmessage = event => {
        if (attempt === item && item.port === port && event.data === 'clear') finish();
      };
      item.timer = setTimeout(finish, 12000);
      return true;
    },
    setPip(active) {
      inPip = active;
      if (active && attempt) clearLoading(attempt);
      refresh();
    }
  };
  if (tv) window.addEventListener('keydown', event => {
    if (advancing?.wait && /^(Arrow(Left|Right|Down|Up)|Enter|Escape)$/.test(event.key)) {
      if (event.key === 'Escape') cancelEpisodeWait();
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!panel || !panel.element.contains(document.activeElement)) return;
    const keys = {ArrowLeft:'left', ArrowRight:'right', ArrowUp:'up', ArrowDown:'down', Enter:'ok', Escape:'back'};
    if (!key(keys[event.key])) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  if (tv) document.addEventListener('focusin', event => {
    if (!panel || !panel.element.isConnected || panel.element.contains(event.target)) return;
    if (event.target.matches('.tv-fullscreen-toggle, .player iframe')) {
      const target = panel.change && attempt && attempt.failed ? panel.change : panel.wait;
      if (target) target.focus({preventScroll:true});
    }
  });

  new MutationObserver(changes => {
    if (phoneFullscreen && (!phoneFullscreen.page.isConnected || location.search !== phoneFullscreen.search)) {
      releasePhoneFullscreen();
    }
    if (tv && changes.some(change => change.attributeName === 'data-tv-fullscreen')) syncExpanded();
    // Site navigation can remove the entire watch page without an attribute change.
    else if (expandedShell?.isConnected === false) reportTvExpansion();
    if (changes.some(frameChanged)) sync();
  }).observe(document, {childList:true, subtree:true, attributeFilter:['src','data-tv-fullscreen']});
  document.addEventListener('visibilitychange', refresh);
  if (tv) window.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement || document.webkitFullscreenElement) syncExpanded();
  }, true);
  document.addEventListener('fullscreenchange', () => {
    refresh();
    restoreInlinePlayer();
  });
  window.addEventListener('pagehide', finish);
  window.addEventListener('pagehide', releasePhoneFullscreen);

  function install() {
    const style = document.createElement('style');
    style.textContent =
      '.im-startup,.im-loading{position:absolute;inset:auto 0 5%;z-index:2147483647;margin:0 auto;' +
      'box-sizing:border-box;width:max-content;max-width:96%;padding:.75em;border:1px solid #ffffff38;' +
      'background:#15171bf5;color:white;border-radius:14px;text-align:center;' +
      'font:500 ' + (tv ? 'clamp(20px,2.6vh,34px)' : 'clamp(13px,3.6vw,16px)') + '/1.35 system-ui,sans-serif}' +
      'dialog.im-startup{position:fixed}' +
      'dialog.im-startup::backdrop{background:transparent}' +
      '.watch-page .player{position:relative}' +
      '.im-episode-wait{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;' +
      'background:#000;color:white;font:500 clamp(16px,3vh,32px)/1.4 system-ui,sans-serif;touch-action:none}' +
      'html.im-phone-fullscreen,html.im-phone-fullscreen body{overflow:hidden!important;background:black!important}' +
      '.im-phone-fullscreen .watch-page{z-index:2147483646!important;transform:none!important;animation-duration:0s!important}' +
      '.im-phone-fullscreen .watch-page .player-shell{position:fixed!important;inset:0!important;z-index:2147483647!important;' +
      'background:black!important;overflow:hidden!important}' +
      '.im-phone-fullscreen .player-shell .detail-art{visibility:hidden!important}' +
      '.im-phone-fullscreen .watch-page :is(.player-shell,.player-frame,.player,.player iframe){' +
      'width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;aspect-ratio:auto!important;' +
      'padding:0!important;margin:0!important;border:0!important;border-radius:0!important;' +
      'animation-duration:0s!important;animation-delay:0s!important;transform:none!important;transition:none!important}' +
      '.watch-page .player .im-loading{appearance:none;position:absolute;inset:0;z-index:2147483646;display:flex;' +
      'flex-direction:column;align-items:center;justify-content:center;gap:.75em;' +
      'width:100%;max-width:none;height:100%;padding:0;border:0;border-radius:0;' +
      'background:#080b10;color:#f5f7fc;cursor:pointer;touch-action:manipulation}' +
      '.im-loading:before{content:"";width:1.6em;height:1.6em;border-radius:50%;border:.16em solid #334155;' +
      'border-top-color:#56b1ff;animation:im-loading-spin .9s linear infinite}' +
      '.im-loading:after{content:attr(data-hint);font-size:.9em;color:#b8c4d6}' +
      '@keyframes im-loading-spin{to{transform:rotate(360deg)}}' +
      '@media(prefers-reduced-motion:reduce){.im-loading:before{animation:none}}' +
      '.im-startup button{appearance:none;font:inherit;font-weight:600;min-height:max(44px,2.6em);' +
      'padding:.45em .8em;margin:.6em .2em 0;border:0;border-radius:10px;background:#343840;color:white}' +
      '.im-startup:not(.im-servers) button:last-child,.im-startup.im-servers button:focus{background:white;color:#121418}' +
      '.im-startup.im-servers{top:50%;bottom:auto;transform:translateY(-50%);color:#bfdeff;' +
      'background:linear-gradient(145deg,#152438fa,#0d111afa 60%);border-color:#b6d8ff45;' +
      'box-shadow:0 1.2vh 4vh #000a;padding:1em;border-radius:1.6vh}' +
      '.im-servers button{vertical-align:middle}.im-servers small{display:block;font-size:.76em}' +
      '.im-startup button:focus{outline:3px solid #69baff;outline-offset:2px}';
    document.head.appendChild(style);
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
})();
