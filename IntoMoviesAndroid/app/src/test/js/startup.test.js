const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../../main/assets/startup.js'), 'utf8');

function watch(tv = false, search = '', fetch) {
  const window = {__imTv:tv, addEventListener() {}};
  window.top = window;
  const listeners = {};
  const status = [];
  window.__imServerStatus = (src, started) => status.push([src, started]);
  const document = {
    readyState:'complete',
    addEventListener(name, handler) { listeners[name] = handler; },
    querySelectorAll:() => frame ? [frame] : [],
    createElement:tag => ({
      tag, children:[], isConnected:true,
      append(...children) { this.children.push(...children); },
      setAttribute() {},
      contains(el) { return this.children.includes(el); },
      focus() { document.activeElement = this; },
      click() { this.onclick(); },
      remove() { this.isConnected = false; }
    }),
    head:{appendChild() {}}
  };
  let sync, frame, timer, panel, notice;
  const clicks = [], landing = [], media = [];
  const buttons = ['Wave','VidLink','VidFast','VidSrc'].map((textContent, index) => ({
    textContent, isConnected:true, getAttribute:key => String(key === 'aria-checked' && index === 0),
    focus() { document.activeElement = this; },
    click() { clicks.push(textContent); }
  }));
  const page = {querySelectorAll:() => buttons};
  const player = {appendChild(el) {
    if (el.className === 'im-loading') notice = el;
    else panel = el;
  }};
  vm.runInNewContext(source, {
    document, window, location:{hostname:'intomovies.vercel.app', search}, URL, fetch,
    MutationObserver:class { constructor(fn) { sync = fn; } observe() {} },
    setTimeout(fn, delay) {
      if (delay === 6000) return fn;
      if (delay === 750 || delay === 1000) { landing.push(fn); return fn; }
      assert.ok(delay === 12000 || delay === 20000);
      assert.equal(timer, undefined);
      timer = fn;
      timer.delay = delay;
      return fn;
    },
    clearTimeout(fn) {
      if (timer === fn) timer = undefined;
      if (landing.includes(fn)) landing.splice(landing.indexOf(fn),1);
    }
  });
  function load(src) {
    if (frame) frame.isConnected = false;
    frame = {src, tagName:'IFRAME', isConnected:true, getClientRects:() => [{}],
      contentWindow:{postMessage:data=>media.push(data.imMedia)},
      closest:selector => selector === '.watch-page' ? page : player};
    sync([{type:'attributes', target:frame}]);
    return frame;
  }
  return {
    ...window.__imStartup, buttons, clicks, load, document, listeners, status,
    media, tickLanding:() => landing.shift()?.(),
    deadline:() => timer?.delay,
    loading:() => notice?.isConnected ? notice.textContent : '',
    expire() { const fn = timer; timer = undefined; if (fn) fn(); },
    visible:() => panel?.isConnected ? panel.children : []
  };
}

test('only the current title and server get original language, shared across episodes', async () => {
  const requests = [], replies = [];
  const w = watch(true, '?watch=tv-8592', async path => {
    requests.push(path);
    return {ok:true, json:() => ({id:8592, original_language:'en'})};
  });
  const port = {postMessage:code => replies.push(code), close() {}};
  await w.replyLanguage(w.load('https://example.com/tv/8593/1/6'), port);
  const old = w.replyLanguage(w.load('https://example.com/embed/tv/8592/1/6'), port);
  const next = w.load('https://example.com/tv/8592/1/7');
  w.started(next);
  await old;
  assert.deepEqual(replies, []);
  await w.replyLanguage(next, port);
  assert.deepEqual(replies, ['en']);
  assert.deepEqual(requests, ['/api/tmdb?path=tv%2F8592']);
});

test('unavailable or mismatched metadata never falls back to English', async () => {
  for (const fetch of [async () => { throw Error('offline'); },
    async () => ({ok:true, json:() => ({id:12, original_language:'en'})})]) {
    const w = watch(false, '?watch=movie-25', fetch);
    const replies = [];
    await w.replyLanguage(w.load('https://example.com/movie/25?test=1'),
      {postMessage:code => replies.push(code), close() {}});
    assert.deepEqual(replies, ['']);
  }
});

function wavePage(tv = true) {
  const w = watch(tv, '?watch=tv-8592', async () => ({
    ok:true, json:() => ({id:8592,original_language:'en'})
  }));
  w.wave = episode => w.load('https://embedwave.cc/embed/tv/8592/1/' + episode + '?nobrand=1');
  w.lookup = async frame => {
    const port = {postMessage:code=>assert.equal(code,'en'), close() {this.onmessage = null;}};
    await w.replyLanguage(frame,port);
    return () => port.onmessage?.({data:'missing'});
  };
  return w;
}

