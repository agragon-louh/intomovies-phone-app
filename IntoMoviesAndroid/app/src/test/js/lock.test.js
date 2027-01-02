const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('../../main/assets/lock.js'), 'utf8');

function frame(parent) {
  const messages = [], handlers = {};
  let callback, pending, active, observing = false;
  const window = {
    addEventListener(name, fn) { handlers[name] = fn; },
    removeEventListener(name) { delete handlers[name]; },
    imLockVisibility: {postMessage(value) { messages.push(value); }},
    postMessage(data) {
      const source = sender;
      sender = window;
      handlers.message?.({isTrusted:true, source, data});
      sender = source;
    }
  };
  window.top = parent ? parent.window.top : window;
  window.parent = parent ? parent.window : window;
  const document = {documentElement:{classList:{
    toggle(key, value) { this[key] = value; },
    remove(key) { delete this[key]; }
  }}};
  vm.runInNewContext(source, {
    window, document, location:{origin:'https://intomovies.vercel.app'},
    MutationObserver:class {
      constructor(fn) { callback = fn; }
      observe() { observing = true; }
      disconnect() { observing = false; }
    },
    requestAnimationFrame(fn) { pending = fn; return 1; },
    cancelAnimationFrame() { pending = null; }
  });
  return {
    window, messages,
    controlsOpen: () => !!document.documentElement.classList['im-controls-open'],
    asFrame: {tagName:'IFRAME', contentWindow:window, getRootNode:()=>document},
    enter(el) { active = el; sender = window; window.__imLockSync(() => active); },
    exit() { window.__imLockSync(null); },
    change(el = active) {
      active = el;
      if (observing) callback([{type:'attributes', attributeName:'class', target:el}]);
    },
    mutate(el, attributeName = 'aria-hidden') {
      if (observing) callback([{type:'attributes', attributeName, target:el}]);
    },
    flush() {
      sender = window;
      const fn = pending;
      pending = null;
      fn?.();
    }
  };
}
let sender;

function player(tagName, ...classes) {
  const flags = new Set(classes);
  const controls = {
    tagName, classList:{contains:key=>flags.has(key)}, hasAttribute:key=>flags.has(key),
    getAttribute:()=>null, querySelector:()=>null
  };
  return {
    tagName:'VIDEO', flags, closest:()=>tagName ? controls : null,
    getRootNode:()=>({}), matches:()=>true
  };
}

test('CineSrc visibility follows the controller, including auto-hide with no tap', () => {
  const f = frame(), v = player('MEDIA-CONTROLLER');
  f.enter(v); f.flush();
  for (const inactive of [false,true,true,false,true]) {
    if (inactive) v.flags.add('user-inactive');
    else v.flags.delete('user-inactive');
    f.change(); f.flush();
  }
  assert.deepEqual(f.messages, ['shown','hidden','shown','hidden']);
  f.change(); f.exit(); f.flush();
  v.flags.clear(); f.change(); f.flush();
  assert.equal(f.messages.length, 4);
  f.enter(v); f.flush();
  assert.equal(f.messages.at(-1), 'shown');
});

test('VidSrc, Wave and CineSrc keep the lock and caption offset in sync across repeated fullscreen messages', () => {
  const f = frame(), v = player('DIV','jw','landing','show-ui');
  f.enter(v);
  assert.equal(f.controlsOpen(), false);
  v.flags.delete('landing');
  f.change(); f.flush(); f.enter(v);
  assert.equal(f.controlsOpen(), true);
  v.flags.delete('show-ui');
  f.change(); f.flush();
  assert.equal(f.controlsOpen(), false);
  const wave = player('DIV','cinematic-player','opacity-100');
  wave.closest().querySelector = () => wave.closest();
  f.enter(wave);
  wave.flags.delete('opacity-100');
  f.change(); f.flush();
  f.enter(player('MEDIA-CONTROLLER','userinactive'));
  f.enter(player('DIV','data-media-player','data-controls'));
  f.exit();
  assert.equal(f.controlsOpen(), false);
  assert.deepEqual(f.messages, ['hidden','shown','hidden','shown','hidden','shown']);
});

test('JW, Plyr and Video.js use their own controls and unknown players restore native taps', () => {
  const f = frame();
  f.enter(player('DIV','jwplayer','jw-state-playing','jw-flag-user-inactive')); f.flush();
  for (const v of [
    player('DIV','jwplayer','jw-state-paused','jw-flag-user-inactive'),
    player('DIV','plyr','plyr--hide-controls'), player('DIV','plyr'),
    player('DIV','video-js','vjs-user-inactive','vjs-playing'), player(null)
  ]) { f.change(v); f.flush(); }
  assert.deepEqual(f.messages, ['hidden','shown','hidden','shown','hidden','unknown']);
});

