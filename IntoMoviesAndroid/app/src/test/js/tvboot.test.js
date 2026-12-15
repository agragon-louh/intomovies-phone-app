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

test('only the last unmoved Up at the top can transfer focus to the banner', () => {
  const source = require('node:fs').readFileSync(require.resolve('../../main/assets/tvboot.js'), 'utf8');
  const keys = [], timers = new Set();
  const document = {
    readyState:'loading', activeElement:{},
    documentElement:{appendChild(){}, classList:{contains:()=>true}},
    querySelector:()=>null, querySelectorAll:()=>[], createElement:()=>({}), addEventListener(){}
  };
  const window = {document, scrollY:0, addEventListener(name, fn) { if (name === 'keydown') keys.push(fn); }};
  window.top = window;
  require('node:vm').runInNewContext(source, {
    window, document, location:{hostname:'intomovies.vercel.app'},
    MutationObserver:class { observe() {} },
    setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); }
  });
  const press = key => keys.forEach(listener=>listener({key}));
  function tick() { for (const fn of timers) fn(); timers.clear(); }
  press('ArrowUp'); tick();
  assert.ok(window.__imNavTop);
  press('ArrowDown');
  assert.strictEqual(window.__imNavTop, 0);
  press('ArrowUp'); press('ArrowLeft'); tick();
  assert.strictEqual(window.__imNavTop, 0);
  press('ArrowUp'); tick();
  press('ArrowUp'); document.activeElement = {}; tick();
  assert.strictEqual(window.__imNavTop, 0);
});

test('a late TV dialog only acknowledges a voice result after the draft is filled', () => {
  const source = require('node:fs').readFileSync(require.resolve('../../main/assets/tvboot.js'), 'utf8');
  let now = 0, opens = 0, focused = 0;
  const input = {focus(){ focused++; }};
  const document = {
    readyState:'loading', documentElement:{appendChild(){}},
    querySelector(selector) {
      if (selector === '.tv-search') return {click(){ opens++; }};
      if (selector === '.im-search-input' && now >= 700) return input;
      return null;
    },
    querySelectorAll:()=>[], createElement:()=>({}), addEventListener(){}
  };
  const window = {document, addEventListener(){}};
  window.top = window;
  require('node:vm').runInNewContext(source, {
    window, document, location:{hostname:'intomovies.vercel.app'}, Date:{now:()=>now},
    MutationObserver:class { observe() {} }, requestAnimationFrame:fn=>fn()
  });
  for (now = 0; now < 700; now += 250) assert.strictEqual(window.__imVoiceSearch('Dune'), false);
  assert.strictEqual(window.__imVoiceSearch('Dune'), true);
  assert.strictEqual(input.value, 'Dune');
  assert.strictEqual(opens, 1);
  assert.strictEqual(focused, 1);
});

