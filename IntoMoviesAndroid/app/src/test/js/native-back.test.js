const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

// Run the same snippets Android sends to WebView, including Java string escaping.
function script(file, name) {
  const source = fs.readFileSync(require.resolve('../../main/java/com/intomovies/app/' + file + '.java'), 'utf8');
  const expression = source.split('String ' + name + ' =')[1]?.match(/^\s*("(?:[^"\\]|\\.)*"(?:\s*\+\s*"(?:[^"\\]|\\.)*")*)\s*;/);
  assert.ok(expression, name);
  return expression[1].match(/"(?:[^"\\]|\\.)*"/g).map(s => JSON.parse(s)).join('');
}

function page(tv, overlay) {
  const window = {};
  const document = {
    documentElement:{classList:{contains: cls => tv && cls === 'tv-mode'}},
    querySelector: selectors => selectors.split(',').includes(overlay) ? {} : null
  };
  return {window, document};
}

test('Android Back dismisses inline recovery and Clear history before navigating', () => {
  const back = script('BackKeys', 'SITE_OVERLAY_PROBE');
  for (const tv of [true, false]) {
    const context = page(tv);
    let prompt = true, recovery = true;
    context.window.__imCancelClear = () => {
      if (!prompt) return false;
      prompt = false;
      return true;
    };
    context.window.__imStartup = {key(name) {
      assert.equal(name, 'back');
      if (!recovery) return false;
      recovery = false;
      return true;
    }};
    assert.equal(vm.runInNewContext(back, context), 'handled');
    assert.equal(prompt, false);
    assert.equal(recovery, true);
    assert.equal(vm.runInNewContext(back, context), 'handled');
    assert.equal(recovery, false);
    assert.equal(vm.runInNewContext(back, context), false);
  }
});

test('Android Back closes phone search before underlying playback recovery or page history', () => {
  const back = script('BackKeys', 'SITE_OVERLAY_PROBE');
  const context = page(false);
  let search = true, recovery = true;
  context.window.__imCancelPhoneSearch = () => {
    if (!search) return false;
    search = false;
    return true;
  };
  context.window.__imStartup = {key() {
    if (!recovery) return false;
    recovery = false;
    return true;
  }};
  assert.equal(vm.runInNewContext(back, context), 'handled');
  assert.equal(search, false);
  assert.equal(recovery, true);
  assert.equal(vm.runInNewContext(back, context), 'handled');
  assert.equal(recovery, false);
  assert.equal(vm.runInNewContext(back, context), false);
});

test('Android Back reaches the expanded TV player while pointer focus is inside its iframe', () => {
  const back = script('BackKeys', 'SITE_OVERLAY_PROBE');
  const context = page(true, '[data-tv-fullscreen]');
  context.document.activeElement = {tagName:'IFRAME'};
  context.window.__imNav = {isActive:() => false};
  context.window.__imExpandedBack = () => true;
  assert.equal(vm.runInNewContext(back, context), 'handled');
  context.window.__imExpandedBack = () => false;
  assert.equal(vm.runInNewContext(back, context), true);
});

test('native Back still respects TV tabs, site Escape handling and ordinary page history', () => {
  const back = script('BackKeys', 'SITE_OVERLAY_PROBE');
  const context = page(true);
  context.window.__imBackToTabs = () => true;
  assert.equal(vm.runInNewContext(back, context), 'handled');
  for (const panel of ['[data-tv-dialog]', '[data-tv-fullscreen]']) {
    assert.equal(vm.runInNewContext(back, page(true, panel)), true);
    assert.equal(vm.runInNewContext(back, page(false, panel)), false);
  }
  assert.equal(vm.runInNewContext(back, page(false)), false);
});

test('an update banner cannot take TV focus from playback recovery, confirmation or search', () => {
  const busy = script('MainActivity', 'PAGE_BUSY');
  for (const overlay of ['.im-startup', '.im-confirm-clear', '.im-episode-wait', '.im-search-bar',
                         '[data-tv-dialog]', '[data-tv-fullscreen]', '[role="dialog"]', '[aria-modal="true"]']) {
    assert.equal(vm.runInNewContext(busy, page(true, overlay)), true, overlay);
  }
  const context = page(true);
  assert.equal(vm.runInNewContext(busy, context), false);
  context.document.activeElement = {tagName:'INPUT'};
  assert.equal(vm.runInNewContext(busy, context), true);
});
