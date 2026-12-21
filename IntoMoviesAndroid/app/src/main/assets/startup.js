// Only the watch page owns the timeout. A provider may hang before it even creates a video.
(() => {
  'use strict';
  if (window !== window.top || location.hostname !== 'intomovies.vercel.app' || window.__imStartup) return;

  const tv = window.__imTv === true;
  const selector = '.watch-page .player iframe';
  let attempt = null;
  let panel = null;
  let inPip = false;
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
      if (rect.width && rect.height &&
          document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === frame) {
        return frame;
      }
    }
    return null;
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
    for (let offset = 1; offset < servers.length; offset++) {
      const button = servers[(index + offset) % servers.length];
      if (!button.disabled && button.getAttribute('aria-disabled') !== 'true') return button;
    }
    return null;
  }

  function clearLoading(item) {
    if (!item.loading) return;
    item.loading.remove();
    item.loading = null;
  }

  function showLoading(item, text) {
    if (document.hidden || inPip || panel) return;
    const note = item.loading = document.createElement('div');
    // TV focus treats .im-startup as an interactive dialog.
    note.className = 'im-loading';
    note.setAttribute('role', 'status');
    note.textContent = text;
    item.frame.closest('.player').appendChild(note);
  }

  // Only leave Wave on the first attempt for this episode. Once the viewer
  // tries another server, returning to Wave is an explicit choice.
  function switchFromWave(item) {
    const frame = item.frame, record = item.episode;
    if (attempt !== item || item.src !== frame.src || !frame.isConnected ||
        currentFrame() !== frame || document.hidden || inPip || panel || record.triedOther ||
        !/^https:\/\/embedwave\.cc\//.test(frame.src) || serverName() !== 'Wave') return;
    const servers = serverButtons(frame);
    const server = servers.find(b => b.textContent.trim() === 'VidSrc' &&
      !b.disabled && b.getAttribute('aria-disabled') !== 'true') || nextServer(frame);
    if (!server) return;
    record.triedOther = true;
    record.autoStart = server.textContent.trim();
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
    if (!isCurrent(item) || document.hidden || inPip || panel || serverName() !== 'VidSrc') return;
    item.frame.contentWindow.postMessage({imMedia:'startLanding'}, '*');
    if (remaining > 1) item.landingTimer = setTimeout(() => startLanding(item, remaining - 1), 1000);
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
    const server = nextServer(frame);
    if (!server || !frame.getClientRects().length) return;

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
    label.textContent = item.failed ? name + ' is unavailable. Try another server.' :
      item.at ? name + ' · Buffering at ' + item.at + '. Try another server.' :
      name + ' · Taking too long? Try another server.';
    const wait = document.createElement('button');
    const change = document.createElement('button');
    wait.type = change.type = 'button';
    wait.textContent = item.failed ? 'Dismiss' : 'Keep waiting';
    change.textContent = 'Try ' + server.textContent.trim();
    element.append(label, wait, change);
    wait.onclick = () => {
      if (panel && panel.element === element) finish();
    };
    change.onclick = () => {
      if (!panel || panel.element !== element || !isCurrent(item)) return;
      if (nextServer(frame) !== server) {
        hide();
        show(item);
        return;
      }
      // Consume the choice before the site synchronously replaces the frame.
      finish();
      // A programmatic click does not move focus. Don't leave OK on the failed server.
      if (tv && !fullscreen) server.focus({preventScroll:true});
      server.click();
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

  // The site's radio buttons remain the source of truth. Opening the picker
  // never changes providers or interrupts playback until the viewer confirms.
  function chooseServer() {
    const frame = currentFrame();
    const fullscreen = document.fullscreenElement || document.webkitFullscreenElement;
    if (!tv || !frame || panel || !fullscreen || fullscreen === frame || !fullscreen.contains(frame)) return false;
    const options = serverButtons(frame)
      .filter(b => !b.disabled && b.getAttribute('aria-disabled') !== 'true');
    const current = options.findIndex(b => b.getAttribute('aria-checked') === 'true');
    if (current < 0 || options.length < 2) return false;
    if (attempt) clearLoading(attempt);
    const element = document.createElement('div');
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
        if (currentFrame() === frame && frame.src === src && server.isConnected) server.click();
      };
      element.append(button);
      return button;
    });
    panel = {element, previous:document.activeElement, buttons};
    frame.closest('.player').appendChild(element);
    buttons[current].focus({preventScroll:true});
    return true;
  }

  function sync() {
    const frame = currentFrame();
    if (attempt && frame === attempt.frame && frame.src === attempt.src) return;
    finish();
    attempt = null;
    if (!frame || !frame.src || frame.src === 'about:blank') return;
    const item = attempt = {frame, src:frame.src, done:false, due:false};
    if (window.__imServerStatus) window.__imServerStatus(frame.src, false);
    const record = item.episode = episodeState(frame);
    const wave = /^https:\/\/embedwave\.cc\//.test(frame.src);
    const firstWave = wave && !record.triedOther;
    if (wave) showLoading(item, 'Waiting for Wave…');
    else if (record.autoStart && record.autoStart === serverName()) {
      showLoading(item, 'Trying ' + record.autoStart + '…');
    }
    if ((tv || record.autoStart === 'VidSrc') && /^https:\/\/vidsrc\.to\//.test(frame.src)) {
      item.landingTimer = setTimeout(() => startLanding(item, 12), 750);
    }
    record.autoStart = null;
    if (!wave) record.triedOther = true;
    item.language = originalLanguage(frame);
    item.timer = setTimeout(() => startupDeadline(item), firstWave ? 12000 : 20000);
  }

  function refresh() {
    hide();
    if (attempt) show(attempt);
  }

  function key(name) {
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
    serverName,
    chooseServer,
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
      if (!item || item.src !== src || item.due || !isCurrent(item)) return;
      clearTimeout(item.timer);
      item.failed = true;
      if (tv) item.episode.names.delete(serverName());
      if (tv && window.__imServerStatus) window.__imServerStatus(src, false);
      startupDeadline(item);
    },
    started(frame) {
      if (attempt && attempt.frame === frame && frame.src === attempt.src) {
        attempt.started = true;
        if (tv) attempt.episode.names.add(serverName());
        if (window.__imServerStatus) window.__imServerStatus(frame.src, true);
        finish(true);
      }
    },
    // The player has already tried one recovery and checked the visible frame chain.
    // Use the existing text badge if the site has no usable server selector.
    buffering(frame, at, port) {
      const item = attempt;
      if (!item || item.frame !== frame || frame.src !== item.src || item.port) return false;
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

  const hasFrame = node => node.nodeType === 1 && (node.tagName === 'IFRAME' || node.querySelector('iframe'));
  new MutationObserver(changes => {
    for (const change of changes) {
      if (change.type === 'attributes' ? change.target.tagName === 'IFRAME' :
          Array.from(change.addedNodes).some(hasFrame) || Array.from(change.removedNodes).some(hasFrame)) {
        sync();
        break;
      }
    }
  }).observe(document, {childList:true, subtree:true, attributeFilter:['src']});
  document.addEventListener('visibilitychange', refresh);
  document.addEventListener('fullscreenchange', refresh);
  window.addEventListener('pagehide', finish);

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
      '.im-loading{pointer-events:none;bottom:10%;padding:.45em 1em}' +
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