for (const interruption of ['Clear and type', 'type', 'dictate', 'compose']) {
  const description = interruption === 'compose' ? 'TV search lets the keyboard confirm a candidate before navigating'
    : `can ${interruption} while a TV suggestion is being submitted`;
  test(description, () => {
    const source = require('node:fs').readFileSync(require.resolve('../../main/assets/tvboot.js'), 'utf8');
    const selectedTitle = 'The Lord of the Rings The Fellowship of the Ring';
    const nextText = 'Matrix';
    let closed = false;
    const followed = [];

    function element(className = '') {
      const listeners = {};
      const classes = new Set();
      return {
        className, children: [], value: '', textContent: '',
        classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
        get isConnected() { return !closed; },
        set innerHTML(value) { assert.strictEqual(value, ''); this.children = []; },
        setAttribute() {},
        appendChild(child) { this.children.push(child); },
        insertBefore(child) { this.appendChild(child); },
        querySelector(selector) { return this.children.find(child => child.className === selector.slice(1)) || null; },
        querySelectorAll(selector) { return this.children.filter(child => child.className === selector.slice(1)); },
        addEventListener(name, callback) { listeners[name] = callback; },
        dispatchEvent(event) { listeners[event.type]?.(event); },
        click() { this.dispatchEvent({ type: 'click' }); },
        focus() { document.activeElement = this; },
        contains(child) { return this.children.includes(child); }
      };
    }

    const dialog = element(), backdrop = element(), siteValue = element(), siteClear = element();
    dialog.appendChild(element('tv-key-grid'));
    dialog.closest = () => backdrop;
    siteValue.addEventListener('keydown', ({ key }) => { siteValue.textContent += key; });
    siteClear.textContent = 'Clear';
    siteClear.addEventListener('click', () => { siteValue.textContent = ''; });
    const document = {
      documentElement: element(), readyState: 'complete',
      createElement: () => element(), addEventListener() {},
      querySelectorAll: selector => selector === '.tv-search-actions button' ? [siteClear] : [],
      querySelector(selector) {
        if (closed) return null;
        if (selector === '.tv-dialog') return dialog;
        if (selector === '.tv-search-value') return siteValue;
        if (selector === '.tv-dialog-backdrop.im-search-bar .tv-dialog-close') return { click() { closed = true; } };
        if (selector === '.im-search-input') return dialog.querySelector('.im-search-row')?.querySelector(selector);
        return dialog.querySelector(selector);
      }
    };
    const timers = new Map();
    let lastId = 0;
    function runTimer() {
      const [id, callback] = timers.entries().next().value;
      timers.delete(id);
      callback();
    }
    const window = {
      document, addEventListener() {},
      __imSearch: {
        cancel() {}, cancelPoster() {}, followSelection: choice => followed.push(choice.title),
        schedule(text, alternatives, render) { render([{ title: text === 'The' ? selectedTitle : nextText }]); }
      }
    };
    window.top = window;
    require('node:vm').runInNewContext(source, {
      document, window, location: { hostname: 'intomovies.vercel.app' },
      MutationObserver: class { observe() {} },
      KeyboardEvent: class { constructor(type, { key }) { Object.assign(this, { type, key }); } },
      requestAnimationFrame: callback => callback(),
      setTimeout(callback) { timers.set(++lastId, callback); return lastId; },
      clearTimeout: id => timers.delete(id)
    });

    const input = document.querySelector('.im-search-input');
    const list = document.querySelector('.im-suggest-list');
    function type(text) { input.value = text; input.dispatchEvent({ type: 'input' }); }
    type('The');
    while (timers.size) runTimer();
    if (interruption === 'compose') {
      input.focus();
      function press(key, flags) {
        let prevented = false;
        input.dispatchEvent({ type: 'keydown', key, ...flags, stopPropagation() {}, preventDefault() { prevented = true; } });
        return prevented;
      }
      for (const flags of [{isComposing:true}, {keyCode:229}]) {
        for (const key of ['Enter', 'ArrowDown', 'ArrowUp']) {
          assert.strictEqual(press(key, flags), false);
          assert.strictEqual(document.activeElement, input);
        }
      }
      assert.strictEqual(press('Enter'), true);
      assert.strictEqual(document.activeElement, list.querySelector('.im-suggest-item'));
      return;
    }
    list.querySelector('.im-suggest-item').click();
    runTimer();
    assert.strictEqual(siteValue.textContent, 'The ');
    if (interruption === 'dictate') {
      window.__imVoiceSearch(nextText);
    } else {
      if (interruption === 'Clear and type') {
        dialog.querySelector('.im-search-row').querySelector('.secondary-button').click();
        assert.strictEqual(siteValue.textContent, '');
      }
      type(nextText);
    }
    while (timers.size) runTimer();
    assert.strictEqual(closed, false);
    assert.deepStrictEqual(followed, []);
    assert.strictEqual(input.value, nextText);
    assert.strictEqual(siteValue.textContent, interruption === 'dictate' ? 'The ' : nextText);
    assert.strictEqual(list.classList.contains('open'), true);
    const newSuggestion = list.querySelector('.im-suggest-item');
    assert.strictEqual(newSuggestion.children[0].textContent, nextText);
    newSuggestion.click();
    while (timers.size) runTimer();
    assert.strictEqual(closed, true);
    assert.deepStrictEqual(followed, [nextText]);
  });
}