test('silent Wave startup and direct load errors recover once without a video or audio metadata', () => {
  for (const trigger of ['timeout','failed']) {
    const w = wavePage();
    const frame = w.wave(6);
    assert.match(w.loading(),/Wave/);
    assert.equal(w.deadline(),12000);
    if (trigger === 'failed') w.failed(frame.src);
    w.expire();
    assert.deepEqual(w.clicks,['VidSrc']);
    assert.equal(w.visible().length,0);
    w.buttons[0].getAttribute = ()=>'false';
    w.buttons[3].getAttribute = k=>String(k === 'aria-checked');
    const next = w.load('https://vidsrc.to/embed/tv/8592/1/6');
    w.tickLanding();
    assert.deepEqual(w.media,['startLanding']);
    assert.match(w.loading(),/VidSrc/);
    w.started(frame);
    assert.equal(w.deadline(),20000);
    w.started(next);
    assert.equal(w.loading(),'');
    assert.deepEqual(w.clicks,['VidSrc']);
    w.buttons[0].getAttribute = k=>String(k === 'aria-checked');
    w.buttons[3].getAttribute = ()=>'false';
    w.wave(6);
    w.expire();
    assert.deepEqual(w.clicks,['VidSrc']);
    assert.match(w.visible()[0].textContent,/Taking too long/);
  }
});

test('a healthy Wave start, manual server picker, background or PiP cancels automatic recovery', () => {
  for (const reason of ['started','picker','hidden','pip','unavailable','changed']) {
    const w = wavePage();
    const frame = w.wave(6);
    if (reason === 'started') w.started(frame);
    if (reason === 'picker') {
      w.document.fullscreenElement = {contains:el => el === frame};
      assert.ok(w.chooseServer());
    }
    if (reason === 'hidden') w.document.hidden = true;
    if (reason === 'pip') w.setPip(true);
    if (reason === 'unavailable') w.buttons.slice(1).forEach(b=>b.disabled = true);
    if (reason === 'changed') w.load('https://vidlink.pro/tv/8592/1/7');
    w.expire();
    assert.deepEqual(w.clicks,[],reason);
    assert.equal(w.loading(),'',reason);
    if (reason === 'picker') {
      assert.ok(w.key('back'));
      assert.match(w.visible()[0].textContent,/Taking too long/);
    }
  }
});

test('a preselected VidSrc server starts on TV and stops requesting play at the first frame', () => {
  const w = watch(true);
  w.buttons[0].getAttribute = ()=>'false';
  w.buttons[3].getAttribute = ()=>'true';
  const vid = w.load('https://vidsrc.to/embed/tv/8592/1/6');
  w.tickLanding();
  w.started(vid);
  w.tickLanding();
  assert.deepEqual(w.media,['startLanding']);
  assert.deepEqual(w.clicks,[]);
});

test('Wave switches once per episode, starts VidSrc and respects a manual return', async () => {
  for (const tv of [true,false]) {
    const w = wavePage(tv);
    const wave = w.wave(6);
    const first = await w.lookup(wave), duplicate = await w.lookup(wave);
    w.started(wave);
    first();
    duplicate();
    assert.deepEqual(w.clicks,['VidSrc']);
    const vid = w.load('https://vidsrc.to/embed/tv/8592/1/6');
    w.buttons[0].getAttribute = ()=>'false';
    w.buttons[3].getAttribute = ()=>'true';
    w.tickLanding();
    w.started(vid);
    w.tickLanding();
    assert.deepEqual(w.media,['startLanding']);
    w.buttons[0].getAttribute = k=>String(k === 'aria-checked');
    w.buttons[3].getAttribute = ()=>'false';
    const back = w.wave(6);
    w.started(back);
    (await w.lookup(back))();
    assert.deepEqual(w.clicks,['VidSrc']);
    w.buttons[3].disabled = true;
    const next = w.wave(7);
    w.started(next);
    (await w.lookup(next))();
    assert.deepEqual(w.clicks,['VidSrc','VidLink']);
  }
});

test('a stale or hidden Wave, manual picker, PiP or unavailable alternatives never trigger a switch', async () => {
  for (const reason of ['stale','hidden','picker','pip','disabled','preload','other']) {
    const w = wavePage();
    const wave = reason === 'other' ? w.load('https://vidlink.pro/tv/8592/1/6') : w.wave(6);
    const report = await w.lookup(wave);
    if (reason !== 'preload') w.started(wave);
    if (reason === 'stale') w.wave(7);
    if (reason === 'hidden') w.document.hidden = true;
    if (reason === 'picker') {
      w.document.fullscreenElement = {contains:el => el === wave};
      assert.ok(w.chooseServer());
    }
    if (reason === 'pip') w.setPip(true);
    if (reason === 'disabled') w.buttons.slice(1).forEach(b=>b.disabled = true);
    report();
    assert.deepEqual(w.clicks,[],reason);
  }
});

test('anime audio choices never appear as replacement servers', () => {
  const w = watch(true);
  const frame = w.load('https://vidnest.fun/anime/207191/1/sub');
  w.buttons.push({textContent:'Dub',closest:s=>s.includes('Audio language')});
  w.document.fullscreenElement = {contains:el=>el === frame};
  assert.ok(w.chooseServer());
  for (let n=0;n<5;n++) w.key('right');
  assert.equal(w.document.activeElement.textContent,'VidSrc');
});

