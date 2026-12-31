// Run with: node --test app/src/test/js/tvboot.test.js   (from IntoMoviesAndroid/)
const test = require('node:test');
const assert = require('node:assert');
const {
  needsReload,
  viewportContent,
  rowTarget,
  movieMinutes,
  runtimeMinutes,
  shouldAutoFullscreen,
  stripSearchSuffix
} = require('../../main/assets/tvboot.js');

test('runtime does not treat the year, episode count or rating as minutes', () => {
  assert.equal(runtimeMinutes(['★ 7.9/10', '2026', 'Movie']), 0);
  assert.equal(runtimeMinutes(['2026', '12 episodes']), 0);
  assert.equal(runtimeMinutes(['2026', '120 min']), 120);
  assert.equal(runtimeMinutes(['120 minutes']), 120);
});

test('runtime recovery accepts only a matching movie and positive whole minutes', () => {
  assert.equal(movieMinutes({id:940009, runtime:120}, '940009'), 120);
  assert.equal(movieMinutes({id:123, runtime:120}, '940009'), 0);
  for (const runtime of [undefined, null, -1, 0, 0.5, '120', Infinity]) {
    assert.equal(movieMinutes({id:940009, runtime}, '940009'), 0);
  }
  assert.equal(movieMinutes(null, '940009'), 0);
});

test('TV preview exposes the facts and only one copy of the synopsis to screen readers', () => {
  const source = require('node:fs').readFileSync(require.resolve('../../main/assets/tvboot.js'), 'utf8');
  function element() {
    const attrs = {}, classes = new Set(), children = [];
    return {
      classList: {
        contains: name => classes.has(name),
        toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }
      },
      setAttribute(name, value) { attrs[name] = value; },
      getAttribute(name) { return attrs[name]; },
      appendChild(child) { children.push(child); },
      get firstChild() { return children[0]; },
      get lastChild() { return children.at(-1); },
      querySelector(selector) { return children.find(child => '.' + child.className === selector); }
    };
  }
  const art = element(), play = element(), page = element(), synopsis = {textContent:'Short synopsis.'};
  play.className = 'big-play';
  art.appendChild(play);
  const child = art.querySelector;
  art.querySelector = selector => selector === '.big-play:not(:disabled)' ? !play.disabled && play : child(selector);
  const nodes = {
    '.watch-page .back-button': {}, '.watch-page .im-title': {},
    '.watch-page h1': {textContent:'Film', closest:() => page},
    '.watch-page .detail-meta': {childNodes:[{nodeType:3,nodeValue:'120 min'}]},
    '.detail-art': art, '.watch-page .synopsis': synopsis
  };
  const document = {
    documentElement:element(), readyState:'complete', createElement:element,
    addEventListener(){}, querySelector:s => nodes[s], querySelectorAll:() => []
  };
  const window = {document, addEventListener(){}};
  window.top = window;
  require('node:vm').runInNewContext(source, {
    window, document, location:{hostname:'intomovies.vercel.app', search:'?watch=movie-1'}, URLSearchParams,
    MutationObserver:class {observe(){}}, requestAnimationFrame:fn => fn()
  });
  const about = art.querySelector('.im-about');
  assert.match(about.firstChild.textContent, /120 min/);
  assert.notEqual(about.getAttribute('aria-hidden'),'true');
  assert.equal(page.classList.contains('im-complete'),true);
  assert.notEqual(about.lastChild.getAttribute('aria-hidden'),'true');
  assert.equal(about.lastChild.textContent, synopsis.textContent);
  synopsis.textContent = 'A longer sentence. '.repeat(30);
  window.__imRefreshHistory();
  assert.equal(page.classList.contains('im-complete'),false);
  assert.notEqual(about.getAttribute('aria-hidden'),'true');
  assert.equal(about.lastChild.getAttribute('aria-hidden'),'true');
  delete nodes['.watch-page .synopsis'];
  window.__imRefreshHistory();
  assert.equal(about.lastChild.textContent, '');
  assert.match(about.firstChild.textContent, /120 min/);
  assert.notEqual(about.getAttribute('aria-hidden'),'true');
  play.disabled = true;
  window.__imRefreshHistory();
  assert.equal(about.getAttribute('aria-hidden'),'true');
});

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

