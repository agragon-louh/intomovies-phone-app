// Run with: node --test app/src/test/js/player.test.js   (from IntoMoviesAndroid/)
const test = require('node:test');
const assert = require('node:assert');
const {
  shouldFixCinesrcLift,
  isInteractiveTarget,
  shouldRelayOuter,
  isSkipIntroLabel,
  tvOsdStep,
  TV_OSD_BUTTONS
} = require('../../main/assets/player.js');

test('shouldFixCinesrcLift always applies on Android TV even when customized', () => {
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', true, 960, 540, false), true);
  assert.strictEqual(shouldFixCinesrcLift('sub.cinesrc.st', true, 960, 540, false), true);
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', true, 960, 540, true), true);
});

test('shouldFixCinesrcLift skips phone landscape/customized tablets and applies on uncustomized tablets', () => {
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', false, 800, 360, false), false);
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', false, 1024, 768, false), true);
  assert.strictEqual(shouldFixCinesrcLift('cinesrc.st', false, 1024, 768, true), false);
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

test('tvOsdStep wakes OSD on first OK without pausing, and toggles on second OK', () => {
  const hidden = { visible: false, row: 'buttons', index: 1, ccOpen: false, ccIndex: 0 };
  const first = tvOsdStep(hidden, 'ok', 2);
  assert.strictEqual(first.state.visible, true);
  assert.strictEqual(first.state.row, 'buttons');
  assert.strictEqual(first.state.index, 1);
  assert.strictEqual(first.action, null);

  const second = tvOsdStep(first.state, 'ok', 2);
  assert.strictEqual(second.action, 'toggle');
});

test('tvOsdStep navigates buttons, timeline scrubber, CC menu, and instant seeks', () => {
  const hidden = { visible: false, row: 'buttons', index: 1, ccOpen: false, ccIndex: 0 };
  const seekR = tvOsdStep(hidden, 'right', 2);
  assert.strictEqual(seekR.state.visible, true);
  assert.strictEqual(seekR.state.row, 'scrub');
  assert.strictEqual(seekR.action, 'fwd15');

  let s = tvOsdStep(seekR.state, 'down', 2).state; // -> buttons, index 1 (play)
  assert.strictEqual(s.row, 'buttons');
  assert.strictEqual(TV_OSD_BUTTONS[s.index], 'play');

  s = tvOsdStep(s, 'right', 2).state; // fwd15
  s = tvOsdStep(s, 'right', 2).state; // cc
  assert.strictEqual(TV_OSD_BUTTONS[s.index], 'cc');

  const openCc = tvOsdStep(s, 'ok', 2);
  assert.strictEqual(openCc.state.ccOpen, true);
  assert.strictEqual(openCc.action, null);

  const moveCc = tvOsdStep(openCc.state, 'down', 2);
  assert.strictEqual(moveCc.state.ccIndex, 1);

  const pickCc = tvOsdStep(moveCc.state, 'ok', 2);
  assert.strictEqual(pickCc.state.ccOpen, false);
  assert.strictEqual(pickCc.action, 'cc_pick');

  const hide = tvOsdStep(pickCc.state, 'down', 2);
  assert.strictEqual(hide.state.visible, false);
});

test('isSkipIntroLabel matches skip intro buttons and ignores unrelated labels', () => {
  assert.strictEqual(isSkipIntroLabel('Skip Intro'), true);
  assert.strictEqual(isSkipIntroLabel('Skip intro'), true);
  assert.strictEqual(isSkipIntroLabel('Skip Opening'), true);
  assert.strictEqual(isSkipIntroLabel('Skip 15s'), false);
  assert.strictEqual(isSkipIntroLabel('Next Episode'), false);
});

test('tvOsdStep clicks Skip Intro on OK when OSD is hidden, without opening OSD', () => {
  const hidden = { visible: false, row: 'buttons', index: 1, ccOpen: false, ccIndex: 0 };
  const skip = tvOsdStep(hidden, 'ok', 2, true);
  assert.strictEqual(skip.action, 'skip_intro');
  assert.strictEqual(skip.state.visible, false);

  const wake = tvOsdStep(hidden, 'down', 2, true);
  assert.strictEqual(wake.action, null);
  assert.strictEqual(wake.state.visible, true);

  const toggle = tvOsdStep(wake.state, 'ok', 2, true);
  assert.strictEqual(toggle.action, 'toggle');
});

test('tvOsdStep back closes CC menu first, then hides OSD, then no-ops', () => {
  const ccOpen = { visible: true, row: 'buttons', index: 3, ccOpen: true, ccIndex: 1 };
  const closeCc = tvOsdStep(ccOpen, 'back', 2);
  assert.strictEqual(closeCc.action, null);
  assert.strictEqual(closeCc.state.ccOpen, false);
  assert.strictEqual(closeCc.state.visible, true);

  const closeOsd = tvOsdStep(closeCc.state, 'back', 2);
  assert.strictEqual(closeOsd.action, null);
  assert.strictEqual(closeOsd.state.visible, false);

  const noop = tvOsdStep(closeOsd.state, 'back', 2);
  assert.strictEqual(noop.action, null);
  assert.strictEqual(noop.state.visible, false);
});
