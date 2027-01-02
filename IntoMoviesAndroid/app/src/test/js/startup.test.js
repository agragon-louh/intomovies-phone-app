const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../../main/assets/startup.js'), 'utf8');

function watch(tv = false, search = '', fetch, legacy = false) {
  const window = {__imTv:tv, __imLegacyPlayer:legacy, addEventListener() {}, removeEventListener() {}};
  window.top = window;
  const listeners = {};
  const fullscreenTimers = new Map();
  const status = [];
  window.__imServerStatus = (src, started) => status.push([src, started]);
  const document = {
    readyState:'complete',
    querySelector:()=>null,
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
  let sync, frame, timer, panel, notice, elapsed = 0;
  const clicks = [], landing = [], media = [], reloads = [];
  const buttons = ['Wave','VidLink','VidFast','VidSrc'].map((textContent, index) => ({
    textContent, isConnected:true, getAttribute:key => String(key === 'aria-checked' && index === 0),
    focus() { document.activeElement = this; },
    click() { clicks.push(textContent); }
  }));
  const page = {isConnected:true,querySelectorAll:() => buttons};
  const player = {insertBefore(node, next) {
    assert.equal(node, frame);
    assert.equal(next, frame.nextSibling);
    reloads.push(frame.src);
  }, appendChild(el) {
    if (el.className === 'im-loading') notice = el;
    else panel = el;
  }};
  vm.runInNewContext(source, {
    document, window, location:{hostname:'intomovies.vercel.app', search}, URL, Event, fetch, AbortController,
    MutationObserver:class { constructor(fn) { sync = fn; } observe() {} },
    setTimeout(fn, delay) {
      if (delay === 40 || delay === 200) { elapsed += delay; queueMicrotask(fn); return fn; }
      if ([100,300,400,500,10000].includes(delay)) { fullscreenTimers.set(fn,delay); return fn; }
      if (delay === 6000 || delay === 14000) return fn;
      if (delay === 750 || delay === 1000) { landing.push(fn); return fn; }
      assert.ok(delay === 12000 || delay === 20000);
      assert.equal(timer, undefined);
      timer = fn;
      timer.delay = delay;
      return fn;
    },
    clearTimeout(fn) {
      fullscreenTimers.delete(fn);
      if (timer === fn) timer = undefined;
      if (landing.includes(fn)) landing.splice(landing.indexOf(fn),1);
    }
  });
  function load(src) {
    if (frame) frame.isConnected = false;
    frame = {src, tagName:'IFRAME', parentNode:player, nextSibling:{}, isConnected:true, getClientRects:() => [{}],
      contentWindow:{postMessage:data=>media.push(data.imMedia)},
      closest:selector => selector === '.watch-page' ? page : player};
    sync([{type:'attributes', target:frame}]);
    return frame;
  }
  return {
    ...window.__imStartup, buttons, clicks, reloads, load, document, listeners, status, window, page,
    elapsed:()=>elapsed,
    expandedChanged:()=>sync([{type:'attributes',attributeName:'data-tv-fullscreen',target:player}]),
    expireFullscreen(delay) {
      for (const [fn,ms] of fullscreenTimers) {
        if (delay === ms) { fullscreenTimers.delete(fn); fn(); }
      }
    },
    unload() {
      frame.isConnected = false;
      frame = null;
      sync([{type:'childList',addedNodes:[],removedNodes:[{nodeType:1,tagName:'IFRAME'}]}]);
    },
    media, tickLanding:() => landing.shift()?.(),
    deadline:() => timer?.delay,
    loading:() => notice?.isConnected ? notice.textContent : '',
    reveal:() => notice?.onclick({stopPropagation(){}}),
    expire() { const fn = timer; timer = undefined; if (fn) fn(); },
    visible:() => panel?.isConnected ? panel.children : []
  };
}

test('anime advances once on the active episode, respecting the final episode and open controls', async () => {
  for (const reason of ['playing','last','movie','stale','hidden','pip','dialog','unstarted','different']) {
    const w = watch(true,reason === 'movie' ? '?watch=movie-5' : '?watch=anime-5');
    w.window.__imPlaybackKey = ()=>reason === 'movie' ? 'movie/5' : 'anime/5/3';
    const frame = w.load('https://vidnest.fun/anime/5/3/sub');
    if (reason !== 'unstarted') w.started(frame);
    if (reason === 'stale') w.load('https://vidnest.fun/anime/5/4/sub');
    if (reason === 'hidden') w.document.hidden = true;
    if (reason === 'pip') w.setPip(true);
    if (reason === 'dialog') w.document.querySelector = ()=>({});
    w.page.querySelector = ()=>({textContent:reason === 'different' ? 'Episode 4' : 'Episode 3'});
    const next = {textContent:'Next',disabled:reason === 'last',getAttribute:()=>null,click:()=>w.clicks.push('next')};
    w.page.querySelectorAll = ()=>[next];
    await w.ended(frame);
    await w.ended(frame);
    assert.deepEqual(w.clicks,reason === 'playing' ? ['next'] : [],reason);
  }
});

function phoneFullscreen(w, frame, reply = 'ready') {
  const classes = new Set(), messages = [], signals = [];
  w.document.documentElement = {classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)}};
  w.document.fullscreenElement = frame;
  w.window.__imFs = on=>signals.push(on);
  w.window.imEpisodeFullscreen = {
    postMessage(name) {
      messages.push(name);
      if (name === 'hold' && reply) this.onmessage({data:reply});
    }
  };
  return {messages,signals,active:()=>classes.has('im-phone-fullscreen')};
}

test('phone keeps anime fullscreen over repeated replacements until Back, then continues inline', async () => {
  const w = watch(false,'?watch=anime-5');
  w.window.__imPlaybackKey = url=>url.match(/anime\/5\/\d+/)[0];
  let number = 1, frame;
  const load = () => {
    frame = w.load('https://vidnest.fun/anime/5/'+number+'/dub');
    w.started(frame);
  };
  load();
  const screen = phoneFullscreen(w,frame);
  w.page.querySelector = ()=>({textContent:'Episode '+number});
  w.page.querySelectorAll = ()=>[{textContent:'Next',getAttribute:()=>null,click() {
    w.document.fullscreenElement = null;
    w.unload();
    number++;
    load();
  }}];
  await w.ended(frame);
  await w.ended(frame);
  w.expireFullscreen(10000);
  assert.equal(number,3);
  assert.equal(screen.active(),true);
  assert.deepEqual(screen.messages,['hold']);
  assert.deepEqual(screen.signals,[true,true]);
  w.exitPhoneFullscreen();
  await w.ended(frame);
  assert.equal(number,4);
  assert.equal(screen.active(),false);
  assert.deepEqual(screen.messages,['hold']);
});

