// Run with: node --test app/src/test/js/player.test.js   (from IntoMoviesAndroid/)
const test = require('node:test');
const assert = require('node:assert');
const { shouldFixCinesrcLift, isInteractiveTarget, shouldRelayOuter } = require('../../main/assets/player.js');

test('shouldFixCinesrcLift applies on Android TV (960x540) unless customized', () => {
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', true, 960, 540, false), true);
  assert.strictEqual(shouldFixCinesrcLift('sub.cinesrc.st', true, 960, 540, false), true);
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', true, 960, 540, true), false);
});

test('shouldFixCinesrcLift skips standard phone landscape and applies on tablets', () => {
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', false, 800, 360, false), false);
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', false, 1024, 768, false), true);
  assert.strictEqual(shouldFixCinesrcLift('embedwave.cc', true, 960, 540, false), false);
});

test('isInteractiveTarget detects controls and ignores plain video/overlay', () => {
  const mk = (match) => ({ closest: (sel) => (match && sel.includes(match) ? {} : null) });
  assert.strictEqual(isInteractiveTarget(mk('button')), true);
  assert.strictEqual(isInteractiveTarget(mk('.notflix-custom-time-range')), true);
  assert.strictEqual(isInteractiveTarget(mk('.emb-bar')), true);
  assert.strictEqual(isInteractiveTarget({ parentElement: mk('[role="slider"]') }), true);
  assert.strictEqual(isInteractiveTarget(mk(null)), false);
  assert.strictEqual(isInteractiveTarget(null), false);
});

test('shouldRelayOuter marks child frames as fullscreen for any fullscreen element (section or iframe)', () => {
  assert.strictEqual(shouldRelayOuter(false, null), false);
  assert.strictEqual(shouldRelayOuter(true, null), true);
  assert.strictEqual(shouldRelayOuter(false, { tagName: 'SECTION' }), true);
  assert.strictEqual(shouldRelayOuter(false, { tagName: 'IFRAME' }), true);
});