test('only the active nested player drives the icon and late messages after exit are ignored', () => {
  const site = frame(), wrapper = frame(site), a = frame(wrapper), b = frame(wrapper);
  const flush = () => { a.flush(); b.flush(); wrapper.flush(); site.flush(); };
  site.enter(wrapper.asFrame); wrapper.enter(a.asFrame);
  a.enter(player('MEDIA-CONTROLLER')); b.enter(player('MEDIA-CONTROLLER','user-inactive'));
  flush();
  assert.deepEqual(site.messages, ['unknown','shown']);
  wrapper.change({...b.asFrame, matches:()=>true}); flush();
  assert.deepEqual(site.messages, ['unknown','shown','hidden']);
  site.exit();
  b.change(player('MEDIA-CONTROLLER')); flush();
  assert.deepEqual(site.messages, ['unknown','shown','hidden']);
});

test('VidFast visibility follows control row aria-hidden attribute changes', () => {
  const f = frame();
  let hidden = 'false';
  const row = {
    getAttribute: k => k === 'aria-hidden' ? hidden : null,
    matches: s => s.includes('.vf-control-top'),
    querySelector: () => null
  };
  const controls = {
    tagName: 'DIV',
    classList: { contains: k => k === 'vf-player' },
    hasAttribute: k => k === 'data-vf-player',
    getAttribute: () => null,
    querySelector: s => s.includes('.vf-control-top') ? row : null
  };
  const v = {
    tagName: 'VIDEO',
    closest: s => s.includes('[data-vf-player]') ? controls : null,
    getRootNode: () => ({}),
    matches: () => true
  };
  f.enter(v); f.flush();
  hidden = 'true';
  f.mutate(row); f.flush();
  hidden = null;
  f.mutate(row); f.flush();
  assert.equal(f.controlsOpen(), false);
  assert.deepEqual(f.messages, ['shown', 'hidden', 'unknown']);
});

test('VidFast hides lock while a [role="dialog"] menu is open and restores it on close', () => {
  const f = frame();
  let dialogOpen = false;
  const row = {
    getAttribute: k => k === 'aria-hidden' ? 'false' : null,
    matches: s => s.includes('.vf-control-top'),
    querySelector: () => null
  };
  const controls = {
    tagName: 'DIV',
    classList: { contains: k => k === 'vf-player' },
    hasAttribute: k => k === 'data-vf-player',
    getAttribute: () => null,
    querySelector: s => s === '[role="dialog"]' ? (dialogOpen ? {} : null) : (s.includes('.vf-control-top') ? row : null)
  };
  const v = {
    tagName: 'VIDEO',
    closest: s => s.includes('[data-vf-player]') ? controls : null,
    getRootNode: () => ({}),
    matches: () => true
  };
  f.enter(v); f.flush();
  dialogOpen = true;
  f.mutate({ matches: s => s.includes('[role="dialog"]'), querySelector: () => null }, 'class');
  f.flush();
  dialogOpen = false;
  f.mutate({ matches: s => s.includes('[role="dialog"]'), querySelector: () => null }, 'class');
  f.flush();
  assert.deepEqual(f.messages, ['shown', 'hidden', 'shown']);
});

test('data-media-player hides lock when Vidstack menu opens and shows on paused startup or visible controls', () => {
  const f = frame();
  const attrs = new Set(['data-media-player', 'data-paused']);
  let menuOpen = false, ctrlVisible = false;
  const controls = {
    tagName: 'DIV',
    classList: { contains: () => false },
    hasAttribute: k => attrs.has(k),
    getAttribute: () => null,
    querySelector: s => {
      if (s.includes('media-menu-items[data-open]')) return menuOpen ? {} : null;
      if (s.includes('[data-visible]')) return ctrlVisible ? {} : null;
      return null;
    }
  };
  const v = {
    tagName: 'VIDEO',
    closest: s => s.includes('[data-media-player]') ? controls : null,
    getRootNode: () => ({}),
    matches: () => true
  };
  f.enter(v); f.flush(); // data-paused without data-can-play => shown
  attrs.add('data-can-play');
  f.mutate({ matches: () => false, querySelector: s => s.includes('video') ? v : null }, 'data-can-play');
  f.flush(); // now paused + can-play without data-controls => hidden
  ctrlVisible = true;
  f.mutate({ matches: s => s.includes('data-media-controls'), querySelector: () => null }, 'data-visible');
  f.flush(); // visible controls => shown
  menuOpen = true;
  f.mutate({ matches: s => s.includes('media-menu-items'), querySelector: () => null }, 'data-open');
  f.flush(); // open Vidstack menu => hidden
  menuOpen = false;
  f.mutate({ matches: s => s.includes('media-menu-items'), querySelector: () => null }, 'data-open');
  f.flush(); // menu closed => shown
  assert.deepEqual(f.messages, ['shown', 'hidden', 'shown', 'hidden', 'shown']);
});