test('phone handles a denied or late fullscreen reply, a missing episode and navigation while waiting', async () => {
  for (const reason of ['denied','timeout','broken','missing','leave','back','other']) {
    const w = watch(false,'?watch=anime-5');
    w.window.__imPlaybackKey = ()=>'anime/5/3';
    const frame = w.load('https://vidnest.fun/anime/5/3/sub');
    w.started(frame);
    const screen = phoneFullscreen(w,reason === 'other' ? {contains:()=>false} : frame,null);
    if (reason === 'broken') w.window.imEpisodeFullscreen.postMessage = name=>{
      screen.messages.push(name);
      throw Error('bridge disconnected');
    };
    w.page.querySelector = ()=>({textContent:'Episode 3'});
    w.page.querySelectorAll = ()=>[{textContent:'Next',getAttribute:()=>null,click:()=>w.clicks.push('next')}];
    const done = w.ended(frame);
    if (reason !== 'other') {
      assert.deepEqual(w.clicks,[]);
      if (reason === 'leave') w.page.isConnected = false;
      if (reason === 'back') w.exitPhoneFullscreen();
      if (reason === 'timeout') w.expireFullscreen(500);
      else if (reason !== 'broken') w.window.imEpisodeFullscreen.onmessage({data:reason === 'denied' ? 'inline' : 'ready'});
    }
    await done;
    assert.deepEqual(w.clicks,reason === 'leave' ? [] : ['next'],reason);
    assert.equal(screen.active(),reason === 'missing',reason);
    w.expireFullscreen(10000);
    assert.equal(screen.active(),false,reason);
    assert.deepEqual(screen.messages,reason === 'other' ? [] : reason === 'back' ? ['hold'] : ['hold','exit'],reason);
  }
});

test('a deliberate replay during a phone fullscreen request wins, and its next ending can still advance', async () => {
  for (const interrupted of ['replay','pip','paused']) {
    const w = watch(false,'?watch=anime-5');
    w.window.__imPlaybackKey = ()=>'anime/5/3';
    const frame = w.load('https://vidnest.fun/anime/5/3/sub');
    w.started(frame);
    const screen = phoneFullscreen(w,frame,null);
    w.page.querySelector = ()=>({textContent:'Episode 3'});
    w.page.querySelectorAll = ()=>[{textContent:'Next',getAttribute:()=>null,click:()=>w.clicks.push('next')}];
    const end = w.ended(frame);
    if (interrupted === 'replay') w.started(frame);
    if (interrupted === 'pip') w.setPip(true);
    if (interrupted === 'paused') w.setPaused(true);
    w.window.imEpisodeFullscreen.onmessage({data:'ready'});
    await end;
    assert.deepEqual(w.clicks,[],interrupted);
    assert.equal(screen.active(),false);
    w.setPip(false);
    w.setPaused(false);
    w.started(frame);
    const replayEnd = w.ended(frame);
    w.window.imEpisodeFullscreen.onmessage({data:'ready'});
    await replayEnd;
    assert.deepEqual(w.clicks,['next']);
  }
});

test('slow season loading survives tapping its status, and cancels on Back, Android pause or an error', async () => {
  for (const reason of ['tap','back','android-back','pause','failed','timeout']) {
    const w = wavePage(false);
    const frame = w.wave(2);
    w.started(frame);
    const screen = phoneFullscreen(w,frame);
    let note, tap;
    w.document.body = {appendChild(el){note=el;}};
    w.window.addEventListener = (type,fn)=>{ if (type === 'pointerdown') tap=fn; };
    const episode = {tagName:'SELECT',value:'2',selectedIndex:0,options:[{}]};
    const season = {tagName:'SELECT',value:'1',selectedIndex:0,
      options:[{nextElementSibling:{value:'2',getAttribute:()=>null}}],dispatchEvent(){
        w.document.fullscreenElement = null;
        w.unload();
        assert.equal(note.textContent,'Loading next season…');
        if (reason === 'tap') tap({isTrusted:true,target:note});
        if (reason === 'back') assert.equal(w.cancelEpisodeWait(),true);
        if (reason === 'android-back') w.exitPhoneFullscreen();
        if (reason === 'pause') { w.setPaused(true); w.setPaused(false); }
        episode.value = '1';
      }};
    const play = {get disabled(){return reason === 'timeout' || w.elapsed() < 9500;},click(){
      w.clicks.push('play');
      w.load('https://embedwave.cc/embed/tv/8592/2/1');
    }};
    w.page.querySelector = s=>s.includes('Episode') ? episode : s.includes('Season') ? season :
      s === '.error-text' ? (reason === 'failed' ? {textContent:'Load failed'} : null) : play;
    await w.ended(frame);
    assert.equal(note.isConnected,false);
    assert.equal(screen.active(),reason === 'tap',reason);
    assert.deepEqual(w.clicks,reason === 'tap' ? ['play'] : [],reason);
    if (reason === 'timeout') assert.equal(w.elapsed(),20000);
    if (reason === 'failed') assert.ok(w.elapsed() < 500);
  }
});

test('TV expanded controls follow fast server fallback and a second denied fullscreen request', () => {
  const w = wavePage(true), states = [], messages = [];
  let shell = true;
  w.document.querySelector = s=>s === '[data-tv-fullscreen]' && shell ? {} : null;
  w.window.__imFs = value=>states.push(value);
  w.window.imEpisodeFullscreen = {postMessage:name=>messages.push(name)};
  w.wave(2);
  w.load('https://vidsrc.to/embed/tv/8592/1/2');
  assert.deepEqual(messages,['expanded']);
  w.expireFullscreen(300);
  assert.ok(w.keepingExpanded());
  shell = false;
  w.expandedChanged();
  assert.equal(w.keepingExpanded(),false);
  shell = true;
  w.expandedChanged();
  w.expireFullscreen(300);
  assert.deepEqual(states,[true,false,true]);
  assert.deepEqual(messages,['expanded','inline','expanded']);
});

