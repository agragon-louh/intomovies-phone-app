/*
 * IntoMovies TV navigation: the remote's arrows move a highlight between the page's buttons,
 * links and fields. The app loads this only on a TV, and it does nothing outside the main frame
 * of intomovies.vercel.app. The app turns it on and off with __imNav.setActive(true|false) when
 * the viewer switches to the pointer, and reads __imNav.count() to know whether the page has
 * anything to highlight. No bridge: the app only calls evaluateJavascript.
 *
 * The site has its own TV mode (class "tv-mode" on <html>) with its own arrow keys. While that is
 * on, this script does nothing: no keys, no frame, no field changes, no player box. It is only a
 * fallback for a page without the site's TV mode. count() then answers SITE_TV (-2) so the app
 * knows the site is in charge.
 */
(function () {
  'use strict';

  // ---- Pure maths (unit tested with Node) --------------------------------------------------
  // Rects are {l, t, r, b} in the same coordinate space. Returns the index in `rects` of the
  // nearest item from `cur` in direction 'up' | 'down' | 'left' | 'right', or -1.
  function pickNext(cur, rects, dir) {
    var horizontal = dir === 'left' || dir === 'right';
    var forward = dir === 'right' || dir === 'down';
    var cx = (cur.l + cur.r) / 2, cy = (cur.t + cur.b) / 2;
    var best = -1, bestScore = Infinity;
    for (var i = 0; i < rects.length; i++) {
      var c = rects[i];
      if (c === cur) continue;
      var ccx = (c.l + c.r) / 2, ccy = (c.t + c.b) / 2;
      // Distance along the pressed direction, edge to edge, and the gap across it.
      var along, perpGap, perpCenter;
      if (horizontal) {
        if (forward ? !(ccx > cx && c.r > cur.r) : !(ccx < cx && c.l < cur.l)) continue;
        along = forward ? c.l - cur.r : cur.l - c.r;
        perpGap = Math.max(c.t - cur.b, cur.t - c.b, 0);
        perpCenter = Math.abs(ccy - cy);
      } else {
        if (forward ? !(ccy > cy && c.b > cur.b) : !(ccy < cy && c.t < cur.t)) continue;
        along = forward ? c.t - cur.b : cur.t - c.b;
        perpGap = Math.max(c.l - cur.r, cur.l - c.r, 0);
        perpCenter = Math.abs(ccx - cx);
      }
      // Sideways in a row: never jump to another row, so the end of a row is the end.
      if (horizontal && (c.t >= cur.b || c.b <= cur.t)) continue;
      var score = Math.max(along, 0) + (perpGap > 0 ? 10000 + perpGap * 3 : 0) + perpCenter * 2;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  // The film's player is a frame from another site; the highlight can't go inside it, so the
  // box around it is the stop. Big frames only (not ad or tracker frames).
  function isPlayerFrame(r, vw, vh) {
    return (r.r - r.l) >= vw * 0.4 && (r.b - r.t) >= vh * 0.25;
  }

  // The site's own TV mode is on when <html> carries this class (a class list or a class string).
  var SITE_TV_CLASS = 'tv-mode';
  function isSiteTvClass(classes) {
    return (' ' + String(classes || '').replace(/\s+/g, ' ') + ' ').indexOf(' ' + SITE_TV_CLASS + ' ') >= 0;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { pickNext: pickNext, isPlayerFrame: isPlayerFrame, isSiteTvClass: isSiteTvClass };
  }

  // ---- In the page --------------------------------------------------------------------------
  if (typeof window === 'undefined' || !window.document) return;
  if (window !== window.top || location.hostname !== 'intomovies.vercel.app') return;
  if (window.__imNav) return;

  var SELECTOR = 'a[href], button, input:not([type=hidden]), select, textarea, ' +
                 '[role=button], [tabindex]:not([tabindex="-1"]), [data-im-player]';
  var active = true;
  var lastHref = location.href;
  var doc = document;

  var style = doc.createElement('style');
  style.textContent =
    'html.im-keys:not(.tv-mode) [data-im-hl]:focus{outline:4px solid #fff !important;outline-offset:3px !important;' +
    'box-shadow:0 0 0 8px rgba(0,0,0,.65) !important;z-index:2147483000;}';
  function addStyle() { (doc.head || doc.documentElement).appendChild(style); }
  if (doc.head) addStyle(); else doc.addEventListener('DOMContentLoaded', addStyle);

  function rootEl() { return doc.documentElement; }

  function siteTv() { return isSiteTvClass(rootEl() && rootEl().className); }

  // The site's TV mode came on after we had started: undo everything we put on the page, once.
  var steppedAside = false;
  var watchId = null;
  function stopWatch() { if (watchId != null) { clearInterval(watchId); watchId = null; } }
  function stepAside() {
    if (steppedAside) return;
    steppedAside = true;
    stopWatch();
    rootEl().classList.remove('im-keys');
    if (style.parentNode) style.parentNode.removeChild(style);
    var marked = doc.querySelectorAll('[data-im-hl],[data-im-nokb],[data-im-armed],[data-im-player]');
    for (var i = 0; i < marked.length; i++) {
      var el = marked[i];
      if (el.hasAttribute('data-im-nokb')) el.removeAttribute('inputmode');
      if (el.hasAttribute('data-im-tab')) el.removeAttribute('tabindex');
      ['data-im-hl', 'data-im-nokb', 'data-im-armed', 'data-im-player', 'data-im-tab'].forEach(function (a) {
        el.removeAttribute(a);
      });
    }
  }

  function inHiddenRow(el) {
    // Off to the side is fine only inside a row that scrolls sideways (a poster row).
    for (var p = el.parentElement; p && p !== doc.body; p = p.parentElement) {
      var cs = getComputedStyle(p);
      if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2) return false;
    }
    return true;
  }

  function isUsable(el) {
    if (el.disabled || el.hidden) return false;
    if (el.type === 'hidden') return false;
    if (!el.getClientRects().length) return false;
    var cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') return false;
    var r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    var vw = window.innerWidth;
    if ((r.right < 0 || r.left > vw) && inHiddenRow(el)) return false;
    if (el.closest('[aria-hidden="true"], [inert]')) return false;
    return true;
  }

  // Give each big player frame a focusable box (focusing the frame itself would send the
  // keys into the other site's page, out of our reach).
  function playerBox(frame) {
    if (!isPlayerFrame(rectOf(frame), window.innerWidth, window.innerHeight) || !isUsable(frame)) return null;
    for (var el = frame; el; el = el.parentElement) {
      if (getComputedStyle(el).opacity === '0') return null;
    }
    return frame.closest('.player-frame, .player') || frame.parentElement;
  }

  function playerFrames(box) {
    var frames = box.querySelectorAll('iframe'), eligible = [];
    for (var i = 0; i < frames.length; i++) if (playerBox(frames[i]) === box) eligible.push(frames[i]);
    return eligible;
  }

  function playerFrame(box) {
    var frames = playerFrames(box);
    // A server switch can leave overlapping frames in the same box. Use their painted order.
    if (frames.length > 1 && doc.elementsFromPoint) {
      for (var i = 0; i < frames.length; i++) {
        var r = rectOf(frames[i]);
        var left = Math.max(0, r.l), right = Math.min(window.innerWidth, r.r);
        var top = Math.max(0, r.t), bottom = Math.min(window.innerHeight, r.b);
        if (left >= right || top >= bottom) continue;
        var stack = doc.elementsFromPoint((left + right) / 2, (top + bottom) / 2);
        for (var j = 0; j < stack.length; j++) if (frames.indexOf(stack[j]) !== -1) return stack[j];
      }
    }
    return frames[0] || null;
  }

  function unmarkPlayer(box) {
    if (box.hasAttribute('data-im-tab')) {
      box.removeAttribute('tabindex');
      box.removeAttribute('data-im-tab');
    }
    box.removeAttribute('data-im-player');
    box.removeAttribute('data-im-hl');
  }

  function markPlayers() {
    var frames = doc.querySelectorAll('iframe');
    var boxes = new Set();
    for (var i = 0; i < frames.length; i++) {
      var box = playerBox(frames[i]);
      if (!box) continue;
      boxes.add(box);
      if (box.hasAttribute('data-im-player')) continue;
      box.setAttribute('data-im-player', '1');
      if (!box.hasAttribute('tabindex')) { box.setAttribute('tabindex', '0'); box.setAttribute('data-im-tab', '1'); }
    }
    var marked = doc.querySelectorAll('[data-im-player]');
    for (var j = 0; j < marked.length; j++) if (!boxes.has(marked[j])) unmarkPlayer(marked[j]);
  }

  function candidates() {
    markPlayers();
    var all = doc.querySelectorAll(SELECTOR), out = [];
    for (var i = 0; i < all.length; i++) if (isUsable(all[i])) out.push(all[i]);
    return out;
  }

  function rectOf(el) {
    var r = el.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom };
  }

  function isTextField(el) {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName !== 'INPUT') return false;
    return !/^(button|submit|reset|checkbox|radio|range|file|color|image)$/.test(el.type);
  }

  // A text field gets the highlight without the on-screen keyboard; OK then opens the keyboard.
  function markNoKeyboard(el) {
    if (isTextField(el) && !el.hasAttribute('data-im-armed') && !el.hasAttribute('inputmode')) {
      el.setAttribute('inputmode', 'none');
      el.setAttribute('data-im-nokb', '1');   // ours, so we can take it off again
    }
  }
  var arming = false;
  function arm(el) {
    arming = true;            // the blur below must not undo the arming
    el.removeAttribute('inputmode');
    el.blur(); el.focus({ preventScroll: true });
    el.setAttribute('data-im-armed', '1');
    arming = false;
  }
  doc.addEventListener('focusout', function (e) {
    if (arming || siteTv()) return;
    var el = e.target;
    if (el && el.removeAttribute) {
      el.removeAttribute('data-im-armed');
      el.removeAttribute('data-im-hl');
      if (el.hasAttribute('data-im-nokb')) {   // a later mouse or pointer click may open the keyboard
        el.removeAttribute('data-im-nokb');
        el.removeAttribute('inputmode');
      }
    }
  }, true);

  // The frame shows only on items the highlight can stop on (data-im-hl), never on something
  // the site focused by itself, such as a film's title.
  function isStop(el) { return el.matches(SELECTOR); }

  function focusEl(el) {
    markNoKeyboard(el);
    el.setAttribute('data-im-hl', '1');
    el.focus({ preventScroll: true });
    try { el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); }
    catch (e) { el.scrollIntoView(true); }
  }

  function current() {
    var a = doc.activeElement;
    if (!a || a === doc.body || a === rootEl() || !doc.contains(a)) return null;
    if (a.hasAttribute('data-im-player') && !playerFrames(a).length) unmarkPlayer(a);
    return isStop(a) && isUsable(a) ? a : null;
  }

  function firstUseful() {
    var list = candidates(), vh = window.innerHeight, pick = null, i;
    function inView(el) { var r = el.getBoundingClientRect(); return r.top >= 0 && r.top < vh && r.left >= 0 && r.left < window.innerWidth; }
    var pri = ['.poster-button', 'main button', 'main a[href]', '.nav-pills button'];
    for (var p = 0; p < pri.length && !pick; p++) {
      for (i = 0; i < list.length; i++) {
        if (!isTextField(list[i]) && list[i].matches(pri[p]) && inView(list[i])) { pick = list[i]; break; }
      }
    }
    for (i = 0; i < list.length && !pick; i++) if (!isTextField(list[i]) && inView(list[i])) pick = list[i];
    for (i = 0; i < list.length && !pick; i++) if (!isTextField(list[i])) pick = list[i];
    return pick || list[0] || null;
  }

  function move(dir) {
    var cur = current();
    if (!cur) { var f = firstUseful(); if (f) focusEl(f); return; }
    cur.setAttribute('data-im-hl', '1');   // it was focused by the site: show the frame now
    var list = candidates();
    var rects = list.map(rectOf);
    var i = pickNext(rectOf(cur), rects, dir);
    if (i >= 0) { focusEl(list[i]); return; }
    // Nothing further that way: up and down scroll the page so plain content can be read.
    if (dir === 'down' || dir === 'up') {
      var before = window.scrollY;
      window.scrollBy(0, (dir === 'down' ? 1 : -1) * window.innerHeight * 0.6);
      // Already at the edge: the app reads these stamps to let Up/Down reach its update banner.
      if (window.scrollY === before && dir === 'down') window.__imNavEdge = Date.now();
      if (window.scrollY === before && dir === 'up') window.__imNavTop = Date.now();
    }
  }

  var DIRS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

  window.addEventListener('keydown', function (e) {
    if (siteTv()) { stepAside(); return; }
    window.__imNavTop = window.__imNavEdge = 0;
    if (!active || e.defaultPrevented || e.isComposing || e.keyCode === 229 ||
        e.altKey || e.ctrlKey || e.metaKey) return;
    var a = doc.activeElement;
    var dir = DIRS[e.key];
    if (dir) {
      // Inside a text field Left and Right move the caret, while the keyboard is open.
      if (isTextField(a) && a.hasAttribute('data-im-armed') && (dir === 'left' || dir === 'right')
          && a.selectionStart !== null && a.selectionEnd !== null) {
        var atStart = a.selectionStart === 0 && a.selectionEnd === 0;
        var atEnd = a.selectionStart === a.value.length;
        if (!(dir === 'left' ? atStart : atEnd)) return;
      }
      e.preventDefault();      // so WebView's own focus movement doesn't also act
      rootEl().classList.add('im-keys');
      move(dir);
      return;
    }
    if (e.key === 'Enter' && a && a.hasAttribute('data-im-player')) {
      // Keep the watch page's stable player box fullscreen. Switching servers
      // replaces the iframe and would otherwise close the native view.
      e.preventDefault();
      var f = playerFrame(a);
      if (!f) { unmarkPlayer(a); return; }
      var target = a.matches && a.matches('.player') ? a : f;
      var req = target.requestFullscreen || target.webkitRequestFullscreen;
      if (req) {
        // OK also reveals the provider's controls for the native start tap.
        if (target === a) a.querySelector('.im-loading')?.click();
        var request = { at: Date.now(), frame: f, src: f.getAttribute('src') };
        window.__imTvFs = request;    // the app reads this to start playback once fullscreen is up
        var clearRequest = function () { if (window.__imTvFs === request) window.__imTvFs = null; };
        try { var p = req.call(target); if (p && p.catch) p.catch(clearRequest); }
        catch (x) { clearRequest(); }
      }
      return;
    }
    if ((e.key === 'Enter') && isTextField(a) && !a.hasAttribute('data-im-armed')) {
      e.preventDefault();
      arm(a);                  // first OK opens the keyboard, the next one submits
    }
  }, true);

  // A mouse or touch means the ring isn't needed.
  ['mousedown', 'touchstart'].forEach(function (t) {
    window.addEventListener(t, function () { rootEl().classList.remove('im-keys'); }, true);
  });

  // After a page or view change (or when the focused item goes away) land on the first useful item.
  // Paused whenever active is false (e.g. during fullscreen video or pointer mode) to avoid DOM layout work.
  var settleAt = 0;
  function watchTick() {
    if (siteTv()) { stepAside(); return; }
    if (!active) return;
    var changed = location.href !== lastHref;
    if (changed) { lastHref = location.href; settleAt = Date.now() + 500; if (doc.activeElement && doc.activeElement.blur) doc.activeElement.blur(); }
    if (Date.now() < settleAt || doc.readyState === 'loading') return;
    var c = current();
    if (changed || !c) {
      var f = firstUseful();
      c = current();
      if (f && !c) { rootEl().classList.add('im-keys'); focusEl(f); }
    }
    if (c && !c.hasAttribute('data-im-hl')) c.setAttribute('data-im-hl', '1');
  }
  function startWatch() { if (watchId === null) watchId = setInterval(watchTick, 400); }

  window.__imNav = {
    SITE_TV: -2,
    fullscreenFrame: function () {
      var el = doc.fullscreenElement || doc.webkitFullscreenElement;
      if (!el || el.tagName === 'IFRAME') return el || null;
      return el.hasAttribute('data-im-player') ? playerFrame(el) : null;
    },
    isActive: function () { return active; },
    count: function () { return siteTv() ? -2 : candidates().length; },
    setActive: function (on) {
      active = !!on;
      if (siteTv()) { stepAside(); return; }
      if (!active) {
        stopWatch();
        rootEl().classList.remove('im-keys');
      } else {
        startWatch();
        rootEl().classList.add('im-keys');
        if (!current()) { var f = firstUseful(); if (f) focusEl(f); }
      }
    }
  };
  // WebView can inject this script before the parser has created <html>.
  function startFallback() {
    if (!active || siteTv()) return;
    startWatch();
    rootEl().classList.add('im-keys');
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', startFallback);
  else startFallback();
})();
