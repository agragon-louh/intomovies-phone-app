// Phone fullscreen only. Report the active player's controls without handling any input.
(() => {
  const top = window === window.top;
  const bridge = top && location.origin === 'https://intomovies.vercel.app' && window.imLockVisibility;
  if (top && !bridge) return;

  // Wave draws its own buttons over a disabled Video.js control bar.
  // VidSrc also uses its own markup instead of JW Player's normal flags.
  function visibility(video) {
    const wave = video.closest('.cinematic-player');
    if (wave && wave.classList.contains('cinematic-player')) {
      const overlay = wave.querySelector('.controls-bg-target.opacity-100, .controls-bg-target.opacity-0');
      if (overlay) return overlay.classList.contains('opacity-100');
    }
    let controls;
    for (let el = video; el && !controls; el = el.getRootNode().host) {
      controls = el.closest('media-controller, #player.jw, .jwplayer, .plyr, .video-js, [data-controls-visible], [data-media-player]');
    }
    if (!controls) return null;
    const has = name => controls.classList.contains(name);
    if (controls.tagName === 'MEDIA-CONTROLLER') {
      return !controls.hasAttribute('userinactive') && !controls.hasAttribute('user-inactive');
    }
    if (has('jw')) return has('show-ui') && !has('landing') && !controls.querySelector('.jw-menu.is-open');
    if (controls.hasAttribute('data-media-player')) return controls.hasAttribute('data-controls');
    if (has('jwplayer')) {
      return !has('jw-flag-controls-hidden') &&
        !(has('jw-flag-user-inactive') && (has('jw-state-playing') || has('jw-state-buffering')));
    }
    if (has('plyr')) return !has('plyr--hide-controls');
    if (has('video-js')) return !has('vjs-controls-disabled') && !(has('vjs-user-inactive') && has('vjs-playing'));
    const value = controls.getAttribute('data-controls-visible');
    return value === 'true' ? true : value === 'false' ? false : null;
  }

  let resolve, last, pending, children = new WeakMap();
  function report(visible) {
    if (last === visible) return;
    last = visible;
    const state = visible == null ? 'unknown' : visible ? 'shown' : 'hidden';
    if (top) bridge.postMessage(state);
    else window.parent.postMessage({imLockVisibility: state}, '*');
  }

  function refresh() {
    const active = resolve();
    const visible = active && active.tagName === 'VIDEO' ? visibility(active) : null;
    if (document.documentElement) document.documentElement.classList.toggle('im-controls-open', visible === true);
    if (!active) return report(null);
    // VidSrc replaces its landing page with a new player document. Observe
    // the actual player tree even if the frame window was retained.
    const player = active.tagName === 'VIDEO' && active.closest('#player.jw');
    if (player && player.id === 'player') observer.observe(player, options);
    for (let root = active.getRootNode(); root.host; root = root.host.getRootNode()) {
      observer.observe(root, options);
    }
    if (active.tagName === 'IFRAME') {
      const child = active.contentWindow;
      return report(children.has(child) ? children.get(child) : null);
    }
    report(visible);
  }

  function schedule() {
    if (resolve && !pending) pending = requestAnimationFrame(() => {
      pending = 0;
      refresh();
    });
  }

  function receive(event) {
    const state = event.data && event.data.imLockVisibility;
    if (!event.isTrusted || !event.source || event.source === window || event.source.parent !== window ||
        (state !== 'shown' && state !== 'hidden' && state !== 'unknown')) return;
    children.set(event.source, state === 'unknown' ? null : state === 'shown');
    // Relay immediately so each nesting level doesn't add another display frame.
    refresh();
  }

  // Ignore clock text, progress bars and the player's temporary hit-test styles.
  const media = 'video, iframe';
  const options = {subtree:true, childList:true, attributeOldValue:true,
    attributeFilter:['userinactive', 'user-inactive', 'data-controls', 'data-controls-visible', 'class', 'style', 'hidden']};
  const observer = new MutationObserver(changes => {
    const styles = new Set();
    for (const change of changes) {
      if (change.type === 'childList') {
        for (const node of [...change.addedNodes, ...change.removedNodes]) {
          if (node.nodeType === 1 && (node.matches(media) || node.querySelector(media))) return schedule();
        }
      } else {
        const el = change.target;
        if (change.attributeName === 'style') {
          if (styles.has(el)) continue;
          styles.add(el);
          if (el.getAttribute('style') === change.oldValue) continue;
        }
        if (el.matches('video, iframe, .controls-bg-target, .jw-menu') || el.querySelector(media) || el.shadowRoot) return schedule();
      }
    }
  });
  function leaving() { report(null); }
  window.__imLockSync = getActive => {
    if (getActive && !resolve) {
      observer.observe(document, options);
      window.addEventListener('message', receive);
      window.addEventListener('resize', schedule);
      window.addEventListener('pagehide', leaving);
    } else if (!getActive && resolve) {
      observer.disconnect();
      window.removeEventListener('message', receive);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('pagehide', leaving);
      if (pending) cancelAnimationFrame(pending);
      pending = 0;
      children = new WeakMap();
    }
    if (!getActive) {
      last = undefined;
      if (document.documentElement) document.documentElement.classList.remove('im-controls-open');
    }
    resolve = getActive;
    if (resolve) refresh();
  };
})();