test('TV reports the expanded player across native fullscreen and releases it on page removal', () => {
  const w = wavePage(true), messages = [], states = [];
  const shell = {isConnected:true};
  w.document.querySelector = s=>s === '[data-tv-fullscreen]' && shell.isConnected ? shell : null;
  w.window.__imFs = value=>states.push(value);
  w.window.imEpisodeFullscreen = {postMessage:name=>messages.push(name)};
  w.wave(2);
  w.document.fullscreenElement = shell;
  w.expandedChanged();
  w.expireFullscreen(300);
  assert.deepEqual(states,[]);
  assert.deepEqual(messages,['expanded']);
  w.document.fullscreenElement = null;
  w.expandedChanged();
  w.expireFullscreen(300);
  assert.deepEqual(states,[true]);
  assert.deepEqual(messages,['expanded']);
  shell.isConnected = false;
  w.unload();
  assert.deepEqual(messages,['expanded','inline']);
});

test('TV expanded controls still work without an Android fullscreen bridge', () => {
  for (const bridge of [undefined, {postMessage() { throw Error('bridge disconnected'); }}]) {
    const w = wavePage(true), states = [];
    w.window.imEpisodeFullscreen = bridge;
    w.window.__imFs = value=>states.push(value);
    w.document.querySelector = s=>s === '[data-tv-fullscreen]' ? {} : null;
    w.wave(2);
    w.expireFullscreen(300);
    w.document.querySelector = ()=>null;
    w.expandedChanged();
    assert.deepEqual(states,[true,false]);
  }
});

test('autoplay keeps captions through consecutive anime episodes and a server fallback only on the same watch page', async () => {
  for (const tv of [false,true]) {
    const w = watch(tv,'?watch=anime-5');
    w.window.__imPlaybackKey = src => 'anime/5/' + src.split('/').at(-2);
    let ep = 1, frame;
    const load = (n,server='vidnest.fun') => w.load('https://' + server + '/anime/5/' + n + '/sub');
    w.page.querySelector = ()=>({textContent:'Episode ' + ep});
    w.page.querySelectorAll = s => s.includes('episode-steps') ? [{textContent:'Next',getAttribute:()=>null,
      click(){frame=load(++ep);}}] : w.buttons;
    frame = load(ep);
    assert.equal(w.episodeCaptions(frame),undefined);
    for (const prefs of [{language:'spa',timing:0.5},{language:'off',timing:0}]) {
      const prior = frame;
      w.started(prior);
      await w.ended(prior,prefs);
      assert.notEqual(frame,prior);
      assert.equal(w.episodeCaptions(prior),undefined);
      w.started(frame);
      assert.deepEqual(w.episodeCaptions(frame),prefs);
      frame = load(ep,'another.example');
      assert.deepEqual(w.episodeCaptions(frame),prefs);
    }
    assert.equal(w.episodeCaptions(load(ep+1)),undefined);
  }
});

test('series select the next option, wait for Play and start VidSrc on phones without replaying a finale', async () => {
  for (const reason of ['episode','season','finale','leave']) {
    const w = wavePage(false);
    const frame = w.load('https://vidsrc.to/embed/tv/8592/1/6');
    w.started(frame);
    const screen = phoneFullscreen(w,frame);
    w.buttons[0].getAttribute = ()=>'false';
    w.buttons[3].getAttribute = k=>String(k === 'aria-checked');
    const field = (value,next) => ({
      tagName:'SELECT', value, selectedIndex:0,
      options:[{nextElementSibling:next && {value:next,getAttribute:()=>null}}],
      dispatchEvent(event) {
        assert.equal(event.type,'change');
        assert.ok(event.bubbles);
        assert.equal(screen.active(),true);
        w.document.fullscreenElement = null;
        w.unload();
        if (reason === 'leave') w.page.isConnected = false;
        if (reason === 'season') ep.value = '1';
      }
    });
    const ep = field('6',reason !== 'season' && reason !== 'finale' ? '7' : null);
    const season = field('1',reason === 'season' ? '2' : null);
    let replacement;
    const play = {click() {
      w.clicks.push(season.value + '/' + ep.value);
      replacement = w.load('https://vidsrc.to/embed/tv/8592/' + season.value + '/' + ep.value);
    }};
    w.page.querySelector = s=>s.includes('Episode') ? ep : s.includes('Season') ? season : play;
    const prefs = {language:'French',timing:-0.2,wave:{Size:1,Lift:11}};
    await w.ended(frame,prefs);
    if (replacement) assert.deepEqual(w.episodeCaptions(replacement),prefs);
    w.tickLanding();
    const expected = reason === 'episode' ? ['1/7'] : reason === 'season' ? ['2/1'] : [];
    assert.deepEqual(w.clicks,expected,reason);
    assert.deepEqual(w.media,expected.length ? ['startLanding'] : [],reason);
    w.expireFullscreen(10000);
    assert.equal(screen.active(),!!expected.length,reason);
    assert.deepEqual(screen.messages,reason === 'finale' ? [] : reason === 'leave' ? ['hold','exit'] : ['hold']);
    if (expected.length) {
      w.unload();
      assert.equal(screen.active(),false);
      assert.deepEqual(screen.messages,['hold','exit']);
    }
  }
});

test('server changes share the latest captions only within the same movie or episode', () => {
  for (const tv of [false,true]) for (const path of ['movie/5','tv/5/2/7']) {
    const w = watch(tv);
    const wave = w.load('https://embedwave.cc/embed/' + path);
    w.started(wave);
    const prefs = {language:'French',timing:0.5,wave:{Size:2},vid:{'--sub-scale':'1.5'}};
    w.updateCaptions(wave,prefs);
    const vid = w.load('https://vidsrc.to/embed/' + path);
    w.started(vid);
    w.updateCaptions(wave,{language:'English'});
    assert.equal(w.episodeCaptions(wave),undefined);
    assert.deepEqual(w.episodeCaptions(vid),prefs);
    w.updateCaptions(vid,{language:'off',timing:0});
    const back = w.load(wave.src);
    assert.deepEqual(w.episodeCaptions(back),{language:'off',timing:0});
    const other = w.load(wave.src.replace(/.$/,'8'));
    assert.equal(w.episodeCaptions(other),undefined);
  }
});

