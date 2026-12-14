/*
 * IntoMovies on a TV: switch on the site's own TV mode and hide its "TV mode" switch. The app loads
 * this only on a TV, for the main frame of intomovies.vercel.app. The site reads localStorage key
 * "intomovies-tv" when it starts, so the app runs this at document start. On a WebView that can't
 * do that, the app runs it after the page loaded (window.__imBootLate = true): the site has
 * already chosen by then, so the page is reloaded once.
 */
(function (root) {
  'use strict';

  var KEY = 'intomovies-tv';

  // Reload only when this script ran late, TV mode wasn't saved before, and it is saved now.
  function needsReload(late, before, after) {
    return !!late && before !== '1' && after === '1';
  }

  if (typeof module === 'object' && module.exports) module.exports = { needsReload: needsReload };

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
  style.textContent = '.tv-mode-toggle{display:none !important}';
  (document.head || document.documentElement).appendChild(style);

  if (needsReload(window.__imBootLate, before, after)) location.reload();
})(typeof globalThis !== 'undefined' ? globalThis : this);
