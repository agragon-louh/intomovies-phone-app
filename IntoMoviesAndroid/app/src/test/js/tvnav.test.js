// Run with: node --test app/src/test/js/tvnav.test.js   (from IntoMoviesAndroid/)
const test = require('node:test');
const assert = require('node:assert');
const { pickNext, isPlayerFrame, isSiteTvClass } = require('../../main/assets/tvnav.js');

test('document-start injection works before the html element exists and defers to site TV mode', () => {
  const source = require('node:fs').readFileSync(require.resolve('../../main/assets/tvnav.js'), 'utf8');
  const ready = [];
  const document = {
    documentElement: null, readyState: 'loading',
    createElement: () => ({}),
    addEventListener: (type, cb) => { if (type === 'DOMContentLoaded') ready.push(cb); }
  };
  const window = {document, addEventListener() {}};
  window.top = window;
  require('node:vm').runInNewContext(source, {
    document, window, location: { hostname: 'intomovies.vercel.app' },
    setInterval() { assert.fail('fallback should not start when site TV mode is active'); }
  });
  document.documentElement = {className: 'tv-mode', appendChild() {}};
  ready.forEach(callback => callback());
  assert.strictEqual(window.__imNav.count(), -2);
});

const box = (l, t, w, h) => ({ l, t, r: l + w, b: t + h });
// Two rows of three posters, and a tab bar above.
const tabs = [box(0, 0, 80, 30), box(100, 0, 80, 30)];
const row1 = [box(0, 100, 100, 150), box(120, 100, 100, 150), box(240, 100, 100, 150)];
const row2 = [box(0, 300, 100, 150), box(120, 300, 100, 150), box(240, 300, 100, 150)];
const all = [...tabs, ...row1, ...row2];
const idx = (r) => all.indexOf(r);

test('right moves to the next poster in the same row', () => {
  assert.strictEqual(pickNext(row1[0], all, 'right'), idx(row1[1]));
});
test('right at the end of a row stays put', () => {
  assert.strictEqual(pickNext(row1[2], all, 'right'), -1);
});
test('left at the start of a row stays put', () => {
  assert.strictEqual(pickNext(row2[0], all, 'left'), -1);
});
test('down goes to the poster below, not a diagonal one', () => {
  assert.strictEqual(pickNext(row1[1], all, 'down'), idx(row2[1]));
});
test('up from the first row reaches the tab above', () => {
  assert.strictEqual(pickNext(row1[0], all, 'up'), idx(tabs[0]));
  assert.strictEqual(pickNext(row1[1], all, 'up'), idx(tabs[1]));
});
test('down from the last row finds nothing', () => {
  assert.strictEqual(pickNext(row2[1], all, 'down'), -1);
});
test('the current item is never picked', () => {
  assert.notStrictEqual(pickNext(row1[0], all, 'down'), idx(row1[0]));
});
test('a wider item below is reached from a narrow one', () => {
  const banner = box(0, 300, 400, 60);
  assert.strictEqual(pickNext(row1[2], [row1[2], banner], 'down'), 1);
});
test('left and right ignore an item in another row far away', () => {
  assert.strictEqual(pickNext(row1[2], [row1[2], box(500, 600, 100, 100)], 'right'), -1);
});
test('a slightly offset neighbour is still reached sideways', () => {
  const a = box(0, 100, 100, 100), b = box(120, 190, 100, 100); // overlaps 10 px
  assert.strictEqual(pickNext(a, [a, b], 'right'), 1);
});
test('the closest of two rows below wins', () => {
  const a = box(0, 0, 100, 50), near = box(0, 80, 100, 50), far = box(0, 400, 100, 50);
  assert.strictEqual(pickNext(a, [a, far, near], 'down'), 2);
});

test('a big frame is the player; a small one (an ad, a tracker) is not', () => {
  assert.strictEqual(isPlayerFrame({ l: 100, t: 100, r: 1100, b: 650 }, 1280, 720), true);
  assert.strictEqual(isPlayerFrame({ l: 0, t: 0, r: 300, b: 250 }, 1280, 720), false);
  assert.strictEqual(isPlayerFrame({ l: 0, t: 0, r: 1, b: 1 }, 1280, 720), false);
});

test('the site\'s TV mode is spotted by its class on <html>', () => {
  assert.strictEqual(isSiteTvClass('tv-mode'), true);
  assert.strictEqual(isSiteTvClass('dark tv-mode im-keys'), true);
  assert.strictEqual(isSiteTvClass('dark\ttv-mode'), true);
});
test('a similar class name or no class is not the site\'s TV mode', () => {
  assert.strictEqual(isSiteTvClass(''), false);
  assert.strictEqual(isSiteTvClass(undefined), false);
  assert.strictEqual(isSiteTvClass('tv-mode-toggle'), false);
  assert.strictEqual(isSiteTvClass('no-tv-mode'), false);
});