test('cold VidSrc lookups use only the active movie or exact episode and share a pending request', async () => {
  for (const key of ['movie/8592','tv/8592/1/1']) {
    const w=watch(false,'?watch='+key.split('/').slice(0,2).join('-'),async()=>({ok:false}));
    const track={language:'en',duration:1296,cues:[[0,2,'Line']]};
    let count=0;
    w.window.__imSubtitleLookup=async(id,lang,length,signal)=>{
      count++;
      assert.deepEqual([id,lang,length,signal.aborted],[key,'en',1296,false]);
      return track;
    };
    const frame=w.load('https://vidsrc.to/embed/'+key);
    w.started(frame);
    assert.equal(w.vidCaptionKey(frame),key);
    const query=()=>w.lookupVidCaptions(frame,{language:'en',duration:1296});
    assert.deepEqual(await Promise.all([query(),query()]),[track,track]);
    assert.equal(count,1);
    assert.equal(await query(),track);
    assert.equal(count,1);
    assert.deepEqual(w.clicks,[]);
    assert.equal(w.episodeCaptions(frame),undefined);
  }
});

test('CineSrc supports standalone subtitle lookup only for the matching movie or exact episode', async () => {
  for (const [watchQuery, src, expectedKey] of [
    ['?watch=movie-671', 'https://cinesrc.st/embed/movie/671?color=%232997ff', 'movie/671'],
    ['?watch=tv-1396', 'https://cinesrc.st/embed/tv/1396?s=1&e=2&color=%232997ff', 'tv/1396/1/2'],
    ['?watch=movie-671', 'https://cinesrc.st/embed/movie/999', undefined],
    ['?watch=tv-1396', 'https://cinesrc.st/embed/tv/1396?s=1', undefined]
  ]) {
    const w = watch(false, watchQuery, async () => ({ok: false}));
    w.window.__imPlaybackKey = s => {
      const u = new URL(s);
      const tv = /^\/embed\/(tv\/\d+)\/?$/.exec(u.pathname);
      if (tv && u.searchParams.get('s') && u.searchParams.get('e')) {
        return tv[1] + '/' + u.searchParams.get('s') + '/' + u.searchParams.get('e');
      }
      return (/\/(movie\/\d+)/.exec(u.pathname) || [])[1] || '';
    };
    let calls = 0;
    const track = {language: 'en', duration: 9000, cues: [[0, 2, 'Hello']]};
    w.window.__imSubtitleLookup = async (id, lang) => {
      calls++;
      assert.equal(id, expectedKey);
      assert.equal(lang, 'en');
      return track;
    };
    const frame = w.load(src);
    w.started(frame);
    assert.equal(w.vidCaptionKey(frame), expectedKey);
    const got = await w.lookupVidCaptions(frame, {language: 'en', duration: 9000});
    assert.deepEqual(got, expectedKey ? track : null);
    assert.equal(calls, expectedKey ? 1 : 0);
  }
});

test('direct subtitle requests cannot switch source or send arbitrary title, URL or language inputs', async () => {
  const w=watch(false,'?watch=tv-5',async()=>({ok:false}));
  let count=0;
  w.window.__imSubtitleLookup=async()=>{count++;return null;};
  for(const uri of ['https://vidsrc.to/embed/tv/9/1/1','https://vidsrc.to/embed/movie/5',
    'https://vidsrc.to.example/embed/tv/5/1/1','https://vidlink.pro/tv/5/1/1','https://vidsrc.to/embed/tv/5/1/1/more']){
    const frame=w.load(uri);
    w.started(frame);
    assert.equal(await w.lookupVidCaptions(frame,{language:'en',duration:300}),null);
  }
  const frame=w.load('https://vidsrc.to/embed/tv/5/1/1');
  w.started(frame);
  for (const language of ['en&url=bad','off','../en','']) {
    assert.equal(await w.lookupVidCaptions(frame,{language,duration:300}),null);
  }
  w.updateCaptions(frame,{language:'off'});
  assert.equal(await w.lookupVidCaptions(frame,{language:'en',duration:300}),null);
  assert.equal(count,0);
});

test('Off or leaving the episode cancels a pending direct subtitle request and discards a late result', async () => {
  for (const why of ['off','episode','language']) {
    const w=watch(false,'?watch=tv-5',async()=>({ok:false}));
    let reply,signal;
    w.window.__imSubtitleLookup=(key,lang,duration,s)=>{signal=s;return new Promise(resolve=>{reply=resolve;});};
    const frame=w.load('https://vidsrc.to/embed/tv/5/1/1');
    w.started(frame);
    const pending=w.lookupVidCaptions(frame,{language:'en',duration:300});
    if(why==='episode') w.load('https://vidsrc.to/embed/tv/5/1/2');
    else w.updateCaptions(frame,{language:why==='off'?'off':'es'});
    assert.equal(signal.aborted,true);
    reply({language:'en',duration:300,cues:[[0,1,'Late']]});
    assert.equal(await pending,null);
  }
});

test('temporary captions stay with the exact episode and only the active VidSrc player can use them', () => {
  const w = watch(false,'?watch=tv-5',async()=>({ok:false}));
  const file = {language:'en',duration:300,cues:[[0,2,'Hello']]};
  const source = w.load('https://vidlink.pro/tv/5/2/7');
  w.storeSessionTrack(source,'https://vidlink.pro','tv/5/2/7',file);
  assert.equal(w.sessionTrack(source),undefined);
  const target = w.load('https://vidsrc.to/embed/tv/5/2/7');
  w.storeSessionTrack(source,'https://vidlink.pro','tv/5/2/7',{});
  assert.deepEqual(w.sessionTrack(target),file);
  assert.equal(w.episodeCaptions(target),undefined);
  assert.equal(w.sessionTrack(w.load('https://vidsrc.to/embed/tv/5/3/7')),undefined);
  assert.equal(w.sessionTrack(target),undefined);
  assert.equal(w.sessionTrack(w.load(target.src)),undefined);
});

test('temporary subtitles reject other frame origins, wrong episodes and a saved Off', () => {
  for (const why of ['origin','episode','off','page']) {
    const w = watch(true,why==='page'?'?watch=tv-4':'?watch=tv-5',async()=>({ok:false}));
    const source = w.load('https://vidlink.pro/tv/5/2/7');
    w.storeSessionTrack(source,why==='origin'?'https://vidlink.pro.example':'https://vidlink.pro',
      why==='episode'?'tv/5/2/8':'tv/5/2/7',{language:'en',duration:300,cues:[[0,2,'Hello']]});
    if (why==='off') w.updateCaptions(source,{language:'off'});
    assert.equal(w.sessionTrack(w.load('https://vidsrc.to/embed/tv/5/2/7')),undefined,why);
  }
});

