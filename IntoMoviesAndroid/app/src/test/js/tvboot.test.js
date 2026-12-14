// Run with: node --test app/src/test/js/tvboot.test.js   (from IntoMoviesAndroid/)
const test = require('node:test');
const assert = require('node:assert');
const { needsReload, viewportContent } = require('../../main/assets/tvboot.js');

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
