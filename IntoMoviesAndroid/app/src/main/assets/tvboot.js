/*
 * IntoMovies on a TV:
 *  - Switches on the site's TV mode at document start, hides its toggle, and hides the top
 *    player control bar during native fullscreen (tvboot.js).
 *  - Sets the layout width (window.__imTvWidth, default 1920 CSS px) so the TV layout fits.
 *  - Enforces clean watch-page D-pad order: Middle Play -> Seasons -> Episodes -> Bottom Play -> My List.
 *  - Replaces the A-Z letter-grid modal with a slim top search bar + bottom Android keyboard
 *    (KeyboardWebView) and adds a Voice Search button when Android speech recognition is available.
 */
(function (root) {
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

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      needsReload: needsReload,
      viewportContent: viewportContent,
      nextWatchIndex: nextWatchIndex,
      shouldAutoFullscreen: shouldAutoFullscreen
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
    '.im-voice-btn{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}';

  function addStyle() {
    var host = document.head || document.documentElement;
    if (!host) return false;
    host.appendChild(style);
    return true;
  }
  if (!addStyle()) {
    var wait = new MutationObserver(function () { if (addStyle()) wait.disconnect(); });
    wait.observe(document, { childList: true, subtree: true });
  }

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
  fixViewport();
  var headWatch = null;
  function watchHead() {
    if (headWatch || !document.head) return !!headWatch;
    fixViewport();
    headWatch = new MutationObserver(fixViewport);
    headWatch.observe(document.head, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['content', 'name']
    });
    return true;
  }
  if (!watchHead()) {
    var early = new MutationObserver(function () { if (watchHead()) early.disconnect(); });
    early.observe(document, { childList: true, subtree: true });
  }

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
  function ensureWatchFocus() {
    if (!document.documentElement.classList.contains('tv-mode')) return;
    if (document.querySelector('[data-tv-dialog],[data-tv-fullscreen]')) return;
    var wp = document.querySelector('.watch-page');
    if (!wp) { lastWatchHref = ''; return; }
    var bigPlay = wp.querySelector('.big-play');
    if (isShownEl(bigPlay) && location.href !== lastWatchHref) {
      lastWatchHref = location.href;
      requestAnimationFrame(function () {
        var bp = document.querySelector('.watch-page .big-play');
        if (isShownEl(bp) && !document.querySelector('[data-tv-dialog],[data-tv-fullscreen]')) {
          bp.focus({ preventScroll: true });
          try { bp.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) {}
        }
      });
    }
  }

  window.addEventListener('keydown', function (e) {
    if (!document.documentElement.classList.contains('tv-mode')) return;
    if (document.querySelector('[data-tv-dialog],[data-tv-fullscreen]')) return;
    var order = watchOrder();
    if (!order.length) return;
    var idx = order.indexOf(document.activeElement);
    if (idx < 0) return;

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
  function cancelFocusFirstResult() { focusResultGen++; }

  window.addEventListener('keydown', function () {
    if (focusResultGen) cancelFocusFirstResult();
  }, true);

  function focusFirstResult() {
    var myGen = ++focusResultGen;
    var delays = [120, 320, 650];
    function attempt() {
      if (myGen !== focusResultGen) return;
      if (!document.documentElement.classList.contains('tv-mode')) return;
      if (document.querySelector('[data-tv-dialog],[data-tv-fullscreen],.watch-page')) return;
      var active = document.activeElement;
      var safeToMove = !active || active === document.body
        || (active.classList && (active.classList.contains('tv-search') || active.classList.contains('im-voice-btn')));
      if (!safeToMove) return;
      var poster = document.querySelector('.movie-grid .poster-button') || document.querySelector('.poster-button');
      if (isShownEl(poster)) {
        focusResultGen++;
        poster.focus({ preventScroll: true });
        try { poster.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) {}
      }
    }
    for (var i = 0; i < delays.length; i++) {
      setTimeout(attempt, delays[i]);
    }
  }

  function closeSearchBar() {
    var input = document.querySelector('.im-search-input');
    var q = input ? String(input.value || '').trim() : '';
    if (input && typeof input.blur === 'function') input.blur();
    var closeBtn = document.querySelector('.tv-dialog-backdrop.im-search-bar .tv-dialog-close');
    if (closeBtn) closeBtn.click();
    if (q) focusFirstResult();
  }

  function syncSearchValue(targetText, closeAfter) {
    var target = String(targetText || '').slice(0, 100);
    var cur = readSiteSearch();
    searchGen++;
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    var myGen = searchGen;

    if (target === cur) {
      if (closeAfter) closeSearchBar();
      return;
    }
    if (target === '') {
      var clr = findActionButton('Clear');
      if (clr) clr.click();
      if (closeAfter) searchTimer = setTimeout(function () { if (myGen === searchGen) closeSearchBar(); }, 24);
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
        searchTimer = setTimeout(function () { if (myGen === searchGen) closeSearchBar(); }, 24);
      }
    }
    searchTimer = setTimeout(step, 16);
  }

  function triggerVoice() {
    if (window.imVoice) {
      try { window.imVoice.postMessage('mic'); } catch (e) {}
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
    input.addEventListener('input', function () { syncSearchValue(input.value, false); });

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
      syncSearchValue('', false);
      input.focus();
    });
    btns.push(clearBtn);

    var doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'primary-button';
    doneBtn.textContent = 'Done';
    doneBtn.addEventListener('click', closeSearchBar);
    btns.push(doneBtn);

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        closeSearchBar();
      } else if (e.key === 'ArrowRight' && input.selectionStart === input.value.length
          && input.selectionEnd === input.value.length && btns.length) {
        e.preventDefault();
        e.stopPropagation();
        btns[0].focus();
      }
    });

    btns.forEach(function (b, idx) {
      b.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          if (idx === 0) input.focus();
          else btns[idx - 1].focus();
        } else if (e.key === 'ArrowRight' && idx + 1 < btns.length) {
          e.preventDefault();
          e.stopPropagation();
          btns[idx + 1].focus();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          closeSearchBar();
        }
      });
    });

    row.appendChild(input);
    for (var i = 0; i < btns.length; i++) row.appendChild(btns[i]);
    dialog.insertBefore(row, dialog.firstChild);

    requestAnimationFrame(function () { input.focus(); });
  }

  window.__imVoiceSearch = function (query) {
    var q = String(query || '').slice(0, 100);
    var openInput = document.querySelector('.im-search-input');
    if (openInput) {
      openInput.value = q;
      syncSearchValue(q, true);
      return;
    }
    var searchBtn = document.querySelector('.tv-search');
    if (!searchBtn) return;
    searchBtn.click();
    requestAnimationFrame(function () {
      enhanceSearchDialog();
      var input = document.querySelector('.im-search-input');
      if (input) input.value = q;
      syncSearchValue(q, true);
    });
  };

  function tickUi() {
    ensureHeaderVoice();
    enhanceSearchDialog();
    ensureWatchFocus();
    tryAutoFullscreen();
  }

  function startUiWatch() {
    tickUi();
    var target = document.body || document.documentElement;
    if (target) {
      new MutationObserver(tickUi).observe(target, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startUiWatch);
  else startUiWatch();
})(typeof globalThis !== 'undefined' ? globalThis : this);