test('only the active player can load device defaults and an in-page change takes precedence', () => {
  for (const tv of [false,true]) {
    const w = watch(tv);
    const wave = w.load('https://embedwave.cc/embed/movie/5');
    const vid = w.load('https://vidsrc.to/embed/movie/5');
    let reads = 0;
    const defaults = () => {reads++;return {language:'off'};};
    assert.equal(w.updateCaptions(wave,{language:'English'}),false);
    assert.equal(w.episodeCaptions(wave,defaults),undefined);
    assert.deepEqual(w.episodeCaptions(vid,defaults),{language:'off'});
    assert.equal(w.updateCaptions(vid,{language:'spa'}),true);
    assert.deepEqual(w.episodeCaptions(w.load(wave.src),defaults),{language:'spa'});
    assert.equal(reads,1);
  }
});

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
    assert.deepEqual(w.clicks,['VidLink']);
    assert.equal(w.visible().length,0);
    w.buttons[0].getAttribute = ()=>'false';
    w.buttons[1].getAttribute = k=>String(k === 'aria-checked');
    const next = w.load('https://vidlink.pro/tv/8592/1/6');
    assert.match(w.loading(),/VidLink/);
    w.started(frame);
    assert.equal(w.deadline(),20000);
    w.started(next);
    assert.equal(w.loading(),'');
    assert.deepEqual(w.clicks,['VidLink']);
    w.buttons[0].getAttribute = k=>String(k === 'aria-checked');
    w.buttons[1].getAttribute = ()=>'false';
    w.wave(6);
    w.expire();
    assert.deepEqual(w.clicks,['VidLink']);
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

test('AnimePahe and VidNest start at their final iframe origin so fullscreen stays enabled', () => {
  for (const tv of [false,true]) for (const legacy of [false,true]) {
    for (const path of ['animepahe/45/1/sub','anime/45/9/dub?theme=blue#start']) {
      const w = watch(tv,'',undefined,legacy);
      const src = 'https://vidnest.org/' + path;
      assert.equal(w.load('https://vidnest.fun/' + path).src,src);
      assert.equal(w.load(src).src,src);
      assert.deepEqual(w.clicks,[]);
    }
    for (const src of ['https://vidnest.fun.example/animepahe/45/1/sub','https://vidnest.fun/animepahe/45/1/sub/more',
      'https://vidnest.fun/anime/45/1','https://vidnest.fun/other/45/1/dub']) {
      assert.equal(watch(tv,'',undefined,legacy).load(src).src,src);
    }
  }
});

test('VidFast opens the direct player once and leaves the next episode to IntoMovies', () => {
  for (const tv of [false,true]) {
    for (const path of ['movie/123','tv/8592/1/6']) {
      const w = watch(tv);
      const frame = w.load('https://vidfast.pro/' + path + '?theme=2997ff&sub=fr');
      const url = new URL(frame.src);
      assert.equal(url.origin,'https://player.vidfast.vc');
      assert.equal(url.pathname,'/' + path);
      assert.deepEqual(Object.fromEntries(url.searchParams),{
        theme:'2997ff',sub:'fr',autoPlay:'true',poster:'false',title:'false',nextButton:'false',autoNext:'false'
      });
      assert.deepEqual(w.status,[[url.href,false]]);
      w.started(frame);
      assert.equal(w.deadline(),undefined);
      assert.equal(w.load(url.href).src,url.href);
    }
    for (const url of ['https://vidfast.pro.example/embed/movie/1','https://vidfast.pro/embed/movie/1/more',
                       'https://vidlink.pro/movie/1','https://vidsrc.to/embed/movie/1']) {
      assert.equal(watch(tv).load(url).src,url);
    }
  }
});

test('VidFast defaults to English once, leaving an explicit language or saved Off alone', () => {
  for (const tv of [false,true]) {
    for (const path of ['movie/123','tv/8592/1/6']) {
      const src = 'https://vidfast.pro/embed/'+path;
      const w = watch(tv);
      const first = w.load(src).src;
      assert.deepEqual(new URL(first).searchParams.getAll('sub'),['en']);
      assert.equal(w.load(first).src,first);
      w.window.__imVidFastSub = () => '';
      assert.equal(new URL(w.load(src).src).searchParams.has('sub'),false);
      assert.equal(new URL(w.load(src+'?sub=fr').src).searchParams.get('sub'),'fr');
    }
  }
});

test('old WebViews still use the direct VidFast link without waiting for unavailable playback reports', () => {
  for (const tv of [true,false]) {
    const w = watch(tv,'',undefined,true);
    const url = new URL(w.load('https://vidfast.pro/embed/tv/123/1/2?theme=2997ff').src);
    assert.equal(url.origin,'https://player.vidfast.vc');
    assert.equal(url.searchParams.get('sub'),'en');
    assert.equal(url.searchParams.get('autoPlay'),'true');
    assert.equal(w.deadline(),undefined);
    assert.equal(w.loading(),'');
    assert.equal(w.window.__imStartup,undefined);
    assert.equal(w.load('https://vidlink.pro/movie/2').src,'https://vidlink.pro/movie/2');
  }
});

test('the IntoMovies loading screen covers every server until playback or explicit controls', () => {
  for (const tv of [false,true]) {
    for (const path of ['embedwave.cc/embed/movie/1','cinesrc.st/embed/tv/1?s=1&e=2',
                        'vidlink.pro/movie/1','vidfast.pro/embed/movie/1','vidfast.pro/movie/1',
                        'vidsrc.to/embed/movie/1','megaplay.buzz/stream/mal/1/1/sub',
                        'vidnest.fun/anime/1/1/sub','vidnest.fun/animepahe/1/1/sub']) {
      const w = watch(tv);
      const old = w.load('https://vidlink.pro/movie/3');
      const frame = w.load('https://' + path);
      w.started(old);
      assert.match(w.loading(),/Starting/,path);
      w.started(frame);
      assert.equal(w.loading(),'');
      w.load('https://' + path);
      if (tv) assert.equal(w.key('ok'),false);
      else w.reveal();
      assert.equal(w.loading(),'');
      assert.ok(w.deadline(),'manual controls keep server recovery available');
    }
  }
});

