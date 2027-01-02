// Phone fullscreen swipe arbitration. Tell Android where a real touch began.
(() => {
  const MESSAGE = 'im-fullscreen-touch-target';
  const SITE_ORIGIN = 'https://intomovies.vercel.app';
  const MENU = '[role="menu"], [role="listbox"], [role="menuitem"], [role="menuitemradio"], ' +
    '[role="menuitemcheckbox"], .notflix-settings-menu, .jw-settings-menu, .plyr__menu__container, ' +
    '.jw-menu, .jw-controls, .vjs-menu, .vf-menu, .emb-menu, media-menu, media-menu-items, aside[role="dialog"], [role="dialog"]';
  const isTop = window === window.top;
  const bridge = isTop && location.origin === SITE_ORIGIN && window.imFullscreenSwipe;
  if (isTop && !bridge) return;

  function send(target) {
    if (isTop) bridge.postMessage(target);
    else window.parent.postMessage({ type: MESSAGE, target }, window.parent === window.top ? SITE_ORIGIN : '*');
  }

  function isMenu(e) {
    for (const el of e.composedPath()) {
      if (!el || typeof el.matches !== 'function') continue;
      if (el.matches(MENU)) return true;
      if (el === document.body || el === document.documentElement) continue;
      if (el.scrollHeight > el.clientHeight && /^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY)) {
        return true;
      }
    }
    return false;
  }

  window.addEventListener('touchstart', e => {
    if (!e.isTrusted || e.touches.length !== 1) return;
    // Convert the event's monotonic age to wall time for comparison with Android's input event.
    const time = Math.round(Date.now() - (performance.now() - e.timeStamp));
    send((isMenu(e) ? 'm' : 'c') + time);
  }, { capture: true, passive: true });

  window.addEventListener('message', e => {
    if (!e.isTrusted || !e.source || e.source === window || e.source.parent !== window ||
        e.data?.type !== MESSAGE || typeof e.data.target !== 'string' || !/^[mc]\d{13}$/.test(e.data.target)) return;
    let fs = document.fullscreenElement || document.webkitFullscreenElement;
    while (fs?.shadowRoot?.fullscreenElement) fs = fs.shadowRoot.fullscreenElement;
    if (fs?.tagName === 'IFRAME' && fs.contentWindow !== e.source) return;
    send(e.data.target);
  }, true);
})();
