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
    // Avoid animating every result card while the watch page is being released.
    // Preserve the site's focus ring and the watch-page exit transition.
    '.tv-mode .movie-card,.tv-mode .tv-dialog-backdrop,.tv-mode .tv-dialog{animation:none!important}' +
    '.tv-mode .poster-wrap,.tv-mode .poster-play{transition:none!important}' +
    'html.im-fs .tv-fullscreen .tv-player-controls{display:none !important}' +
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
    input.placeholder = 'Search movies, TV shows or anime';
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