test('direct VidSrc launches on phones and TVs resume the Play check after a pause or picker', () => {
  for (const tv of [false,true]) {
    const w = watch(tv);
    w.buttons[0].getAttribute = ()=>'false';
    w.buttons[3].getAttribute = key=>String(key==='aria-checked');
    const frame = w.load('https://vidsrc.to/embed/movie/3');
    if (tv) {
      w.document.fullscreenElement = {contains:el=>el===frame};
      assert.ok(w.chooseServer());
    } else w.setPaused(true);
    for (let i=0;i<13;i++) w.tickLanding();
    assert.deepEqual(w.media,[]);
    if (tv) {
      w.key('back');
      assert.match(w.loading(),/VidSrc/);
    } else w.setPaused(false);
    w.tickLanding();
    w.started(frame);
    w.tickLanding();
    assert.deepEqual(w.media,['startLanding']);
  }
});

test('startup sound follows the first visible frame of all seven selected servers only', () => {
  for (const tv of [false,true]) {
    for (const path of ['embedwave.cc/embed/movie/1','cinesrc.st/embed/tv/1?s=1&e=2',
                        'vidlink.pro/movie/1','vidfast.pro/embed/movie/1','vidfast.pro/movie/1',
                        'vidsrc.to/embed/movie/1','megaplay.buzz/stream/mal/1/1/sub',
                        'vidnest.fun/anime/1/1/sub','vidnest.fun/animepahe/1/1/sub']) {
      const w = watch(tv);
      w.window.__imPlaybackKey = ()=>'fixture';
      const frame = w.load('https://' + path);
      const replies = [];
      const port = () => ({postMessage:v=>replies.push(v),close(){}});
      let visible = false;
      w.started(frame,port(),()=>visible);
      assert.deepEqual(replies,[]);
      visible = true;
      w.expireFullscreen(100);
      w.started(frame,port(),()=>visible);
      assert.deepEqual(replies,[true],path);
      w.expireFullscreen(400);
      assert.deepEqual(replies,[true,'settled'],path);
    }
  }
});

test('a sound request cannot follow a stale, hidden, background or non-player iframe', () => {
  for (const state of ['replaced','changed','hidden','paused','pip','preview','unknown','unpainted']) {
    const w = watch(true);
    w.window.__imPlaybackKey = () => state === 'preview' ? '' : 'movie/1';
    const frame = w.load(state === 'unknown' ? 'https://other.example/movie/1' : 'https://vidlink.pro/movie/1');
    let visible = false, closed = false;
    w.started(frame,{postMessage:()=>assert.fail(state),close(){closed=true;}},()=>visible);
    if (state === 'replaced') w.load('https://vidsrc.to/embed/movie/1');
    if (state === 'changed') frame.src += '?other';
    if (state === 'hidden') w.document.hidden = true;
    if (state === 'paused') w.setPaused(true);
    if (state === 'pip') w.setPip(true);
    visible = state !== 'unpainted';
    for (let i=0;i<26;i++) w.expireFullscreen(100);
    assert.equal(closed,true,state);
  }
});