test('portaled Vidstack menu and CineSrc .notflix-settings-menu suppress lock and restore on close', () => {
  let portalOpen = false, cineOpen = false;
  const f = frame();
  // Wire document.querySelector inside a fresh context for portaled menus.
  const messages = [], handlers = {};
  let callback, pending, active, observing = false;
  const window = {
    addEventListener(name, fn) { handlers[name] = fn; },
    removeEventListener(name) { delete handlers[name]; },
    imLockVisibility: {postMessage(value) { messages.push(value); }},
    postMessage() {}
  };
  window.top = window.parent = window;
  const document = {
    documentElement: {classList: {toggle(){}, remove(){}}},
    querySelector: s => {
      if (s.includes('media-menu-items[data-open]')) return portalOpen ? {} : null;
      if (s.includes('.notflix-settings-menu')) return cineOpen ? {} : null;
      return null;
    }
  };
  vm.runInNewContext(source, {
    window, document, location: {origin: 'https://intomovies.vercel.app'},
    MutationObserver: class {
      constructor(fn) { callback = fn; }
      observe() { observing = true; }
      disconnect() { observing = false; }
    },
    requestAnimationFrame(fn) { pending = fn; return 1; },
    cancelAnimationFrame() { pending = null; }
  });
  const flush = () => { const fn = pending; pending = null; fn?.(); };
  const mutate = (matches, attr) => { if (observing) callback([{type:'attributes', attributeName:attr, target:{matches, querySelector:()=>null}}]); flush(); };

  const lsCtrl = {
    tagName: 'DIV', classList: {contains: () => false},
    hasAttribute: k => k === 'data-media-player' || k === 'data-controls',
    getAttribute: () => null, querySelector: () => null
  };
  const lsV = {tagName: 'VIDEO', closest: () => lsCtrl, getRootNode: () => ({}), matches: () => true};
  active = lsV; window.__imLockSync(() => active); flush();
  portalOpen = true; mutate(s => s.includes('media-menu-items'), 'data-open');
  portalOpen = false; mutate(s => s.includes('media-menu-items'), 'data-open');

  const cineCtrl = {
    tagName: 'MEDIA-CONTROLLER', classList: {contains: () => false},
    hasAttribute: () => false, getAttribute: () => null, querySelector: () => null
  };
  const cineV = {tagName: 'VIDEO', closest: () => cineCtrl, getRootNode: () => ({}), matches: () => true};
  active = cineV; cineOpen = true; mutate(s => s.includes('.notflix-settings-menu'), 'data-closed');
  cineOpen = false; mutate(s => s.includes('.notflix-settings-menu'), 'data-closed');
  assert.deepEqual(messages, ['shown', 'hidden', 'shown', 'hidden', 'shown']);
});

test('MutationObserver reacts to data-visible toggles on .vds-controls and VidLink video-layout_controls__', () => {
  for (const sel of ['.vds-controls', '[class*="video-layout_controls__"]']) {
    let ctrlVisible = false;
    const f = frame();
    const controls = {
      tagName: 'DIV',
      classList: { contains: () => false },
      hasAttribute: k => k === 'data-media-player',
      getAttribute: () => null,
      querySelector: s => s.includes('[data-visible]') && ctrlVisible ? {} : null
    };
    const v = {
      tagName: 'VIDEO',
      closest: s => s.includes('[data-media-player]') ? controls : null,
      getRootNode: () => ({}),
      matches: () => true
    };
    f.enter(v); f.flush();
    ctrlVisible = true;
    f.mutate({ matches: s => s.includes(sel), querySelector: () => null }, 'data-visible');
    f.flush();
    ctrlVisible = false;
    f.mutate({ matches: s => s.includes(sel), querySelector: () => null }, 'data-visible');
    f.flush();
    assert.deepEqual(f.messages, ['hidden', 'shown', 'hidden'], sel);
  }
});
