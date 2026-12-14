/*
 * IntoMovies on a TV: switch on the site's own TV mode and hide its "TV mode" switch. The app loads
 * this only on a TV, for the main frame of intomovies.vercel.app. The site reads localStorage key
 * "intomovies-tv" when it starts, so the app runs this at document start. On a WebView that can't
 * do that, the app runs it after the page loaded (window.__imBootLate = true): the site has
 * already chosen by then, so the page is reloaded once.
 *
 * It also sets the page's layout width (window.__imTvWidth, from the app; default 1920 CSS px),
 * because the site's TV layout is drawn for a 1920-wide screen and the WebView would otherwise
 * give it about 960. The site's own viewport tag says "device-width", so it is rewritten and kept
 * that way.
 */
(function (root) {
  'use strict';

  var KEY = 'intomovies-tv';

  // Reload only when this script ran late, TV mode wasn't saved before, and it is saved now.
  function needsReload(late, before, after) {
    return !!late && before !== '1' && after === '1';
  }

  var DEFAULT_WIDTH = 1920;

  // The viewport tag text for a layout width; anything unusable falls back to the default.
  function viewportContent(width) {
    var w = Math.round(Number(width));
    if (!(w >= 320 && w <= 4096)) w = DEFAULT_WIDTH;
    return 'width=' + w;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { needsReload: needsReload, viewportContent: viewportContent };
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
  style.textContent = '.tv-mode-toggle{display:none !important}' +
    'html.im-fs .tv-fullscreen .tv-player-controls{display:none !important}';
  // At document start there may be no <html> yet: add it as soon as the page has one.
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
      if (!(document.head || document.documentElement)) return;   // no page yet; the observer retries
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
  // Watch only <head>, where viewport tags live. Until it exists, watch <html>'s own children.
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

  if (needsReload(window.__imBootLate, before, after)) location.reload();
})(typeof globalThis !== 'undefined' ? globalThis : this);