test('the settling sound check ends on a server switch, pause or hidden frame', () => {
  for (const reason of ['switch','paused','hidden','pip','covered']) {
    const w = watch(false);
    w.window.__imPlaybackKey = ()=>'movie/1';
    const frame = w.load('https://vidlink.pro/movie/1');
    const replies = [];
    let visible = true;
    w.started(frame,{postMessage:v=>replies.push(v),close(){}},()=>visible);
    if (reason === 'switch') w.load('https://vidsrc.to/embed/movie/1');
    if (reason === 'paused') w.setPaused(true);
    if (reason === 'hidden') w.document.hidden = true;
    if (reason === 'pip') w.setPip(true);
    if (reason === 'covered') visible = false;
    w.expireFullscreen(400);
    assert.deepEqual(replies,[true],reason);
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

test('Wave switches once per episode, starts the next server and respects a manual return', async () => {
  for (const tv of [true,false]) {
    const w = wavePage(tv);
    const wave = w.wave(6);
    const first = await w.lookup(wave), duplicate = await w.lookup(wave);
    w.started(wave);
    first();
    duplicate();
    assert.deepEqual(w.clicks,['VidLink']);
    w.buttons[0].getAttribute = ()=>'false';
    w.buttons[1].getAttribute = ()=>'true';
    const next = w.load('https://vidlink.pro/tv/8592/1/6');
    w.started(next);
    w.buttons[0].getAttribute = k=>String(k === 'aria-checked');
    w.buttons[1].getAttribute = ()=>'false';
    const back = w.wave(6);
    w.started(back);
    (await w.lookup(back))();
    assert.deepEqual(w.clicks,['VidLink']);
    w.buttons[1].disabled = true;
    const ep7 = w.wave(7);
    w.started(ep7);
    (await w.lookup(ep7))();
    assert.deepEqual(w.clicks,['VidLink','VidFast']);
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

test('a late buffering notice leaves the highlighted TV server under OK', () => {
  const w = wavePage();
  const frame = w.wave(6);
  w.started(frame);
  w.document.fullscreenElement = {contains:el => el === frame};
  assert.ok(w.chooseServer());
  w.key('right');
  w.key('right');
  assert.equal(w.document.activeElement.textContent,'VidFast');
  assert.equal(w.buffering(frame,'0:35',{close(){}}),false);
  assert.equal(w.document.activeElement.textContent,'VidFast');
  w.key('ok');
  assert.deepEqual(w.clicks,['VidFast']);
  assert.equal(w.visible().length,0);
});

test('TV picker sits above a fullscreen iframe and remains usable after cancellation', async () => {
  const w = watch(true);
  const frame = w.load('episode');
  w.started(frame);
  w.document.fullscreenElement = frame;
  const player = frame.closest('.player');
  player.matches = () => false;
  player.hasAttribute = () => false;
  player.querySelector = () => null;
  player.requestFullscreen = () => { w.document.fullscreenElement = player; };
  let dialog, cancel;
  w.document.body = {appendChild(el) { dialog = el; }};
  const create = w.document.createElement;
  w.document.createElement = tag => ({
    ...create(tag),
    showModal() { this.open = true; },
    addEventListener(name,fn) { if (name === 'cancel') cancel = fn; }
  });
  assert.ok(w.chooseServer());
  assert.equal(dialog.tag,'dialog');
  assert.equal(dialog.open,true);
  assert.equal(w.document.activeElement.textContent,'✓ Wave');
  w.key('right');
  cancel();
  assert.equal(dialog.isConnected,false);
  assert.deepEqual(w.clicks,[]);
  assert.ok(w.chooseServer());
  w.key('right');
  w.key('back');
  assert.equal(dialog.isConnected,false);
  assert.deepEqual(w.clicks,[]);
  assert.ok(w.chooseServer());
  w.key('right');
  w.key('ok');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(w.clicks,['VidLink']);
  assert.equal(dialog.isConnected,false);
  assert.equal(w.document.fullscreenElement,player);

  // The provider can also take fullscreen over the existing shell. Returning
  // to the shell must precede a switch from the buffering prompt.
  w.document.fullscreenElement = frame;
  player.matches = selector => selector === ':fullscreen';
  w.document.exitFullscreen = () => { w.document.fullscreenElement = player; };
  assert.ok(w.buffering(frame,'0:24',{close(){}}));
  w.key('right');
  w.key('ok');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(w.clicks,['VidLink','VidLink']);
  assert.equal(w.document.fullscreenElement,player);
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

test('CineSrc HTTP failure removes the cover immediately for the current movie or episode only', () => {
  for (const tv of [false,true]) {
    for (const path of ['movie/1003596','tv/8592?s=1&e=6&color=%232997ff&prioritize=true']) {
      const w = watch(tv);
      w.buttons[0].textContent = 'CineSrc';
      const frame = w.load('https://cinesrc.st/embed/' + path);
      w.failed('https://cinesrc.st/embed/tv/8592?s=1&e=5&color=%232997ff&prioritize=true');
      assert.match(w.loading(),/CineSrc/);
      assert.equal(w.deadline(),20000);
      w.failed(frame.src);
      assert.equal(w.loading(),'');
      assert.equal(w.deadline(),undefined);
      assert.match(w.visible()[0].textContent,/CineSrc is unavailable\. Try another server\./);
      assert.equal(w.visible()[2].textContent,'Try VidLink');
      if (tv) w.key('ok');
      else w.visible()[2].click();
      assert.deepEqual(w.clicks,['VidLink']);
      assert.equal(frame.src,'https://cinesrc.st/embed/' + path);
    }
  }
});

test('failed anime embeds recover immediately after redirects without following another episode or dub', () => {
  for (const tv of [false,true]) {
    for (const path of ['megaplay.buzz/stream/mal/97/1/sub','vidnest.fun/anime/45/1/sub',
                        'vidnest.fun/animepahe/45/1/sub']) {
      const w = watch(tv);
      w.buttons[0].textContent = 'Anime';
      const frame = w.load('https://' + path);
      const destination = ('https://' + path).replace('vidnest.fun','vidnest.org');
      assert.equal(frame.src,destination);
      w.failed(destination.replace('/1/sub','/2/sub'));
      w.failed(destination.replace('/sub','/dub'));
      w.failed(destination.replace('https://','https://cdn.'));
      if (path.startsWith('vidnest.fun/')) {
        const other = path.includes('/anime/') ? '/animepahe/' : '/anime/';
        w.failed(destination.replace(/\/anime(?:pahe)?\//,other));
      }
      assert.match(w.loading(),/Starting/);
      w.failed(destination);
      assert.equal(w.loading(),'');
      assert.match(w.visible()[0].textContent,/unavailable/);
      assert.equal(w.visible()[2].textContent,'Try VidLink');
      w.visible()[2].click();
      assert.deepEqual(w.clicks,['VidLink']);
      assert.deepEqual(w.status.at(-1),[destination,false]);
      assert.equal(w.deadline(),undefined);
    }
  }
});

test('a failed KeepFast embed belongs only to the matching active VidSrc movie or episode', () => {
  for (const tv of [false,true]) for (const path of ['movie/1003596','tv/8592/1/1']) {
    const w = watch(tv);
    w.buttons[0].textContent='VidSrc';
    const outer = 'https://vidsrc.to/embed/' + path;
    const inner = 'https://keepfast.st/embed/' + path;
    w.load(outer);
    for (const failure of [inner + '2',inner + '/subtitles',inner.replace('https:','http:'),
      inner.replace('keepfast.st','data.keepfast.st'),'https://data.keepfast.st/embed/src?l=1']) {
      w.failed(failure);
      assert.equal(w.deadline(),20000);
    }
    w.failed(inner);
    assert.equal(w.loading(),'');
    assert.equal(w.deadline(),undefined);
    assert.match(w.visible()[0].textContent,/VidSrc is unavailable\. Try another server\./);
    assert.equal(w.visible()[2].textContent,'Try VidLink');
    if (tv) assert.deepEqual(w.status.at(-1),[outer,false]);
    if (tv) w.key('ok');
    else w.visible()[2].click();
    assert.deepEqual(w.clicks,['VidLink']);
    assert.deepEqual(w.status.at(-1),[outer,false]);
    w.load('https://vidlink.pro/' + path);
    w.failed(inner);
    assert.equal(w.deadline(),20000);
    w.started(w.load(outer));
    w.failed(inner);
    assert.equal(w.visible().length,0);
  }
});

test('Retry reloads the exact chosen player once on demand, even with no alternative', () => {
  for (const tv of [false,true]) for (const path of ['movie/1003596','tv/8592/1/1']) {
    for (const [name,site] of [['VidFast','vidfast.pro/embed'],['VidSrc','vidsrc.to/embed'],['VidLink','vidlink.pro']]) {
      const w = watch(tv);
      w.buttons.length = 1;
      w.buttons[0].textContent = name;
      const frame = w.load('https://' + site + '/' + path + '?color=%232997ff');
      const src = frame.src;
      w.failed(src);
      const retry = w.visible()[2];
      assert.equal(retry.textContent,'Retry ' + name);
      assert.deepEqual(w.reloads,[]);
      w.setPaused(true);
      retry.click();
      w.setPaused(false);
      assert.deepEqual(w.reloads,[]);
      if (tv) w.key('ok');
      else retry.click();
      retry.click();
      assert.deepEqual(w.reloads,[src]);
      assert.equal(w.deadline(),20000);
      assert.match(w.loading(),/Starting/);
      w.started(frame);
      w.expire();
      assert.equal(w.visible().length,0);
      assert.deepEqual(w.clicks,[]);
    }
  }
});

test('Retry keeps a fullscreen provider iframe attached and uses its existing address', () => {
  const w = watch(true);
  w.buttons.length = 1;
  w.buttons[0].textContent = 'VidSrc';
  const src = 'https://vidsrc.to/embed/movie/1003596';
  const frame = w.load(src);
  const loads = [];
  Object.defineProperty(frame,'src',{get:()=>src,set:url=>loads.push(url)});
  w.document.fullscreenElement = frame;
  w.failed(src);
  w.key('ok');
  assert.deepEqual(loads,[src]);
  assert.deepEqual(w.reloads,[]);
  assert.equal(w.document.fullscreenElement,frame);
  assert.deepEqual(w.clicks,[]);
});

test('a slow or refused VidFast player never switches automatically or after switching episodes', () => {
  for (const tv of [false,true]) {
    const w = watch(tv);
    w.buttons[0].textContent = 'VidFast';
    const frame = w.load('https://vidfast.pro/tv/8592/1/1');
    w.expire();
    assert.equal(w.visible()[2].textContent,'Try VidLink');
    assert.deepEqual(w.clicks,[]);
    if (tv) assert.equal(w.document.activeElement,w.visible()[1]);
    w.visible()[1].click();
    assert.deepEqual(w.clicks,[]);
    w.load('https://vidfast.pro/tv/8592/1/1');
    w.failed(frame.src);
    const stale = w.visible()[2];
    assert.equal(w.deadline(),undefined);
    const next = w.load('https://vidfast.pro/tv/8592/1/2');
    const count = w.status.length;
    stale.click();
    w.failed(frame.src);
    assert.equal(w.status.length,count);
    assert.deepEqual(w.status.at(-1),[next.src,false]);
    assert.equal(w.deadline(),20000);
    assert.deepEqual(w.clicks,[]);
  }
});

test('taking too long on VidSrc and other live servers cycles to the next server instead of looping', () => {
  const names = ['CineSrc', 'VidLink', 'VidFast', 'VidSrc'];
  const urls = [
    'https://cinesrc.st/embed/movie/550',
    'https://vidlink.pro/movie/550',
    'https://vidfast.pro/movie/550',
    'https://vidsrc.to/embed/movie/550'
  ];
  for (const tv of [false, true]) {
    for (let i = 0; i < names.length; i++) {
      const w = watch(tv);
      names.forEach((n, idx) => {
        w.buttons[idx].textContent = n;
        w.buttons[idx].click = () => w.clicks.push(n);
        w.buttons[idx].getAttribute = k => String(k === 'aria-checked' && idx === i);
      });
      w.load(urls[i]);
      w.expire();
      const expected = names[(i + 1) % names.length];
      assert.match(w.visible()[0].textContent, /Taking too long\? Try another server\./);
      assert.equal(w.visible()[2].textContent, 'Try ' + expected);
      assert.deepEqual(w.clicks, []);
      if (tv) { w.key('right'); w.key('ok'); }
      else w.visible()[2].click();
      assert.deepEqual(w.clicks, [expected]);
    }
  }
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

test('TV OK defaults to waiting and re-prompts, Back dismisses, Right and OK switch once', () => {
  const w = watch(true);
  w.load('ok');
  w.expire();
  assert.ok(w.key('ok'));
  assert.equal(w.visible().length, 0);
  assert.equal(w.deadline(), 20000);
  assert.equal(w.key('ok'), false);
  w.expire();
  assert.equal(w.visible().length, 3);
  assert.ok(w.key('ok'));
  assert.equal(w.deadline(), 20000);
  w.started(w.document.querySelectorAll()[0]);
  assert.equal(w.deadline(), undefined);
  w.load('back');
  w.expire();
  assert.ok(w.key('back'));
  assert.equal(w.key('ok'), false);
  w.expire();
  assert.equal(w.visible().length, 0);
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

test('vidfast.vc works directly in configurePlayer, playerOrigin, storeSessionTrack, and failed redirects', () => {
  const w = watch(true, '?watch=tv-8592', async () => ({ok: false}));
  const direct = w.load('https://vidfast.vc/tv/8592/1/2');
  const parsed = new URL(direct.src);
  assert.equal(parsed.origin, 'https://vidfast.vc');
  assert.equal(parsed.searchParams.get('autoPlay'), 'true');
  assert.equal(parsed.searchParams.get('sub'), 'en');

  const track = {language:'en', duration:1800, cues:[[0, 2, 'Hello']]};
  w.window.__imStartup.storeSessionTrack(direct, 'https://player.vidfast.vc', 'tv/8592/1/2', track);
  assert.deepEqual(w.window.__imStartup.episodeCaptions(direct), undefined);
  const vidSrcDirect = w.load('https://vidsrc.to/embed/tv/8592/1/2');
  assert.deepEqual(w.window.__imStartup.sessionTrack(vidSrcDirect), track);

  const directFail = w.load('https://vidfast.vc/tv/8592/1/4');
  w.failed(directFail.src.replace('https://vidfast.vc/', 'https://player.vidfast.vc/'));
  assert.match(w.visible()[0].textContent, /unavailable/);

  const pro = w.load('https://vidfast.pro/tv/8592/1/3');
  assert.equal(new URL(pro.src).origin, 'https://player.vidfast.vc');
  const track2 = {language:'es', duration:1800, cues:[[0, 2, 'Hola']]};
  w.window.__imStartup.storeSessionTrack(pro, 'https://vidfast.vc', 'tv/8592/1/3', track2);
  const vidSrcPro = w.load('https://vidsrc.to/embed/tv/8592/1/3');
  assert.deepEqual(w.window.__imStartup.sessionTrack(vidSrcPro), track2);

  const proFail = w.load('https://vidfast.pro/tv/8592/1/5');
  w.failed(proFail.src.replace('https://player.vidfast.vc/', 'https://vidfast.vc/'));
  assert.equal(w.loading(), '');
  assert.equal(w.deadline(), undefined);
  assert.match(w.visible()[0].textContent, /unavailable/);
});
