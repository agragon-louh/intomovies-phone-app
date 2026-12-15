// Run with: node --test app/src/test/js/tvboot.test.js   (from IntoMoviesAndroid/)
const test = require('node:test');
const assert = require('node:assert');
const {
  needsReload,
  viewportContent,
  nextWatchIndex,
  shouldAutoFullscreen,
  stripSearchSuffix
} = require('../../main/assets/tvboot.js');

test('at document start nothing needs a reload', () => {
  assert.strictEqual(needsReload(false, null, '1'), false);
  assert.strictEqual(needsReload(undefined, null, '1'), false);
});
test('late on a fresh install: reload once', () => {
  assert.strictEqual(needsReload(true, null, '1'), true);
  assert.strictEqual(needsReload(true, '0', '1'), true);
});
test('late but already saved: no reload, so no loop', () => {
  assert.strictEqual(needsReload(true, '1', '1'), false);
});
test('late but storage refused the value: no reload', () => {
  assert.strictEqual(needsReload(true, null, null), false);
});

test('the viewport tag asks for the given width', () => {
  assert.strictEqual(viewportContent(1920), 'width=1920');
  assert.strictEqual(viewportContent(1600.4), 'width=1600');
});
test('a missing or silly width falls back to 1920', () => {
  assert.strictEqual(viewportContent(undefined), 'width=1920');
  assert.strictEqual(viewportContent('abc'), 'width=1920');
  assert.strictEqual(viewportContent(10), 'width=1920');
  assert.strictEqual(viewportContent(99999), 'width=1920');
});

test('nextWatchIndex walks Middle Play -> Seasons -> Episodes -> Bottom Play -> My List', () => {
  assert.strictEqual(nextWatchIndex(0, 5, 'down'), 1);
  assert.strictEqual(nextWatchIndex(1, 5, 'down'), 2);
  assert.strictEqual(nextWatchIndex(2, 5, 'down'), 3);
  assert.strictEqual(nextWatchIndex(3, 5, 'down'), 4);
  assert.strictEqual(nextWatchIndex(4, 5, 'down'), -1);

  assert.strictEqual(nextWatchIndex(4, 5, 'up'), 3);
  assert.strictEqual(nextWatchIndex(0, 5, 'up'), -1);
  assert.strictEqual(nextWatchIndex(1, 5, 'left'), -1);
});

test('shouldAutoFullscreen fires only inside the click window when toggle exists outside fs/dialog', () => {
  assert.strictEqual(shouldAutoFullscreen(1000, 2000, true, false, false), true);
  assert.strictEqual(shouldAutoFullscreen(2000, 2000, true, false, false), true);
  assert.strictEqual(shouldAutoFullscreen(2001, 2000, true, false, false), false);
  assert.strictEqual(shouldAutoFullscreen(1000, 0, true, false, false), false);
  assert.strictEqual(shouldAutoFullscreen(1000, 2000, false, false, false), false);
  assert.strictEqual(shouldAutoFullscreen(1000, 2000, true, true, false), false);
  assert.strictEqual(shouldAutoFullscreen(1000, 2000, true, false, true), false);
});

test('stripSearchSuffix removes permanent Search: query text while leaving plain label intact', () => {
  assert.strictEqual(stripSearchSuffix(': batman'), '');
  assert.strictEqual(stripSearchSuffix(' : dune part 2'), '');
  assert.strictEqual(stripSearchSuffix('Search: batman'), 'Search');
  assert.strictEqual(stripSearchSuffix('Search'), 'Search');
  assert.strictEqual(stripSearchSuffix(''), '');
});
