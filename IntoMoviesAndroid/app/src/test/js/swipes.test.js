const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const src = require('node:fs').readFileSync(require.resolve('../../main/assets/swipes.js'), 'utf8');

const SITE = 'https://intomovies.vercel.app';
let sender;

function frame(parent, origin = SITE) {
  const listeners = {};
  const document = { body: {}, documentElement: {} };
  const received = [];
  const window = {
    addEventListener(type, listener) { listeners[type] = listener; },
    imFullscreenSwipe: { postMessage: target => received.push(target) },
    postMessage(data, targetOrigin) {
      if (targetOrigin === '*' || targetOrigin === origin) this.receiveMessage(sender, data.target);
    },
    receiveMessage(source, target) {
      emit('message', { isTrusted: true, source, data: { type: 'im-fullscreen-touch-target', target } });
    }
  };
  window.top = parent?.window.top || window;
  window.parent = parent?.window || window;
  function emit(type, event) {
    const previous = sender;
    sender = window;
    try { listeners[type]?.(event); }
    finally { sender = previous; }
  }
  vm.runInNewContext(src, {
    window, document, location: { origin }, Date: { now: () => 1800000001000 },
    performance: { now: () => 1000 },
    getComputedStyle: node => node.style
  });
  return {
    window, document, received,
    touch(path, extra = {}) {
      emit('touchstart', {
        isTrusted: true, touches: [{}], composedPath: () => path, timeStamp: 57.2, ...extra
      });
    }
  };
}

function element({ menu = false, scrollHeight = 80, clientHeight = 80, overflowY = 'visible' } = {}) {
  return { matches: selector => menu && selector.includes('.notflix-settings-menu'),
    scrollHeight, clientHeight, style: { overflowY } };
}

test('real touches reserve caption menus and overflow scrollers while bare video remains eligible', () => {
  const top = frame();
  top.touch([element(), element({ menu: true })]);
  top.touch([element(), element({ scrollHeight: 400, overflowY: 'auto' })]);
  top.touch([element({ scrollHeight: 400, overflowY: 'hidden' })]);
  assert.deepEqual(top.received, ['m1800000000057', 'm1800000000057', 'c1800000000057']);
});

test('Wave dialogs and VidSrc caption choices and timeline gestures stay with the player', () => {
  const top = frame();
  for (const type of ['aside[role="dialog"]', '[role="dialog"]', '.jw-menu', '.jw-controls', '.vf-menu', 'media-menu-items']) {
    top.touch([{ matches: selector => selector.split(', ').includes(type) }]);
  }
  assert.deepEqual(top.received, Array(6).fill('m1800000000057'));
});

test('synthetic touches and unrelated top origins never classify a swipe', () => {
  const top = frame();
  top.touch([element()], { isTrusted: false });
  top.touch([element()], { touches: [{}, {}] });
  assert.deepEqual(top.received, []);
  const unrelated = frame(undefined, 'https://other.example');
  unrelated.touch([element({ menu: true })]);
  assert.deepEqual(unrelated.received, []);
});

test('fullscreen frames ignore target reports from siblings and unknown sources', () => {
  const top = frame();
  const visible = frame(top, 'https://player.example');
  const hidden = frame(top, 'https://preview.example');
  top.document.fullscreenElement = { tagName: 'IFRAME', contentWindow: visible.window };
  top.window.receiveMessage(hidden.window, 'c1800000000057');
  top.window.receiveMessage(visible.window, 'v1800000000057');
  top.window.receiveMessage(visible.window, 'm1800000000057');
  top.window.receiveMessage({ parent: hidden.window }, 'm1800000000057');
  assert.deepEqual(top.received, ['m1800000000057']);
});

test('nested cross-origin players relay actual touch targets through the parent chain', () => {
  const top = frame();
  const wrapper = frame(top, 'https://wrapper.example');
  const visible = frame(wrapper, 'https://player.example');
  top.document.fullscreenElement = { tagName: 'IFRAME', contentWindow: wrapper.window };
  wrapper.document.fullscreenElement = { tagName: 'IFRAME', contentWindow: visible.window };
  visible.touch([element({ menu: true })]);
  visible.touch([element()]);
  assert.deepEqual(top.received, ['m1800000000057', 'c1800000000057']);
  assert.deepEqual(wrapper.received, []);
  assert.deepEqual(visible.received, []);
});
