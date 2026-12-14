// Run with: node --test app/src/test/js/tvboot.test.js   (from IntoMoviesAndroid/)
const test = require('node:test');
const assert = require('node:assert');
const { needsReload } = require('../../main/assets/tvboot.js');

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