test('fullscreen TV server picker skips disabled choices, preserves focus on startup and cancels safely', () => {
  const w = watch(true);
  const frame = w.load('episode');
  w.buttons[1].disabled = true;
  assert.equal(w.chooseServer(),false);
  w.document.fullscreenElement = {contains:el => el === frame};
  assert.ok(w.chooseServer());
  w.key('right');
  w.started(frame);
  assert.equal(w.document.activeElement.textContent,'VidFast');
  w.key('back');
  assert.deepEqual(w.clicks,[]);
  assert.ok(w.chooseServer());
  w.key('right');
  w.key('ok');
  assert.deepEqual(w.clicks,['VidFast']);
  assert.equal(w.visible().length,0);
});

test('a stalled phone offers the next enabled server once, only on demand', () => {
  const w = watch();
  w.buttons[1].disabled = true;
  w.load('movie');
  assert.equal(w.visible().length, 0);
  w.expire();
  const [message, , change] = w.visible();
  assert.match(message.textContent, /Taking too long/);
  assert.equal(change.textContent, 'Try VidFast');
  assert.deepEqual(w.clicks, []);
  change.click();
  change.click();
  w.expire();
  assert.deepEqual(w.clicks, ['VidFast']);
  assert.equal(w.visible().length, 0);
});

test('playing before or after the deadline clears only that episode', () => {
  const w = watch();
  const first = w.load('episode-1');
  w.started(first);
  w.expire();
  assert.equal(w.visible().length, 0);
  const next = w.load('episode-2');
  w.started(first);
  w.expire();
  assert.equal(w.visible().length, 3);
  const previous = w.visible()[2];
  w.started(next);
  previous.click();
  assert.equal(w.visible().length, 0);
  assert.deepEqual(w.clicks, []);
});

test('a denied player load offers the next server immediately and ignores unrelated failures', () => {
  const w = watch(true);
  const first = w.load('first');
  w.started(first);
  w.failed('first');
  assert.equal(w.visible().length, 0);
  w.load('second');
  w.failed('first');
  w.failed('thumbnail');
  assert.equal(w.visible().length, 0);
  assert.deepEqual(w.status, [['first', false], ['first', true], ['second', false]]);
  w.failed('second');
  assert.match(w.visible()[0].textContent, /Wave is unavailable/);
  assert.equal(w.visible()[1].textContent, 'Dismiss');
  assert.equal(w.document.activeElement, w.visible()[2]);
  w.key('ok');
  assert.deepEqual(w.clicks, ['VidLink']);
  assert.equal(w.document.activeElement, w.buttons[1]);
  assert.deepEqual(w.status.at(-1), ['second', false]);
  const retry = w.load('retry');
  w.started(retry);
  assert.deepEqual(w.status.at(-1), ['retry', true]);
});

test('TV OK defaults to waiting, Back dismisses, Right and OK switch once', () => {
  const w = watch(true);
  for (const key of ['ok','back']) {
    w.load(key);
    w.expire();
    assert.ok(w.key(key));
    assert.equal(w.key('ok'), false);
    w.expire();
    assert.equal(w.visible().length, 0);
  }
  assert.deepEqual(w.clicks, []);
  w.load('next');
  w.expire();
  w.key('right');
  w.key('ok');
  assert.deepEqual(w.clicks, ['VidLink']);
});

test('a persistent 0:35 stall offers a switch and clears only its own notice on progress', () => {
  for (const tv of [false, true]) {
    const w = watch(tv);
    const frame = w.load('rock-show');
    w.started(frame);
    const port = {close() {}};
    assert.equal(w.buffering(frame, '0:35', port), true);
    assert.match(w.visible()[0].textContent, /Buffering at 0:35/);
    port.onmessage({data:'clear'});
    assert.equal(w.visible().length, 0);
    assert.deepEqual(w.clicks, []);
    const next = w.load('next');
    assert.equal(w.buffering(frame, '0:35', port), false);
    w.started(next);
    assert.ok(w.buffering(next, '1:05', {close() {}}));
    port.onmessage({data:'clear'});
    w.visible()[2].click();
    assert.deepEqual(w.clicks, ['VidLink']);
  }
});

test('hidden pages and PiP defer the prompt, and stale actions cannot switch a new stream', () => {
  const w = watch();
  w.load('first');
  w.document.hidden = true;
  w.expire();
  assert.equal(w.visible().length, 0);
  w.setPip(true);
  w.document.hidden = false;
  w.listeners.visibilitychange();
  assert.equal(w.visible().length, 0);
  w.setPip(false);
  const change = w.visible()[2];
  w.load('second');
  change.click();
  assert.deepEqual(w.clicks, []);
  assert.equal(w.visible().length, 0);
});
