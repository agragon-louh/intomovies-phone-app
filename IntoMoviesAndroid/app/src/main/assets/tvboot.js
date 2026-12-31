/*
 * IntoMovies on a TV:
 *  - Switches on the site's TV mode at document start, hides its toggle, and hides the top
 *    player control bar during native fullscreen (tvboot.js).
 *  - Sets the layout width (window.__imTvWidth, default 1920 CSS px) so the TV layout fits.
 *  - Moves between visible rows of controls and posters with a four-way remote.
 *  - Replaces the A-Z letter-grid modal with a slim top search bar + bottom Android keyboard
 *    (KeyboardWebView) and adds a Voice Search button when Android speech recognition is available.
 */
(function () {
  'use strict';

  var KEY = 'intomovies-tv';
  var DEFAULT_WIDTH = 1920;

  function needsReload(late, before, after) {
    return !!late && before !== '1' && after === '1';
  }

  function viewportContent(width) {
    var w = Math.round(Number(width));
    if (!(w >= 320 && w <= 4096)) w = DEFAULT_WIDTH;
    return 'width=' + w;
  }

  // A row is defined by overlapping button centres. Header coordinates have
  // their own band because the sticky header can overlap scrolled content.
  function rowTarget(items, current, key, column) {
    var sideways = key === 'ArrowLeft' || key === 'ArrowRight';
    var sign = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1;
    var best = null, distance = Infinity, offset = Infinity;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item === current) continue;
      var dy = item.y - current.y;
      var same = Math.abs(dy) < Math.min(current.h, item.h) * 0.55;
      if (sideways !== same) continue;
      var along = sign * (sideways ? item.x - current.x : dy);
      if (along < 1) continue;
      // Keep vertical movement on screen even when adjacent shelves scroll independently.
      if (!sideways && (item.offscreen || (item.sideAction && column < item.x - 230))) continue;
      var across = sideways ? Math.abs(dy) : Math.abs(item.x - column);
      var tolerance = sideways ? 0 : 12;
      if (along < distance - tolerance || (Math.abs(along - distance) <= tolerance && across < offset)) {
        best = item;
        distance = along;
        offset = across;
      }
    }
    return best;
  }

  function shouldAutoFullscreen(now, until, hasToggle, inFs, hasDialog) {
    return !inFs && !hasDialog && !!hasToggle && until > 0 && now <= until;
  }

  function movieMinutes(record, id) {
    return record && String(record.id) === id && Number.isInteger(record.runtime) && record.runtime > 0
      ? record.runtime : 0;
  }

  function runtimeMinutes(facts) {
    var match = facts.join(' ').match(/\b(\d+)\s*min(?:utes?)?\b/i);
    return match ? Number(match[1]) : 0;
  }

  function stripSearchSuffix(text) {
    var s = String(text || '');
    if (/^\s*:/.test(s)) return '';
    return s.replace(/^(\s*Search)\s*:.*$/i, '$1');
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      needsReload: needsReload,
      viewportContent: viewportContent,
      rowTarget: rowTarget,
      movieMinutes: movieMinutes,
      runtimeMinutes: runtimeMinutes,
      shouldAutoFullscreen: shouldAutoFullscreen,
      stripSearchSuffix: stripSearchSuffix
    };
  }

  if (typeof window === 'undefined' || !window.document) return;
  if (window !== window.top || location.hostname !== 'intomovies.vercel.app') return;
  if (window.__imBoot) return;
  window.__imBoot = true;

  var before = null, after = null;
  try {
    before = localStorage.getItem(KEY);
    if (before !== '1') localStorage.setItem(KEY, '1');
    after = localStorage.getItem(KEY);
  } catch (e) { /* storage blocked: the site stays in its own default */ }

  var style = document.createElement('style');
  style.textContent =
    '.tv-mode-toggle{display:none !important}' +
    '.tv-mode .tv-remote-hint[data-pointer-tip]:after{content:"Hold OK · Pointer";color:#fff;font-weight:700}' +
    '.tv-mode .tv-remote-hint[data-guide]:before{content:attr(data-guide);font-weight:600;color:#99cdff}' +
    '.tv-mode .tv-remote-hint .tv-mode-pill,.tv-mode .tv-remote-hint[data-guide]>span{display:none}' +
    '.tv-mode .tv-remote-hint{min-height:64px;font-size:.88rem;transition:opacity .2s}' +
    '.tv-mode .tv-remote-hint.im-quiet{opacity:0}' +
    '.tv-mode .continue-shelf.im-empty{display:none}' +
    '.tv-mode .im-title{display:inline-block;vertical-align:middle;margin:-18px 0 0 32px;max-width:72%;' +
    'font-size:1.35rem;line-height:1.25;font-weight:700;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}' +
    // The site animates the previous button's blue shadow for 160 ms.
    // Draw the focus change in a single frame, including Back to Play.
    '.tv-mode .watch-page :is(button,a){transition:none!important}' +
    '.tv-mode .watch-page .back-button{vertical-align:middle}' +
    '.tv-mode .watch-page .back-button:not(:focus){outline:none!important;box-shadow:none!important}' +
    '.tv-mode .watch-page .detail-art{max-height:56vh}' +
    '.tv-mode .detail-art .big-play{display:inline-flex;justify-content:center;align-items:center;gap:.5em;' +
    'padding:0 1em;width:auto;min-width:168px;height:78px;border-radius:48px;font:700 1rem system-ui;margin-right:232px}' +
    '.tv-mode .detail-art .big-play:after{content:attr(data-im-play);white-space:nowrap}' +
    '.player .im-episodes,.player .im-save,.player .im-about{display:none!important}' +
    '.im-save{display:none}.tv-mode .detail-art .im-save{display:inline-flex;position:absolute;top:50%;left:calc(50% + 82px);' +
    'transform:translateY(-50%);background:#111d;border:1px solid #fff8;color:white}' +
    '.tv-mode .detail-art .im-save:focus{color:#111;background:white}' +
    '.tv-mode .im-series .detail-art .big-play{margin-right:0}' +
    '.tv-mode .im-series .detail-art .im-save{left:calc(50% + min(18vw,175px))}' +
    '.im-episodes{display:none}.tv-mode .im-series .detail-art .im-episodes{display:inline-flex;position:absolute;' +
    'top:50%;right:calc(50% + min(18vw,175px));transform:translateY(-50%);background:#111d;border:1px solid #fff8;color:white}' +
    '.tv-mode .im-series .detail-art .im-episodes:focus{color:#111;background:white}' +
    '.im-about{display:none;position:absolute;inset:auto 0 0;background:linear-gradient(transparent,#000e 42%);' +
    'padding:5vh 3% 2vh;color:white;font-size:.95rem;line-height:1.36;text-shadow:0 1px 4px black;pointer-events:none}' +
    '.tv-mode .detail-art .im-about{display:block}' +
    '.tv-mode .watch-page.im-preview .detail-main>h1{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}' +
    '.tv-mode .watch-page.im-preview .detail-meta,.tv-mode .watch-page.im-preview .genre-labels,' +
    '.tv-mode .watch-page.im-preview .detail-actions>.primary-button,' +
    '.tv-mode .watch-page.im-preview .detail-actions>.secondary-button:nth-child(2),' +
    '.tv-mode .watch-page.im-preview.im-complete .synopsis{display:none}' +
    '.tv-mode .watch-page.im-preview.im-complete.im-series .detail-actions{margin-top:66px}' +
    '.tv-mode .hero-actions button,.tv-mode .nav-pills button{transition:none!important}' +
    '.tv-mode .im-about strong{display:block;color:#bfdeff;margin-bottom:.28em;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}' +
    '.tv-mode .watch-page .genre-labels span{font-size:.9rem;padding:.25em .65em}' +
    '.tv-mode .empty-state p{font-size:1rem;line-height:1.4}' +
    '.tv-mode .movie-card.im-retry .card-pill{background:#913d0b!important;color:white}' +
    '.tv-mode .im-retry .resume-progress{display:none}' +
    '.tv-mode .server-hint,.tv-mode .tv-player-help{font-size:.9rem!important;color:#f0f3fa!important;line-height:1.3}' +
    '.tv-mode .server-bar button{min-width:6.3em}' +
    '.tv-mode .top10-poster .card-pill,.tv-mode .hero~.catalog .section-heading .surprise-button{display:none!important}' +
    '.tv-mode .top10-poster .card-title{font-size:.88rem;overflow-wrap:anywhere}' +
    '.tv-mode .poster-button .poster-play{display:none!important}' +
    '.tv-mode .tv-remote-hint[data-poster] > span:nth-child(2){display:none}' +
    '.tv-mode .movie-card .im-remove{display:block;width:100%;min-height:50px;margin-top:14px;' +
    'border-radius:12px;background:#29292c;color:white;font:600 .88rem system-ui}' +
    '.tv-mode .movie-card[data-remove-focus] .poster-wrap{transform:none;box-shadow:none}' +
    '.tv-mode .movie-card .im-remove:focus{background:white;color:#111}' +
    '.tv-mode .genre-tabs{mask-image:none!important;-webkit-mask-image:none!important}' +
    '.tv-mode .genre-tabs button.selected:not(:focus){color:white;background:#154b7e;box-shadow:inset 0 0 0 2px #73bbff}' +
    '.tv-mode .genre-tabs button.selected:before{content:"✓ "}' +
    '.tv-mode .genre-tabs button:focus{background:white!important;color:#111!important}' +
    '.tv-mode .filter-bar .sort-label>label{flex-direction:row;align-items:center}' +
    '.tv-mode .hero-actions .primary-button svg{display:none}' +
    '.tv-mode .hero-actions .primary-button:after{content:"›";font-size:1.3em;line-height:.8}' +
    '.tv-mode .server-bar button[aria-checked="true"]:before{content:"✓ ";font-weight:800}' +
    '.tv-mode .server-bar button:focus{outline:4px solid #fff!important;outline-offset:3px!important;box-shadow:0 0 0 8px #2997ff!important}' +
    '.tv-mode .shelf-rail,.tv-mode .genre-tabs{scroll-behavior:auto!important;scroll-snap-type:none!important}' +
    '.tv-mode .poster-button{scroll-margin:20px}' +
    // Avoid animating every result card while the watch page is being released.
    // Preserve the site's focus ring and the watch-page exit transition.
    '.tv-mode .movie-card,.tv-mode .tv-dialog-backdrop,.tv-mode .tv-dialog{animation:none!important}' +
    '.tv-mode .poster-wrap,.tv-mode .poster-play{transition:none!important}' +
    'html.im-fs .tv-fullscreen .tv-player-controls{display:none !important}' +
    '.tv-mode .player-shell:fullscreen .tv-player-controls{display:none!important}' +
    '.tv-dialog-backdrop.im-search-bar{background:rgba(0,0,0,0.32) !important;place-items:start center !important;padding:18px 5vw 0 !important;pointer-events:none !important}' +
    '.tv-dialog-backdrop.im-search-bar .tv-dialog{width:min(1160px,90vw) !important;max-height:none !important;padding:14px 18px !important;border-radius:18px !important;pointer-events:auto !important;overflow:visible !important}' +
    '.tv-dialog-backdrop.im-search-bar .tv-dialog>h2,.tv-dialog-backdrop.im-search-bar .tv-search-value,.tv-dialog-backdrop.im-search-bar .tv-key-grid,.tv-dialog-backdrop.im-search-bar .tv-search-actions,.tv-dialog-backdrop.im-search-bar .tv-dialog-close{display:none !important}' +
    '.im-search-row{display:flex;align-items:center;gap:12px}' +
    '.im-search-input{flex:1;min-width:0;min-height:54px;padding:10px 18px;border-radius:12px;border:2px solid rgba(255,255,255,0.22);background:#000;color:#fff;font-size:1.1rem}' +
    '.im-voice-btn{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}' +
    '.im-suggest-list{display:none;margin-top:10px;border-top:1px solid rgba(255,255,255,0.14);padding:8px;max-height:38vh;overflow-y:auto}' +
    '.im-suggest-list.open{display:flex;flex-direction:column;gap:4px}' +
    '.im-suggest-item{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;padding:10px 16px;border-radius:10px;border:2px solid transparent;background:rgba(255,255,255,0.06);color:#f5f5f7;font-size:1.02rem;text-align:left;cursor:pointer}' +
    '.im-suggest-item:focus{background:#fff;color:#111;border-color:#fff;outline:none}' +
    '.im-suggest-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}' +
    '.im-suggest-item:focus .im-suggest-title{white-space:normal;overflow-wrap:anywhere}' +
    '.im-suggest-meta{flex-shrink:0;font-size:0.86rem;opacity:0.72}' +
    '.im-suggest-hint{font-size:0.82rem;color:rgba(245,245,247,0.6);padding:2px 6px 4px}';

  function ensureBootStyle() {
    var host = document.head || document.documentElement;
    if (!host) return false;
    if (style.parentNode !== host) host.appendChild(style);
    return true;
  }
  ensureBootStyle();

  // Keep every viewport tag on our width, including one the site adds or changes later.
  var wanted = viewportContent(window.__imTvWidth);
  function fixViewport() {
    var tags = document.querySelectorAll('meta[name=viewport]');
    if (!tags.length) {
      if (!(document.head || document.documentElement)) return;
      var m = document.createElement('meta');
      m.name = 'viewport';
      m.content = wanted;
      (document.head || document.documentElement).appendChild(m);
      return;
    }
    for (var i = 0; i < tags.length; i++) {
      if (tags[i].getAttribute('content') !== wanted) tags[i].setAttribute('content', wanted);
    }
  }
  function syncHead() {
    ensureBootStyle();
    fixViewport();
  }
  syncHead();
  var headWatch = null;
  function watchHead() {
    if (headWatch || !document.head) return !!headWatch;
    syncHead();
    headWatch = new MutationObserver(syncHead);
    headWatch.observe(document.head, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['content', 'name']
    });
    return true;
  }
  if (!watchHead()) {
    var early = new MutationObserver(function () { if (watchHead()) early.disconnect(); });
    early.observe(document, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncHead);
  window.addEventListener('load', syncHead);

  if (needsReload(window.__imBootLate, before, after)) {
    location.reload();
    return;
  }

  // ---- Watch-page focus order ------------------------------------------------------------
  function isShownEl(el) {
    return !!(el && !el.disabled && el.getClientRects && el.getClientRects().length);
  }

  var autoFsUntil = 0;
  var autoFsHref = '';

  function tryAutoFullscreen() {
    if (!autoFsUntil) return;
    if (location.href !== autoFsHref || Date.now() > autoFsUntil) {
      autoFsUntil = 0;
      return;
    }
    var inFs = !!(document.querySelector('[data-tv-fullscreen]') || document.fullscreenElement || document.webkitFullscreenElement);
    if (inFs) {
      autoFsUntil = 0;
      return;
    }
    var hasDialog = !!document.querySelector('[data-tv-dialog]');
    var toggle = document.querySelector('.watch-page .tv-fullscreen-toggle');
    if (shouldAutoFullscreen(Date.now(), autoFsUntil, isShownEl(toggle), inFs, hasDialog)) {
      autoFsUntil = 0;
      toggle.click();
    }
  }

  var openedSpotlight = false;
  var openingUntil = 0, playWhenReady = false;
  document.addEventListener('click', function (e) {
    if (!document.documentElement.classList.contains('tv-mode')) return;
    var t = e.target && e.target.closest ? e.target : (e.target && e.target.parentElement);
    if (!t || typeof t.closest !== 'function') return;
    if (!document.querySelector('.watch-page')) openedSpotlight = !!t.closest('.hero-actions .primary-button');
    else if (t.closest('.site-header')) openedSpotlight = false;
    if (t.closest('.watch-page .big-play, .watch-page .detail-actions .primary-button')) {
      autoFsUntil = Date.now() + 2500;
      autoFsHref = location.href;
      requestAnimationFrame(tryAutoFullscreen);
    }
  }, true);

  var lastWatchHref = '';
  var watchWasFs = false;
  var hadPlayer = false;
  function ensureWatchFocus() {
    if (!document.documentElement.classList.contains('tv-mode')) return;
    var inFs = !!(document.querySelector('[data-tv-fullscreen]')
      || document.fullscreenElement || document.webkitFullscreenElement);
    if (inFs) { watchWasFs = true; return; }
    if (document.querySelector('.im-startup')) {
      watchWasFs = false;
      return;
    }
    if (document.querySelector('[data-tv-dialog]')) return;
    var wp = document.querySelector('.watch-page');
    if (!wp) {
      if (lastWatchHref && openedSpotlight) {
        openedSpotlight = false;
        requestAnimationFrame(function () {
          var details = document.querySelector('.hero-actions .primary-button');
          if (isShownEl(details) && !document.querySelector('[data-tv-dialog],.watch-page')) focusRemote(details);
        });
      }
      lastWatchHref = '';
      watchWasFs = false;
      hadPlayer = false;
      return;
    }
    var bigPlay = wp.querySelector('.big-play');
    var shouldFocus = watchWasFs || (isShownEl(bigPlay) && (hadPlayer || location.href !== lastWatchHref));
    if (isShownEl(bigPlay)) hadPlayer = false;
    else if (wp.querySelector('.player iframe')) hadPlayer = true;
    if (shouldFocus) {
      watchWasFs = false;
      lastWatchHref = location.href;
      requestAnimationFrame(function () {
        if (document.querySelector('[data-tv-dialog],[data-tv-fullscreen],.im-startup')) return;
        var target = wp.querySelector('.big-play:not(:disabled), .tv-fullscreen-toggle');
        if (isShownEl(target)) {
          focusRemote(target);
          // While the title loads the site briefly highlights Back. A second
          // OK belongs to Play unless the viewer has already moved elsewhere.
          if (playWhenReady && Date.now() < openingUntil && target.matches('.big-play')) target.click();
          openingUntil = 0;
          playWhenReady = false;
        }
      });
    }
  }

  // Clear edge marks before any watch-page handler can consume this key.
  var edgeTimer;
  window.addEventListener('keydown', function (e) {
    clearTimeout(edgeTimer);
    window.__imNavTop = window.__imNavEdge = 0;
    if (e.key !== 'ArrowUp' || !document.documentElement.classList.contains('tv-mode')) return;
    if (document.querySelector('[data-tv-dialog],[data-tv-fullscreen]')) return;
    var prevEl = document.activeElement, prevY = window.scrollY;
    edgeTimer = setTimeout(function () {
      if (prevY <= 2 && window.scrollY <= 2 && document.activeElement === prevEl) {
        window.__imNavTop = Date.now();
      }
    }, 50);
  }, true);

  function focusRemote(el) {
    el.focus({preventScroll:true});
    if (el.closest('.site-header') || el.matches('.big-play,.back-button,.tv-fullscreen-toggle')) {
      window.scrollTo(0, 0);
      return;
    }
    // Scroll only when needed. Smooth scrolling makes a held arrow aim at moving rows.
    var rect = el.getBoundingClientRect();
    var header = document.querySelector('.site-header');
    var top = header ? header.getBoundingClientRect().bottom + 22 : 24;
    var outside = rect.top < top || rect.bottom > window.innerHeight - 94;
    el.scrollIntoView({block:outside ? 'center' : 'nearest', inline:'nearest', behavior:'instant'});
    // When the grid first comes into view, leave the filters and posters
    // together below the header. A cropped Spotlight can look like grid actions.
    if (el.closest('.movie-grid,.filter-bar')) {
      var filters = document.querySelector('.filter-bar');
      if (filters) {
        var offset = filters.getBoundingClientRect().top - top;
        if (offset > 0 && el.getBoundingClientRect().bottom - offset < window.innerHeight - 85) {
          window.scrollBy({top:offset,behavior:'instant'});
        }
      }
    }
  }

  function remoteItems() {
    var result = [];
    var nodes = document.querySelectorAll('.site-header button, .site-header a[href], main button, main a[href]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.tabIndex < 0 || el.disabled || el.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]')) continue;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      var y = r.top + r.height / 2 + window.scrollY;
      if (el.closest('.site-header')) y = el.closest('.nav-pills') ? -100 : -200;
      // Featured title controls form a single row with Details and My List.
      if (el.closest('.hero-bottom')) {
        var play = document.querySelector('.hero-actions button');
        if (play) {
          var pr = play.getBoundingClientRect();
          y = pr.top + pr.height / 2 + window.scrollY;
        }
      }
      var x = r.left + r.width / 2;
      result.push({el:el, x:x, y:y, h:r.height, offscreen:x < 0 || x > window.innerWidth,
        sideAction:el.matches('.shelf-link')});
    }
    return result;
  }

  var lastMove = null;
  var helpTimer;
  function showHelp() {
    var hint = document.querySelector('.tv-remote-hint');
    if (!hint || !hint.classList) return;
    clearTimeout(helpTimer);
    hint.classList.remove('im-quiet');
    helpTimer = setTimeout(function () { hint.classList.add('im-quiet'); }, 6500);
  }
  function guideRemote(active) {
    var hint = document.querySelector('.tv-remote-hint');
    if (!hint || !active || !active.closest) return;
    var text = '';
    if (active.closest('.nav-pills') || active.matches('.big-play')) hint.setAttribute('data-pointer-tip', '');
    else hint.removeAttribute('data-pointer-tip');
    if (active.matches('.poster-button')) hint.setAttribute('data-poster', '');
    else hint.removeAttribute('data-poster');
    if (active.closest('.server-bar')) {
      var current = active.getAttribute('aria-checked') === 'true';
      var playing = document.querySelector('.tv-fullscreen-toggle');
      text = (active.closest('[aria-label="Audio language"]') ? '← → Sub or Dub · OK ' : '← → Choose server · OK ') +
        (playing && current ? 'Fullscreen' : 'Apply');
    }
    else if (active.closest('.im-confirm-clear')) text = '← → Choose · OK Select · Back Cancel';
    else if (active.matches('.big-play')) text = (active.closest('.im-series') ? '← Episodes · ' : '') + 'OK Play · → My List · ↓ Servers';
    else if (active.closest('.hero-actions')) text = '← → Options · OK Select · ↓ Browse';
    else if (active.closest('.nav-pills')) text = '← → Tabs · OK Select · ↑ Search · ↓ Browse';
    else if (active.closest('.shelf-rail,.movie-grid')) {
      var row = active.closest('.shelf-rail,.movie-grid');
      var cards = row.querySelectorAll('.poster-button');
      var index = Array.prototype.indexOf.call(cards, active);
      if (row.querySelector('.im-later')) index = index === 0 ? cards.length - 1 : index - 1;
      var shelf = row.closest('.shelf');
      var link = shelf && shelf.querySelector('.shelf-link');
      if (active.matches('.im-remove')) text = 'OK Remove · ↑ Cancel';
      else {
        var end = link && index === cards.length - 1 ? '→ ' + link.textContent.trim() : 'Back to tabs';
        var cardKey = (active.getAttribute('data-focus-key') || '').match(/movie-(\d+)$/);
        var resume = cardKey && window.__imResumeTime && window.__imResumeTime('movie/' + cardKey[1]);
        var progress = active._imHistory ? '  ·  ' + active._imHistory : resume ? '  ·  Left at ' + resume : '';
        text = (index < 0 ? '' : (index + 1) + ' of ' + cards.length + progress + '  ·  OK Details  ·  ') + end;
      }
    }
    if (text) hint.setAttribute('data-guide', text);
    else hint.removeAttribute('data-guide');
  }
  document.addEventListener('focusin', function (e) { guideRemote(e.target); showHelp(); });
  window.addEventListener('keydown', showHelp, true);

  // A pointer tap on a player can leave DOM focus inside another origin.
  window.__imRestoreFocus = function () {
    if (!document.documentElement.classList.contains('tv-mode') ||
        document.querySelector('[data-tv-dialog],.im-startup')) return;
    var active = document.activeElement;
    if (document.querySelector('[data-tv-fullscreen]')) {
      // In the expanded player Android sends keys to the focused document.
      // Return them to the top window after a pointer tap or provider focus.
      if (!document.fullscreenElement && !document.webkitFullscreenElement &&
          document.documentElement.classList.contains('im-fs') && active?.matches('.watch-page .player iframe')) {
        active.blur();
      }
      return;
    }
    if (active && active !== document.body && active.tagName !== 'IFRAME' && active.tabIndex >= 0) return;
    var el = document.querySelector('.tv-fullscreen-toggle,.big-play:not(:disabled)') ||
      document.querySelector('.nav-pills [aria-current="page"]');
    if (el) focusRemote(el);
  };
  // Wave can focus its iframe after the browser has left fullscreen. Keep
  // arrows on the watch page in highlight mode, even on a delayed focus.
  function recoverPlayerFocus() {
    if (document.fullscreenElement || document.webkitFullscreenElement ||
        (window.__imNav && !window.__imNav.isActive())) return;
    var active = document.activeElement;
    if (active && active.matches('.watch-page .player iframe')) window.__imRestoreFocus();
  }
  window.addEventListener('blur', function () { requestAnimationFrame(recoverPlayerFocus); });
  document.addEventListener('fullscreenchange', function () {
    if (!document.fullscreenElement) requestAnimationFrame(recoverPlayerFocus);
  });
  // Return from a deep shelf to the selected tab with a single Back. Android
  // calls this through its existing overlay probe. Escape covers keyboards.
  window.__imBackToTabs = function () {
    // Native Back bypasses the keydown that normally cancels a late search result.
    window.__imSearch?.cancelPoster?.();
    if (window.__imStartup?.cancelEpisodeWait?.()) return true;
    if (window.__imCancelClear && window.__imCancelClear()) return true;
    var active = document.activeElement;
    if (!active || !active.closest || !active.closest('main') ||
        !document.documentElement.classList.contains('tv-mode') ||
        document.querySelector('.watch-page,[data-tv-dialog],[data-tv-fullscreen],.im-startup')) return false;
    var tab = document.querySelector('.nav-pills [aria-current="page"]');
    if (!isShownEl(tab)) return false;
    lastMove = null;
    focusRemote(tab);
    return true;
  };
  window.addEventListener('keydown', function (e) {
    if (!document.documentElement.classList.contains('tv-mode') || e.defaultPrevented ||
        e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape' && window.__imBackToTabs()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    var select = e.key === 'Enter' || e.key === 'Select' || e.key === 'Accept';
    if (!select) {
      openingUntil = 0;
      playWhenReady = false;
    }
    if (!select && !/^Arrow(Up|Down|Left|Right)$/.test(e.key)) return;
    if (document.querySelector('[data-tv-dialog],[data-tv-fullscreen],.im-startup') ||
        document.fullscreenElement || document.webkitFullscreenElement) return;
    var active = document.activeElement;
    if (!active || !active.matches || active.matches('input,textarea,select,[contenteditable="true"]')) return;
    if (select && Date.now() < openingUntil && active.matches('.watch-page .back-button,body')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) playWhenReady = true;
      return;
    }
    if (select && active.matches('button,a[href]')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat || !isShownEl(active)) return;
      if (active.matches('.poster-button,.hero-actions .primary-button')) {
        openingUntil = Date.now() + 2000;
        playWhenReady = false;
      }
      if (active.closest('.server-bar')) {
        var toggle = document.querySelector('.tv-fullscreen-toggle');
        if (isShownEl(toggle) && active.getAttribute('aria-checked') === 'true') {
          toggle.click();
          return;
        }
      }
      active.click();
      return;
    }
    // Before the catalog arrives the temporary header action can be the
    // only item below the tabs. Don't make it the destination of Down.
    if (e.key === 'ArrowDown' && active.closest('.nav-pills') &&
        !document.querySelector('.hero-actions,.poster-button,.empty-state,.watch-page,.filter-bar')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      active._imBrowseUntil = Date.now() + 2000;
      return;
    }
    var items = remoteItems();
    if (!items.length) return;
    var current = items.find(function (item) { return item.el === active; });
    if (!current && active !== document.body && active !== document.documentElement && active.tabIndex >= 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!current) {
      var start = document.querySelector('.big-play:not(:disabled),.tv-fullscreen-toggle') ||
        document.querySelector('.nav-pills [aria-current="page"]') || items[0].el;
      focusRemote(start);
      return;
    }
    // The History tab can be several columns away from its first poster.
    // Always pair the poster and Remove on the same card, regardless of entry column.
    if ((e.key === 'ArrowDown' && active.matches('.poster-button')) ||
        (e.key === 'ArrowUp' && active.matches('.im-remove'))) {
      var card = active.closest('.movie-card');
      var paired = card && card.querySelector(e.key === 'ArrowDown' ? '.im-remove' : '.poster-button');
      if (isShownEl(paired)) {
        lastMove = null;
        focusRemote(paired);
        return;
      }
    }
    var vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
    var prior = vertical && lastMove && lastMove.to === active ? lastMove : null;
    var column = prior ? prior.column : current.x;
    if (active.closest('.hero-actions,.hero-bottom,.filter-bar,.nav-pills,.episode-controls,.server-bar')) column = current.x;
    var next = rowTarget(items, current, e.key, column);
    if (e.key === 'ArrowDown' && active.closest('.nav-pills') && next && next.el.matches('.clear-history-button')) {
      next = items.find(function (item) { return item.el.matches('.movie-grid .continue-card .poster-button'); }) || next;
    }
    if (!next && e.key === 'ArrowRight' && active.closest('.shelf-rail')) {
      var shelf = active.closest('.shelf');
      var all = shelf && shelf.querySelector('.shelf-link');
      if (isShownEl(all)) {
        lastMove = null;
        all._imReturnCard = active;
        focusRemote(all);
      }
      return;
    }
    if (e.key === 'ArrowLeft' && active._imReturnCard && active._imReturnCard.isConnected) {
      focusRemote(active._imReturnCard);
      return;
    }
    if (!next) return;
    // Backtrack to the actual item even across narrow action rows.
    var reverse = prior && prior.key !== e.key && items.find(function (item) { return item.el === prior.from; });
    if (reverse && Math.abs(reverse.y - next.y) < 12) next = reverse;
    else if (vertical && next.el.closest('.filter-bar') && active.closest('.hero-actions,.empty-state')) {
      next = items.find(function (item) { return item.el.matches('.genre-tabs button.selected'); }) || next;
    } else if (vertical && next.el.closest('.hero-actions,.hero-bottom')) {
      next = items.find(function (item) { return item.el.matches('.hero-actions .primary-button'); }) || next;
    } else if (vertical && next.el.closest('.nav-pills')) {
      next = items.find(function (item) { return item.el.matches('.nav-pills [aria-current="page"]'); }) || next;
    } else if (vertical && next.el.closest('.detail-art')) {
      next = items.find(function (item) { return item.el.matches('.big-play'); }) || next;
    } else if (vertical && next.el.closest('.detail-actions')) {
      next = items.find(function (item) { return item.el.matches('.detail-actions .primary-button'); }) || next;
    } else if (vertical && next.el.closest('.server-bar')) {
      var chosen = items.find(function (item) {
        return item.el.getAttribute('aria-checked') === 'true' && Math.abs(item.y - next.y) < 12;
      });
      if (chosen) next = chosen;
    } else if (vertical && next.el.closest('.tv-player-controls')) {
      next = items.find(function (item) { return item.el.matches('.tv-fullscreen-toggle'); }) || next;
    } else if (vertical && next.el.closest('.site-header') && !next.el.closest('.nav-pills')) {
      next = items.find(function (item) { return item.el.matches('.tv-search'); }) || next;
    }
    lastMove = vertical ? {from:active, to:next.el, key:e.key, column:column} : null;
    focusRemote(next.el);
  }, true);

  // ---- Inline bottom-keyboard search + Voice button --------------------------------------

  var PLACEHOLDER = 'Choose letters or type on your keyboard';
  var MIC_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>' +
    '<path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>';

  var searchGen = 0;
  var searchTimer = null;
  var leavingWatch = null;

  function readSiteSearch() {
    var out = document.querySelector('.tv-search-value');
    if (!out) return '';
    var txt = out.textContent || '';
    return txt === PLACEHOLDER ? '' : txt;
  }

  function findActionButton(label) {
    var btns = document.querySelectorAll('.tv-search-actions button');
    for (var i = 0; i < btns.length; i++) {
      if ((btns[i].textContent || '').trim() === label) return btns[i];
    }
    return null;
  }

  function dispatchSiteKey(key) {
    var out = document.querySelector('.tv-search-value');
    if (!out) return;
    out.dispatchEvent(new KeyboardEvent('keydown', { key: key, bubbles: true, cancelable: true }));
  }

  var suppressSearchFocus = false;

  function clearTvSuggest() {
    if (window.__imSearch) window.__imSearch.cancel();
    var list = document.querySelector('.im-suggest-list');
    if (list) {
      list._imPending = null;
      list.classList.remove('open');
      list.innerHTML = '';
    }
  }

  var searchDialogWasOpen = false;
  function cancelSearchSync() {
    searchGen++;
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    suppressSearchFocus = false;
  }

  function closeSearchBar(choice) {
    cancelSearchSync();
    clearTvSuggest();
    var input = document.querySelector('.im-search-input');
    var q = input ? String(input.value || '').trim() : '';
    if (input && typeof input.blur === 'function') input.blur();
    var closeBtn = document.querySelector('.tv-dialog-backdrop.im-search-bar .tv-dialog-close');
    if (closeBtn) closeBtn.click();
    if (q && window.__imSearch) window.__imSearch.followSelection(choice || {title:q}, true);
  }

  function commitSearchAndClose() {
    var input = document.querySelector('.im-search-input');
    var raw = input ? String(input.value || '') : '';
    if (raw.slice(0, 100) !== readSiteSearch() || (raw.trim() && document.querySelector('.watch-page'))) {
      clearTvSuggest();
      syncSearchValue(raw, true);
    } else {
      closeSearchBar();
    }
  }

  function syncSearchValue(targetText, closeAfter, choice) {
    var target = String(targetText || '').slice(0, 100);
    var cur = readSiteSearch();
    cancelSearchSync();
    suppressSearchFocus = closeAfter;
    var myGen = searchGen;

    // On a watch page the first change starts an animated exit. Until that
    // completes, each new key replaces the previous change in the site's state.
    var watch = document.querySelector('.watch-page');
    if (watch && (target !== cur || leavingWatch === watch || (closeAfter && target))) {
      if (leavingWatch !== watch) {
        leavingWatch = watch;
        if (cur) {
          var reset = findActionButton('Clear');
          if (reset) reset.click();
        } else {
          dispatchSiteKey(target.charAt(0));
        }
      }
      var deadline = Date.now() + 1500;
      function resume() {
        if (myGen !== searchGen) return;
        if (!watch.isConnected) {
          leavingWatch = null;
          syncSearchValue(target, closeAfter, choice);
        } else if (Date.now() < deadline) {
          searchTimer = setTimeout(resume, 25);
        } else {
          leavingWatch = null;
          suppressSearchFocus = false;
        }
      }
      searchTimer = setTimeout(resume, 25);
      return;
    }
    if (target === cur) {
      if (closeAfter) closeSearchBar(choice);
      return;
    }
    if (target === '') {
      var clr = findActionButton('Clear');
      if (clr) clr.click();
      if (closeAfter) searchTimer = setTimeout(function () { if (myGen === searchGen) closeSearchBar(choice); }, 24);
      return;
    }
    if (target.length === cur.length + 1 && target.indexOf(cur) === 0 && !closeAfter) {
      dispatchSiteKey(target.charAt(target.length - 1));
      return;
    }
    if (cur.length === target.length + 1 && cur.indexOf(target) === 0 && !closeAfter) {
      dispatchSiteKey('Backspace');
      return;
    }

    var pos = target.indexOf(cur) === 0 ? cur.length : 0;
    if (cur !== '' && pos === 0) {
      var clearBtn = findActionButton('Clear');
      if (clearBtn) clearBtn.click();
    }
    function step() {
      if (myGen !== searchGen) return;
      if (pos < target.length) {
        dispatchSiteKey(target.charAt(pos++));
        searchTimer = setTimeout(step, 16);
      } else if (closeAfter) {
        searchTimer = setTimeout(function () { if (myGen === searchGen) closeSearchBar(choice); }, 24);
      }
    }
    searchTimer = setTimeout(step, 16);
  }

  function triggerVoice() {
    if (window.imVoice) {
      try { window.imVoice.postMessage('mic'); } catch (e) {}
    }
  }

  function scrubSearchBtnText(btn) {
    if (!btn) return;
    for (var i = 0; i < btn.childNodes.length; i++) {
      var n = btn.childNodes[i];
      if (n.nodeType === 3) {
        var next = stripSearchSuffix(n.nodeValue);
        if (next !== n.nodeValue) n.nodeValue = next;
      }
    }
  }

  function ensureCleanHeaderSearch() {
    if (!document.documentElement.classList.contains('tv-mode')) return;
    var btn = document.querySelector('.header-tools .tv-search');
    if (!btn) return;
    scrubSearchBtnText(btn);
    if (!btn._imCleanObs) {
      btn._imCleanObs = true;
      new MutationObserver(function () { scrubSearchBtnText(btn); })
        .observe(btn, { childList: true, characterData: true, subtree: true });
    }
  }

  function ensureHeaderVoice() {
    if (window.__imHasVoice !== true || !window.imVoice) return;
    if (!document.documentElement.classList.contains('tv-mode')) return;
    var tools = document.querySelector('.header-tools');
    var searchBtn = tools && tools.querySelector('.tv-search');
    if (!tools || !searchBtn || tools.querySelector('.im-voice-btn')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'secondary-button im-voice-btn';
    btn.setAttribute('aria-label', 'Voice search');
    btn.innerHTML = MIC_SVG + '<span>Voice</span>';
    btn.addEventListener('click', triggerVoice);
    tools.insertBefore(btn, searchBtn.nextSibling);
  }

  function enhanceSearchDialog() {
    var dialog = document.querySelector('.tv-dialog');
    if (!dialog || !dialog.querySelector('.tv-key-grid')) return;
    var backdrop = dialog.closest('.tv-dialog-backdrop');
    if (!backdrop) return;
    backdrop.classList.add('im-search-bar');
    if (dialog.querySelector('.im-search-row')) return;

    var row = document.createElement('div');
    row.className = 'im-search-row';

    var input = document.createElement('input');
    input.type = 'search';
    input.className = 'im-search-input';
    var scope = document.querySelector('.nav-pills [aria-current="page"]');
    var tabName = scope && scope.textContent.trim();
    input.placeholder = tabName === 'My List' ? 'Search saved titles in My List' :
      tabName === 'History' ? 'Search watch history' : 'Search movies, TV shows or anime';
    input.maxLength = 100;
    input.value = readSiteSearch();
    input.setAttribute('aria-label', 'Search titles');

    var suggestList = document.createElement('div');
    suggestList.className = 'im-suggest-list';
    suggestList.setAttribute('role', 'group');
    suggestList.setAttribute('aria-label', 'Search suggestions');

    function pickSuggestion(it) {
      clearTvSuggest();
      input.value = it.title;
      syncSearchValue(it.title, true, it);
    }

    function focusSuggestItem(index) {
      var items = suggestList.classList.contains('open') && suggestList.querySelectorAll('.im-suggest-item');
      if (!items || !items.length) return false;
      if (typeof input.blur === 'function') input.blur();
      var target = index < 0 ? items[items.length - 1] : items[Math.min(index, items.length - 1)];
      if (!target) return false;
      target.focus();
      try { target.scrollIntoView({ block: 'nearest' }); } catch (err) {}
      return true;
    }

    function renderTvSuggest(items) {
      suggestList.innerHTML = '';
      if (!items.length || !dialog.isConnected) {
        suggestList.classList.remove('open');
        return;
      }
      var hint = document.createElement('div');
      hint.className = 'im-suggest-hint';
      hint.textContent = '↓ Browse suggestions · OK to choose · Done searches your text';
      suggestList.appendChild(hint);
      var rowEls = [];
      for (var i = 0; i < items.length; i++) {
        (function (it, idx) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'im-suggest-item';
          var titleSpan = document.createElement('span');
          titleSpan.className = 'im-suggest-title';
          titleSpan.textContent = it.title;
          btn.appendChild(titleSpan);
          if (it.meta) {
            var metaSpan = document.createElement('span');
            metaSpan.className = 'im-suggest-meta';
            metaSpan.textContent = it.meta;
            btn.appendChild(metaSpan);
          }
          btn.addEventListener('click', function () { pickSuggestion(it); });
          btn.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              e.stopPropagation();
              if (idx + 1 < rowEls.length) {
                rowEls[idx + 1].focus();
                try { rowEls[idx + 1].scrollIntoView({ block: 'nearest' }); } catch (err) {}
              } else if (applyPendingResults()) {
                focusSuggestItem(0);
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              e.stopPropagation();
              if (idx > 0) {
                rowEls[idx - 1].focus();
                try { rowEls[idx - 1].scrollIntoView({ block: 'nearest' }); } catch (err) {}
              } else {
                input.focus();
              }
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              e.stopPropagation();
              doneBtn.focus();
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              e.stopPropagation();
            } else if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              pickSuggestion(it);
            }
          });
          rowEls.push(btn);
          suggestList.appendChild(btn);
        })(items[i], i);
      }
      suggestList.classList.add('open');
    }

    // A late result must not replace the button under OK. Show the latest
    // list when returning to the row, or continuing past the last suggestion.
    function applyPendingResults() {
      var items = suggestList._imPending;
      if (!items || !dialog.isConnected || suppressSearchFocus) return false;
      suggestList._imPending = null;
      renderTvSuggest(items);
      return true;
    }
    row.addEventListener('focusin', applyPendingResults);

    function scheduleTvSuggest(text, alternatives) {
      clearTvSuggest();
      if (!window.__imSearch) return;
      window.__imSearch.schedule(text, alternatives, function (items) {
        if (!dialog.isConnected || suppressSearchFocus || !items.length) return;
        if (suggestList.contains(document.activeElement)) suggestList._imPending = items;
        else {
          suggestList._imPending = null;
          renderTvSuggest(items);
        }
      });
    }
    input._imLoadSuggest = function (alternatives) { scheduleTvSuggest(input.value, alternatives); };

    input.addEventListener('input', function () {
      syncSearchValue(input.value, false);
      scheduleTvSuggest(input.value);
    });

    var btns = [];
    if (window.__imHasVoice === true && window.imVoice) {
      var voiceBtn = document.createElement('button');
      voiceBtn.type = 'button';
      voiceBtn.className = 'secondary-button im-voice-btn';
      voiceBtn.innerHTML = MIC_SVG + '<span>Voice</span>';
      voiceBtn.addEventListener('click', triggerVoice);
      btns.push(voiceBtn);
    }

    var clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'secondary-button';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', function () {
      input.value = '';
      clearTvSuggest();
      syncSearchValue('', false);
      input.focus();
    });
    btns.push(clearBtn);

    var doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'primary-button';
    doneBtn.textContent = 'Done';
    doneBtn.addEventListener('click', function () { commitSearchAndClose(); });
    btns.push(doneBtn);

    function moveDownToSuggestOrClose() {
      if (!focusSuggestItem(0)) {
        commitSearchAndClose();
      }
    }

    input.addEventListener('keydown', function (e) {
      // Let the keyboard navigate and confirm candidates without moving TV focus.
      if (e.isComposing || e.keyCode === 229) {
        e.stopPropagation();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        focusSuggestItem(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (focusSuggestItem(0)) return;
        if (input.value.trim()) {
          commitSearchAndClose();
        } else {
          input.focus();
          input.click();
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        moveDownToSuggestOrClose();
      } else if (e.key === 'ArrowRight' && input.selectionStart === input.value.length
          && input.selectionEnd === input.value.length && btns.length) {
        e.preventDefault();
        e.stopPropagation();
        btns[0].focus();
      }
    });

    btns.forEach(function (b, idx) {
      b.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          if (idx === 0) input.focus();
          else btns[idx - 1].focus();
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          if (idx + 1 < btns.length) btns[idx + 1].focus();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          moveDownToSuggestOrClose();
        }
      });
    });

    row.appendChild(input);
    for (var i = 0; i < btns.length; i++) row.appendChild(btns[i]);
    dialog.insertBefore(suggestList, dialog.firstChild);
    dialog.insertBefore(row, suggestList);

    requestAnimationFrame(function () { if (!suppressSearchFocus) input.focus(); });
  }

  function applyVoiceDraft(input, q, alternatives) {
    cancelSearchSync();
    if (window.__imSearch) window.__imSearch.cancelPoster();
    input.value = q;
    if (input._imLoadSuggest) input._imLoadSuggest(alternatives || []);
    requestAnimationFrame(function () {
      input.focus();
      try { input.setSelectionRange(q.length, q.length); } catch (e) {}
    });
  }

  var nextVoiceOpen = 0;
  window.__imVoiceSearch = function (query, alternatives) {
    var q = String(query || '').slice(0, 100);
    if (document.querySelector('.tv-search-value')) enhanceSearchDialog();
    var openInput = document.querySelector('.im-search-input');
    if (openInput) {
      nextVoiceOpen = 0;
      clearTvSuggest();
      applyVoiceDraft(openInput, q, alternatives);
      return true;
    }
    // The header can render before the site attaches its Search handler.
    // Let Android retry delivery until the dialog actually accepts the draft.
    var searchBtn = document.querySelector('.tv-search');
    if (searchBtn && !document.querySelector('[data-tv-dialog]') && Date.now() >= nextVoiceOpen) {
      nextVoiceOpen = Date.now() + 1500;
      searchBtn.click();
    }
    return false;
  };

  window.__imTvImeClosed = function () {
    var input = document.querySelector('.tv-dialog-backdrop.im-search-bar .im-search-input');
    var firstItem = document.querySelector('.tv-dialog-backdrop.im-search-bar .im-suggest-list.open .im-suggest-item');
    if (!input || !firstItem || document.activeElement !== input) return;
    if (typeof input.blur === 'function') input.blur();
    firstItem.focus();
    try { firstItem.scrollIntoView({ block: 'nearest' }); } catch (err) {}
  };

  // Use the site's own list operation. A separate stop below the card keeps
  // Left/Right moving through movies without stopping twice on each title.
  function syncListActions() {
    var tab = document.querySelector('.nav-pills [aria-current="page"]');
    var grid = document.querySelector('.movie-grid');
    if (!grid || !tab) return;
    var section = tab.textContent.trim();
    var selector = section === 'My List' ? '.save-button.saved:not(.remove-button)' :
      section === 'History' ? '.remove-button' : null;
    var cards = grid.querySelectorAll('.movie-card');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var remove = card.querySelector('.im-remove');
      var saved = selector && card.querySelector(selector);
      // A reused card can expose both actions. The click handler belongs
      // to the tab it was created for, even when the poster is unchanged.
      if (remove && (!saved || remove._imSection !== section)) {
        remove.remove();
        remove = null;
      }
      if (!saved || remove) continue;
      remove = document.createElement('button');
      remove._imSection = section;
      remove.type = 'button';
      remove.className = 'im-remove';
      remove.textContent = 'Remove from ' + section;
      var label = saved.getAttribute('aria-label');
      if (label) remove.setAttribute('aria-label', label + (section === 'My List' ? ' from My List' : ''));
      remove.addEventListener('focus', function () { this.parentElement.setAttribute('data-remove-focus', ''); });
      remove.addEventListener('blur', function () { this.parentElement.removeAttribute('data-remove-focus'); });
      remove.addEventListener('click', function () {
        var current = this.parentElement;
        var button = current.querySelector(selector);
        if (!button) return;
        var neighbour = current.nextElementSibling || current.previousElementSibling;
        var next = neighbour && neighbour.querySelector('.poster-button');
        if (isShownEl(next)) focusRemote(next);
        else if (isShownEl(tab)) focusRemote(tab);
        button.click();
      });
      card.appendChild(remove);
    }
  }

  // Keep the first recommendation fresh when Spotlight repeats it. Preserve
  // the same order on return and never reshuffle while the carousel rotates.
  var firstRepeat = null;
  function arrangeRecommendations() {
    var first = document.querySelector('.shelf-rail .movie-card:first-child [data-focus-key^="love-"]');
    if (!first) return;
    var card = first.closest('.movie-card');
    var row = card.parentElement;
    if (row._imOrdered || row.children.length < 5) return;
    var hero = document.querySelector('.hero h1');
    if (!hero) return;
    var key = first.getAttribute('data-focus-key');
    if (firstRepeat === null) {
      firstRepeat = first.getAttribute('aria-label') === 'View ' + hero.textContent.trim() ? key : '';
    }
    row._imOrdered = true;
    if (firstRepeat === key) {
      card.style.order = '1';
      card.classList.add('im-later');
      if (row.contains(document.activeElement)) guideRemote(document.activeElement);
    }
  }

  function labelButton(selector, before, after) {
    var action = document.querySelector(selector);
    if (!action || action.textContent.trim() !== before) return;
    for (var i = 0; i < action.childNodes.length; i++) {
      var node = action.childNodes[i];
      if (node.nodeType === 3 && node.nodeValue.trim() === before) node.nodeValue = after;
    }
  }

  window.__imRefreshHistory = scheduleTickUi;

  function labelHistory() {
    var history = document.querySelector('.continue-shelf');
    if (history) history.classList.toggle('im-empty', !!history.querySelector('.continue-empty'));
    var tag = document.querySelector('.watch-page .history-tag');
    if (tag) Array.prototype.forEach.call(tag.childNodes, function (node) {
      if (node.nodeType === 3 && /Watched/.test(node.nodeValue)) {
        node.nodeValue = node.nodeValue.replace('Watched', 'Opened');
      }
    });
    labelButton('.continue-shelf h2', 'Continue Watching', 'Recently opened');
    if (window.__imHistoryCards) window.__imHistoryCards();
  }

  // Let the site finish its detail request first. If only the listing is
  // available, try the same movie once, never an episode or another title.
  var runtimeRequests = new WeakMap();
  function missingRuntime(page, watch, ready) {
    var movie = /^movie-(\d+)$/.exec(watch);
    if (!movie) return '';
    if (!ready) return 'Loading runtime…';
    var id = movie[1], request = runtimeRequests.get(page);
    if (!request || request.id !== id) {
      request = {id:id, pending:true, minutes:0};
      runtimeRequests.set(page, request);
      var controller = new AbortController();
      var timeout = setTimeout(function () { controller.abort(); }, 6000);
      fetch('/api/tmdb?path=movie%2F' + id, {signal:controller.signal})
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (data) { request.minutes = movieMinutes(data, id); })
        .catch(function () { /* The title is still playable without metadata. */ })
        .finally(function () {
          clearTimeout(timeout);
          request.pending = false;
          if (page.isConnected && runtimeRequests.get(page) === request) scheduleTickUi();
        });
    }
    return request.pending ? 'Loading runtime…' : request.minutes ? request.minutes + ' min' : 'Runtime unavailable';
  }

  function labelRemoteActions() {
    labelHistory();
    var tab = document.querySelector('.nav-pills button:focus');
    if (tab && tab._imBrowseUntil > Date.now()) {
      var entry = document.querySelector('.hero-actions .primary-button,.movie-grid .poster-button,.empty-state button');
      if (isShownEl(entry)) {
        tab._imBrowseUntil = 0;
        focusRemote(entry);
      }
    }
    labelButton('.server-hint', 'Buffering or not playing? Switch servers.',
      'In fullscreen, press ↓ to switch servers.');
    labelButton('.tv-player-help', 'Back / Esc exits fullscreen first. Inside the video, playback controls depend on the server.',
      'Fullscreen · OK Play / Pause · ↑ Controls · ↓ Servers');
    labelButton('.toast[role="status"]', 'Failed to fetch',
      'Couldn’t load a pick. Try Surprise me again or choose a title below.');
    labelButton('.empty-state p', 'Failed to fetch', 'Check your connection or choose another genre.');
    // A failed genre request collapses the grid and scrolls the filter behind
    // the fixed header. Keep the action visible without stealing later moves.
    var focused = document.activeElement;
    if (focused && focused.closest && focused.closest('.server-bar')) guideRemote(focused);
    if (focused && focused.closest && focused.closest('.filter-bar')) {
      var rect = focused.getBoundingClientRect();
      if (rect.top < 165 || rect.bottom > window.innerHeight - 94) focusRemote(focused);
    }
    var retry = document.querySelector('.empty-state button');
    if (retry && retry.textContent.trim() === 'Try again' && !retry._imSeen) {
      retry._imSeen = true;
      if (focused === document.body || (focused && focused.closest('.filter-bar'))) focusRemote(retry);
    }
    labelButton('.hero-actions .primary-button', 'Play', 'Details');
    labelButton('.empty-state button', 'Explore movies', 'Browse Discover');
    labelButton('.empty-state p', 'Tap + on a title to keep it here for your next movie night.',
      'Open a title and choose My List to save it here.');
    // React reuses the artwork div as the live player. Leave no extra
    // children in front of the iframe, even while entering fullscreen.
    document.querySelectorAll('.player .im-episodes,.player .im-save,.player .im-about')
      .forEach(function (node) { node.remove(); });
    var back = document.querySelector('.watch-page .back-button');
    var heading = document.querySelector('.watch-page h1');
    if (!back || !heading) return;
    var title = document.querySelector('.watch-page .im-title');
    if (!title) {
      title = document.createElement('span');
      title.className = 'im-title';
      title.setAttribute('aria-hidden', 'true');
      back.insertAdjacentElement('afterend', title);
    }
    var value = heading.textContent.trim();
    var episode = document.querySelector('.episode-controls [aria-label^="Episode:"]');
    if (episode) value += '  ·  ' + episode.getAttribute('aria-label');
    if (title.textContent !== value) title.textContent = value;
    var art = document.querySelector('.detail-art');
    var page = heading.closest('.watch-page');
    page.classList.toggle('im-series', !!episode);
    var preview = !!art && !!art.querySelector('.big-play:not(:disabled)');
    page.classList.toggle('im-preview', preview);
    var play = art && art.querySelector('.big-play');
    if (play) {
      var watch = new URLSearchParams(location.search).get('watch') || '';
      var id = watch.replace('-', '/');
      if (episode) {
        var season = document.querySelector('.episode-controls [aria-label^="Season:"]');
        var sn = season && season.getAttribute('aria-label').match(/\d+/);
        var ep = episode.getAttribute('aria-label').match(/\d+/);
        if (sn && ep) id += '/' + sn[0] + '/' + ep[0];
        else if (ep && watch.startsWith('anime-')) id += '/' + ep[0];
      }
      var at = window.__imResumeTime && window.__imResumeTime(id);
      var action = at ? 'Resume at ' + at : sn && ep ? 'Play S' + sn[0] + ' E' + ep[0] :
        ep ? 'Play E' + ep[0] : 'Play';
      if (play.getAttribute('data-im-play') !== action) play.setAttribute('data-im-play', action);
      var accessibleAction = action + ' · ' + heading.textContent.trim();
      if (play.getAttribute('aria-label') !== accessibleAction) play.setAttribute('aria-label', accessibleAction);
      var shortcut = art.querySelector('.im-episodes');
      if (episode && !shortcut) {
        shortcut = document.createElement('button');
        shortcut.type = 'button';
        shortcut.className = 'secondary-button im-episodes';
        shortcut.textContent = 'Episodes';
        shortcut.onclick = function () {
          var field = document.querySelector('.episode-controls [aria-label^="Episode:"]');
          if (!field || field.disabled) return;
          field.click();
          play._imChoosingEpisode = true;
        };
        art.appendChild(shortcut);
      }
      if (shortcut) shortcut.disabled = !episode || episode.disabled;
      if (play._imChoosingEpisode && !document.querySelector('[data-tv-dialog]')) {
        play._imChoosingEpisode = false;
        requestAnimationFrame(function () {
          if (isShownEl(play) && !document.querySelector('[data-tv-dialog]')) focusRemote(play);
        });
      }
    }
    var save = document.querySelector('.detail-actions .secondary-button');
    if (art && save && /^(In )?My List$/.test(save.textContent.trim())) {
      var quick = art.querySelector('.im-save');
      if (!quick) {
        quick = document.createElement('button');
        quick.type = 'button';
        quick.className = 'secondary-button im-save';
        quick.addEventListener('click', function () {
          var button = document.querySelector('.detail-actions .secondary-button');
          if (button && /^(In )?My List$/.test(button.textContent.trim())) button.click();
        });
        art.appendChild(quick);
      }
      var saved = save.textContent.trim() === 'In My List';
      var label = saved ? '✓ In My List' : '+ My List';
      if (quick.textContent !== label) quick.textContent = label;
      quick.setAttribute('aria-pressed', String(saved));
    }
    var synopsis = document.querySelector('.watch-page .synopsis');
    if (art) {
      var about = art.querySelector('.im-about');
      if (!about) {
        about = document.createElement('div');
        about.className = 'im-about';
        about.appendChild(document.createElement('strong'));
        about.appendChild(document.createElement('span'));
        art.appendChild(about);
      }
      // Preview hides the original facts. A long synopsis is still available
      // in full below the artwork, so skip only its duplicate excerpt.
      about.setAttribute('aria-hidden', String(!preview));
      var facts = [], meta = document.querySelector('.watch-page .detail-meta');
      var rating = document.querySelector('.detail-meta .meta-rating');
      if (rating && Number(rating.textContent.trim()) > 0) facts.push('★ ' + rating.textContent.trim() + '/10');
      if (meta) Array.prototype.forEach.call(meta.childNodes, function (node) {
        if (node.nodeType === 3 && node.nodeValue.trim()) facts.push(node.nodeValue.trim());
      });
      if (!runtimeMinutes(facts) && play && /^movie-\d+$/.test(watch)) {
        var runtimeLabel = missingRuntime(page, watch, !play.disabled);
        var placeholder = facts.indexOf('Movie');
        if (placeholder >= 0) facts[placeholder] = runtimeLabel;
        else facts.push(runtimeLabel);
      }
      // Help viewers decide if a movie will fit tonight. The clock uses
      // the device locale and subtracts only this title's known position.
      var runtime = runtimeMinutes(facts);
      if (runtime) {
        var elapsed = at ? at.split(':').reduce(function (n, part) { return n * 60 + Number(part); }, 0) : 0;
        var remaining = runtime * 60 - elapsed;
        if (remaining > 0) {
          var endTime = new Date(Date.now() + remaining * 1000);
          facts.push('Ends around ' + endTime.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}));
        }
      }
      var genres = document.querySelectorAll('.watch-page .genre-labels span');
      for (var j = 0; j < genres.length; j++) facts.push(genres[j].textContent);
      var line = facts.join('  ·  ');
      if (about.firstChild.textContent !== line) about.firstChild.textContent = line;
      var summary = synopsis ? synopsis.textContent.trim() : '';
      page.classList.toggle('im-complete', summary.length <= 380);
      about.lastChild.setAttribute('aria-hidden', String(summary.length > 380));
      if (summary.length > 380) {
        var sentences = summary.slice(0,380).match(/^.*[.!?](?=\s|$)/);
        summary = sentences ? sentences[0] : 'Read the full synopsis below.';
      }
      if (about.lastChild.textContent !== summary) about.lastChild.textContent = summary;
    }
  }

  function tickUi() {
    var dialogOpen = !!document.querySelector('.tv-dialog-backdrop.im-search-bar');
    if (searchDialogWasOpen && !dialogOpen) {
      leavingWatch = null;
      cancelSearchSync();
      clearTvSuggest();
    }
    searchDialogWasOpen = dialogOpen;
    ensureCleanHeaderSearch();
    ensureHeaderVoice();
    enhanceSearchDialog();
    labelRemoteActions();
    arrangeRecommendations();
    syncListActions();
    // The site's "Use player controls" sends focus into a cross-origin iframe,
    // stranding the D-pad. Use the existing frame relay without leaving the row.
    var controls = document.querySelector('.tv-player-controls button:nth-of-type(2)');
    if (controls && !controls._imToggle && !window.__imBootLate && window.__imMedia &&
        controls.textContent === 'Use player controls') {
      controls._imToggle = true;
      controls.textContent = 'Play / Pause';
      controls.addEventListener('click', function (event) {
        event.stopPropagation();
        window.__imMedia('toggle', true);
      });
    }
    ensureWatchFocus();
    tryAutoFullscreen();
  }

  var tickScheduled = false;
  function scheduleTickUi() {
    if (tickScheduled) return;
    tickScheduled = true;
    requestAnimationFrame(function () {
      tickScheduled = false;
      tickUi();
    });
  }

  function startUiWatch() {
    tickUi();
    var target = document.body || document.documentElement;
    if (target) {
      new MutationObserver(scheduleTickUi).observe(target, {
        childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['disabled','data-tv-fullscreen','aria-checked']
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startUiWatch);
  else startUiWatch();
})();
