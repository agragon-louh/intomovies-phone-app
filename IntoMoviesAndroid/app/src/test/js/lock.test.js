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
