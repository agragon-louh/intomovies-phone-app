/*
 * IntoMovies on a TV:
 *  - Switches on the site's TV mode at document start, hides its toggle, and hides the top
 *    player control bar during native fullscreen (tvboot.js).
 *  - Sets the layout width (window.__imTvWidth, default 1920 CSS px) so the TV layout fits.
 *  - Enforces clean watch-page D-pad order: Middle Play -> Seasons -> Episodes -> Bottom Play -> My List.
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

  function nextWatchIndex(currentIndex, count, dir) {
    if (dir === 'down') return currentIndex + 1 < count ? currentIndex + 1 : -1;
    if (dir === 'up') return currentIndex > 0 ? currentIndex - 1 : -1;
    return -1;
  }

  function shouldAutoFullscreen(now, until, hasToggle, inFs, hasDialog) {
    return !inFs && !hasDialog && !!hasToggle && until > 0 && now <= until;
  }

  function normalizeSuggestions(items, limit) {
    var cap = Math.max(1, Number(limit) || 6);
    var out = [];
    var seen = {};
    for (var i = 0; i < (items ? items.length : 0); i++) {
      var it = items[i];
      if (!it) continue;
      var title = String(it.title || '').replace(/\s+/g, ' ').trim();
      if (!title) continue;
      var meta = String(it.meta || '').replace(/\s+/g, ' ').trim();
      var key = title.toLowerCase() + '|' + meta.toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      out.push({ title: title, meta: meta });
      if (out.length >= cap) break;
    }
    return out;
  }

  function parseTmdbSuggestions(data, fallbackType, limit) {
    var raw = data && Array.isArray(data.results) ? data.results : [];
    var mapped = [];
    for (var i = 0; i < raw.length; i++) {
      var r = raw[i];
      if (!r || (r.media_type && r.media_type !== 'movie' && r.media_type !== 'tv')) continue;
      var title = String(r.title || r.name || '').trim();
      if (!title) continue;
      var isTvItem = r.media_type === 'tv' || (!r.media_type && fallbackType === 'tv');
      var year = String(r.release_date || r.first_air_date || '').slice(0, 4);
      var meta = (isTvItem ? 'TV' : 'Movie') + (/^\d{4}$/.test(year) ? ' · ' + year : '');
      mapped.push({ title: title, meta: meta });
    }
    return normalizeSuggestions(mapped, limit);
  }

  function parseAnimeSuggestions(data, limit) {
    var media = data && data.data && data.data.Page && Array.isArray(data.data.Page.media)
      ? data.data.Page.media : [];
    var mapped = [];
    for (var i = 0; i < media.length; i++) {
      var m = media[i];
      if (!m) continue;
      var title = String((m.title && (m.title.english || m.title.romaji)) || '').trim();
      if (!title) continue;
      var yr = m.startDate && m.startDate.year ? String(m.startDate.year) : '';
      var meta = 'Anime' + (/^\d{4}$/.test(yr) ? ' · ' + yr : '');
      mapped.push({ title: title, meta: meta });
    }
    return normalizeSuggestions(mapped, limit);
  }

  function filterLocalTitles(titles, query, limit) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    var prefix = [];
    var sub = [];
    for (var i = 0; i < (titles ? titles.length : 0); i++) {
      var t = String(titles[i] || '').replace(/\s+/g, ' ').trim();
      if (!t) continue;
      var lo = t.toLowerCase();
      if (lo.indexOf(q) === 0) prefix.push({ title: t, meta: '' });
      else if (lo.indexOf(q) > 0) sub.push({ title: t, meta: '' });
    }
    return normalizeSuggestions(prefix.concat(sub), limit);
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
      nextWatchIndex: nextWatchIndex,
      shouldAutoFullscreen: shouldAutoFullscreen,
      normalizeSuggestions: normalizeSuggestions,
      parseTmdbSuggestions: parseTmdbSuggestions,
      parseAnimeSuggestions: parseAnimeSuggestions,
      filterLocalTitles: filterLocalTitles,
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
    'html.im-fs .tv-fullscreen .tv-player-controls{display:none !important}' +
    '.tv-dialog-backdrop.im-search-bar{background:rgba(0,0,0,0.32) !important;place-items:start center !important;padding:18px 5vw 0 !important;pointer-events:none !important}' +
    '.tv-dialog-backdrop.im-search-bar .tv-dialog{width:min(1160px,90vw) !important;max-height:none !important;padding:14px 18px !important;border-radius:18px !important;pointer-events:auto !important;overflow:visible !important}' +
    '.tv-dialog-backdrop.im-search-bar .tv-dialog>h2,.tv-dialog-backdrop.im-search-bar .tv-search-value,.tv-dialog-backdrop.im-search-bar .tv-key-grid,.tv-dialog-backdrop.im-search-bar .tv-search-actions,.tv-dialog-backdrop.im-search-bar .tv-dialog-close{display:none !important}' +
    '.im-search-row{display:flex;align-items:center;gap:12px}' +
    '.im-search-input{flex:1;min-width:0;min-height:54px;padding:10px 18px;border-radius:12px;border:2px solid rgba(255,255,255,0.22);background:#000;color:#fff;font-size:1.1rem}' +
    '.im-voice-btn{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}' +
    '.im-suggest-list{display:none;margin-top:10px;border-top:1px solid rgba(255,255,255,0.14);padding-top:8px;max-height:38vh;overflow-y:auto}' +
    '.im-suggest-list.open{display:flex;flex-direction:column;gap:4px}' +
    '.im-suggest-item{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;padding:10px 16px;border-radius:10px;border:2px solid transparent;background:rgba(255,255,255,0.06);color:#f5f5f7;font-size:1.02rem;text-align:left;cursor:pointer}' +
    '.im-suggest-item:focus{background:#fff;color:#111;border-color:#fff;outline:none}' +
    '.im-suggest-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}' +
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
  // Order: Middle Play -> Seasons -> Episodes -> Bottom Play -> My List.

  function isShownEl(el) {
    return !!(el && !el.disabled && el.getClientRects && el.getClientRects().length);
  }

  function watchOrder() {
    var wp = document.querySelector('.watch-page');
    if (!wp) return [];
    var out = [];
    var bigPlay = wp.querySelector('.big-play');
    if (isShownEl(bigPlay)) {
      out.push(bigPlay);
    } else {
      var fsToggle = wp.querySelector('.tv-fullscreen-toggle');
      if (isShownEl(fsToggle)) out.push(fsToggle);
    }
    var selects = wp.querySelectorAll('.episode-controls .tv-select');
    for (var i = 0; i < selects.length; i++) {
      if (isShownEl(selects[i])) out.push(selects[i]);
    }
    var bottomPlay = wp.querySelector('.detail-actions .primary-button');
    if (isShownEl(bottomPlay)) out.push(bottomPlay);
    var myList = wp.querySelector('.detail-actions .secondary-button');
    if (isShownEl(myList)) out.push(myList);
    return out;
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

  document.addEventListener('click', function (e) {
    if (!document.documentElement.classList.contains('tv-mode')) return;
    var t = e.target && e.target.closest ? e.target : (e.target && e.target.parentElement);
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('.watch-page .big-play, .watch-page .detail-actions .primary-button')) {
      autoFsUntil = Date.now() + 2500;
      autoFsHref = location.href;
      requestAnimationFrame(tryAutoFullscreen);
    }
  }, true);

  var lastWatchHref = '';
  var watchWasFs = false;
  function ensureWatchFocus() {
    if (!document.documentElement.classList.contains('tv-mode')) return;
    var inFs = !!(document.querySelector('[data-tv-fullscreen]')
      || document.fullscreenElement || document.webkitFullscreenElement);
    if (inFs) { watchWasFs = true; return; }
    if (document.querySelector('[data-tv-dialog]')) return;
    var wp = document.querySelector('.watch-page');
    if (!wp) { lastWatchHref = ''; watchWasFs = false; return; }
    var bigPlay = wp.querySelector('.big-play');
    var shouldFocus = watchWasFs || (isShownEl(bigPlay) && location.href !== lastWatchHref);
    if (shouldFocus) {
      watchWasFs = false;
      lastWatchHref = location.href;
      requestAnimationFrame(function () {
        if (document.querySelector('[data-tv-dialog],[data-tv-fullscreen]')) return;
        var target = watchOrder()[0];
        if (isShownEl(target)) {
          target.focus({ preventScroll: true });
          try { target.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) {}
        }
      });
    }
  }

  window.addEventListener('keydown', function (e) {
    if (!document.documentElement.classList.contains('tv-mode')) return;
    if (document.querySelector('[data-tv-dialog],[data-tv-fullscreen]')) return;
    var wp = document.querySelector('.watch-page');
    if (!wp) return;
    var order = watchOrder();
    if (!order.length) return;
    var active = document.activeElement;
    if (e.key === 'ArrowDown' && active && ((active.matches && active.matches('.watch-page .back-button'))
        || (active.closest && active.closest('.site-header')))) {
      if (isShownEl(order[0])) {
        e.preventDefault();
        e.stopImmediatePropagation();
        order[0].focus({ preventScroll: true });
        try { order[0].scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (err) {}
      }
      return;
    }
    var idx = order.indexOf(active);
    if (idx < 0) return;

    if (e.key === 'ArrowUp' && idx === 0) {
      var backBtn = wp.querySelector('.back-button');
      if (isShownEl(backBtn)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        backBtn.focus({ preventScroll: true });
        try { backBtn.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (err) {}
      }
      return;
    }

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      var n = nextWatchIndex(idx, order.length, e.key === 'ArrowDown' ? 'down' : 'up');
      if (n >= 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        order[n].focus({ preventScroll: true });
        try { order[n].scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (err) {}
      }
      return;
    }

    var active = document.activeElement;
    if (e.key === 'ArrowRight' && active.matches('.detail-actions .primary-button')) {
      var myList = document.querySelector('.watch-page .detail-actions .secondary-button');
      if (isShownEl(myList)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        myList.focus({ preventScroll: true });
      }
    } else if (e.key === 'ArrowLeft' && active.matches('.detail-actions .secondary-button')) {
      var bottomPlay = document.querySelector('.watch-page .detail-actions .primary-button');
      if (isShownEl(bottomPlay)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        bottomPlay.focus({ preventScroll: true });
      }
    }
  }, true);

  window.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowUp' || !document.documentElement.classList.contains('tv-mode')) return;
    if (document.querySelector('[data-tv-dialog],[data-tv-fullscreen]')) return;
    var prevEl = document.activeElement, prevY = window.scrollY;
    setTimeout(function () {
      if (prevY <= 2 && window.scrollY <= 2 && document.activeElement === prevEl) {
        window.__imNavTop = Date.now();
      }
    }, 50);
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

  var focusResultGen = 0;
  var suppressSearchFocus = false;
  var tvSuggestCache = {};
  var tvSuggestKeys = [];
  var tvSuggestTimer = null;
  var tvSuggestAbort = null;
  var tvSuggestGen = 0;

  function cancelFocusFirstResult() { focusResultGen++; }

  window.addEventListener('keydown', function () {
    if (focusResultGen) cancelFocusFirstResult();
  }, true);

  function activeTvTab() {
    var btn = document.querySelector('.nav-links button.active');
    var txt = btn ? btn.textContent || '' : '';
    if (/anime/i.test(txt)) return 'anime';
    if (/tv/i.test(txt)) return 'tv';
    if (/movie/i.test(txt)) return 'movie';
    return 'multi';
  }

  function localTvTitles() {
    var els = document.querySelectorAll('.poster-button[aria-label]');
    var out = [];
    for (var i = 0; i < els.length; i++) {
      out.push((els[i].getAttribute('aria-label') || '').replace(/^View\s+/i, '').trim());
    }
    return out;
  }

  function fetchTvSuggestions(query, tab, signal) {
    var key = tab + '|' + query.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(tvSuggestCache, key)) {
      return Promise.resolve(tvSuggestCache[key]);
    }
    var req;
    if (tab === 'anime') {
      req = fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          query: 'query($search:String){Page(page:1,perPage:6){media(type:ANIME,isAdult:false,search:$search,sort:[SEARCH_MATCH]){title{english romaji}startDate{year}}}}',
          variables: { search: query }
        }),
        signal: signal
      }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { return d ? parseAnimeSuggestions(d, 6) : []; });
    } else {
      var path = 'search/' + (tab === 'tv' ? 'tv' : tab === 'movie' ? 'movie' : 'multi');
      var qs = new URLSearchParams({ path: path, page: '1', query: query }).toString();
      req = fetch('/api/tmdb?' + qs, { signal: signal })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { return d ? parseTmdbSuggestions(d, tab, 6) : []; });
    }
    return req.catch(function (err) {
      if (err && err.name === 'AbortError') throw err;
      return [];
    }).then(function (items) {
      if (!items.length) items = filterLocalTitles(localTvTitles(), query, 6);
      if (items.length) {
        if (tvSuggestKeys.length >= 40) {
          var oldest = tvSuggestKeys.shift();
          delete tvSuggestCache[oldest];
        }
        tvSuggestKeys.push(key);
        tvSuggestCache[key] = items;
      }
      return items;
    });
  }

  function clearTvSuggest() {
    tvSuggestGen++;
    if (tvSuggestTimer) { clearTimeout(tvSuggestTimer); tvSuggestTimer = null; }
    if (tvSuggestAbort) { try { tvSuggestAbort.abort(); } catch (e) {} tvSuggestAbort = null; }
    var list = document.querySelector('.im-suggest-list');
    if (list) {
      list.classList.remove('open');
      list.innerHTML = '';
    }
  }

  function focusFirstResult(preferredTitle) {
    var myGen = ++focusResultGen;
    var prevFirst = document.querySelector('.movie-grid .poster-button');
    var delays = [120, 320, 650, 1000];
    var want = preferredTitle ? ('view ' + String(preferredTitle).trim().toLowerCase()) : '';
    function attempt(isLast) {
      if (myGen !== focusResultGen) return;
      if (!document.documentElement.classList.contains('tv-mode')) return;
      if (document.querySelector('[data-tv-dialog],[data-tv-fullscreen],.watch-page')) return;
      var active = document.activeElement;
      var safeToMove = !active || active === document.body
        || (active.classList && (active.classList.contains('tv-search') || active.classList.contains('im-voice-btn')));
      if (!safeToMove) return;
      var posters = document.querySelectorAll('.movie-grid .poster-button');
      var poster = null;
      if (want && posters.length) {
        for (var i = 0; i < posters.length; i++) {
          var lbl = String(posters[i].getAttribute('aria-label') || '').trim().toLowerCase();
          if (lbl === want && isShownEl(posters[i])) { poster = posters[i]; break; }
        }
      }
      if (!poster) {
        var first = document.querySelector('.movie-grid .poster-button') || document.querySelector('.poster-button');
        if (first && (first !== prevFirst || isLast)) {
          poster = first;
        } else if (!isLast) {
          return;
        }
      }
      if (isShownEl(poster)) {
        focusResultGen++;
        poster.focus({ preventScroll: true });
        try { poster.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) {}
      }
    }
    for (var i = 0; i < delays.length; i++) {
      (function (last) {
        setTimeout(function () { attempt(last); }, delays[i]);
      })(i === delays.length - 1);
    }
  }

  var searchDialogWasOpen = false;
  function closeSearchBar(preferredTitle) {
    searchGen++;
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    suppressSearchFocus = false;
    clearTvSuggest();
    var input = document.querySelector('.im-search-input');
    var q = input ? String(input.value || '').trim() : '';
    if (input && typeof input.blur === 'function') input.blur();
    var closeBtn = document.querySelector('.tv-dialog-backdrop.im-search-bar .tv-dialog-close');
    if (closeBtn) closeBtn.click();
    var pick = typeof preferredTitle === 'string' && preferredTitle.trim() ? preferredTitle : q;
    if (q) focusFirstResult(pick);
  }

  function commitSearchAndClose(preferredTitle) {
    var input = document.querySelector('.im-search-input');
    var raw = input ? String(input.value || '') : '';
    var trimmed = raw.trim();
    var titleArg = typeof preferredTitle === 'string' && preferredTitle.trim() ? preferredTitle : trimmed;
    if (raw.slice(0, 100) !== readSiteSearch()) {
      suppressSearchFocus = true;
      clearTvSuggest();
      syncSearchValue(raw, true, titleArg);
    } else {
      closeSearchBar(titleArg);
    }
  }

  function syncSearchValue(targetText, closeAfter, preferredTitle) {
    var target = String(targetText || '').slice(0, 100);
    var cur = readSiteSearch();
    searchGen++;
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    var myGen = searchGen;

    if (target === cur) {
      if (closeAfter) closeSearchBar(preferredTitle);
      return;
    }
    if (target === '') {
      var clr = findActionButton('Clear');
      if (clr) clr.click();
      if (closeAfter) searchTimer = setTimeout(function () { if (myGen === searchGen) closeSearchBar(preferredTitle); }, 24);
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

    if (cur !== '') {
      var clearBtn = findActionButton('Clear');
      if (clearBtn) clearBtn.click();
    }
    var pos = 0;
    function step() {
      if (myGen !== searchGen) return;
      if (pos < target.length) {
        dispatchSiteKey(target.charAt(pos++));
        searchTimer = setTimeout(step, 16);
      } else if (closeAfter) {
        searchTimer = setTimeout(function () { if (myGen === searchGen) closeSearchBar(preferredTitle); }, 24);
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
    input.placeholder = 'Type movie, TV show, or anime…';
    input.value = readSiteSearch();
    input.setAttribute('aria-label', 'Search titles');

    var suggestList = document.createElement('div');
    suggestList.className = 'im-suggest-list';
    suggestList.setAttribute('role', 'listbox');

    function pickSuggestion(it) {
      suppressSearchFocus = true;
      clearTvSuggest();
      input.value = it.title;
      syncSearchValue(it.title, true, it.title);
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
      hint.textContent = 'Press Down, Enter, or Back from box to pick a recommendation (Right for Done)';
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

    function scheduleTvSuggest(text) {
      var q = String(text || '').trim();
      if (q.length < 2) { clearTvSuggest(); return; }
      var gen = ++tvSuggestGen;
      if (tvSuggestTimer) clearTimeout(tvSuggestTimer);
      if (tvSuggestAbort) { try { tvSuggestAbort.abort(); } catch (e) {} tvSuggestAbort = null; }
      tvSuggestTimer = setTimeout(function () {
        if (gen !== tvSuggestGen) return;
        var ac = typeof AbortController === 'function' ? new AbortController() : null;
        tvSuggestAbort = ac;
        fetchTvSuggestions(q, activeTvTab(), ac ? ac.signal : undefined).then(function (items) {
          if (gen === tvSuggestGen && dialog.isConnected && !suppressSearchFocus) {
            renderTvSuggest(items);
          }
        }, function () {});
      }, 180);
    }
    input._imLoadSuggest = function () { scheduleTvSuggest(input.value); };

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

  function applyVoiceDraft(input, q) {
    suppressSearchFocus = false;
    input.value = q;
    if (input._imLoadSuggest) input._imLoadSuggest();
    requestAnimationFrame(function () {
      input.focus();
      try { input.setSelectionRange(q.length, q.length); } catch (e) {}
    });
  }

  window.__imVoiceSearch = function (query) {
    var q = String(query || '').slice(0, 100);
    clearTvSuggest();
    var openInput = document.querySelector('.im-search-input');
    if (openInput) {
      applyVoiceDraft(openInput, q);
      return;
    }
    var searchBtn = document.querySelector('.tv-search');
    if (!searchBtn) return;
    searchBtn.click();
    var tries = 0;
    function waitDialog() {
      if (document.querySelector('.tv-search-value')) {
        enhanceSearchDialog();
        var input = document.querySelector('.im-search-input');
        if (input) applyVoiceDraft(input, q);
        return;
      }
      if (++tries < 25) {
        setTimeout(waitDialog, 25);
      } else {
        suppressSearchFocus = false;
      }
    }
    waitDialog();
  };

  window.__imTvImeClosed = function () {
    var input = document.querySelector('.tv-dialog-backdrop.im-search-bar .im-search-input');
    var firstItem = document.querySelector('.tv-dialog-backdrop.im-search-bar .im-suggest-list.open .im-suggest-item');
    if (!input || !firstItem || document.activeElement !== input) return;
    if (typeof input.blur === 'function') input.blur();
    firstItem.focus();
    try { firstItem.scrollIntoView({ block: 'nearest' }); } catch (err) {}
  };

  function tickUi() {
    var dialogOpen = !!document.querySelector('.tv-dialog-backdrop.im-search-bar');
    if (searchDialogWasOpen && !dialogOpen) {
      suppressSearchFocus = false;
      searchGen++;
      if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
      clearTvSuggest();
    }
    searchDialogWasOpen = dialogOpen;
    ensureCleanHeaderSearch();
    ensureHeaderVoice();
    enhanceSearchDialog();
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
      new MutationObserver(scheduleTickUi).observe(target, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startUiWatch);
  else startUiWatch();
})();