test('arrows stay in a row and skip offscreen neighbours on the next shelf', () => {
  const a = {x:110, y:300, h:150}, b = {x:290, y:301, h:150};
  const side = {x:410, y:600, h:150}, below = {x:180, y:600, h:150};
  const clipped = {x:100, y:600, h:150, offscreen:true};
  const items = [a,b,side,below,clipped];
  assert.equal(rowTarget(items,a,'ArrowRight'),b);
  assert.equal(rowTarget(items,b,'ArrowRight'),null);
  assert.equal(rowTarget(items,a,'ArrowDown',110),below);
  assert.equal(rowTarget(items,below,'ArrowUp',290),b);
  assert.equal(rowTarget(items,below,'ArrowLeft'),clipped);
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

test('vertical arrows cross one row even when the following row lines up better', () => {
  const a = {x:120,y:0,h:52}, b = {x:950,y:200,h:90};
  const c = {x:120,y:270,h:52}, link = {x:1700,y:90,h:52,sideAction:true};
  assert.equal(rowTarget([a,b,c,link],a,'ArrowDown',120),b);
  assert.equal(rowTarget([a,b,c,link],a,'ArrowDown',1650),link);
  assert.equal(rowTarget([a,b,c,link],b,'ArrowUp',120),a);
});

test('stripSearchSuffix removes permanent Search: query text while leaving plain label intact', () => {
  assert.strictEqual(stripSearchSuffix(': batman'), '');
  assert.strictEqual(stripSearchSuffix(' : dune part 2'), '');
  assert.strictEqual(stripSearchSuffix('Search: batman'), 'Search');
  assert.strictEqual(stripSearchSuffix('Search'), 'Search');
  assert.strictEqual(stripSearchSuffix(''), '');
});

test('TV History and My List each expose their own remove action even when a card is reused', () => {
  const source = require('node:fs').readFileSync(require.resolve('../../main/assets/tvboot.js'), 'utf8');
  for (const first of ['History','My List']) {
    let tab = first;
    const clicks = [];
    const focused = [];
    const target = name => ({
      textContent:name, getClientRects:()=>[{}], focus:()=>focused.push(name),
      closest:s => name !== 'poster' && s === '.site-header', matches:()=>false,
      getBoundingClientRect:()=>({top:120, bottom:300}), scrollIntoView(){}
    });
    const card = {
      nextElementSibling:{querySelector:() => target('poster')},
      appendChild(button) {
        assert.equal(this.remove, undefined);
        this.remove = button;
        button.parentElement = this;
        button.remove = () => { delete this.remove; };
      },
      querySelector(selector) {
        if (selector === '.im-remove') return this.remove;
        const history = selector === '.remove-button';
        if (!history && selector !== '.save-button.saved:not(.remove-button)') return null;
        return {getAttribute:() => history ? 'Remove Alpha' : null, click:()=>clicks.push(history?'History':'My List')};
      }
    };
    const document = {
      readyState:'complete', documentElement:{appendChild(){},classList:{contains:()=>true}},
      querySelector(s) {
        if (s === '.movie-grid') return {querySelectorAll:()=>[card]};
        if (s === '.nav-pills [aria-current="page"]') return target(tab);
        return null;
      },
      createElement:()=>({setAttribute(name,value){this[name]=value;}, addEventListener(name,fn){this[name]=fn;}}),
      querySelectorAll:()=>[], addEventListener(){}
    };
    const window = {document,innerHeight:720,scrollTo(){},addEventListener(){}};
    window.top=window;
    require('node:vm').runInNewContext(source,{
      window, document, location:{hostname:'intomovies.vercel.app'},
      MutationObserver:class {observe(){}}, requestAnimationFrame:fn=>fn(), setTimeout(){}, clearTimeout(){}
    });
    window.__imRefreshHistory();
    assert.equal(card.remove.textContent,'Remove from '+tab);
    card.remove.click();
    assert.deepEqual(clicks,[tab]);
    assert.deepEqual(focused,['poster']);
    card.nextElementSibling = null;
    tab = first === 'History' ? 'My List' : 'History';
    window.__imRefreshHistory();
    assert.equal(card.remove.textContent,'Remove from '+tab);
    assert.equal(card.remove['aria-label'] || card.remove.textContent, tab === 'History' ? 'Remove Alpha' : 'Remove from My List');
    card.remove.click();
    assert.deepEqual(clicks,[first,tab]);
    assert.deepEqual(focused,['poster',tab]);
  }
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

test('remote OK clicks a button once and leaves dialogs and text input alone', () => {
  const source = require('node:fs').readFileSync(require.resolve('../../main/assets/tvboot.js'), 'utf8');
  const keys = [];
  let taps = 0, stopped = 0, overlay = false, editing = false;
  const document = {
    readyState:'loading',
    activeElement:{
      matches: s => editing ? s.startsWith('input') : s.startsWith('button'),
      closest: () => null,
      getClientRects: () => [{}], click() { taps++; }
    },
    documentElement:{appendChild(){},classList:{contains:()=>true}},
    querySelector:s => overlay && s.includes('data-tv-dialog') ? {} : null,
    querySelectorAll:()=>[], createElement:()=>({}), addEventListener(){}
  };
  const window = {document, addEventListener(name, fn) { if (name === 'keydown') keys.push(fn); }};
  window.top = window;
  require('node:vm').runInNewContext(source, {
    window, document, location:{hostname:'intomovies.vercel.app'},
    MutationObserver:class { observe() {} }, clearTimeout(){}
  });
  const press = (key, repeat = false) => keys.forEach(listener => listener({
    key, repeat, preventDefault(){}, stopImmediatePropagation(){stopped++;}
  }));
  press('Enter');
  press('Enter',true);
  assert.equal(taps,1);
  press('Select');
  press('Accept');
  overlay = true;
  press('Enter');
  overlay = false;
  editing = true;
  press('Enter');
  assert.equal(taps,3);
  assert.equal(stopped,4);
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
