// Only the watch page owns the timeout. A provider may hang before it even creates a video.
(() => {
  'use strict';
  if (window !== window.top || location.hostname !== 'intomovies.vercel.app' || window.__imStartup) return;

  const tv = window.__imTv === true;
  const selector = '.watch-page .player iframe';
  let attempt = null;
  let panel = null;
  let inPip = false;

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

  function nextServer(frame) {
    const page = frame.closest('.watch-page');
    const servers = Array.from(page.querySelectorAll('.server-bar button[role="radio"]'));
    const index = servers.findIndex(button => button.getAttribute('aria-checked') === 'true');
    if (index < 0) return null;
    for (let offset = 1; offset < servers.length; offset++) {
      const button = servers[(index + offset) % servers.length];
      if (!button.disabled && button.getAttribute('aria-disabled') !== 'true') return button;
    }
    return null;
  }

  function hide() {
    if (!panel) return;
    const previous = panel.previous;
    const restore = panel.element.contains(document.activeElement);
    panel.element.remove();
    panel = null;
    if (restore && previous && previous.isConnected) previous.focus({preventScroll:true});
  }

  function finish() {
    if (!attempt) return;
    clearTimeout(attempt.timer);
    if (attempt.port) {
      attempt.port.close();
      attempt.port = null;
    }
    attempt.done = true;
    hide();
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
    element.setAttribute('aria-label', 'Playback is taking longer than expected');
    const label = document.createElement('div');
    label.setAttribute('role', 'status');
    label.textContent = item.at ? 'Buffering at ' + item.at + '. Try another server.' :
      'Taking too long? Try another server.';
    const wait = document.createElement('button');
    const change = document.createElement('button');
    wait.type = change.type = 'button';
    wait.textContent = 'Keep waiting';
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
      server.click();
    };

    const container = frame.closest('.player');
    panel = {element, previous:document.activeElement, wait, change};
    if (useDialog && typeof element.showModal === 'function') {
      element.addEventListener('cancel', finish);
      document.body.appendChild(element);
      element.showModal();
    } else {
      container.appendChild(element);
    }
    if (tv) wait.focus({preventScroll:true});
  }

  function sync() {
    const frame = currentFrame();
    if (attempt && frame === attempt.frame && frame.src === attempt.src) return;
    finish();
    attempt = null;
    if (!frame || !frame.src || frame.src === 'about:blank') return;
    const item = attempt = {frame, src:frame.src, done:false, due:false};
    item.timer = setTimeout(() => {
      item.due = true;
      show(item);
    }, 20000);
  }

  function refresh() {
    hide();
    if (attempt) show(attempt);
  }

  function key(name) {
    if (!panel || !panel.element.isConnected) return false;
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
    started(frame) {
      if (attempt && attempt.frame === frame && frame.src === attempt.src) finish();
    },
    // The player has already tried one recovery and checked the visible frame chain.
    // Use the existing text badge if the site has no usable server selector.
    buffering(frame, at, port) {
      const item = attempt;
      if (!item || item.frame !== frame || frame.src !== item.src || item.port) return false;
      finish();
      item.done = false;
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
      '.im-startup{position:absolute;inset:auto 0 5%;z-index:2147483647;margin:0 auto;' +
      'box-sizing:border-box;width:max-content;max-width:96%;padding:.75em;border:1px solid #ffffff38;' +
      'background:#15171bf5;color:white;border-radius:14px;text-align:center;' +
      'font:500 ' + (tv ? 'clamp(20px,2.6vh,34px)' : 'clamp(13px,3.6vw,16px)') + '/1.35 system-ui,sans-serif}' +
      'dialog.im-startup{position:fixed}' +
      'dialog.im-startup::backdrop{background:transparent}' +
      '.im-startup button{appearance:none;font:inherit;font-weight:600;min-height:max(44px,2.6em);' +
      'padding:.45em .8em;margin:.6em .2em 0;border:0;border-radius:10px;background:#343840;color:white}' +
      '.im-startup button:last-child{background:white;color:#121418}' +
      '.im-startup button:focus{outline:3px solid #69baff;outline-offset:2px}';
    document.head.appendChild(style);
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
})();
