// Exercise the installed document listeners and frame relays using a small DOM fixture.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const src = require('node:fs').readFileSync(require.resolve('../../main/assets/player.js'), 'utf8');

function el(tag, extra = {}) {
  const handlers = {}, classes = new Set();
  return Object.assign({
    tagName: tag.toUpperCase(), style: {}, dataset: {}, children: [],
    classList: {
      add: k => classes.add(k), contains: k => classes.has(k), remove: (...keys) => keys.forEach(k=>classes.delete(k)),
      toggle(k, on) { if (on) classes.add(k); else classes.delete(k); }
    },
    getAttribute: () => null, setAttribute() {}, checkVisibility: () => true,
    closest: () => null, querySelector: () => null,
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    contains(node) { return this === node || this.children.some(child => child.contains(node)); },
    addEventListener(k, fn) { (handlers[k] ??= new Set()).add(fn); },
    removeEventListener(k, fn) { handlers[k]?.delete(fn); },
    emit(k, event) { for (const fn of handlers[k] || []) fn(event); },
    getBoundingClientRect: () => ({width:1920, height:1080, left:0, top:0, bottom:1080, right:1920}),
    getClientRects: () => [{}]
  }, extra);
}

function make(tv = true, parent, phoneSearch = false, hostname = 'player.example', pipReports, search = '', localStorage, response, pathname = '/') {
  const nodes = [];
  const document = el('doc', {
    body: el('body'), head: el('head'), documentElement: el('html'),
    createElement: el, readyState: 'complete',
    querySelectorAll(s) {
      return nodes.filter(n => s === '*' || s.split(', ').includes(n.tagName.toLowerCase()));
    }
  });
  const window = el('window', {__imTv:tv, document, innerHeight:1080, innerWidth:1920, Response:response});
  window.Element = class {
    attachShadow() {
      return el('shadow-root', {host:this, querySelectorAll:()=>[]});
    }
  };
  const dispatchDocument = document.emit;
  document.emit = (name, event) => {
    if (name.startsWith('touch')) window.emit(name, event);
    if (['playing','ended','waiting','stalled'].includes(name)) window.emit(name, {type:name, ...event});
    dispatchDocument(name, event);
  };
  window.top = window.parent = parent || window;
  if (pipReports) window.imInlinePip = {postMessage: value => pipReports.push(value)};
  if (phoneSearch) {
    document.createElement = tag => {
      const node = el(tag);
      Object.defineProperty(node, 'innerHTML', {set(html) { if (!html) this.children = []; }});
      node.focus = () => {
        document.activeElement?.emit('blur');
        document.activeElement = node;
        node.emit('focus');
      };
      return node;
    };
    window.visualViewport = el('viewport',{width:720,height:100});
    window.__imSearch = {cancel(){}, schedule(text, guesses, render){ render([{title:text}]); }};
    const box = el('div', {isConnected:true, getBoundingClientRect:()=>({left:20,bottom:65,width:300})});
    const input = Object.assign(document.createElement('input'),{dataset:{},value:'Matrix',isConnected:true});
    box.querySelector = () => input;
    document.activeElement = input;
    document.querySelector = s => s === '.header-tools' ? {querySelector:()=>box} : null;
  }
  let t = 1000;
  const timers = new Set();
  function schedule(fn, ms, repeat) {
    const timer = {fn, at:t+ms, repeat};
    timers.add(timer);
    return timer;
  }
  function advance(ms) {
    const end = t + ms;
    while (timers.size) {
      const next = [...timers].sort((a,b) => a.at-b.at)[0];
      if (next.at > end) break;
      t = next.at;
      if (next.repeat) next.at += next.repeat;
      else timers.delete(next);
      next.fn();
    }
    t = end;
  }
  const observers = [], addedNodes = [], frames = [];
  const location = {hostname:phoneSearch ? 'intomovies.vercel.app' : hostname,search,pathname};
  vm.runInNewContext(src, {
    document, window, localStorage, location,
    MutationObserver:class {
      constructor(fn) { this.fn = fn; }
      observe(root, opts) {
        if (opts.attributeFilter?.includes('hidden')) observers.push(this.fn);
        if (opts.attributeFilter?.includes('open')) root.notifyDialog = this.fn;
        if (root.tagName === 'SHADOW-ROOT' && opts.childList && !opts.subtree) root.notifyChildren = this.fn;
        if (root === document && opts.childList && opts.subtree && !opts.attributeFilter) addedNodes.push(this.fn);
        if (opts.attributeFilter?.includes('class')) root.notifyClass = this.fn;
      }
      disconnect() {}
    },
    requestAnimationFrame(fn) { if (pipReports) frames.push(fn); },
    MessageChannel:class {
      constructor() {
        this.port1 = {postMessage:data=>this.port2.onmessage?.({data}), close() {this.onmessage = null;}};
        this.port2 = {postMessage:data=>this.port1.onmessage?.({data}), close(){}};
      }
    },
    IntersectionObserver:class {
      constructor(callback) { this.callback = callback; }
      observe(v) {
        v.reportIntersection = ratio => this.callback([{target:v,intersectionRatio:ratio}]);
        v.reportIntersection(v.offscreen ? 0 : 1);
      }
      unobserve(v) { delete v.reportIntersection; }
      disconnect() {}
    },
    performance:{now:() => t}, setTimeout:schedule, setInterval:(fn,ms)=>schedule(fn,ms,ms),
    clearTimeout:id=>timers.delete(id), clearInterval:id=>timers.delete(id),
    Event, URL, URLSearchParams, KeyboardEvent:class extends Event {
      constructor(type, init) { super(type, init); this.key = init.key; }
    },
    getComputedStyle:el => ({opacity:'1', display:'block',pointerEvents:el.style?.pointerEvents})
  });
  const video = () => el('video', {
    paused:true, currentTime:60, duration:300, playbackRate:1,
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; }
  });
  function changeStyle(target, preceding = []) {
    for (const notify of observers) notify([...preceding, {type:'attributes', attributeName:'style', oldValue:'', target}]);
    paint();
  }
  function paint() { for (const fn of frames.splice(0)) fn(); }
  function insert(node) {
    for (const notify of addedNodes) notify([{type:'childList', target:document.body, addedNodes:[node], removedNodes:[]}]);
  }
  return {nodes, document, window, location, video, advance, changeStyle, paint, insert};
}

test('AnimePahe gives Artplayer sole display of active cues without changing tracks or other players', () => {
  for (const tv of [true,false]) for (const [host,path,expected] of [
    ['vidnest.org','/animepahe/45/1/sub',true], ['vidnest.fun','/animepahe/45/2/dub',true],
    ['vidnest.org','/anime/45/1/sub',false], ['vidnest.org.example','/animepahe/45/1/sub',false]
  ]) {
    const m=make(tv,{},false,host,null,'',null,null,path);
    const css=m.document.head.children.map(c=>c.textContent).join('');
    const layer='.art-video-player.art-subtitle-show:has(.art-subtitle .art-subtitle-line) video';
    assert.equal(css.includes(layer+'::-webkit-media-text-track-container{display:none!important}'),expected);
    assert.equal(css.includes(layer+'::cue{color:transparent!important'),expected);
  }
});

test('CineSrc only repairs successful caption text in its own embedded player', async () => {
  const input = '1\n0:00:01,2 --> 0:00:02,345\nHello';
  for (const tv of [true,false]) for (const hostname of ['cinesrc.st','embed.cinesrc.st','vidsrc.to','cinesrc.st.example']) {
    class Reply {
      constructor(url, mime, ok) {
        this.url = url;
        this.headers = {get:()=>mime};
        this.ok = ok;
      }
      async text() { return input; }
    }
    make(tv, {}, false, hostname, null, '', null, Reply);
    for (const [url, mime, ok, expected] of [
      ['https://cdn.example/file.srt?lang=en','text/plain',true,true],
      ['https://cdn.example/caption','text/vtt; charset=utf-8',true,true],
      ['https://cdn.example/file.vtt','text/vtt',false,false],
      ['https://cdn.example/file.vtt','text/html',true,false],
      ['https://cdn.example/film.m3u8','application/x-mpegurl',true,false],
      ['https://cinesrc.st/api/subtitles/search','application/json',true,false],
      ['https://cdn.example/api?f=foo.srt','text/plain',true,false]
    ]) {
      const text = await new Reply(url,mime,ok).text();
      const fix = expected && (hostname === 'cinesrc.st' || hostname === 'embed.cinesrc.st');
      assert.equal(text,fix ? 'WEBVTT\n\n00:00:01.200 --> 00:00:02.345\nHello\n' : input);
    }
  }
});

test('VidSrc backup playback removes repeated ad frames but keeps the player and server picker', () => {
  for (const tv of [false,true]) {
    const m = make(tv, {}, false, 'keepfast.st');
    const removed = [];
    for (const [tag,id,title] of [['iframe','pf','Player'], ['button','sv','Select a server'],
        ['iframe','ly','Player layer'], ['iframe','other','Player layer'], ['iframe','ly','']]) {
      m.insert(el(tag, {id,title,nodeType:1,remove(){removed.push(id);}}));
    }
    assert.deepEqual(removed,['ly','other','ly']);
  }
});

test('all player frames block outgoing forms and links even when the player uses shadow DOM', () => {
  for (const tv of [true,false]) {
    for (const hostname of ['cinesrc.st','embedwave.cc','vidlink.pro','player.vidfast.vc','vidsrc.to',
        'keepfast.st','vidsrc.sh','megaplay.buzz','vidnest.fun','vidnest.org','player.example']) {
      const {document,window} = make(tv, {}, false, hostname);
      assert.equal(window.open('https://example.org'),null);
      const css = document.head.children[0].textContent;
      assert.match(css,/Player layer/);
      assert.match(css,/_parent/);
      assert.ok(document.head.children.some(el=>el.httpEquiv==='Content-Security-Policy' &&
          el.content.includes("form-action 'self'")),hostname);
      const link = el('a',{origin:'https://outbound.example',protocol:'https:',target:'_self'});
      let blocked = 0;
      const nested = el('span',{closest:()=>link});
      for (const type of ['pointerdown','click','auxclick']) {
        window.emit(type,{target:el('custom-player'),composedPath:()=>[nested,link],
          preventDefault(){blocked++;},stopImmediatePropagation(){}});
        const host = el('custom-logo',{closest:()=>link});
        window.emit(type,{target:host,composedPath:()=>[el('span'),host,link],
          preventDefault(){blocked++;},stopImmediatePropagation(){}});
      }
      assert.equal(blocked,6,hostname);
    }
    const home = make(tv,null,false,'intomovies.vercel.app');
    assert.ok(!home.document.head.children.some(el=>el.httpEquiv==='Content-Security-Policy'));
    assert.doesNotMatch(home.document.head.children[0].textContent,/Player layer/);
  }
});

function hiAnimeIntro(tv, episode) {
  const site = make(tv,null,false,'intomovies.vercel.app',null,'?watch=anime-45');
  const m = make(tv,site.window,false,'megaplay.buzz');
  const frame = el('iframe',{src:'https://megaplay.buzz/stream/mal/97/'+episode+'/sub',
    contentWindow:m.window,closest:s=>s === '.watch-page .player' ? site.document.body : null});
  site.nodes.push(frame);
  site.window.postMessage = (data,origin,ports)=>{
    if (data.imIntroCheck) site.window.emit('message',{source:m.window,data,ports,isTrusted:true});
    if (data.imEpisodeCaptions) ports[0].postMessage(null);
  };
  m.window.postMessage = data=>m.window.emit('message',{source:site.window,data,isTrusted:true});
  const button = el('a',{id:'skip-intro-megaplay',textContent:'Skip Intro',isConnected:true,
    protocol:'javascript:',origin:'null',closest:s=>s.includes('a[href]') ? button : null,
    getAttribute:key=>key === 'href' ? 'javascript:;' : null,hasAttribute:()=>false,
    matches:s=>s.includes('#skip-intro-megaplay')});
  const query = m.document.querySelectorAll;
  m.document.querySelectorAll = s=>s === '#skip-intro-megaplay' ? [button] : query(s);
  m.window.intro = {start:0,end:98};
  const v = Object.assign(m.video(),{readyState:4,currentTime:1,isConnected:true,paused:false});
  m.nodes.push(v);
  m.document.emit('playing',{target:v});
  m.document.emit('timeupdate',{target:v});
  return {site,m,frame,button,v,active:()=>button.classList.contains('im-intro-countdown')};
}

test('HiAnime keeps episode one manual and lets the local click reach its handler without navigating', () => {
  for (const tv of [false,true]) {
    const {m,button,v,active} = hiAnimeIntro(tv,1);
    assert.equal(active(),false);
    v.currentTime=6;
    m.advance(5000);
    assert.equal(v.currentTime,6);
    for (const external of [false,true]) {
      button.hasAttribute = key=>external && key==='target';
      let prevented=false,stopped=false;
      m.window.emit('click',{type:'click',target:button,preventDefault(){prevented=true;},
        stopImmediatePropagation(){stopped=true;}});
      assert.equal(prevented,true);
      assert.equal(stopped,external);
    }
  }
});

test('HiAnime waits five seconds and only skips an uninterrupted opening on the same episode', () => {
  for (const tv of [false,true]) for (const action of ['idle','move','parent','switch']) {
    const {site,m,frame,v,active} = hiAnimeIntro(tv,3);
    assert.equal(active(),true);
    v.currentTime=6;
    m.advance(4999);
    assert.equal(v.currentTime,6);
    if (action === 'move' || action === 'parent') {
      (action === 'move' ? m : site).window.emit('pointermove',{isTrusted:true,pointerType:'mouse',movementX:1});
      assert.equal(active(),false);
    }
    if (action === 'switch') frame.src=frame.src.replace('/3/sub','/4/sub');
    m.advance(1);
    assert.equal(v.currentTime,action === 'idle' ? 98 : 6);
    assert.equal(active(),false);
    m.document.emit('timeupdate',{target:v});
    assert.equal(active(),false);
  }
});

test('embedded players reject outbound overlay clicks and keep local controls', () => {
  for (const tv of [true, false]) {
    const {window, document} = make(tv, {});
    assert.match(document.head.children[0].textContent, /ad-overlay/);
    for (const type of ['click', 'auxclick']) {
      let stopped = 0;
      const event = link => window.emit(type, {
        target:{closest:()=>link}, preventDefault(){stopped++;}, stopImmediatePropagation(){stopped++;}
      });
      event(null);
      event({protocol:'blob:'});
      event({target:'',protocol:'https:'});
      assert.equal(stopped,0);
      event({target:'',protocol:'https:',origin:'https://rotating.example'});
      event({target:'_top',protocol:'https:'});
      assert.equal(stopped,4);
    }
  }
});

test('phone watch Back returns to the existing catalogue entry and replaces a direct watch link in place', () => {
  for (const opened of [true,false]) {
    const {window}=make(false,null,false,'intomovies.vercel.app');
    const actions=[];
    window.location={href:'https://intomovies.vercel.app/?watch=movie-12&tv=0#browse'};
    window.history={length:3,state:opened?{intomoviesWatch:true}:null,
      back(){actions.push('back');}, replaceState(_state,_title,url){actions.push(String(url));}};
    window.PopStateEvent=Event;
    window.dispatchEvent=e=>actions.push(e.type);
    const target=el('button',{closest:s=>s==='.watch-page .back-button'?target:null});
    window.emit('click',{target,preventDefault(){actions.push('prevent');},stopImmediatePropagation(){}});
    assert.deepEqual(actions,opened?['prevent','back']:['prevent','https://intomovies.vercel.app/?tv=0#browse','popstate']);
  }
});

test('leaving a watch page for a tab consumes only that title and activates the requested tab once', () => {
  for (const tv of [false,true]) {
    const {window,document}=make(tv,null,false,'intomovies.vercel.app');
    const actions=[];
    window.location={href:'https://intomovies.vercel.app/?watch=movie-12'};
    window.history={length:4,state:{intomoviesWatch:true},back(){actions.push('back');}};
    let watch=true;
    document.querySelector=s=>s==='.watch-page' && watch?{}:null;
    const tab=el('button',{isConnected:true,closest:s=>s.includes('.nav-pills button')?tab:null,
      focus(){},click(){actions.push('History');}});
    const event={target:tab,preventDefault(){actions.push('prevent');},stopImmediatePropagation(){}};
    window.emit('click',event);
    window.__imHistoryCards();
    assert.deepEqual(actions,['prevent','back']);
    watch=false;
    window.location.href='https://intomovies.vercel.app/';
    window.__imHistoryCards();
    window.__imHistoryCards();
    assert.deepEqual(actions,['prevent','back','History']);
    watch=true;
    window.emit('click',event);
    window.emit('click',{...event,target:el('button',{closest:s=>s.includes('.back-button')?{}:null})});
    assert.deepEqual(actions,['prevent','back','History']);
  }
});

test('player ad dialogs release input while normal settings and catalogue dialogs stay open', () => {
  for (const tv of [true,false]) {
    const {document} = make(tv, {});
    const dialog = el('dialog', {isConnected:true, open:true, close(){this.open = false;}, matches:()=>false});
    document.notifyDialog([{target:dialog,attributeName:'open'}]);
    assert.equal(dialog.open,true);
    dialog.matches = selector => selector.includes('[data-ad-zone]');
    dialog.notifyDialog([{target:dialog,attributeName:'data-ad-zone'}]);
    assert.equal(dialog.open,false);
    dialog.open = true;
    document.notifyDialog([{target:dialog,attributeName:'open'}]);
    assert.equal(dialog.open,false);
    assert.equal(make(tv,null,false,'intomovies.vercel.app').document.notifyDialog,undefined);
  }
});

test('a late ad marker on a containing element closes an already open modal through a slot', () => {
  const {document} = make(false,{});
  const wrapper = el('section',{matches:()=>false});
  const slot = el('slot',{parentNode:wrapper});
  const dialog = el('dialog',{isConnected:true,open:true,assignedSlot:slot,close(){this.open=false;}});
  document.notifyDialog([{target:dialog,attributeName:'open'}]);
  assert.equal(dialog.open,true);
  wrapper.matches = selector => selector.includes('.ad-overlay');
  wrapper.notifyDialog([{target:wrapper,attributeName:'class'}]);
  assert.equal(dialog.open,false);
});

test('hidden ad-only modals release input and settings with an ad keep their controls', () => {
  const {document,advance} = make(false,{});
  for (const tag of ['iframe','div']) {
    const ad = el(tag,{matches:s=>s.includes(tag === 'iframe' ? 'Advertisement' : '.ad-container')});
    const d = el('dialog',{open:true,isConnected:true,close(){this.open=false;}});
    d.appendChild(el('div')).appendChild(ad);
    document.notifyDialog([{target:d}]);
    advance(200);
    assert.equal(d.open,false);
    d.notifyDialog();
    d.open = true;
    document.notifyDialog([{target:d}]);
    advance(45);
    d.appendChild(el('button'));
    d.notifyDialog();
    advance(200);
    assert.equal(d.open,true);
  }
  const multi = el('dialog',{open:true,isConnected:true,close(){this.open=false;}});
  multi.appendChild(el('div',{matches:s=>s.includes('.ad-container')}));
  multi.appendChild(el('iframe',{matches:s=>s.includes('Advertisement')}));
  document.notifyDialog([{target:multi}]);
  advance(200);
  assert.equal(multi.open,false);
});

test('a modal releases input when multiple children receive ad markers late', () => {
  for (const tv of [false,true]) {
    const {document,advance} = make(tv,{});
    const d = el('dialog',{open:true,isConnected:true,close(){this.open=false;}});
    let first = false, last = false;
    const panel = d.appendChild(el('div',{matches:s=>first && s.includes('.ad-container')}));
    const frame = d.appendChild(el('div')).appendChild(el('iframe',{matches:s=>last && s.includes('Advertisement')}));
    document.notifyDialog([{target:d}]);
    advance(45);
    first = true;
    panel.notifyClass();
    advance(200);
    assert.equal(d.open,true);
    last = true;
    frame.notifyClass();
    advance(200);
    assert.equal(d.open,false);
  }
});

test('a dialog moved to a closed shadow ad slot no longer captures input', async () => {
  const {document,window} = make(true,{});
  const host = new window.Element();
  const root = host.attachShadow({mode:'closed'});
  root.mode = 'closed';
  const d = el('dialog',{parentNode:host,open:true,isConnected:true,close(){this.open=false;}});
  let ad = true;
  const slot = el('slot',{assignedNodes:()=>[d],matches:s=>ad && s.includes('.ad-overlay')});
  root.querySelectorAll = s => s === 'slot' ? [slot] : [];
  document.notifyDialog([{target:d}]);
  assert.equal(d.open,false);
  await Promise.resolve();
  ad = false;
  d.open = true;
  document.notifyDialog([{target:d}]);
  assert.equal(d.open,true);
  ad = true;
  root.emit('slotchange',{target:slot});
  assert.equal(d.open,false);
});

test('late shadow players keep ad filtering across redraws and close modal ads', async () => {
  for (const tv of [true,false]) {
    const {window} = make(tv,{});
    const root = new window.Element().attachShadow({mode:'open'});
    await Promise.resolve();
    const style = root.children.find(e => e.textContent?.includes('ad-overlay'));
    assert.ok(style);
    root.children.length = 0;
    style.parentNode = null;
    root.notifyChildren();
    root.notifyChildren();
    assert.deepEqual(root.children,[style]);
    const dialog = el('dialog',{isConnected:true,open:true,close(){this.open=false;},
      matches:selector=>selector.includes('.ad-overlay')});
    root.notifyDialog([{target:dialog,attributeName:'open'}]);
    assert.equal(dialog.open,false);
    const home = make(tv,null,false,'intomovies.vercel.app');
    const site = new home.window.Element().attachShadow({mode:'open'});
    await Promise.resolve();
    assert.equal(site.children.length,0);
  }
});

test('only OK or Play can start the visible TV landing button before a video exists', () => {
  const {window,document,advance} = make(true,{});
  let taps = 0;
  const play = el('button', {click(){taps++;}});
  document.querySelector = s => s.includes('#bigPlay') ? play : null;
  document.elementFromPoint = () => play;
  window.__imTvKey('ok');
  window.__imTvKey('left',true);
  assert.equal(taps,0);
  window.__imTvKey('ok',true);
  window.__imMedia('toggle',true);
  assert.equal(taps,1, 'a second press during startup cannot create another player');
  advance(1600);
  window.__imMedia('toggle',true);
  assert.equal(taps,2);
  document.elementFromPoint = () => el('div');
  window.__imTvKey('ok',true);
  assert.equal(taps,2);
});

test('automatic landing presses only a visible Play button once and never resumes a paused video', () => {
  for (const tv of [true,false]) {
    const {window, document, video, nodes} = make(tv,{});
    let taps = 0;
    const play = el('button', {click(){taps++;}});
    document.querySelector = s => s.includes('#bigPlay') ? play : null;
    document.elementFromPoint = () => el('div');
    window.__imMedia('startLanding');
    assert.equal(taps,0);
    document.elementFromPoint = () => play;
    window.__imMedia('startLanding');
    window.__imMedia('startLanding');
    assert.equal(taps,1);
    const film = video();
    nodes.push(film);
    window.__imMedia('startLanding',true);
    assert.equal(film.paused,true);
  }
});

function pipFixture(parent) {
  const reports = [];
  const env = make(false, parent, false, 'intomovies.vercel.app', reports);
  const {document, window, nodes} = env;
  document.querySelector = s => s === '.watch-page .player' ? document : null;
  const styles = new Set();
  document.head.appendChild = style => {
    styles.add(style);
    style.remove = () => styles.delete(style);
  };
  window.scrollY = 145;
  window.scrollTo = (x, y) => { window.scrollY = y; };
  function mount(media, watch = true) {
    const attrs = new Set();
    Object.assign(media, {
      nodeType:1, isConnected:true, getRootNode:()=>document, matches:()=>true,
      closest:s => watch && s === '.watch-page .player' ? document : null,
      setAttribute:k=>attrs.add(k), removeAttribute:k=>attrs.delete(k), attrs
    });
    nodes.push(media);
    return media;
  }
  return {...env, mount, reports, styles};
}

test('unrelated provider messages do not scan the TV page or schedule player work', () => {
  const {window, document, nodes} = make(true);
  const replies = [];
  const source = {postMessage:m=>replies.push(m)};
  nodes.push(el('iframe', {contentWindow:source}));
  const query = document.querySelectorAll;
  let scans = 0;
  document.querySelectorAll = selector => {
    if (selector === '*') scans++;
    return query(selector);
  };
  for (let i = 0; i < 200; i++) window.emit('message', {source, data:{progress:i}});
  assert.equal(scans, 0);
  window.emit('message', {source, data:{imFsQuery:true}});
  assert.equal(replies[0].imFs, false);
  assert.equal(scans, 1);
});

test('late TV fullscreen entry preserves the active startup or server picker button', () => {
  const e = make(true, undefined, false, 'intomovies.vercel.app');
  let blurred = 0;
  e.document.activeElement = el('button', {
    closest: selector => selector === '.im-startup' ? {} : null,
    blur: () => blurred++
  });
  e.window.__imFs(true);
  assert.equal(blurred,0);
  e.document.activeElement = el('iframe', {blur: () => blurred++});
  e.window.__imFs(true);
  assert.equal(blurred,1);
});

function bufferingTv() {
  const env = make();
  const film = env.video();
  film.paused = false;
  film.readyState = 2;
  film.buffered = {length:1, start:()=>60.2, end:()=>75};
  film.seekable = {length:1, start:()=>0, end:()=>300};
  env.nodes.push(film);
  env.window.__imFs(true);
  const emit = name => env.document.emit(name, {target:film});
  emit('playing');
  emit('waiting');
  return {...env, film, emit};
}

test('a nested player reports startup on window capture even when document never gets playing', () => {
  for (const tv of [false, true]) {
    const reports = [];
    const child = make(tv, {postMessage:data => reports.push(data)});
    const film = child.video();
    film.paused = false;
    film.readyState = 0;
    child.nodes.push(film);
    child.document.emit('play', {type:'play', target:film});
    assert.ok(!reports.some(data => data.imStarted));
    film.readyState = 4;
    child.window.emit('playing', {type:'playing', target:film});
    assert.equal(reports.filter(data => data.imStarted).length, 1);
  }
});

test('only the selected playing video restores startup sound and a later mute sticks', () => {
  for (const tv of [false,true]) {
    for (const volume of [0,.35,1]) {
      const requests = [];
      const m = make(tv,{postMessage(data, origin, ports) {
        if (data.imStarted && ports?.length) requests.push(ports[0]);
      }},false,'player.vidfast.vc');
      const v = Object.assign(m.video(),{paused:false,readyState:4,muted:true,volume});
      m.nodes.push(v);
      m.document.emit('playing',{target:v});
      assert.equal(v.muted,true);
      requests[0].postMessage(true);
      assert.equal(v.muted,false);
      assert.equal(v.volume,volume || .5);
      v.muted = true;
      m.document.emit('playing',{target:v});
      m.advance(3000);
      assert.equal(requests.length,1);
      assert.equal(v.muted,true);
      assert.equal(m.document.documentElement.classList.contains('im-started'),true);
    }
  }
});

test('user sound controls and changed playback take precedence over a pending unmute', () => {
  for (const reason of ['mute','volume','key','late','pause','hidden','expired','replaced','other','denied']) {
    let port;
    const m = make(false,{postMessage(data,origin,ports) {
      if (data.imStarted) port = ports?.[0];
    }});
    const v = Object.assign(m.video(),{paused:false,readyState:4,muted:true,volume:0});
    m.nodes.push(v);
    const button = el('button',{textContent:'Mute',closest:s=>s.includes('button,')?button:null});
    const mute = () => m.window.emit('click',{target:button,isTrusted:true});
    if (reason === 'mute') mute();
    if (reason === 'volume') m.window.emit('input',{target:{closest:s=>s.includes('volume')?{}:null},isTrusted:true});
    if (reason === 'key') m.window.emit('keydown',{key:'m',isTrusted:true,target:v});
    m.document.emit('playing',{target:v});
    if (reason === 'late') mute();
    if (reason === 'pause') v.paused = true;
    if (reason === 'hidden') m.document.hidden = true;
    if (reason === 'expired') m.advance(3600);
    if (reason === 'replaced') v.currentSrc = 'other';
    if (reason === 'other') m.nodes.splice(0,1,m.video());
    port?.postMessage(reason !== 'denied');
    assert.equal(v.muted,true,reason);
    assert.equal(v.volume,0,reason);
  }
});

// The earlier player used a labeled center button. The newer markup has a
// hidden, unlabeled center button before a labeled toolbar Play/Pause button.
function vidFastControls(m, root, buttons) {
  const query = m.document.querySelectorAll;
  m.document.querySelectorAll = selector => selector.includes(root)
    ? buttons.filter(b => selector.includes(b.className)) : query(selector);
  m.document.querySelector = selector => m.document.querySelectorAll(selector)[0] || null;
  m.document.elementFromPoint = () => buttons.find(b => b.getClientRects().length);
}

function vidFastButton(className, label, click, extra) {
  return el('button', {className, click, getAttribute:key=>key === 'aria-label' ? label : null, ...extra});
}

test('VidFast only activates its earlier center Play button on a deliberate TV command', () => {
  for (const tv of [false,true]) {
    const m = make(tv,{},false,'player.vidfast.vc');
    let clicks = 0;
    vidFastControls(m,'[data-vf-player]',[vidFastButton('vf-center-play','Play',()=>clicks++)]);
    m.window.__imMedia('startLanding');
    assert.equal(clicks,0);
    m.window.__imMedia('play',true);
    assert.equal(clicks,tv?1:0);
  }
});

test('VidFast TV starts through the visible toolbar Play button when the center control is hidden', () => {
  const m = make(true,{postMessage(){}},false,'player.vidfast.vc');
  const v = Object.assign(m.video(), {readyState:0,currentTime:0});
  m.nodes.push(v);
  let clicks = 0;
  const hidden = vidFastButton('vf-center-play',null,()=>assert.fail('hidden center'),{getClientRects:()=>[]});
  const play = vidFastButton('vf-play-button','Play',()=>clicks++);
  vidFastControls(m,'.vf-player',[hidden,play]);
  m.window.__imMedia('startLanding');
  assert.equal(clicks,0);
  m.window.__imMedia('play',true);
  m.window.__imMedia('play',true);
  assert.equal(clicks,1);
  assert.equal(v.paused,true);
  m.advance(1600);
  v.paused = false;
  m.window.__imMedia('play',true);
  assert.equal(clicks,1);
  assert.match(m.document.head.children[0].textContent,/\.vf-player/);
});

test('VidFast ignores hidden, disabled or non-Play controls and leaves other players alone', () => {
  for (const state of ['hidden','disabled','aria-disabled','Pause','unlabeled','other host','phone']) {
    const m = make(state !== 'phone',{},false,state === 'other host' ? 'player.example' : 'player.vidfast.vc');
    const label = state === 'Pause' ? 'Pause' : state === 'unlabeled' ? null : 'Play';
    const button = vidFastButton('vf-play-button',label,()=>assert.fail(state));
    if (state === 'hidden') button.getClientRects = () => [];
    if (state === 'disabled') button.disabled = true;
    if (state === 'aria-disabled') button.getAttribute = key => key === 'aria-disabled' ? 'true' : label;
    vidFastControls(m,'.vf-player',[button]);
    m.window.__imMedia('play',true);
    if (state === 'other host') assert.doesNotMatch(m.document.head.children[0].textContent,/\.vf-player/);
  }
});

test('a ready VidFast video uses Play even if a stale center button remains', () => {
  const m = make(true, {postMessage(){}}, false, 'player.vidfast.vc');
  const v = Object.assign(m.video(),{readyState:4});
  m.nodes.push(v);
  const button = vidFastButton('vf-center-play','Play',()=>assert.fail('stale button stole the remote command'));
  vidFastControls(m,'[data-vf-player]',[button]);
  m.window.__imMedia('play',true);
  assert.equal(v.paused,false);
  m.document.emit('playing',{target:v});
  assert.equal(m.document.documentElement.classList.contains('im-started'),true);
  m.nodes.length = 0;
  m.window.__imMedia('play',true);
});

test('startup handles one delayed provider mute but respects input, pause, replay and shadow controls', () => {
  for (const tv of [false,true]) {
    for (const reason of ['provider','tap','shadow','pause','replay']) {
      let port;
      const m = make(tv,{postMessage(data,origin,ports) {
        if (data.imStarted && ports?.length) port=ports[0];
      }});
      const v = Object.assign(m.video(),{readyState:4,paused:false,muted:true,volume:.32});
      m.nodes.push(v);
      m.document.emit('playing',{target:v});
      if (reason === 'shadow') {
        const control = el('button',{textContent:'Mute',closest:s=>s.startsWith('button,')?control:null});
        const host = el('x-control');
        m.window.emit('click',{isTrusted:true,target:host,composedPath:()=>[control,host]});
      }
      port.postMessage(true);
      assert.equal(v.muted,reason==='shadow');
      if (reason === 'tap') m.window.emit('pointerdown',{isTrusted:true,target:v});
      if (reason === 'pause') m.document.emit('pause',{target:v});
      if (reason === 'replay') m.document.emit('playing',{target:v});
      v.muted = true;
      v.volume = 0;
      port.postMessage('settled');
      assert.equal(v.muted,reason!=='provider',reason);
      assert.equal(v.volume,reason === 'provider' ? .32 : 0);
      v.muted = true;
      port.postMessage('settled');
      assert.equal(v.muted,true);
    }
  }
});

test('a browser that pauses on unmute keeps the episode playing and offers a manual sound action', async () => {
  for (const tv of [false,true]) {
    let allowed = false, muted = true;
    const m = make(tv,{postMessage(data,origin,ports) {
      if (data.imStarted) ports?.[0]?.postMessage(true);
    }});
    const v = Object.assign(m.video(),{readyState:4,paused:false,volume:.3});
    Object.defineProperty(v,'muted',{
      get(){return muted;},
      set(value){muted=value;if (!value && !allowed) this.paused=true;}
    });
    m.nodes.push(v);
    m.document.emit('playing',{target:v});
    await Promise.resolve();
    assert.equal(v.paused,false);
    assert.equal(v.muted,true);
    const prompt = m.document.body.children.find(el=>el.textContent?.includes('for sound'));
    assert.ok(prompt);
    let removed = false;
    prompt.remove = ()=>{removed=true;};
    allowed = true;
    if (tv) m.window.__imTvKey('ok',true);
    else prompt.onclick({stopPropagation(){}});
    assert.equal(removed,true);
    assert.equal(v.muted,false);
    assert.equal(v.volume,.3);
    assert.equal(v.paused,false);
  }
});

test('a nested first picture survives a fade but only the active branch can restore sound', () => {
  for (const tv of [false,true]) {
    for (const reason of ['visible','switch','pause','covered','mute','hidden','rival','expired']) {
      const reports = [];
      const wrapper = make(tv,{postMessage(data,origin,ports) {
        if (data.imStarted) reports.push(ports?.[0]);
      }},false,'embedwave.cc');
      let visible = false;
      const frame = el('iframe',{src:'https://player.example/video',checkVisibility:()=>visible,
        contentWindow:{postMessage(){}}});
      wrapper.nodes.push(frame);
      const leaf = make(tv,{postMessage(data,origin,ports) {
        wrapper.window.emit('message',{source:frame.contentWindow,data,ports});
      }});
      const v = Object.assign(leaf.video(),{muted:true,paused:false,readyState:4,volume:.4});
      leaf.nodes.push(v);
      leaf.document.emit('playing',{target:v});
      assert.deepEqual(reports,[]);
      if (reason === 'switch') frame.src += '?new';
      if (reason === 'pause') wrapper.window.emit('message',{source:frame.contentWindow,data:{imPlaying:false}});
      if (reason === 'rival') wrapper.nodes.unshift(wrapper.video());
      wrapper.advance(reason==='expired'?2600:900);
      visible = true;
      wrapper.advance(200);
      assert.equal(reports.length,['switch','pause','rival','expired'].includes(reason)?0:1,reason);
      if (reason === 'covered') visible = false;
      if (reason === 'hidden') wrapper.document.hidden = true;
      if (reason === 'mute') wrapper.window.emit('keydown',{isTrusted:true,key:'m',target:frame});
      reports[0]?.postMessage(true);
      assert.equal(v.muted,reason!=='visible',reason);
    }
  }
});

test('offscreen phone startup checks saved progress before writing the first visible time', () => {
  for(const reason of ['resume','seek','replace','further','late seek']) {
    const site=make(false,null,false,'intomovies.vercel.app',null,'?watch=movie-5',captionStorage());
    const outer=el('iframe',{src:'https://vidlink.pro/movie/5',contentWindow:{},closest:()=>({})});
    site.nodes.push(outer);
    let lookups=0,deliver;
    const report=(data,origin,ports)=>{
      const send=()=>site.window.emit('message',{source:outer.contentWindow,data,ports});
      if(ports?.length && data.imPosition!=null) {lookups++;deliver=send;}
      else send();
    };
    site.window.__imStartup={replyLanguage(_,port){port.close();},episodeCaptions:()=>null,started(){}};
    report({imPosition:1200,lengthSeconds:3600});
    const child=make(false,{postMessage:report},false,'vidlink.pro',[]);
    const v=Object.assign(child.video(),{currentSrc:'film',currentTime:0,duration:3600,paused:false,
      readyState:4,offscreen:true,isConnected:true});
    child.nodes.push(v);
    child.document.emit('playing',{target:v});
    child.paint();
    child.advance(12000);
    v.currentTime=reason==='further'?1300:12;
    if(reason==='seek') child.document.emit('seeked',{target:v});
    if(reason==='replace') v.currentSrc='other';
    v.reportIntersection(1);
    child.paint();
    child.document.emit('timeupdate',{target:v});
    if(reason==='seek'||reason==='replace') {
      assert.equal(lookups,0,reason);
      assert.equal(v.currentTime,12);
      continue;
    }
    assert.equal(lookups,1,reason);
    assert.equal(site.window.__imResumeTime('movie/5'),'20:00');
    if(reason==='late seek') {
      v.currentTime=40;
      child.document.emit('seeked',{target:v});
    }
    deliver();
    assert.equal(v.currentTime,reason==='late seek'?40:reason==='further'?1300:1200,reason);
  }
});

test('a nested startup fade preserves resume and captions only for the same visible stream', () => {
  for (const tv of [false,true]) for (const reason of ['short','long','switched','covered','paused','hidden','seek']) {
    const site = make(tv,null,false,'intomovies.vercel.app',null,'?watch=tv-5',captionStorage());
    const outer = el('iframe',{src:'https://embedwave.cc/embed/tv/5/1/1',contentWindow:{},closest:()=>({})});
    site.nodes.push(outer);
    const report = (data,origin,ports)=>site.window.emit('message',{source:outer.contentWindow,data,ports});
    site.window.__imStartup = {replyLanguage(_,port){port.close();},episodeCaptions:()=>({language:'es'}),started(){}};
    report({imPosition:97,lengthSeconds:300});
    const wrapper = make(tv,{postMessage:report},false,'embedwave.cc');
    let visible = false;
    const inner = el('iframe',{src:'https://player.example/watch',contentWindow:{postMessage(){}},checkVisibility:()=>visible});
    wrapper.nodes.push(inner);
    const leaf = make(tv,{postMessage(data,origin,ports) {
      wrapper.window.emit('message',{source:inner.contentWindow,data,ports});
    }});
    const v = Object.assign(leaf.video(),{currentSrc:'episode',currentTime:0,paused:false,readyState:4,
      textTracks:[{language:'en',mode:'showing'},{language:'es',mode:'disabled'}]});
    leaf.nodes.push(v);
    leaf.document.emit('playing',{target:v});
    const advance = ms=>{ wrapper.advance(ms); leaf.advance(ms); };
    advance(reason === 'short' ? 300 : reason === 'long' ? 2200 : 900);
    if (reason === 'switched') inner.src += '?next';
    if (reason === 'covered') {
      wrapper.nodes.unshift(wrapper.video());
      wrapper.document.elementsFromPoint = ()=>wrapper.nodes;
    }
    if (reason === 'paused') { v.pause(); leaf.document.emit('pause',{target:v}); }
    if (reason === 'hidden') wrapper.document.hidden = true;
    if (reason === 'seek') v.currentTime = 40;
    visible = true;
    if (reason === 'long') {
      // A timeupdate can reach the visible frame before the delayed request.
      v.currentTime = 2;
      leaf.document.emit('timeupdate',{target:v});
      assert.equal(site.window.__imResumeTime('tv/5/1/1'),'1:37');
    }
    advance(200);
    const resumed = reason === 'short' || reason === 'long';
    assert.equal(v.currentTime,resumed ? 97 : reason === 'seek' ? 40 : 0,reason);
    assert.equal(v.textTracks[1].mode,resumed || reason === 'seek' ? 'showing' : 'disabled',reason);
    if (resumed) {
      v.currentTime += 3;
      advance(500);
      leaf.document.emit('timeupdate',{target:v});
      assert.equal(site.window.__imResumeTime('tv/5/1/1'),'1:40');
    }
  }
});

test('only a started, visible episode ending at its duration reports completion once', () => {
  for (const tv of [false,true]) {
    for (const scenario of ['ok','paused','failed','hidden','short','replaced','early','unstarted']) {
      const reports = [];
      const m = make(tv, {postMessage:data=>reports.push(data)});
      const v = Object.assign(m.video(),{paused:false,readyState:4});
      m.nodes.push(v);
      if (scenario !== 'unstarted') m.document.emit('playing',{target:v});
      v.ended = true;
      v.currentTime = v.duration;
      if (scenario === 'short') v.duration = v.currentTime = 15;
      if (scenario === 'failed') v.error = {};
      if (scenario === 'early') v.currentTime = 100;
      if (scenario === 'hidden') m.document.hidden = true;
      if (scenario === 'replaced') m.nodes[0] = m.video();
      const event = scenario === 'paused' ? 'pause' : 'ended';
      m.document.emit(event,{target:v});
      m.document.emit(event,{target:v});
      assert.equal(reports.filter(d=>d.imEnded).length,scenario === 'ok' ? 1 : 0,scenario);
    }
  }
});

test('Android background pause cancels autoplay on the watch page, while a media pause does not', () => {
  const site = make(false,null,false,'intomovies.vercel.app'), states = [];
  site.window.__imStartup = {setPaused:value=>states.push(value)};
  site.window.__imMedia('pauseActive');
  assert.deepEqual(states,[]);
  site.window.__imMedia('pause');
  assert.deepEqual(states,[true]);
});

test('only active nested frames can carry and request the next episode’s subtitle preferences', () => {
  const prefs = {language:'spa',timing:0.5,vid:{'--sub-color':'rgba(255,255,0,1)'},wave:{Size:1}};
  const site = make(false);
  const relay = make(false,{postMessage:(data,origin,ports)=>site.window.emit('message',{source:relay.window,data,ports})});
  const outer = el('iframe',{contentWindow:relay.window});
  site.nodes.push(outer);
  const active = el('iframe',{contentWindow:{}}),old = el('iframe',{contentWindow:{}});
  relay.nodes.push(active,old);
  relay.document.fullscreenElement = active;
  let saved,reply;
  site.window.__imStartup = {ended(frame,value){assert.equal(frame,outer);saved=value;},episodeCaptions:()=>saved};
  const data = {imEnded:true,captions:{...prefs,at:1308,file:'movie.srt',cues:['text'],
    vid:{...prefs.vid,'--sub-url':'url(https://example.org/file)',opacity:'0'},wave:{Size:1,Edge:300}}};
  const send = frame=>relay.window.emit('message',{source:frame.contentWindow,data});
  send(old);
  assert.equal(saved,undefined);
  send(active);
  const request = frame=>relay.window.emit('message',{source:frame.contentWindow,data:{imEpisodeCaptions:true},
    ports:[{postMessage:value=>{reply=value;},close(){}}]});
  request(old);
  assert.equal(reply,undefined);
  request(active);
  assert.deepEqual(JSON.parse(JSON.stringify(reply)),prefs);
  site.window.__imStartup.updateCaptions = (frame,value)=>{assert.equal(frame,outer);saved=value;};
  const update = frame=>relay.window.emit('message',{source:frame.contentWindow,
    data:{imCaptionUpdate:{language:'off',timing:0,file:'file.srt'}}});
  update(old);
  assert.equal(saved.language,'spa');
  update(active);
  request(active);
  assert.deepEqual({...reply},{language:'off',timing:0});
});

test('only a loaded episode track is offered to the catalogue, without its URL, inactive files or markup', () => {
  for (const tv of [false,true]) {
    const sent=[];
    const {m,v}=cineTv(false,{postMessage(data,origin,ports) {
      if(data.imEpisodeCaptions) ports[0].postMessage(null);
      if(data.imSessionTrack) sent.push({data,origin});
    }},tv);
    m.location.href='https://cinesrc.st/embed/tv/8592?s=1&e=1';
    Object.assign(v,{currentSrc:'video',readyState:4,paused:false});
    const track={kind:'captions',mode:'disabled',language:'en',src:'private',
      cues:[{startTime:8,endTime:12,text:'<i>First line</i>'}]};
    v.textTracks=[{...track,mode:'hidden',language:'es'},track];
    m.document.emit('playing',{target:v});
    const tick=()=>{m.advance(500);m.document.emit('timeupdate',{target:v});};
    tick();
    assert.equal(sent.length,0);
    track.mode='showing';
    tick();
    tick();
    m.document.emit('change',{target:{type:'file',files:[{}]}});
    v.textTracks=[{...track,label:'example.srt'}];
    tick();
    assert.deepEqual(JSON.parse(JSON.stringify(sent)),[{data:{key:'tv/8592/1/1',
      imSessionTrack:{language:'en',duration:300,cues:[[8,12,'First line']]}},origin:'https://intomovies.vercel.app'}]);
  }
});

test('the catalogue returns temporary text only on the active VidSrc channel for the requested language', () => {
  const site=make(false,null,false,'intomovies.vercel.app');
  const file={language:'en',duration:300,cues:[[0,2,'One']]};
  const active=el('iframe',{contentWindow:{},src:'https://vidsrc.to/embed/tv/5/1/1'});
  site.nodes.push(active);
  let language='eng';
  site.window.__imStartup={episodeCaptions:()=>({language}),sessionTrack:()=>file};
  function ask(changes) {
    let reply;
    site.window.emit('message',{isTrusted:true,source:active.contentWindow,origin:'https://vidsrc.to',
      data:{imEpisodeCaptions:true,needSessionTrack:true},
      ports:[{postMessage:value=>{reply=value;},close(){}}],...changes});
    return reply?.sessionTrack;
  }
  assert.equal(ask({}),file);
  for(const changes of [{isTrusted:false},{origin:'https://others.example'},{source:{}},{data:{imEpisodeCaptions:true}}]) {
    assert.equal(ask(changes),undefined);
  }
  for(language of ['off','Spanish']) assert.equal(ask({}),undefined);
});

// Relaunch with a new catalogue and nested player. Only first-party storage
// survives, as when an Android WebView is destroyed and rebuilt.
function reopenCaptions(tv, store, path = 'tv/5/1/1', server = 'embedwave.cc', current = true) {
  const site = make(tv,null,false,'intomovies.vercel.app',null,'?watch=tv-5',store);
  const relay = make(tv,{postMessage:(data,origin,ports)=>site.window.emit('message',{source:relay.window,data,ports})});
  const frame = el('iframe',{src:'https://' + server + '/embed/' + path,contentWindow:relay.window,closest:()=>({})});
  const inner = el('iframe',{contentWindow:{}});
  site.nodes.push(frame);
  relay.nodes.push(inner);
  site.window.__imStartup = {
    updateCaptions:f=>current && f === frame,
    episodeCaptions:(f,defaults)=>current && f === frame && defaults()
  };
  const send = (data,ports)=>relay.window.emit('message',{source:inner.contentWindow,data,ports});
  return {
    change:(imCaptionUpdate,imCaptionEdits)=>send({imCaptionUpdate,imCaptionEdits}),
    clearHistory() {
      const controls = [el('button',{focus(){}}),el('button')];
      const heading = el('header',{after(){},style:{removeProperty(){}}});
      site.document.createElement = tag=>el(tag,{querySelectorAll:()=>controls,remove(){}});
      const button = el('button',{isConnected:true,
        matches:s=>s === '.clear-history-button',
        closest:s=>s === '.section-heading' ? heading : s.includes('.clear-history-button') ? button : null,
        click(){site.window.emit('click',{type:'click',target:button,preventDefault(){},stopImmediatePropagation(){}});}
      });
      button.click();
      controls[1].onclick();
      button.isConnected = false;
      site.advance(250);
    },
    removeHistory(id) {
      const poster = id ? {getAttribute:()=>'hist-'+id} : null;
      const button = {matches:()=>false,closest:()=>({querySelector:()=>poster}),isConnected:true};
      site.window.emit('click',{type:'click',target:{closest:s=>s.includes('.remove-button')?button:null}});
      button.isConnected = false;
      site.advance(250);
    },
    read() {
      let reply;
      send({imEpisodeCaptions:true},[{postMessage:value=>{reply=JSON.parse(JSON.stringify(value));},close(){}}]);
      return reply;
    }
  };
}

function captionStorage() {
  const data = new Map();
  return {getItem:key=>data.get(key),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
}

test('VidFast uses saved captions before English and the current episode before saved captions', () => {
  for (const tv of [false,true]) {
    const store = captionStorage();
    const src = 'https://player.vidfast.vc/tv/5/1/1';
    const language = value=>make(tv,null,false,'intomovies.vercel.app',null,'?watch=tv-5',store)
      .window.__imVidFastSub(src,value);
    assert.equal(language(),'en');
    reopenCaptions(tv,store).change({language:'French'},{language:true});
    assert.equal(language(),'fr');
    assert.equal(language('off'),'');
    reopenCaptions(tv,store).change({language:'off'},{language:true});
    assert.equal(language(),'');
    assert.equal(language('pt-BR'),'pt-BR');
  }
});

test('phone and TV relaunch restore Wave and VidSrc choices, with separate movie and series delays', () => {
  for (const tv of [false,true]) {
    const store = captionStorage();
    const style = {vid:{'--sub-scale':'1.5','--sub-color':'yellow'},wave:{Size:2,Background:1,edgeStyle:'Shadow',Lift:10}};
    const first = {language:'French',timing:-0.5,...style};
    reopenCaptions(tv,store).change(first,{language:true,timing:true,appearance:true});
    const vid = reopenCaptions(tv,store,'tv/5/2/3','vidsrc.to');
    assert.deepEqual(vid.read(),first);
    vid.change({language:'off',timing:0},{language:true});
    const film = reopenCaptions(tv,store,'movie/5');
    assert.deepEqual(film.read(),{language:'off',timing:0,...style});
    film.change({language:'English',timing:1.2},{timing:true});
    assert.deepEqual(reopenCaptions(tv,store,'movie/5','vidsrc.to').read(),{language:'off',timing:1.2,...style});
    const back = reopenCaptions(tv,store);
    assert.deepEqual(back.read(),{language:'off',timing:-0.5,...style});
    back.change({language:'spa',label:'Spanish',timing:0},{language:true,timing:true});
    assert.deepEqual(reopenCaptions(tv,store).read(),{language:'spa',label:'Spanish',timing:0,...style});
  }
});

test('removing a title clears its subtitle delay and leaves language and other titles alone', () => {
  const store = captionStorage();
  reopenCaptions(false,store).change({language:'off',timing:0.5},{language:true,timing:true});
  const film = reopenCaptions(false,store,'movie/5');
  film.change({timing:0.75},{timing:true});
  film.removeHistory('movie-5');
  assert.deepEqual(reopenCaptions(false,store,'movie/5').read(),{language:'off',timing:0});
  assert.deepEqual(reopenCaptions(false,store).read(),{language:'off',timing:0.5});
});

test('single history removal without a title ID never clears other sessions or adjustments', () => {
  for (const tv of [false,true]) {
    const store = captionStorage();
    const ids = [5,6];
    store.setItem('intomovies-history',JSON.stringify(ids.map(id=>({media:{id,media_type:'movie'}}))));
    store.setItem('im-playback-v1',JSON.stringify(ids.map(id=>['movie-'+id,{key:'movie/'+id,at:60,duration:300}])));
    for (const id of ids) reopenCaptions(tv,store,'movie/'+id).change({timing:id/10},{timing:true});
    const film = reopenCaptions(tv,store,'movie/5');
    film.removeHistory(null);
    assert.equal(JSON.parse(store.getItem('im-playback-v1')).length,2);
    assert.equal(JSON.parse(store.getItem('im-subtitles-v1')).timing.length,2);
    film.clearHistory();
    assert.equal(store.getItem('im-playback-v1'),undefined);
    assert.deepEqual(JSON.parse(store.getItem('im-subtitles-v1')).timing,[]);
  }
});

test('removing the final timing adjustment resets provider delay after restart without forgetting language', () => {
  for (const tv of [false,true]) for (const clearAll of [false,true]) {
    const store = captionStorage();
    const film = reopenCaptions(tv,store,'movie/5','cinesrc.st');
    film.change({language:'English',timing:1.2},{language:true,timing:true});
    assert.equal(film.read().timing,1.2);
    if (clearAll) film.clearHistory();
    else film.removeHistory('movie-5');
    assert.deepEqual(JSON.parse(store.getItem('im-subtitles-v1')).timing,[]);
    for (const server of ['cinesrc.st','vidsrc.to','embedwave.cc']) {
      assert.deepEqual(reopenCaptions(tv,store,'movie/12',server).read(),{language:'English',timing:0});
    }
    const other = reopenCaptions(tv,store,'movie/5','cinesrc.st');
    other.change({language:'off'},{language:true});
    assert.deepEqual(reopenCaptions(tv,store,'movie/5','cinesrc.st').read(),{language:'off',timing:0});
  }
});

test('provider defaults, unavailable languages and stale players cannot overwrite device choices', () => {
  const store = captionStorage();
  const player = reopenCaptions(false,store);
  const defaults = {language:'eng',label:'English',timing:0,vid:{'--sub-scale':'1'}};
  player.change(defaults);
  assert.equal(reopenCaptions(false,store).read(),null);
  player.change({...defaults,liftPx:45,opacity:0.5},{appearance:true});
  assert.deepEqual(reopenCaptions(false,store).read(),{vid:defaults.vid,liftPx:45,opacity:0.5});
  player.change({language:'spa',label:'Spanish'},{language:true});
  reopenCaptions(false,store,'movie/4','vidsrc.to').change(defaults);
  reopenCaptions(false,store,'movie/4','vidsrc.to',false).change(defaults,{language:true});
  const other = reopenCaptions(false,store,'movie/4','other.example');
  other.change(defaults,{language:true});
  assert.equal(other.read(),null);
  assert.equal(reopenCaptions(false,store).read().language,'spa');
});

test('subtitle storage handles malformed entries, blocked storage and the 40-title timing limit', () => {
  const store = captionStorage();
  store.setItem('im-subtitles-v1','{');
  assert.equal(reopenCaptions(true,store).read(),null);
  store.setItem('im-subtitles-v1',JSON.stringify({defaults:{language:'movie.srt',timing:1,vid:{'--sub-color':'url(example)'}},
    timing:[null,['tv-5',100],['movie-5','2']]}));
  assert.equal(reopenCaptions(true,store).read(),null);
  for (let i=1; i<=41; i++) reopenCaptions(true,store,'movie/'+i).change({timing:i},{timing:true});
  assert.equal(reopenCaptions(true,store,'movie/1').read().timing,0);
  assert.equal(reopenCaptions(true,store,'movie/2').read().timing,2);
  const blocked = reopenCaptions(false,{getItem(){throw Error();},setItem(){throw Error();}});
  blocked.change({language:'off'},{language:true});
  assert.deepEqual(blocked.read(),{language:'off'});
});

test('end reports follow the active nested frame and never a covered player', () => {
  const site = make(true), relay = make(true,{postMessage:data=>site.window.emit('message',{source:relay.window,data})});
  const top = el('iframe',{contentWindow:relay.window});
  const active = el('iframe',{contentWindow:{}}), old = el('iframe',{contentWindow:{}});
  site.nodes.push(top);
  relay.nodes.push(old,active);
  relay.document.fullscreenElement = active;
  const seen = [];
  site.window.__imStartup = {ended:frame=>seen.push(frame)};
  const send = frame => relay.window.emit('message',{source:frame.contentWindow,data:{imEnded:true}});
  send(old);
  assert.equal(seen.length,0);
  send(active);
  assert.deepEqual(seen,[top]);
});

function languagePlayer(tv, hostname) {
  const requests = [];
  const env = make(tv, {postMessage(data, origin, ports) {
    if (data.imLanguage) requests.push(ports[0]);
  }}, false, hostname);
  const film = env.video();
  film.paused = false;
  film.readyState = 4;
  env.nodes.push(film);
  return {...env, film, requests, start:() => env.document.emit('playing', {target:film})};
}

test('native audio and active subtitles start in the original language once, even after seeking', () => {
  for (const tv of [true, false]) {
    const {film, start, requests, advance} = languagePlayer(tv);
    const audio = film.audioTracks = [{language:'en',enabled:true},{language:'ja',enabled:false}];
    const cc = film.textTracks = [{label:'English',mode:'showing'},{label:'Japanese',mode:'disabled'}];
    start();
    requests[0].postMessage('ja');
    assert.deepEqual(audio.map(t=>t.enabled), [false,true]);
    assert.deepEqual(cc.map(t=>t.mode), ['disabled','showing']);
    audio[0].enabled = true;
    audio[1].enabled = false;
    cc[1].mode = 'disabled';
    start();
    advance(5000);
    assert.equal(requests.length,1);
    assert.equal(audio[0].enabled,true);
    assert.ok(cc.every(t=>t.mode === 'disabled'));
  }
});

test('late language results respect independent audio and subtitle changes and video replacement', () => {
  for (const change of ['audio','cc','source']) {
    const {film, start, requests} = languagePlayer(true);
    const audio = film.audioTracks = [{language:'fr',enabled:true},{language:'en'},{language:'es'}];
    const cc = film.textTracks = [{language:'fr',mode:'showing'},{language:'en',mode:'disabled'}];
    start();
    if (change === 'source') film.currentSrc = 'different';
    if (change === 'audio') { audio[0].enabled = false; audio[2].enabled = true; }
    if (change === 'cc') cc[0].mode = 'disabled';
    requests[0].postMessage('en');
    assert.equal(audio.find(t=>t.enabled).language, {audio:'es',cc:'en',source:'fr'}[change]);
    assert.equal(cc[1].mode, change === 'audio' ? 'showing' : 'disabled');
  }
});

test('an early subtitle list cannot prevent a later audio default or undo a CC change', () => {
  const {film, window, start, requests, advance} = languagePlayer(true);
  const cc = film.textTracks = [{language:'fr',mode:'showing'},{language:'en',mode:'disabled'}];
  window.emit('loadedmetadata',{target:film});
  requests[0].postMessage('en');
  assert.equal(cc[1].mode,'showing');
  cc[1].mode = 'disabled';
  start();
  const audio = film.audioTracks = [{language:'fr',enabled:true},{language:'en'}];
  advance(1200);
  requests[1].postMessage('en');
  assert.equal(audio[1].enabled,true);
  assert.equal(cc[1].mode,'disabled');
  start();
  advance(5000);
  assert.equal(requests.length,2);
});

test('CineSrc keeps its own caption preference while audio follows the title', () => {
  const {film, start, requests} = languagePlayer(true, 'cinesrc.st');
  film.textTracks = [{language:'es',mode:'showing'},{language:'en',mode:'disabled'}];
  film.audioTracks = [{language:'fr',enabled:true},{language:'en'}];
  start();
  requests[0].postMessage('en');
  assert.equal(film.audioTracks[1].enabled,true);
  assert.equal(film.textTracks[0].mode,'showing');
});

test('late JW audio uses the visible player and leaves disabled captions off', () => {
  const {film, window, start, advance, requests} = languagePlayer(true);
  const box = el('div',{id:'movie'});
  film.closest = s => s === '.jwplayer' ? box : null;
  const selections = [];
  const api = {getContainer:()=>box, getAudioTracks:()=>[{name:'French'},{name:'Original'}],
    getCurrentAudioTrack:()=>0, setCurrentAudioTrack:i=>selections.push(i),
    getCaptionsList:()=>[{id:'off'},{id:'en',language:'en'}],
    getCurrentCaptions:()=>0, setCurrentCaptions:()=>selections.push('cc')};
  start();
  window.jwplayer = id => id === 'movie' ? api : null;
  advance(1300);
  requests[0].postMessage('en');
  assert.deepEqual(selections,[1]);
});

test('Wave reports a different dub once after startup, without guessing from subtitle labels', () => {
  for (const label of ['French dub...', 'English dub...', 'Russian sub : 720p']) {
    const {film, document, requests, start, advance} = languagePlayer(true, 'web.nxsha.app');
    document.querySelector = s => s.includes('lucide-video') ? {closest:()=>({textContent:label})} : null;
    start();
    const reports = [];
    if (requests[0]) {
      requests[0].onmessage = e => reports.push(e.data);
      requests[0].postMessage('en');
    }
    assert.deepEqual(reports, []);
    advance(1200);
    start();
    advance(3000);
    assert.deepEqual(reports, label.startsWith('French') ? ['missing'] : []);
    assert.equal(film.paused,false);
  }
});

test('a late original track, manual change, unknown audio or pause prevents switching', () => {
  for (const action of ['late','manual','unknown','pause','foreign']) {
    const {film, requests, start, advance} = languagePlayer(false);
    const audio = film.audioTracks = [{language:'fr',enabled:true},{language:'ru',enabled:false}];
    if (action === 'unknown') audio[1].language = 'und';
    start();
    const reports = [];
    requests[0].onmessage = e => reports.push(e.data);
    requests[0].postMessage('ja');
    if (action === 'late') audio.push({language:'ja',enabled:false});
    if (action === 'manual') {audio[0].enabled = false; audio[1].enabled = true;}
    if (action === 'pause') film.paused = true;
    advance(1300);
    assert.deepEqual(reports, action === 'foreign' ? ['missing'] : []);
    if (action === 'late') assert.equal(audio[2].enabled,true);
    if (action === 'manual') assert.equal(audio[1].enabled,true);
  }
});

test('TV crosses one small buffer gap and stops retrying until playback advances', () => {
  const {advance, film, emit, document} = bufferingTv();
  advance(11999);
  assert.equal(film.currentTime, 60);
  emit('stalled');
  advance(2);
  assert.ok(film.currentTime > 60.2 && film.currentTime < 60.3);
  const retried = film.currentTime;
  emit('waiting');
  advance(11000);
  assert.match(document.body.children.at(-1).textContent, /server/i);
  emit('waiting');
  advance(25000);
  assert.equal(film.currentTime, retried);
});

test('TV stall recovery respects progress, pause, exit, source changes and hidden players', () => {
  for (const cancel of [
    e => { e.film.currentTime = 66; e.emit('timeupdate'); },
    e => { e.film.pause(); e.emit('pause'); },
    e => e.window.__imFs(false),
    e => { e.film.currentSrc = 'another-episode'; },
    e => { e.film.checkVisibility = () => false; },
    e => { e.film.seeking = true; }
  ]) {
    const e = bufferingTv();
    cancel(e);
    const position = e.film.currentTime;
    e.advance(25000);
    assert.equal(e.film.currentTime, position);
    assert.equal(e.document.body.children.length, 0);
  }
});

test('phone inline playback retries a seekable stream once at the same position without skipping a scene', () => {
  for (const offscreen of [false, true]) {
    const e = make(false, {postMessage(data, origin, ports) {
      if (data.imStallCheck) ports[0].postMessage(true);
    }});
    const v = e.video();
    v.paused = false;
    v.offscreen = offscreen;
    v.buffered = {length:1, start:()=>75, end:()=>90};
    v.seekable = {length:1, start:()=>0, end:()=>300};
    v.readyState = 2;
    const seeks = [];
    Object.defineProperty(v, 'currentTime', {get:()=>60, set:t=>seeks.push(t)});
    e.nodes.push(v);
    e.document.emit('waiting', {target:v});
    // A nested provider asks its parent to confirm fullscreen several times at startup.
    e.window.emit('message', {source:e.window.parent, data:{imFs:false}});
    e.advance(13000);
    e.document.emit('waiting', {target:v});
    e.advance(16000);
    assert.deepEqual(seeks, offscreen ? [] : [60]);
    if (offscreen) assert.equal(e.document.body.children.length, 0);
    else assert.match(e.document.body.children.at(-1).textContent, /1:00.*another server/);
  }
});

test('a phone stall clears as soon as playback advances or enters PiP', () => {
  for (const pip of [false, true]) {
    const e = pipFixture();
    const v = e.mount(e.video());
    v.paused = false;
    v.buffered = {length:1, start:()=>60.2, end:()=>80};
    e.document.emit('waiting', {target:v});
    if (pip) e.window.__imPip('inline');
    else {
      v.currentTime = 62;
      v.emit('timeupdate');
      v.currentTime = 60;
    }
    e.advance(25000);
    assert.equal(v.currentTime, 60);
    assert.equal(e.document.body.children.length, 0);
  }
});

test('a single clipped video with wrapper controls cannot keep Home armed', () => {
  const e = pipFixture(), film = e.mount(e.video());
  film.style.pointerEvents = 'none';
  film.style.setProperty = (key,value) => { film.style.pointerEvents = value; };
  film.getAttribute = () => 'pointer-events:none';
  film.setAttribute = () => { film.style.pointerEvents = 'none'; };
  let clipped = false;
  e.document.elementsFromPoint = () => clipped || film.style.pointerEvents === 'none' ? [] : [film];
  film.play();
  e.document.emit('playing', {target:film});
  clipped = true;
  film.reportIntersection(0);
  e.paint();
  assert.deepEqual(e.reports, ['playing','idle']);
  assert.equal(film.style.pointerEvents, 'none');
});

test('Home waits for a frame before initial playback and after a source reset', () => {
  const e = pipFixture(), v = e.mount(e.video());
  const emit = type => e.document.emit(type, {type,target:v});
  v.readyState = 0;
  v.play();
  emit('play');
  e.changeStyle(v);
  v.readyState = 1;
  emit('seeked');
  assert.deepEqual(e.reports, []);
  v.readyState = 4;
  emit('playing');
  v.readyState = 1;
  e.changeStyle(v);
  assert.deepEqual(e.reports, ['playing']);
  v.readyState = 0;
  emit('emptied');
  emit('play');
  assert.deepEqual(e.reports, ['playing','idle']);
});

test('page PiP follows active watch playback and excludes previews, pause and ended media', () => {
  const {document, video, mount, reports, nodes} = pipFixture();
  const preview = mount(video(), false);
  preview.play();
  document.emit('playing', {target:preview});
  assert.deepEqual(reports, []);
  nodes.pop();
  const film = mount(video());
  film.play();
  document.emit('playing', {target:film});
  film.pause();
  document.emit('pause', {target:film});
  film.play();
  document.emit('playing', {target:film});
  film.ended = true;
  document.emit('ended', {target:film});
  assert.deepEqual(reports, ['playing','idle','playing','idle']);
});

test('phone episode fullscreen offers PiP only while the replacement frame plays', () => {
  const {document,window,mount,reports,nodes}=pipFixture();
  const frame=()=>mount(el('iframe',{contentWindow:{postMessage(){}}}));
  const playing=(f,imPlaying)=>window.emit('message',{source:f.contentWindow,data:{imPlaying}});
  const original=frame();
  playing(original,true);
  window.__imFs(true);
  assert.deepEqual(reports,['playing','idle']);
  playing(original,false);
  document.documentElement.classList.add('im-phone-fullscreen');
  nodes.pop().isConnected=false;
  window.__imFs(true);
  assert.deepEqual(reports,['playing','idle']);
  const next=frame();
  window.__imFs(true);
  playing(original,true);
  assert.deepEqual(reports,['playing','idle']);
  playing(next,true);
  playing(next,false);
  assert.deepEqual(reports,['playing','idle','playing','idle']);
});

test('page PiP isolates the active frame, restores scroll and clears temporary styles', () => {
  const {window, mount, reports, styles} = pipFixture();
  const received = [];
  const film = mount(el('iframe', {contentWindow:{postMessage:m=>received.push(m.imPip)}}));
  const hidden = mount(el('iframe', {checkVisibility:()=>false, contentWindow:{postMessage(){}}}));
  const playing = f => window.emit('message', {source:f.contentWindow, data:{imPlaying:true}});
  playing(hidden);
  assert.deepEqual(reports, []);
  playing(film);
  assert.deepEqual(reports, ['playing']);
  window.__imPip('inline');
  assert.ok(film.attrs.has('data-im-pip-media'));
  assert.equal(hidden.attrs.size, 0);
  assert.match([...styles][0].textContent, /position:fixed/);
  window.scrollY = 0;
  window.__imPip('off');
  assert.equal(window.scrollY, 145);
  assert.equal(film.attrs.size, 0);
  assert.equal(styles.size, 0);
  assert.deepEqual(received, ['inline','off']);
});

test('style changes disarm Home and move inline PiP from a retained player to its replacement', () => {
  const e = pipFixture();
  const a = e.mount(e.video()), b = e.mount(e.video());
  let front = a;
  for (const v of [a,b]) {
    v.checkVisibility = () => v === front;
    v.play();
  }
  e.document.emit('playing', {target:a});
  front = null;
  e.changeStyle(a);
  assert.deepEqual(e.reports, ['playing','idle']);
  front = a;
  e.changeStyle(a);
  e.window.__imPip('inline');
  assert.ok(a.attrs.has('data-im-pip-media'));
  front = b;
  e.changeStyle(a);
  assert.equal(a.attrs.size, 0);
  assert.ok(b.attrs.has('data-im-pip-media'));
});

test('an unchanged class in a mutation batch cannot mask a visibility change on the same frame', () => {
  const e = pipFixture();
  const frame = e.mount(el('iframe', {contentWindow:{postMessage(){}}}));
  e.window.emit('message', {source:frame.contentWindow, data:{imPlaying:true}});
  e.paint();
  frame.getAttribute = name => name === 'class' ? 'film' : 'visibility:hidden';
  frame.checkVisibility = () => false;
  e.changeStyle(frame, [{type:'attributes', attributeName:'class', oldValue:'film', target:frame}]);
  assert.deepEqual(e.reports, ['playing','idle']);
});

test('Home readiness follows the final painted state after a provider fades out and back in', () => {
  const e = pipFixture(), v = e.mount(e.video());
  v.play();
  e.document.emit('playing', {target:v});
  e.changeStyle(v);
  v.checkVisibility = () => false;
  e.document.emit('transitionend', {target:v});
  e.paint();
  v.checkVisibility = () => true;
  e.document.emit('animationend', {target:v});
  e.paint();
  assert.deepEqual(e.reports, ['playing','idle','playing']);
});

test('layout shifts outside the player disarm and restore Home without a scroll event', () => {
  const e = pipFixture(), v = e.mount(e.video());
  let y = 100;
  v.getBoundingClientRect = () => ({left:0,right:360,top:y,bottom:y+200});
  v.play();
  e.document.emit('playing', {target:v});
  e.paint();
  y = 1200;
  v.reportIntersection(0);
  e.paint();
  y = 100;
  v.reportIntersection(1);
  e.paint();
  assert.deepEqual(e.reports, ['playing','idle','playing']);
});

test('a film starting below the embedded viewport becomes eligible when a spacer collapses', () => {
  const top = pipFixture();
  const frame = top.mount(el('iframe', {contentWindow:{postMessage(){}}}));
  const child = pipFixture({postMessage:data=>top.window.emit('message', {data,source:frame.contentWindow})});
  child.advance(4000);
  const v = child.mount(child.video());
  let y = 1200;
  v.getBoundingClientRect = () => ({left:0,right:360,top:y,bottom:y+300});
  v.play();
  child.document.emit('playing', {target:v});
  child.paint();
  assert.deepEqual(top.reports, []);
  y = 0;
  v.reportIntersection(1);
  child.paint();
  assert.deepEqual(top.reports, ['playing']);
});

test('a visible frame with the actual film clipped by its parent disarms Home', () => {
  const top = pipFixture();
  const frame = top.mount(el('iframe', {contentWindow:{postMessage(){}}}));
  const child = pipFixture({postMessage:data=>top.window.emit('message', {data,source:frame.contentWindow})});
  const v = child.mount(child.video());
  v.play();
  child.document.emit('playing', {target:v});
  child.paint();
  for (const ratio of [0,0.25]) {
    v.reportIntersection(ratio);
    child.paint();
  }
  assert.deepEqual(top.reports, ['playing','idle','playing']);
});

test('scrolling inside an embedded server changes Home readiness even when its outer frame stays put', () => {
  const top = pipFixture();
  const frame = top.mount(el('iframe', {contentWindow:{postMessage(){}}}));
  const child = pipFixture({postMessage:data=>top.window.emit('message', {data,source:frame.contentWindow})});
  const v = child.mount(child.video());
  let y = 0;
  v.getBoundingClientRect = () => ({left:0,right:360,top:y,bottom:y+300});
  child.advance(4000);
  v.play();
  child.document.emit('playing', {target:v});
  child.paint();
  for (y of [-400,0]) {
    child.window.emit('scroll', {});
    child.paint();
  }
  assert.deepEqual(top.reports, ['playing','idle','playing']);
});

test('a nested pause during a seek and source reset disarm Home after startup', () => {
  const e = pipFixture();
  const frame = e.mount(el('iframe', {contentWindow:{postMessage(){}}}));
  const child = make(false, {postMessage:data=>e.window.emit('message', {data,source:frame.contentWindow})});
  const v = child.video();
  child.nodes.push(v);
  child.advance(4000);
  const emit = name => child.document.emit(name, {target:v});
  v.play(); emit('playing');
  v.seeking = true; v.pause(); emit('pause');
  v.seeking = false; emit('seeked');
  v.play(); emit('playing'); emit('seeked');
  v.pause(); emit('emptied');
  assert.deepEqual(e.reports, ['playing','idle','playing','idle']);
});

test('the first playing report from a smaller sibling frame enables Home after startup', () => {
  const e = pipFixture();
  const auxiliary = e.mount(el('iframe', {contentWindow:{postMessage(){}},
    getBoundingClientRect:()=>({left:0,right:400,top:0,bottom:210})}));
  const film = e.mount(el('iframe', {contentWindow:{postMessage(){}},
    getBoundingClientRect:()=>({left:0,right:300,top:220,bottom:400})}));
  e.document.elementsFromPoint = (x,y) => y < 210 ? [auxiliary] : [film];
  const report = (source, imPlaying) => e.window.emit('message', {source:source.contentWindow,data:{imPlaying}});
  report(auxiliary, false);
  report(film, false);
  e.paint();
  report(film, true);
  assert.deepEqual(e.reports, ['playing']);
  report(auxiliary, true);
  report(auxiliary, false);
  assert.deepEqual(e.reports, ['playing']);
  report(film, false);
  assert.deepEqual(e.reports, ['playing','idle']);
});

test('a larger preview cannot suppress watch-page playback or disarm PiP after a seek', () => {
  const e = pipFixture();
  e.mount(e.video(), false);
  const film = e.mount(e.video());
  film.getBoundingClientRect = () => ({left:0,right:360,top:0,bottom:210});
  film.play();
  e.document.emit('playing', {target:film});
  assert.deepEqual(e.reports, ['playing']);
  e.changeStyle(film);
  e.document.emit('seeked', {target:film});
  assert.deepEqual(e.reports, ['playing']);
  film.pause();
  e.document.emit('pause', {target:film});
  assert.deepEqual(e.reports, ['playing','idle']);
});

for (const top of [185, 250]) test('a separate idle frame cannot steal PiP after viewport shrink at y=' + top, () => {
  const states = [];
  const e = pipFixture({postMessage(data) {
    if (typeof data.imPlaying === 'boolean') states.push(data.imPlaying);
  }});
  const film = e.mount(e.video());
  film.getBoundingClientRect = () => ({left:0,right:360,top,bottom:top+200});
  const aux = e.mount(el('iframe', {contentWindow:{postMessage(){}},
    getBoundingClientRect:()=>({left:0,right:320,top:0,bottom:50})}));
  e.document.elementsFromPoint = (x,y) => y < 50 ? [aux] : [film];
  film.play();
  e.document.emit('playing', {target:film});
  e.window.innerHeight = 190;
  e.window.emit('resize', {});
  e.paint();
  assert.equal(states.at(-1), top < 190);
  e.window.emit('message', {source:e.window.parent, data:{imPip:'inline'}});
  assert.ok(film.attrs.has('data-im-pip-media'));
  assert.equal(aux.attrs.size, 0);
});

test('retained server switch stays visible when PiP shrinks past the original player', () => {
  const e = pipFixture();
  const a = e.mount(e.video()), b = e.mount(e.video());
  let front = a;
  for (const v of [a,b]) {
    v.checkVisibility = () => v === front;
    v.getBoundingClientRect = () => ({left:0,right:360,top:250,bottom:450});
    v.play();
  }
  e.document.emit('playing', {target:a});
  e.window.innerHeight = 190;
  e.window.__imPip('inline');
  assert.ok(a.attrs.has('data-im-pip-media'));
  front = b;
  e.changeStyle(a);
  assert.ok(b.attrs.has('data-im-pip-media'));
  assert.equal(a.attrs.size, 0);
});

test('custom view transitions inside PiP update the layout without losing captions or scroll', () => {
  const e = pipFixture(), v = e.mount(e.video());
  v.play();
  e.window.__imFs(true);
  e.window.__imPip('fullscreen');
  e.window.__imFs(false);
  assert.ok(v.attrs.has('data-im-pip-media'));
  e.window.scrollY = 0;
  e.window.__imFs(true);
  assert.equal(v.attrs.size, 0);
  assert.match([...e.styles][0].textContent, /video::cue/);
  e.window.__imPip('off');
  assert.equal(e.window.scrollY, 145);
  assert.equal(e.styles.size, 0);
});

test('each ancestor must approve the stalled player before the seek and again before the warning', () => {
  for (const tv of [false,true]) for (const switchAt of [0,1,2]) {
    const outer = make(tv);
    outer.window.__imFs(true);
    function embed(parent) {
      const frame = el('iframe', {contentWindow:{postMessage(){}}});
      parent.nodes.push(frame);
      return make(tv, {postMessage(data, origin, ports) {
        if (data.imStallCheck) parent.window.emit('message', {data,ports,source:frame.contentWindow});
      }});
    }
    const leaf = embed(embed(outer));
    const v = leaf.video();
    leaf.nodes.push(v);
    v.play();
    v.buffered = {length:1, start:()=>60.2, end:()=>80};
    const cover = () => outer.nodes.unshift(el('iframe', {contentWindow:{}}));
    leaf.document.emit('waiting', {target:v});
    if (switchAt === 0) cover();
    leaf.advance(13000);
    assert.equal(v.currentTime > 60, switchAt !== 0);
    if (switchAt === 1) cover();
    leaf.advance(10000);
    assert.equal(leaf.document.body.children.length, switchAt === 2 ? 1 : 0);
  }
});

test('only parent can hide embedded captions and PiP never changes the selected tracks', () => {
  const parent = {postMessage(){}};
  const {window, styles, mount, video} = pipFixture(parent);
  const film = mount(video());
  film.textTracks = [{mode:'showing'},{mode:'disabled'}];
  const send = (source, imPip) => window.emit('message', {source, data:{imPip}});
  send({}, 'fullscreen');
  assert.equal(styles.size, 0);
  for (const mode of ['fullscreen','inline','fullscreen']) {
    send(parent, mode);
    const css = [...styles][0].textContent;
    assert.match(css, /video::cue/);
    assert.match(css, /jw-captions/);
    for (const layer of ['.im-vid-language','.art-subtitle','.jw-subs','[data-media-captions]']) {
      assert.ok(css.includes(layer), mode + ' hides ' + layer);
    }
    assert.equal(css.includes('position:fixed'), mode === 'inline');
    assert.deepEqual(film.textTracks.map(t=>t.mode), ['showing','disabled']);
    send(parent, 'off');
    assert.equal(styles.size, 0);
    assert.equal(film.attrs.size, 0);
  }
});

test('embedded phone and TV fullscreen survive the watch page handler, while exits and site toggles propagate', () => {
  const site = 'intomovies.vercel.app';
  const frame = el('iframe', {closest: s => s === '.player' ? {} : null});
  function reachesPage(env, target, webkit = false) {
    const key = webkit ? 'webkitFullscreenElement' : 'fullscreenElement';
    env.document[key] = target;
    let propagated = true;
    env.window.emit(webkit ? 'webkitfullscreenchange' : 'fullscreenchange',
      {stopPropagation(){ propagated = false; }});
    env.document[key] = null;
    return propagated;
  }
  for (const tv of [false, true]) {
    const main = make(tv, null, false, site);
    for (const webkit of [false, true]) {
      assert.equal(reachesPage(main, frame, webkit), false);
      assert.equal(reachesPage(main, null, webkit), true);
    }
    assert.equal(reachesPage(main, el('iframe')), true);
    assert.equal(reachesPage(main, el('section')), true);
    assert.equal(reachesPage(make(tv, main.window, false, site), frame), true);
    assert.equal(reachesPage(make(tv, main.window), frame), true);
  }
});

test('CineSrc closes only after a phone viewer picks a track, a single language or Off', () => {
  const {document, advance} = make(false, null, false, 'cinesrc.st');
  const events = [];
  const menu = el('div', {dispatchEvent(e) { events.push([e.type, e.key, e.bubbles]); }});
  let hidden = false;
  const panel = el('div', {querySelector:s => s === 'input[type="file"]' ? {} : null});
  const list = menu.appendChild(el('div', {parentElement:panel}));
  function tap(kind) {
    const parentElement = kind === 'language' ? list : {parentElement:list};
    const button = list.appendChild(el('button', {
      isConnected:true, parentElement,
      closest(s) {
        if (s === 'button') return this;
        if (s === '.notflix-settings-menu') return menu;
        if (s === '[data-lenis-prevent]') return list;
        return hidden && s.includes('[inert]') ? panel : null;
      },
      matches:() => kind === 'track',
      querySelector:() => kind === 'track' ? {} : null
    }));
    document.emit('click', {composedPath:() => [button]});
    return button;
  }
  tap('language');
  hidden = true; // The player switched panels to show multiple tracks.
  advance(1);
  hidden = false;
  tap('vote');
  tap('track').isConnected = false;
  advance(1);
  assert.deepEqual(events, []);
  tap('track');
  assert.deepEqual(events, []); // The player's own click handler gets to apply it first.
  advance(1);
  tap('language');
  advance(1);
  assert.deepEqual(events, [['keydown','Escape',true], ['keydown','Escape',true]]);
});

test('JW and Plyr phone menus close once for captions and leave unrelated settings alone', () => {
  for (const jw of [false, true]) {
    const {document, advance} = make(false);
    let open = true, captions = false, clicks = 0;
    const menu = el('div', {isConnected:true, querySelector(s) {
      if (!open || !s.includes('aria-expanded="true"')) return null;
      if (!s.includes(jw ? '.jw-settings-close' : 'data-plyr="settings"')) return null;
      return {click(){ clicks++; open = false; }};
    }});
    const button = el('button', {
      getAttribute:key => key === 'role' ? 'menuitemradio' : null,
      matches:s => jw && captions && s.includes('.jw-settings-submenu-captions'),
      closest(s) {
        if (s === 'button') return this;
        if (s === (jw ? '.jw-settings-menu' : '.plyr__menu')) return menu;
        return !jw && captions && s === '[id$="-captions"]' ? {} : null;
      }
    });
    const tap = () => document.emit('click', {target:button});
    tap();
    advance(1);
    assert.equal(clicks, 0);
    captions = true;
    tap();
    open = false; // Already closed by the player.
    advance(1);
    assert.equal(clicks, 0);
    open = true;
    tap();
    advance(1);
    assert.equal(clicks, 1);
  }
});

test('phone suggestions survive a cramped viewport but never reopen after dismissal', () => {
  const {document,window} = make(false, null, true);
  document.activeElement.emit('input', {});
  const list = document.body.children.find(e => e.className === 'im-phone-suggest');
  const viewport = window.visualViewport;
  const open = () => list.classList.contains('open');
  function resize(height) { viewport.height = height; viewport.emit('resize'); }
  assert.equal(open(), false);
  resize(360);
  assert.equal(open(), true);
  assert.equal(list.children[0].children[0].textContent, 'Matrix');
  resize(100);
  assert.equal(open(), false);
  resize(360);
  assert.equal(open(), true);
  window.emit('scroll');
  resize(360);
  assert.equal(open(), false);
});

test('phone Back cancels a pending poster click after the search menu closed', () => {
  const {window,advance}=make(false,null,true);
  let cancelled=false;
  window.__imSearch.cancelPoster=()=>{cancelled=true;};
  assert.equal(window.__imCancelPhoneSearch(),false);
  advance(700);
  assert.equal(cancelled,true);
});

test('phone Back closes typed suggestions once and retains the current query', () => {
  const {document,window} = make(false, null, true);
  const input = document.activeElement;
  window.visualViewport.height = 360;
  input.emit('input', {});
  const list = document.body.children.find(e => e.className === 'im-phone-suggest');
  assert.equal(list.classList.contains('open'), true);
  assert.equal(window.__imCancelPhoneSearch(), true);
  window.visualViewport.emit('resize');
  assert.equal(list.classList.contains('open'), false);
  assert.equal(input.value, 'Matrix');
  assert.equal(window.__imCancelPhoneSearch(), false);
});

function phoneDraft(height) {
  const {document,window,advance,location} = make(false, null, true);
  window.visualViewport.height = height;
  window.__imSearch.cancelPoster = () => {};
  const input = document.activeElement;
  input.blur = () => {};
  const box = document.querySelector('.header-tools').querySelector('.search-box');
  let draft = null;
  box.querySelector = s => s === '.im-phone-draft' ? draft : input;
  box.insertBefore = node => {
    node.classList.add('im-phone-draft');
    draft = Object.assign(node, {dataset:{}, isConnected:true, closest:() => box,
      remove() { this.isConnected = false; draft = null; }});
  };
  document.querySelector = s => s === '.header-tools .search-box' ? box :
    s === '.search-box .im-phone-draft' ? draft : null;
  return {document,window,advance,location,input,box};
}

test('phone Back discards the voice draft even without visible suggestions or after row focus', () => {
  for (const height of [100, 360]) {
    const {document,window,advance,input,box} = phoneDraft(height);
    assert.equal(window.__imVoiceSearch('Arrival', []), true);
    const list = document.body.children.find(e => e.className === 'im-phone-suggest');
    if (height === 360) list.children[0].focus();
    assert.equal(window.__imCancelPhoneSearch(), true);
    advance(150);
    assert.equal(box.querySelector('.im-phone-draft'), null);
    assert.equal(box.classList.contains('im-drafting'), false);
    assert.equal(input.value, 'Matrix');
    assert.equal(list.classList.contains('open'), false);
    assert.equal(window.__imCancelPhoneSearch(), false);
  }
});

test('phone same-text search leaves watch for a different Dune or Enter, but not blur or the current film', () => {
  for (const action of ['remake','Enter','blur','current']) {
    const {document,window,advance,location,input} = phoneDraft(360);
    input.value = 'Dune';
    location.search = '?watch=movie-438631';
    window.location = {href:'https://intomovies.vercel.app/' + location.search};
    const actions = [];
    window.history = {length:2,state:{intomoviesWatch:true},back(){actions.push('back');}};
    const back = el('button', {
      closest:s=>s==='.watch-page .back-button'?back:null,
      click(){window.emit('click',{target:this,preventDefault(){},stopImmediatePropagation(){}});}
    });
    const select = document.querySelector;
    document.querySelector = s => s === '.watch-page' ? {} :
      s === '.watch-page .back-button' ? back : select(s);
    const choice = {title:'Dune',focusKey:action==='current'?'movie-438631':'movie-841'};
    window.__imSearch.schedule = (_text,_guesses,render) => render([choice]);
    window.__imSearch.followSelection = it => actions.push(it.focusKey);
    input.focus();
    if (action === 'blur') document.createElement('div').focus();
    else if (action === 'Enter') document.activeElement.emit('keydown',{key:'Enter',preventDefault(){}});
    else document.body.children.find(e => e.className === 'im-phone-suggest').children[0].emit('click');
    advance(200);
    assert.equal(input.value, 'Dune');
    assert.deepEqual(actions, action === 'remake' ? ['back','movie-841'] : action === 'Enter' ? ['back'] : [], action);
  }
});

test('phone keyboard focus can move into suggestions and out without a stale blur closing the list', () => {
  const {document,window,advance} = make(false, null, true);
  window.visualViewport.height = 360;
  const input = document.activeElement;
  input.emit('input', {});
  const list = document.body.children.find(e => e.className === 'im-phone-suggest');
  const row = list.children[0];
  row.focus();
  advance(150);
  assert.equal(list.classList.contains('open'), true);
  input.focus();
  input.emit('keydown', {key:'ArrowDown',keyCode:229,preventDefault:assert.fail});
  assert.equal(document.activeElement, input);
  input.emit('keydown', {key:'ArrowDown',preventDefault(){}});
  advance(150);
  assert.equal(document.activeElement, row);
  assert.equal(list.classList.contains('open'), true);
  document.createElement('button').focus();
  advance(150);
  assert.equal(list.classList.contains('open'), false);
});

for (const direction of ['ArrowUp', 'ArrowDown']) {
  test(`phone keyboard shows late matches on ${direction} without replacing the focused result`, () => {
    const {document,window,advance} = make(false, null, true);
    window.visualViewport.height = 360;
    const input = document.activeElement;
    let publish;
    window.__imSearch.schedule = (text,guesses,render) => { publish = render; };
    input.emit('input', {});
    publish([{title:'Matrix Reloaded'}]);
    const list = document.body.children.find(e => e.className === 'im-phone-suggest');
    const key = key => document.activeElement.emit('keydown', {key,preventDefault(){}});
    key('ArrowDown');
    const focused = document.activeElement;
    publish([{title:'The Matrix'}]);
    advance(150);
    assert.equal(document.activeElement, focused);
    assert.equal(list.children[0], focused);
    key(direction);
    advance(150);
    assert.equal(list.children[0].children[0].textContent,'The Matrix');
    assert.equal(document.activeElement, direction === 'ArrowUp' ? input : list.children[0]);
    assert.equal(list.classList.contains('open'),true);
  });
}

function doubleTap(m, v) {
  for (let i = 0; i < 2; i++) {
    m.document.emit('touchstart', {touches:[{clientX:1500,clientY:500}], composedPath:() => [v]});
    m.document.emit('touchend', {preventDefault(){}, stopPropagation(){}});
    m.advance(130);
  }
}

test('pointer taps operate TV controls and cannot act on a replacement video', () => {
  const m = make(), box = el('section'), v = m.video();
  m.document.fullscreenElement = box;
  box.appendChild(v);
  m.nodes.push(v);
  m.window.__imFs(true);
  m.window.__imTvKey('up');
  function find(node, text) {
    return node.title === text ? node : node.children.map(child => find(child,text)).find(Boolean);
  }
  const tap = button => button.emit('click', {stopPropagation(){}});
  const play = find(box,'Play');
  assert.ok(play);
  tap(play);
  assert.equal(v.paused,false);
  tap(find(box,'Forward 15 seconds'));
  assert.equal(v.currentTime,75);
  const replacement = m.video();
  box.appendChild(replacement);
  m.nodes.splice(0,1,replacement);
  tap(play);
  assert.equal(replacement.paused,true);
});

test('TV OK ignores an episode control outside the fullscreen subtree', () => {
  const m = make(), box = el('section'), v = m.video();
  m.document.fullscreenElement = box;
  box.appendChild(v);
  const button = el('button', {textContent:'Next Episode', click(){this.clicked = true}});
  m.document.body.appendChild(button);
  m.nodes.push(v, button);
  m.window.__imFs(true);
  m.window.__imTvKey('ok');
  assert.deepEqual([!!button.clicked, m.document.documentElement.classList.contains('im-osd-open')], [false,true]);
});

test('TV OK ignores Skip Intro below the viewport', () => {
  const m = make(), box = el('section'), v = m.video();
  m.document.fullscreenElement = box;
  box.appendChild(v);
  const button = el('button', {textContent:'Skip Intro', click(){this.clicked = true},
    getBoundingClientRect:()=>({top:1600,bottom:1670,width:300,height:70,left:0,right:300})});
  box.appendChild(button);
  m.nodes.push(v, button);
  m.window.__imFs(true);
  m.window.__imTvKey('ok');
  assert.equal(!!button.clicked, false);
});

test('phone media keys play, seek and pause only the fullscreen frame', () => {
  const top = make(false);
  const frames = [true, false].map(visible => {
    const child = make(false, {postMessage(){}});
    const v = child.video();
    child.nodes.push(v);
    const frame = el('iframe',{checkVisibility:()=>visible, contentWindow:{postMessage(data){
      child.window.emit('message',{source:child.window.parent,data,stopImmediatePropagation() {}});
    }}});
    top.nodes.push(frame);
    return {frame,v};
  });
  top.document.fullscreenElement = frames[0].frame;
  top.window.__imMedia('toggle');
  top.window.__imMedia('fwd');
  const actual = frames.map(({v})=>({playing:!v.paused,seconds:v.currentTime}));
  frames[1].v.paused = false;
  top.window.__imMedia('pauseActive');
  assert.deepEqual(frames.map(({v}) => v.paused), [true,false]);
  top.window.__imMedia('play');
  assert.ok(frames.every(({v}) => !v.paused));
  top.window.__imMedia('pause');
  assert.ok(frames.every(({v}) => v.paused), 'background pause reaches every frame');
  assert.deepEqual(actual,[{playing:true,seconds:75},{playing:false,seconds:60}]);
});

test('the phone lock follows the fullscreen film and disconnects on exit, TV does not use it', () => {
  for (const tv of [false, true]) {
    const m = make(tv), film = m.video(), preview = m.video();
    m.nodes.push(preview, film);
    m.document.fullscreenElement = film;
    const controls = [];
    m.window.__imLockSync = resolve => controls.push(resolve && resolve());
    m.window.__imFs(true);
    m.window.__imFs(false);
    assert.deepEqual(controls, tv ? [] : [film, null]);
  }
});

test('phone double tap seeks the film even with a larger hidden video', () => {
  const m = make(false), v = m.video(), preview = m.video();
  preview.checkVisibility = ()=>false;
  preview.getBoundingClientRect = ()=>({width:2200,height:1300,left:0,top:0,bottom:1300,right:2200});
  m.nodes.push(preview,v);
  m.document.fullscreenElement = v;
  doubleTap(m, v);
  assert.deepEqual({film:v.currentTime,preview:preview.currentTime},{film:75,preview:60});
});

test('TV starts an idle JW player and uses its sidecar captions without a native track', () => {
  const m = make(), box = el('div', {id:'film'}), v = box.appendChild(m.video());
  m.document.fullscreenElement = box;
  m.nodes.push(v);
  v.closest = s => s === '.jwplayer' ? box : null;
  v.textTracks = [];
  let started = 0, current = 0;
  const api = {
    getContainer:() => box,
    play(){ started++; v.paused = false; },
    getCaptionsList:() => [{id:'off',label:'Off'},{id:'fr.vtt',label:'French'}],
    getCurrentCaptions:() => current,
    setCurrentCaptions(i){ current = i; }
  };
  m.window.jwplayer = id => id === box.id ? api : null;
  const press = (...keys) => keys.forEach(k => m.window.__imTvKey(k));
  press('media_play','right','right','ok','down','ok');
  assert.deepEqual([started,current,v.textTracks.length],[1,1,0]);
  press('ok','right','right','ok','up','ok');
  assert.equal(current,0);
  api.getContainer = () => el('div'); // Another mounted player must not receive Play.
  v.paused = true;
  press('media_play');
  assert.deepEqual([started,v.paused],[1,false]);
});

function cineTv(late = false, parent, tv = true, storage) {
  const m = make(tv, parent, false, 'cinesrc.st', null, '', storage);
  const controller = el('media-controller'), v = controller.appendChild(m.video());
  m.nodes.push(v);
  m.document.fullscreenElement = controller;
  v.closest = selector => selector === 'media-controller' ? controller : null;
  v.textTracks = [{label:'English', kind:'captions', mode:'showing'}];
  let open = false, group = false;
  const selected = () => v.textTracks[0]?.label || 'Off';
  const choice = label => el('button', {
    textContent:label, querySelectorAll:() => [{textContent:label}],
    querySelector:s => s === '.lucide-check' && selected() === label ? {} : null,
    click() {
      if (label === 'French') group = true;
      else v.textTracks = label === 'Off' ? [] : [{label,kind:'captions',mode:'showing'}];
    }
  });
  const languages = ['Off','English','Spanish','French'].map(choice);
  const variants = ['French A','French B'].map(choice);
  const list = el('div', {
    parentElement:{querySelector:() => group ? null : {}},
    querySelectorAll:() => group ? variants : languages
  });
  const menu = el('div', {
    querySelectorAll:() => [list],
    querySelector:() => ({click(){ group = false; }}),
    dispatchEvent(e) { if (e.key === 'Escape') open = group = false; }
  });
  const trigger = el('button',{
    getAttribute:s => s === 'aria-label' ? 'Subtitle settings' : null,
    closest:s => s === 'button,input' || s === 'button' ? trigger : s === 'media-controller' ? controller : null,
    click(){ open = true; }
  });
  controller.querySelector = s => s === 'video' ? v : s.includes('Subtitle settings') ?
    trigger : open && !late && s.includes('notflix-settings-menu') ? menu : null;
  m.window.__imFs(true);
  const press = (...keys) => { keys.forEach(k => m.window.__imTvKey(k)); m.advance(10); };
  const cc = () => press('up','right','right','ok');
  return {m, v, press, cc, selected, languages, variants, choice, open:() => open, group:() => group,
    mount(){ late = false; }};
}

function cineSubtitleError(m, message = 'Unsupported or malformed subtitle response') {
  const title = el('span',{textContent:message});
  const toast = el('li',{nodeType:1, matches:s=>s.includes('data-sonner-toast'),querySelector:()=>title});
  m.insert(toast);
  m.insert(toast);
}

test('CineSrc retries one different full subtitle in the preferred language after its startup file fails', () => {
  for (const tv of [true,false]) for (const reason of ['retry','single','off','stale','partial','other','available','disabled','manual']) {
    const settings = {getItem(key) {
      if (key === 'cinesrc_player_settings') return JSON.stringify({preferredSubtitleLanguage:'French',subtitlesEnabled:reason!=='disabled'});
      return null;
    }};
    const {m,v,languages,variants,selected,open} = cineTv(false, {postMessage(){}}, tv, settings);
    const picks = [];
    v.currentSrc = 'episode-1';
    v.textTracks = reason === 'available' ? v.textTracks : [];
    if (reason !== 'single') languages[3].querySelectorAll = () => [{textContent:'French'},{textContent:'3'}];
    variants[0].textContent = 'First release';
    variants[1].textContent = reason === 'partial' ? 'Signs & songs' : 'Second release';
    for (const b of variants) {
      b.querySelectorAll = () => [{textContent:b.textContent}];
      const click = b.click;
      b.click = () => { picks.push(b.textContent); click(); };
    }
    const fail = () => cineSubtitleError(m,reason==='other'?'Failed to fetch':undefined);
    fail();
    if (reason === 'stale') v.currentSrc='episode-2';
    if (reason === 'off'||reason==='manual') {
      const b = languages[reason==='off'?0:1];
      const list = {parentElement:{querySelector:()=>({})}};
      b.parentElement=list;
      b.closest = sel => sel==='button,input'?b:sel==='[data-lenis-prevent]'?list:sel==='.notflix-settings-menu'?{closest:()=>null}:null;
      m.window.emit('click',{type:'click',target:b});
    }
    m.advance(4000);
    assert.equal(open(),false,reason);
    if (reason==='retry') {
      assert.equal(selected(),'French B');
      v.textTracks=[];
      fail();
      m.advance(4000);
    }
    assert.deepEqual(picks,reason==='retry'?['Second release']:[],reason);
  }
});

function startCineRetry(tv, {lateMenu = false, holdPrefs = false} = {}) {
  let reply;
  const player = cineTv(lateMenu, {postMessage(data,origin,ports) {
    if (data.imEpisodeCaptions) reply = ports[0];
  }}, tv, {getItem:key=>key === 'cinesrc_player_settings' ?
    JSON.stringify({preferredSubtitleLanguage:'French',subtitlesEnabled:true}) : null});
  const {m,v,languages,variants} = player;
  Object.assign(v,{currentSrc:'episode-1',textTracks:[],paused:false,readyState:4});
  languages[3].querySelectorAll = () => [{textContent:'French'},{textContent:'2'}];
  const picks = [];
  for (const button of variants) {
    const click = button.click;
    button.click = () => { picks.push(button.textContent); click(); };
  }
  const hidden = () => v.closest('media-controller').classList.contains('im-restore-cc');
  function waitFor(check, message) {
    for (let i=0; i<500 && !check(); i++) m.advance(10);
    assert.ok(check(),message);
  }
  m.document.emit('playing',{target:v});
  if (!holdPrefs) reply.postMessage(null);
  cineSubtitleError(m);
  return {...player,picks,hidden,waitFor,sendPrefs:prefs=>reply.postMessage(prefs)};
}

test('CineSrc respects the requested language, disabled subtitles and a remembered file for this episode', () => {
  for (const tv of [true,false]) for (const [query,remembered,expected] of [
    ['&subtitlelang=fr',false,'French B'], ['&subtitlelanguage=French',false,'French B'],
    ['&subtitles=off&subtitlelang=fr',false,'Off'], ['&subtitlelang=fr',true,'Off']
  ]) {
    const {m,v,languages,selected,open} = cineTv(false,{postMessage(){}},tv,{
      getItem:key=>remembered && key==='cinesrc-subtitle-selection:8592:1:1' ? '{"id":"B"}' : null
    });
    m.location.href='https://cinesrc.st/embed/tv/8592?s=1&e=1'+query;
    v.textTracks=[];
    languages[3].querySelectorAll = () => [{textContent:'French'},{textContent:'2'}];
    cineSubtitleError(m);
    m.advance(4000);
    assert.deepEqual([selected(),open()],[expected,false],query);
  }
});

test('CineSrc retry respects a delayed Off preference from the watch page', () => {
  for (const tv of [true,false]) for (const delay of [435,600,900]) {
    const {m,sendPrefs,open,hidden,selected,picks} = startCineRetry(tv,{holdPrefs:true});
    m.advance(delay);
    sendPrefs({language:'off'});
    m.advance(4000);
    assert.deepEqual([picks,selected(),open(),hidden()],[[],'Off',false,false]);
  }
});

test('CineSrc keeps a working track that arrives while the retry opens the release list', () => {
  for (const tv of [true,false]) {
    const {m,v,group,waitFor,open,hidden,selected,picks} = startCineRetry(tv);
    waitFor(group,'the retry opened the French releases');
    v.textTracks = [{label:'Late French track',kind:'captions',mode:'showing'}];
    m.advance(4000);
    assert.deepEqual([picks,selected(),open(),hidden()],[[],'Late French track',false,false]);
  }
});

test('Opening TV CC during a CineSrc retry hands the picker to the viewer', () => {
  const {m,cc,press,waitFor,open,hidden,selected,picks} = startCineRetry(true);
  waitFor(hidden,'the retry requested the provider menu');
  cc();
  m.advance(350);
  assert.deepEqual([open(),hidden(),picks],[true,false,[]]);
  press('down','down','ok');
  m.advance(4000);
  assert.deepEqual([selected(),open(),picks],['Spanish',false,[]]);
});

test('Tapping phone CC during a CineSrc retry reveals the menu without toggling it closed', () => {
  const {m,v,waitFor,open,hidden,picks} = startCineRetry(false);
  waitFor(hidden,'the retry requested the provider menu');
  const target = v.closest('media-controller').querySelector('button[aria-label="Subtitle settings"]');
  let prevented = false, stopped = false;
  m.window.emit('click',{type:'click',target,
    preventDefault(){ prevented = true; },
    stopImmediatePropagation(){ stopped = true; }
  });
  assert.deepEqual([prevented,stopped,open(),hidden()],[true,true,true,false]);
  m.advance(4000);
  assert.deepEqual([open(),hidden(),picks],[true,false,[]]);
});

test('CineSrc retry dismisses a provider menu that mounts just after timeout', () => {
  for (const tv of [true,false]) {
    const {m,mount,waitFor,open,hidden,picks} = startCineRetry(tv,{lateMenu:true});
    waitFor(hidden,'the retry requested the provider menu');
    waitFor(()=>!hidden(),'the retry timed out');
    m.advance(120);
    mount();
    m.advance(450);
    assert.deepEqual([open(),hidden(),picks],[false,false,[]]);
  }
});

test('CineSrc retry waits when only Off is mounted before the languages arrive', () => {
  for (const tv of [true,false]) {
    const {m,languages,waitFor,open,hidden,picks} = startCineRetry(tv);
    const delayed = languages.splice(1);
    waitFor(hidden,'the retry requested the provider menu');
    m.advance(350);
    languages.push(...delayed);
    m.advance(4000);
    assert.deepEqual([picks,open(),hidden()],[['French B'],false,false]);
  }
});

function waveTv(parent, tv = true) {
  const m = make(tv,parent,false,'web.nxsha.app');
  const root = el('div'), v = root.appendChild(m.video());
  m.nodes.push(v);
  m.document.fullscreenElement = root;
  v.closest = s=>s === '.cinematic-player' ? root : null;
  v.getRootNode = ()=>m.document;
  let scans = 0, open = false, selected = 0, mounted = true;
  const changes = [];
  const choice = i=>el('button',{
    textContent:i ? 'Track '+i : 'Off',
    querySelector:s=>s === 'span.truncate' && i || s === '.lucide-check' && selected === i ? {} : null,
    click(){selected = i; changes.push(i);}
  });
  const rows = Array.from({length:60},(_,i)=>choice(i));
  const list = {querySelectorAll(){scans++; return rows;}};
  const menu = {querySelectorAll:()=>[],querySelector:s=>s === '.custom-scrollbar' ? list : {click(){open=false;}}};
  const trigger = el('button',{click(){open=true;}});
  root.querySelector = s=>s.includes('Open subtitles') ? trigger : open && mounted && s.includes('aside') ? menu : null;
  m.window.__imFs(true);
  const press = (...keys)=>{keys.forEach(k=>m.window.__imTvKey(k)); m.advance(1);};
  const cc = ()=>press('up','right','right','ok');
  return {m,v,press,cc,changes,rows,choice,menu,scans:()=>scans,open:()=>open,mount:value=>{mounted=value;}};
}

test('Wave autoplay reselects the exact language on phone and TV, preserving style through a missing translation', () => {
  for (const tv of [false,true]) for (const missing of [true,false]) {
    let reply, ended;
    const {m,v,menu,rows,changes,open} = waveTv({postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) reply = ports[0];
      if (data.imEnded) ended = data.captions;
    }},tv);
    Object.assign(v,{currentSrc:'episode',paused:false,readyState:4});
    rows.splice(3);
    rows[1].textContent = 'Portuguese (BR)';
    rows[2].textContent = missing ? 'English' : 'Portuguese';
    const query = menu.querySelector;
    let appearance = false, size = 0;
    rows.push(el('button',{textContent:'Subtitle appearance',click(){appearance=true;}}));
    menu.querySelector = s=>appearance && s === '.custom-scrollbar' ? null : query(s);
    const buttons = [0,1].map(index=>el('button',{textContent:['Normal','Large'][index],click(){size=index;}}));
    buttons[0].classList.add('ring-2');
    menu.querySelectorAll = ()=>[el('label',{textContent:'Text Size',parentElement:{querySelectorAll:()=>buttons}})];
    m.document.emit('playing',{target:v});
    reply.postMessage({language:'Portuguese',wave:{Size:1}});
    m.advance(4000);
    assert.deepEqual(changes,missing ? [] : [2]);
    assert.equal(size,1);
    assert.equal(open(),false);
    v.ended = true;
    v.currentTime = v.duration;
    m.document.emit('ended',{target:v});
    assert.equal(ended.language,'Portuguese');
    assert.equal(ended.wave.Size,1);
  }
});

test('Wave preserves arrows through a slow menu mount, never queues OK or carries keys across Back', () => {
  for (const cancel of [false,true]) {
    const {m,cc,press,mount,changes,open} = waveTv();
    mount(false);
    cc();
    m.advance(80);
    press('down','down','ok');
    if (cancel) press('back');
    m.advance(1800);
    mount(true);
    m.advance(100);
    assert.deepEqual(changes,[]);
    assert.equal(open(),!cancel);
    if (cancel) press('ok');
    press('ok');
    assert.deepEqual(changes,cancel ? [] : [2]);
  }
});

test('Wave keeps Down on the first language when the initial menu only contains Off and settings', () => {
  const {m,cc,press,rows,changes} = waveTv();
  const pending = rows.splice(1);
  rows.push(el('button',{textContent:'Subtitle appearance'}));
  cc();
  press('down');
  rows.splice(1,0,...pending);
  m.advance(550);
  press('ok');
  assert.deepEqual(changes,[1]);
});

test('Wave opens a redrawn settings button and keeps an adjustment during a slow panel mount', () => {
  const {m,cc,press,rows,menu} = waveTv();
  const taps = [];
  const button = label => el('button',{textContent:'Subtitle appearance',click(){taps.push(label);}});
  rows.push(button('old'));
  cc();
  rows.pop().isConnected = false;
  rows.push(button('new'));
  press('right');
  assert.deepEqual(taps,['new']);
  press('right');
  m.advance(1000);
  const sizes = [button('small'),button('large')];
  sizes[0].classList.add('ring-2');
  menu.querySelectorAll = ()=>[el('label',{textContent:'Text Size',parentElement:{querySelectorAll:()=>sizes}})];
  m.advance(100);
  assert.deepEqual(taps,['new','large']);
});

test('Wave list movement reuses rows, rechecks OK and leaves the active track loaded', () => {
  const {v,press,cc,changes,rows,choice,scans,open} = waveTv();
  cc();
  const initial = scans();
  press(...Array(40).fill('down'));
  assert.equal(scans(),initial);
  press('ok');
  assert.deepEqual(changes,[40]);
  assert.equal(open(),false);
  cc();
  press('ok');
  assert.deepEqual(changes,[40]);
  cc();
  press('down');
  rows[41] = choice(99);
  press('ok');
  assert.equal(open(),true);
  press('back');
  assert.equal(open(),false);
  assert.deepEqual(changes,[40]);
  assert.equal(v.paused,true);
});

test('a VidSrc language or Off opens the Wave movie menu and handles multiple files on both layouts', () => {
  for (const tv of [true,false]) for (const language of ['spa','fre','off']) {
    const prefs = {language,label:language === 'fre' ? 'French' : language === 'spa' ? 'Spanish' : ''};
    const {m,v,selected,open} = cineTv(false, {postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) ports[0].postMessage(prefs);
    }},tv);
    Object.assign(v,{paused:false,readyState:4,currentSrc:'movie',currentTime:40});
    m.document.emit('playing',{target:v});
    m.advance(500);
    assert.equal(selected(),language === 'fre' ? 'French A' : language === 'spa' ? 'Spanish' : 'Off');
    assert.equal(open(),false);
    assert.equal(v.currentTime,40);
  }
});

test('Wave movies restore Off and other languages after a placeholder list and a late default', () => {
  for (const tv of [true,false]) for (const language of ['off','Spanish']) {
    const {m,v,languages,selected,open} = cineTv(false,{postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) ports[0].postMessage({language});
    }},tv);
    Object.assign(v,{paused:false,readyState:4,currentSrc:'movie',textTracks:[]});
    const delayed = languages.splice(1);
    m.document.emit('playing',{target:v});
    m.advance(1800);
    assert.equal(open(),true);
    languages.push(...delayed);
    m.advance(100);
    languages[1].click();
    m.advance(400);
    assert.equal(selected(),language==='off'?'Off':'Spanish');
    assert.equal(open(),false);
  }
});

test('a paused Wave selection reaches the watch page even with no usable resume time', () => {
  const updates = [];
  const {m,v,cc,press} = waveTv({postMessage(data) {
    if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
  }});
  Object.assign(v,{duration:NaN,paused:true,currentTime:0,readyState:1});
  cc();
  press('down','ok');
  m.advance(20);
  cc();
  press('up','ok');
  m.advance(20);
  assert.deepEqual(updates,['Track 1','off']);
});

test('CineSrc color changes preserve the phone and TV caption baseline across reloads unless Lift was set', () => {
  for (const tv of [true,false]) for (const [textLift,explicit,positioned] of [[100,null,false],[-25,null,false],[55,null,true],[100,'100',true]]) {
    const saved = JSON.stringify({hasCustomizedSubtitles:true,subtitleColor:'#FFFF00',textLift});
    const store = {getItem:key=>key === 'cinesrc-subtitle-display' ? saved : explicit};
    const {document} = make(tv,null,false,'cinesrc.st',null,'',store);
    const classes = document.documentElement.classList;
    assert.ok(classes.contains('im-cine-style'));
    assert.equal(classes.contains('im-cine-position'),positioned);
  }
});

test('CineSrc anchors inline dialogue near the bottom without a viewport size cutoff', () => {
  for (const host of ['cinesrc.st','embed.cinesrc.st','vidlink.pro']) {
    const {document} = make(false,null,false,host);
    const css = document.head.children.map(c=>c.textContent).join('');
    assert.equal(css.includes(':root:not(.im-cine-position){--subtitle-lift:0px!important}'),host!=='vidlink.pro');
    assert.equal(css.includes('html:not(.im-fs) [style*="--subtitle-overlay-bottom"]>div:first-child'),host!=='vidlink.pro');
  }
});

test('movie settings retain explicit lift values and newer size and color over old Wave presets', () => {
  for (const lift of [100,0,-25,-40]) {
    const store = captionStorage();
    const old = {language:'French',wave:{Color:1,Size:1,Lift:11},vid:{'--sub-color':'yellow','--sub-scale':'1'}};
    let change;
    const m = make(false,{postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) ports[0].postMessage(old);
      if (data.imCaptionEdits) change = data;
    }},false,'cinesrc.st',null,'',store);
    const v = Object.assign(m.video(),{readyState:4,paused:false,currentSrc:'movie'});
    m.nodes.push(v);
    m.document.emit('playing',{target:v});
    const menu = el('div');
    const target = el('input',{type:'range',max:'200',value:String(lift),textContent:'',
      closest:s=>s==='button,input'?target:s==='.notflix-settings-menu'?menu:null});
    m.window.emit('input',{type:'input',target});
    store.setItem('cinesrc-subtitle-display',JSON.stringify({textLift:lift,fontSize:1.3,subtitleColor:'#123ABC',
      subtitleFont:'noto-sans',bgOpacity:0,fontWeight:700,hasCustomizedSubtitles:true}));
    store.setItem('cinesrc-subtitle-style','glass');
    m.advance(175);
    const prefs = change.imCaptionUpdate;
    assert.deepEqual({...change.imCaptionEdits},{appearance:true});
    assert.deepEqual({...prefs.wave},{Lift:11});
    assert.equal(prefs.liftPx,lift);
    assert.equal(prefs.opacity,0);
    assert.equal(prefs.weight,700);
    assert.equal(prefs.windowStyle,'glass');
    assert.equal(prefs.vid['--sub-family'],'noto-sans');
    assert.equal(prefs.vid['--sub-color'],'#123ABC');
    assert.equal(prefs.vid['--sub-scale'],'1.3');
  }
});

test('Back during CineSrc menu startup also dismisses the late provider dropdown', () => {
  const {m, mount, open} = cineTv(true);
  for (const key of ['ok','right','right','ok','back']) m.window.__imTvKey(key);
  mount();
  m.advance(10);
  assert.equal(open(), false);
});

test('CineSrc cancellation covers a slow mount without closing a reopened picker', () => {
  for (const reopen of [false, true]) {
    const {m, cc, mount, open, press, selected} = cineTv(true);
    cc();
    m.advance(80);
    assert.equal(m.window.__imTvOsdBack(), true);
    m.advance(70);
    if (reopen) press('ok');
    m.advance(30);
    mount();
    m.advance(600);
    assert.equal(open(), reopen);
    if (reopen) {
      press('down','ok');
      assert.equal(selected(), 'Spanish');
    }
  }
});

test('direct video fullscreen still reads and dismisses the surrounding CineSrc menu', () => {
  const {m, v, cc, press, selected, open} = cineTv();
  m.document.fullscreenElement = v;
  cc();
  m.advance(600);
  press('down','ok');
  assert.equal(selected(), 'Spanish');
  assert.equal(open(), false);
  cc();
  press('back');
  assert.equal(open(), false);
});

test('TV picks CineSrc languages beyond the mounted track, including variants and re-enabling after Off', () => {
  const {m, v, press, cc, selected, open, group} = cineTv();
  cc();
  press('down','down','ok');
  assert.equal(group(), true);
  press('back');
  assert.deepEqual([open(),group(),selected()], [true,false,'English']);
  press('ok');
  press('down','ok');
  assert.deepEqual([selected(),open(),v.paused,m.window.__imTvOsdBack()], ['French B',false,true,false]);
  cc();
  press('up','up','up','ok');
  assert.deepEqual([selected(),open()], ['Off',false]);
  cc();
  press('down','down','ok');
  assert.deepEqual([selected(),open()], ['Spanish',false]);
});

test('TV never applies a replaced CineSrc option and cleans up on cancel, transport and exit', () => {
  const {m, cc, press, open, selected, languages, choice} = cineTv();
  cc();
  press('down');
  languages[2] = choice('Italian');
  press('ok');
  assert.deepEqual([open(),selected()], [true,'English']);
  press('back');
  assert.deepEqual([open(),selected()], [false,'English']);
  press('ok');
  press('media_pause');
  assert.equal(open(),false);
  press('right','right','ok');
  assert.equal(open(),true);
  m.window.__imFs(false);
  assert.equal(open(),false);
});

test('TV subtitle selection, Back, Off and transport keys', () => {
  const m = make(), v = m.video(), box = el('section');
  m.document.fullscreenElement = box;
  box.appendChild(v);
  m.nodes.push(v);
  const en = {label:'English',kind:'subtitles',language:'en',mode:'showing'};
  const es = {label:'Spanish',kind:'subtitles',language:'es',mode:'disabled'};
  v.textTracks = [en,es];
  m.window.__imFs(true);
  const press = (...keys)=>keys.forEach(k=>m.window.__imTvKey(k));
  const menu = ()=>press('ok','right','right','ok');
  menu();
  press('down','ok');
  assert.deepEqual([en.mode,es.mode,m.window.__imTvOsdBack()],['disabled','showing',false]);
  menu();
  press('up');
  assert.deepEqual([m.window.__imTvOsdBack(),en.mode,es.mode],[true,'disabled','showing']);
  m.window.__imTvOsdBack();
  menu();
  press('up','up','ok');
  assert.deepEqual([en.mode,es.mode,m.window.__imTvOsdBack()],['disabled','disabled',false]);
  press('media_play','media_fwd');
  assert.deepEqual([v.paused,v.currentTime],[false,75]);
});

test('phone seek and hold badges use the fullscreen fallback and always dismiss', () => {
  const m = make(false), v = m.video();
  const dialog = el('dialog', {showModal(){ this.open = true; }, close(){ this.open = false; }});
  m.document.createElement = tag => tag === 'dialog' ? dialog : el(tag);
  m.document.fullscreenElement = v;
  m.nodes.push(v);
  m.window.__imFs(true);
  doubleTap(m, v);
  assert.equal(dialog.open, true);
  assert.match(dialog.children[0].textContent, /15s/);
  m.advance(700);
  assert.equal(dialog.open, false);
  for (const event of ['touchend','touchcancel']) {
    m.document.emit('touchstart',{touches:[{clientX:1500,clientY:300}],composedPath:()=>[v]});
    m.advance(500);
    assert.equal(dialog.open, true);
    assert.match(dialog.children[0].textContent, /2×/);
    m.document.emit(event, {preventDefault(){},stopPropagation(){}});
    assert.equal(dialog.open, false);
    assert.equal(v.playbackRate, 1);
  }
});

test('TV controls stay above a fullscreen video without popovers and release the dialog on Back', () => {
  const m = make(), v = m.video();
  const dialog = el('dialog', {showModal(){ this.open = true; }, close(){ this.open = false; }});
  m.document.createElement = tag => tag === 'dialog' ? dialog : el(tag);
  m.document.fullscreenElement = v;
  m.document.elementsFromPoint = () => dialog.open ? [dialog] : [v];
  m.nodes.push(v);
  m.window.__imFs(true);
  m.window.__imTvKey('ok');
  m.advance(1100);
  assert.equal(dialog.open, true);
  assert.equal(dialog.children[0].style.display, 'block');
  assert.equal(m.window.__imTvOsdBack(), true);
  assert.equal(dialog.open, false);
  assert.equal(m.window.__imTvOsdBack(), false);
});

for (const tv of [true, false]) {
  test(`${tv ? 'TV controls' : 'Phone seek badges'} follow the actual fullscreen video inside shadow roots`, () => {
    const m = make(tv), video = m.video();
    const dialog = el('dialog', {showModal(){ this.open = true; }, close(){ this.open = false; }});
    m.document.createElement = tag => tag === 'dialog' ? dialog : el(tag);
    let target = video;
    for (let depth = 0; depth < 2; depth++) {
      const child = target;
      const host = el('custom-player');
      host.shadowRoot = el('shadow-root', {
        host, fullscreenElement:child,
        querySelectorAll: selector => selector === '*' || selector.split(', ').includes(child.tagName.toLowerCase()) ? [child] : []
      });
      host.shadowRoot.appendChild(child);
      target = host;
    }
    m.document.fullscreenElement = target;
    m.nodes.push(target);
    m.window.__imFs(true);
    if (tv) m.window.__imTvKey('ok');
    else doubleTap(m, video);
    assert.equal(dialog.open, true);
    assert.equal(dialog.parentNode, m.document.body);
    if (tv) assert.equal(m.window.__imTvOsdBack(), true);
    else m.advance(700);
    assert.equal(dialog.open, false);
  });
}

test('TV OK rechecks a highlighted shortcut and still clicks a visible replacement', () => {
  const m = make(), box = el('section'), v = m.video();
  m.document.fullscreenElement = box;
  box.appendChild(v);
  const clicks = [];
  const old = box.appendChild(el('button', {textContent:'Next Episode', click(){ clicks.push('old'); }}));
  m.nodes.push(v, old);
  m.window.__imFs(true);
  assert.ok(old.classList.contains('im-skip-hl'));
  old.getBoundingClientRect = () => ({left:-210, right:-10, top:60, bottom:110, width:200, height:50});
  m.window.__imTvKey('ok');
  assert.deepEqual(clicks, []);
  assert.equal(m.window.__imTvOsdBack(), true);
  const button = box.appendChild(el('button', {textContent:'Skip Intro', click(){ clicks.push('current'); }}));
  m.nodes.push(button);
  m.window.__imTvKey('ok');
  assert.deepEqual(clicks, ['current']);
});

test('double tap prefers the touched video over a larger visible sibling', () => {
  const m = make(false), box = el('section');
  const other = box.appendChild(m.video()), film = box.appendChild(m.video());
  film.getBoundingClientRect = () => ({width:1600, height:900, left:0, top:0, bottom:900, right:1600});
  m.document.fullscreenElement = box;
  m.nodes.push(other, film);
  doubleTap(m, film);
  assert.deepEqual([film.currentTime, other.currentTime], [75, 60]);
});

test('TV keys follow one visible frame through translations, clipping and stacking', () => {
  const m = make(), box = el('section'), sent = [];
  m.document.fullscreenElement = box;
  function player(name) {
    const f = box.appendChild(el('iframe', {contentWindow:{postMessage(data) {
      if (data.imTvKey) sent.push([name, data.imTvKey]);
    }}}));
    m.nodes.push(f);
    return f;
  }
  const a = player('a'), b = player('b');
  const original = a.getBoundingClientRect;
  a.getBoundingClientRect = () => ({left:2100,right:4020,top:0,bottom:1080});
  m.window.__imTvKey('ok');
  a.getBoundingClientRect = original;
  m.document.elementsFromPoint = () => [b, box]; // a is clipped away
  m.window.__imTvKey('media_play');
  m.document.elementsFromPoint = () => [b, a, box];
  m.window.__imTvKey('media_fwd');
  m.document.elementsFromPoint = () => [a, b, box];
  m.window.__imTvKey('media_pause');
  assert.deepEqual(sent, [['b','ok'],['b','media_play'],['b','media_fwd'],['a','media_pause']]);
});

for (const tv of [true,false]) {
  test(`${tv ? 'TV' : 'Phone'} targets the visible film when the wrapper handles pointer events`, () => {
    const m = make(tv), box = el('section');
    const back = box.appendChild(m.video()), film = box.appendChild(m.video());
    m.document.fullscreenElement = box;
    m.nodes.push(back,film);
    film.style.pointerEvents = 'none';
    film.style.setProperty = (key,value) => { film.style.pointerEvents = value; };
    film.getAttribute = () => 'pointer-events:none!important';
    film.setAttribute = (key,style) => {
      assert.equal(style,'pointer-events:none!important');
      film.style.pointerEvents = 'none';
    };
    m.document.elementsFromPoint = () => film.style.pointerEvents === 'none' ? [back,box] : [film,back,box];
    if (tv) m.window.__imTvKey('media_play');
    else m.window.__imMedia('play');
    assert.deepEqual([film.paused,back.paused],[false,true]);
    assert.equal(film.style.pointerEvents,'none');
  });
}

test('expanded TV playback relays seek keys after an episode change without swallowing volume', () => {
  const site = make(true, null, false, 'intomovies.vercel.app');
  const sent = [];
  const frame = el('iframe',{contentWindow:{postMessage:data=>{if (data.imTvKey) sent.push(data.imTvKey);}}});
  site.nodes.push(frame);
  site.document.querySelector = s=>s === '[data-tv-fullscreen]' ? {} : null;
  site.window.__imFs(true);
  const consumed = [];
  for (const key of ['MediaFastForward','MediaRewind','AudioVolumeUp']) {
    site.window.emit('keydown',{key,preventDefault(){consumed.push(key);},stopImmediatePropagation(){}});
  }
  assert.deepEqual(consumed,['MediaFastForward','MediaRewind']);
  assert.deepEqual(sent,['media_fwd','media_back']);
});

test('expanded TV Back closes controls then exits even with pointer focus in a child frame', () => {
  const site = make(true, null, false, 'intomovies.vercel.app');
  const actions = [];
  const source = {postMessage(data) { if (data.imTvKey) actions.push(data.imTvKey); }};
  const frame = el('iframe', {contentWindow:source});
  site.nodes.push(frame);
  let dialog = false;
  site.document.querySelector = s => s === '[data-tv-fullscreen]' ? {} :
    s === '[data-tv-dialog]' && dialog ? {} :
    s.includes('.tv-fullscreen-toggle') ? {click(){actions.push('exit');}} : null;
  site.window.__imFs(true);
  site.window.__imNav = {isActive:() => false};
  site.document.activeElement = frame;
  site.window.emit('message', {source, data:{imOsdOpen:true}});
  assert.equal(site.window.__imExpandedBack(), true);
  assert.deepEqual(actions, ['back']);
  site.window.emit('message', {source, data:{imOsdOpen:false}});
  dialog = true;
  assert.equal(site.window.__imExpandedBack(), false);
  dialog = false;
  site.document.fullscreenElement = frame;
  assert.equal(site.window.__imExpandedBack(), false);
  site.document.fullscreenElement = null;
  assert.equal(site.window.__imExpandedBack(), true);
  assert.deepEqual(actions, ['back', 'exit']);
});

test('Back after autoplay closes the server picker before exiting the expanded TV player', () => {
  const site = make(true, null, false, 'intomovies.vercel.app');
  let panel = true, exits = 0;
  site.window.__imStartup = {
    keepingExpanded:()=>true,
    key(name) { assert.equal(name,'back'); const consumed = panel; panel = false; return consumed; }
  };
  site.document.querySelector = s=>s === '[data-tv-fullscreen]' ? {} :
    s.includes('.tv-fullscreen-toggle') ? {click(){exits++;}} : null;
  site.window.__imFs(true);
  site.window.__imFs(false); // Delayed Android callback from the previous episode.
  site.advance(200);
  const back = () => site.window.emit('keydown',{key:'Escape',preventDefault(){},stopImmediatePropagation(){}});
  back();
  assert.equal(panel,false);
  assert.equal(exits,0);
  back();
  assert.equal(exits,1);
});

test('TV pause and resume reach the server picker even within the same second', () => {
  const updates = [];
  const m = make(true,{postMessage(data) {
    if (data.imPosition != null) updates.push([data.imPosition,!!data.paused]);
  }});
  const v = Object.assign(m.video(),{paused:false,readyState:4,currentSrc:'episode'});
  m.nodes.push(v);
  m.document.emit('playing',{target:v});
  v.pause();
  m.document.emit('pause',{target:v});
  v.play();
  m.document.emit('playing',{target:v});
  assert.deepEqual(updates,[[60,false],[60,true],[60,false]]);
});

test('TV carries position only through the visible server and matching title, episode and runtime', () => {
  const site = make(true, null, false, 'intomovies.vercel.app');
  const source = {}, frame = el('iframe', {contentWindow:source, closest:s=>s === '.watch-page .player' ? {} : null});
  site.nodes.push(frame);
  site.document.fullscreenElement = frame;
  const report = (at, duration, from = source) => {
    let result;
    site.window.emit('message', {source:from, data:{imPosition:at,lengthSeconds:duration},
      ports: at ? [] : [{postMessage:t=>{result=t;},close(){}}]});
    return result;
  };
  frame.src = 'https://embedwave.cc/embed/tv/100/2/3';
  report(97,1800);
  report(250,1800,{});
  frame.src = 'https://vidlink.pro/tv/100/2/3?lang=en';
  assert.equal(report(0,1801),97);
  assert.equal(report(0,1820),0);
  frame.src = 'https://vidsrc.to/embed/tv/100/2/4';
  assert.equal(report(0,1800),0);
  frame.src = 'https://vidsrc.to/embed/movie/100';
  assert.equal(report(0,1800),0);
  report(1799,1800);
  assert.equal(report(0,1800),0);
});

test('current CineSrc series links identify the playing episode across server switches', () => {
  const key = make(true,null,false,'intomovies.vercel.app').window.__imPlaybackKey;
  assert.equal(key('https://cinesrc.st/embed/tv/8592?s=1&e=6&prioritize=true'),'tv/8592/1/6');
  assert.equal(key('https://cinesrc.st/embed/tv/8592?s=1'),'');
  assert.equal(key('https://cdn.example/embed/tv/8592?s=1&e=6'),'');
});

test('anime progress matches the catalogue and episode across different provider ids', () => {
  const m = make(true,null,false,'intomovies.vercel.app',null,'?watch=anime-207191');
  const key = m.window.__imPlaybackKey;
  assert.equal(key('https://megaplay.buzz/stream/mal/63409/1/sub'),'anime/207191/1');
  assert.equal(key('https://vidnest.fun/anime/207191/1/sub'),'anime/207191/1');
  assert.equal(key('https://vidnest.fun/animepahe/207191/2/dub'),'anime/207191/2');
});

for (const tv of [true,false]) test((tv?'TV':'Phone')+' pauses competing media and late starts from a covered server', () => {
  const m = make(tv), root = el('section');
  const background = root.appendChild(m.video()), visible = root.appendChild(m.video());
  const messages = [];
  const other = root.appendChild(el('iframe',{contentWindow:{postMessage:data=>messages.push(data.imMedia)}}));
  m.nodes.push(other,background,visible);
  m.document.fullscreenElement = root;
  m.document.elementsFromPoint = () => [visible,background,other,root];
  visible.paused = background.paused = false;
  m.window.__imFs(true);
  assert.equal(background.paused,true);
  background.paused = false;
  m.document.emit('playing',{target:background});
  assert.equal(background.paused,true);
  m.window.emit('message',{source:other.contentWindow,data:{imPlaying:true}});
  assert.equal(messages.at(-1),'pause');
  assert.equal(visible.paused,false);
  assert.equal(visible.currentTime,60);
  m.window.__imMedia('pause');
  assert.equal(visible.paused,true);
});

function vidSrcFixture(parent,tv = true) {
  const m = make(tv,parent), root = el('div'), v = root.appendChild(m.video());
  m.nodes.push(v);
  m.document.fullscreenElement = root;
  const changes = [], cc = el('button'), panel = el('div');
  cc.classList.add('active');
  const select = {value:'eng', options:['','eng','spa'].map((value,i)=>({
    value, textContent:['Pick','English','Spanish'][i], get selected(){return select.value === value;}
  })), dispatchEvent(event) {
    assert.equal(event.type,'change');
    root.emit('change',{target:{closest:()=>panel}});
    changes.push(this.value);
    cc.classList.add('active');
  }};
  const off = {closest:()=>panel,click(){changes.push('off');cc.classList.remove('active');}};
  panel.querySelector = () => select;
  root.querySelector = s => s === '#ccBtn' ? cc : s.includes('data-key="off"') ? off : null;
  v.closest = s => s === '#player.jw' ? root : null;
  v.textTracks = [];
  m.window.__imFs(true);
  const press = (...keys) => keys.forEach(k=>m.window.__imTvKey(k));
  const open = () => press('up','right','right','ok');
  return {m, v, root, changes, panel, cc, select, press, open};
}

function firstVidSrc(tv, pref) {
  const calls=[],updates=[];
  const m=make(tv,{postMessage(data,origin,ports) {
    if(data.imEpisodeCaptions) ports[0].postMessage({directCaptions:true,...pref});
    if(data.imFindCaptions) calls.push({request:data.imFindCaptions,port:ports[0]});
    if(data.imCaptionUpdate) updates.push(data.imCaptionUpdate);
  }});
  const root=el('div'),v=root.appendChild(m.video());
  m.nodes.push(v);
  Object.assign(v,{currentSrc:'episode',parentElement:root,readyState:4,paused:false,textTracks:[]});
  m.document.emit('playing',{target:v});
  const tick=(ms=1000)=>{m.advance(ms);m.document.emit('timeupdate',{target:v});};
  const line=()=>root.children.find(el=>el.className==='im-session-captions')?.textContent;
  return {m,v,calls,tick,line,root,updates};
}

test('VidSrc respects turning an already loaded native track off, even with a cached file', () => {
  for(const cached of [true,false]) {
    const file={language:'en',duration:300,cues:[[53,63,'Hello']]};
    const {v,calls,tick,line,root}=firstVidSrc(false,cached?{sessionTrack:file}:{});
    v.textTracks=[{kind:'subtitles',language:'es',mode:'showing',cues:[{}]}];
    tick(7000);
    v.textTracks[0].mode='disabled';
    tick(500);
    assert.equal(calls.length,0);
    assert.ok(!line());
    const menu=root.children.find(el=>el.className==='im-vid-language');
    assert.equal(menu.value,'off');
    menu.value='en';
    menu.emit('change',{});
    tick(500);
    if(cached) assert.equal(line(),'Hello');
    else assert.equal(calls[0].request.language,'en');
  }
});

test('VidSrc persists a native language change with or without an intermediate Off', () => {
  for(const off of [false,true]) for(const loading of [false,true]) {
    const {v,calls,tick,root,updates}=firstVidSrc(false);
    const spanish={kind:'subtitles',language:'es',mode:'showing',cues:[{}]};
    const english={kind:'subtitles',language:'en',mode:'disabled',cues:[{}]};
    v.textTracks=[spanish,english];
    tick(7000);
    assert.equal(updates.length,0,'an initial native default is not an edit');
    const menu=root.children.find(el=>el.className==='im-vid-language');
    spanish.mode='disabled';
    if(off) {
      tick(600);
      assert.equal(updates.at(-1)?.language,'off');
    }
    english.mode='showing';
    if(loading) english.cues=[];
    tick(600);
    english.cues=[{}];
    tick(600);
    assert.equal(updates.at(-1)?.language,'en');
    assert.equal(menu.value,'en');
    assert.equal(calls.length,0);
  }
});

test('VidSrc recognizes a previously disabled native track when re-enabling after saved Off', () => {
  const {v,tick,updates}=firstVidSrc(false,{language:'off'});
  const track={kind:'subtitles',language:'es',mode:'disabled',cues:[{}]};
  v.textTracks=[track];
  tick(8000);
  track.mode='showing';
  tick(600);
  tick(600);
  assert.equal(updates.at(-1)?.language,'es');
});

test('VidSrc TV identifies app captions alongside disabled native tracks and repaints while paused', () => {
  for(const preloaded of [true,false]) {
    const {m,v,calls,tick,line,root}=firstVidSrc(true);
    m.document.fullscreenElement=root;
    m.window.__imFs(true);
    if(preloaded) v.textTracks=[{kind:'subtitles',label:'French',language:'fr',mode:'disabled',cues:[]}];
    tick(7000);
    calls[0].port.postMessage({language:'en',duration:300,cues:[[53,63,'Hello']]});
    v.pause();
    const press=(...keys)=>keys.forEach(k=>m.window.__imTvKey(k));
    const labels=node=>[node.textContent,...node.children.flatMap(labels)];
    press('up','right','right','ok');
    assert.ok(labels(root).includes('CC: English'));
    press('up','ok');
    assert.equal(line(),'');
    press('up','right','right','ok','down','ok');
    assert.equal(line(),'Hello');
    assert.equal(calls.length,1);
  }
});

test('VidSrc TV retains retry, other languages and native choices together', () => {
  for (const result of ['retry','alternate','native']) {
    const {m,v,calls,tick,line,root}=firstVidSrc(true);
    m.document.fullscreenElement=root;
    m.window.__imFs(true);
    const french={kind:'subtitles',label:'French',language:'fr',mode:'disabled',cues:[]};
    v.textTracks=[french];
    tick(7000);
    calls[0].port.postMessage(result==='retry'?null:{language:'en',duration:300,cues:[[53,63,'Hello']]});
    v.pause();
    const press=(...keys)=>keys.forEach(k=>m.window.__imTvKey(k));
    const labels=node=>[node.textContent,...node.children.flatMap(labels)];
    press('up','right','right','ok');
    const rows=labels(root);
    assert.ok(rows.some(text=>text?.includes('Spanish')));
    assert.ok(rows.some(text=>text?.includes('French · Player')));
    if(result==='retry') {
      assert.ok(rows.some(text=>text?.includes('Retry English')));
      press('down','ok');
    } else if(result==='alternate') press('down','down','ok');
    else {
      french.cues=[{}];
      press('down','ok');
    }
    tick(600);
    if(result==='native') {
      assert.equal(french.mode,'showing');
      assert.equal(calls.length,1);
      assert.equal(line(),'');
    } else {
      const language=result==='retry'?'en':'es';
      assert.equal(calls[1]?.request.language,language);
      calls[1].port.postMessage({language,duration:300,cues:[[53,63,'Line']]});
      assert.equal(line(),'Line');
      assert.equal(french.mode,'disabled');
    }
  }
});

test('VidSrc preserves a regional app caption choice when saving an episode', () => {
  const {tick,root,updates}=firstVidSrc(false,{language:'pt-BR'});
  tick(500);
  const menu=root.children.find(el=>el.className==='im-vid-language');
  for(const code of ['off','pt-BR']) {
    menu.value=code;
    menu.emit('change',{});
    tick(500);
    assert.equal(updates.at(-1).language,code);
  }
});

test('a regional file is checked on TV even when the provider has other tracks', () => {
  const {m,v,root,tick,calls,line}=firstVidSrc(true,{language:'pt-BR'});
  m.document.fullscreenElement=root;
  m.window.__imFs(true);
  v.textTracks=[{kind:'subtitles',mode:'disabled',label:'French',language:'fr'}];
  tick(7000);
  calls[0].port.postMessage({language:'pt-BR',duration:300,cues:[[53,63,'Olá']]});
  v.pause();
  for (const k of ['up','right','right','ok']) m.window.__imTvKey(k);
  const labels=node=>[node.textContent,...node.children.flatMap(labels)];
  assert.ok(labels(root).includes('CC: Brazilian Portuguese'));
  assert.equal(line(),'Olá');
});

test('a same-episode track without a saved preference keeps its language on VidSrc', () => {
  for (const tv of [true,false]) {
    const sessionTrack={language:'fr',duration:300,cues:[[53,63,'Bonjour']]};
    const {calls,tick,line}=firstVidSrc(tv,{sessionTrack});
    tick(7000);
    assert.equal(line(),'Bonjour');
    assert.equal(calls.length,0);
  }
});

test('VidSrc shows the requested language when an empty provider still selects its own default', () => {
  for(const tv of [true,false]) {
    const calls=[];
    const {m,v,panel,root,cc,open}=vidSrcFixture({postMessage(data,origin,ports){
      if(data.imEpisodeCaptions) ports[0].postMessage({directCaptions:true,language:'French'});
      if(data.imFindCaptions) calls.push({request:data.imFindCaptions,port:ports[0]});
    }},tv);
    Object.assign(v,{paused:false,currentSrc:'episode',readyState:4});
    m.window.__JW={video:v,state:{currentCues:[]},SUB:{results:[]}};
    cc.classList.remove('active');
    panel.querySelectorAll=()=>[];
    m.document.emit('playing',{target:v});
    m.advance(8000);
    m.document.emit('timeupdate',{target:v});
    assert.equal(calls[0].request.language,'fr');
    calls[0].port.postMessage({language:'fr',duration:300,cues:[[50,70,'Bonjour']]});
    assert.equal(root.children.find(n=>n.className==='im-session-captions')?.textContent,'Bonjour');
    if(tv) {
      open();
      const labels=node=>[node.textContent,...node.children.flatMap(labels)];
      assert.ok(labels(root).includes('CC: French'));
      assert.ok(!labels(root).includes('✓ Off'));
    }
  }
});

test('VidSrc retries one interrupted reply after the video becomes active again', () => {
  for(const tv of [false,true]) {
    const {m,v,calls,tick,line}=firstVidSrc(tv);
    tick(3500);
    const file={language:'en',duration:300,cues:[[53,63,'Hello']]};
    m.nodes.splice(m.nodes.indexOf(v),1);
    calls[0].port.postMessage(file);
    tick(1000);
    assert.equal(calls.length,1);
    assert.ok(!line());
    m.nodes.push(v);
    tick(1000);
    assert.equal(calls.length,2);
    calls[1].port.postMessage(file);
    assert.equal(line(),'Hello');
    tick(5000);
    assert.equal(calls.length,2);
  }
});

test('VidSrc captions and the phone selector follow a fullscreen video and return on exit', () => {
  for(const tv of [true,false]) for (const startFullscreen of [true,false]) {
    const {m,v,calls,tick,root}=firstVidSrc(tv);
    const create=m.document.createElement;
    m.document.createElement=tag=>Object.assign(create(tag),{
      showPopover(){this.open=true;}, hidePopover(){this.open=false;},
      hasAttribute:()=>false, matches(s){return s===':popover-open' && !!this.open;},
      remove(){this.removed=true;}
    });
    const fullscreen=on=>{
      m.document.fullscreenElement=on?v:null;
      m.document.emit('fullscreenchange',{target:v});
      m.window.__imFs(on);
    };
    if(startFullscreen) fullscreen(true);
    tick(3500);
    calls[0].port.postMessage({language:'en',duration:300,cues:[[53,63,'Hello']]});
    v.pause();
    v.emit('pause',{});
    if(!startFullscreen) fullscreen(true);
    const layer=root.children.find(n=>n.open);
    assert.ok(layer);
    const text=layer.children.find(el=>el.className==='im-session-captions');
    const select=layer.children.find(el=>el.className==='im-vid-language');
    assert.equal(text.textContent,'Hello');
    assert.equal(!!select,!tv);
    fullscreen(false);
    assert.ok(layer.removed);
    assert.equal(text.parentNode,root);
    if(!tv) assert.equal(select.parentNode,root);
    assert.equal(text.textContent,'Hello');
  }
});

test('VidSrc uses one temporary fullscreen track on WebViews without popovers', () => {
  const {m,v,calls,tick}=firstVidSrc(false);
  const create=m.document.createElement;
  m.window.VTTCue=class { constructor(start,end,text){Object.assign(this,{start,end,text});} };
  m.document.createElement=tag=>tag!=='track'?create(tag):el(tag,{
    track:{kind:'subtitles',cues:[],addCue(c){this.cues.push(c);},removeCue(c){this.cues.splice(this.cues.indexOf(c),1);}},
    remove(){v.textTracks.splice(v.textTracks.indexOf(this.track),1);}
  });
  const append=v.appendChild.bind(v);
  v.appendChild=node=>{if(node.track)v.textTracks.push(node.track);return append(node);};
  m.document.fullscreenElement=v;
  m.window.__imFs(true);
  tick(3500);
  calls[0].port.postMessage({language:'en',duration:300,cues:[[53,63,'Hello'],[65,67,'Next']]});
  tick();
  assert.equal(v.textTracks.length,1);
  assert.equal(v.textTracks[0].mode,'showing');
  assert.equal(v.textTracks[0].cues[0].text,'Hello');
  v.currentTime=65;
  tick();
  assert.deepEqual(v.textTracks[0].cues.map(c=>c.text),['Next']);
  m.document.fullscreenElement=null;
  m.window.__imFs(false);
  assert.equal(v.textTracks.length,0);
});

test('a fresh VidSrc start finds English captions with no other player and no repeated search', () => {
  for(const tv of [true,false]){
    const {calls,tick,line}=firstVidSrc(tv);
    tick(500);
    assert.equal(calls.length,0);
    tick(3500);
    tick(500);
    assert.deepEqual(calls.map(c=>({...c.request})),[{language:'en',duration:300}]);
    calls[0].port.postMessage({language:'en',duration:300,cues:[[53,63,'A line']]});
    tick();
    assert.equal(line(),'A line');
    tick(8000);
    assert.equal(calls.length,1);
  }
});

test('VidSrc phone CC permits retrying an unavailable language without a request loop', () => {
  const {calls,tick,root}=firstVidSrc(false);
  tick(3100);
  const menu=root.children.find(el=>el.className==='im-vid-language');
  calls[0].port.postMessage(null);
  tick(17000);
  assert.equal(calls.length,1);
  assert.equal(menu.value,'unavailable');
  menu.value='en';
  menu.emit('change',{});
  tick();
  assert.equal(calls.length,2);
});

test('VidSrc skips a different regional file and an inactive preloaded track', () => {
  const file={language:'pt-PT',duration:300,cues:[[56,67,'Old']]};
  const {calls,tick,v,line}=firstVidSrc(false,{language:'pt-BR',sessionTrack:file});
  v.textTracks=[{kind:'subtitles',mode:'hidden',cues:[{}]}];
  tick(7000);
  assert.equal(line(),undefined);
  assert.equal(calls[0].request.language,'pt-BR');
});

test('VidSrc can recover when the provider lists a release but the file fails to load', () => {
  const calls=[];
  const {m,v,panel,root,cc}=vidSrcFixture({postMessage(data,origin,ports){
    if(data.imEpisodeCaptions) ports[0].postMessage({directCaptions:true});
    if(data.imFindCaptions) calls.push(ports[0]);
  }},false);
  Object.assign(v,{paused:false,currentSrc:'episode',readyState:4});
  m.window.__JW={video:v,state:{currentCues:[]},SUB:{results:[]}};
  cc.classList.remove('active');
  const row=el('div'), query=root.querySelector;
  panel.querySelectorAll=()=>[row];
  root.querySelector=s=>s==='.jw-results .jw-result'||s==='.jw-row[data-key="off"].active'?row:query(s);
  m.document.emit('playing',{target:v});
  m.advance(3000);
  m.document.emit('timeupdate',{target:v});
  assert.equal(calls.length,0);
  m.advance(4000);
  m.document.emit('timeupdate',{target:v});
  assert.equal(calls.length,1);
  calls[0].postMessage({language:'en',duration:300,cues:[[50,70,'Dialogue']]});
  assert.equal(root.children.find(n=>n.className==='im-session-captions')?.textContent,'Dialogue');
});

test('VidSrc phone CC starts a clean search after Off and ignores the earlier result', () => {
  const {calls,tick,line,root,m}=firstVidSrc(false);
  tick(3100);
  const menu=root.children.find(el=>el.className==='im-vid-language');
  assert.ok(menu);
  menu.value='off';
  menu.emit('change',{});
  calls[0].port.postMessage({language:'en',duration:300,cues:[[53,63,'Late']]});
  tick();
  assert.equal(line(),undefined);
  assert.equal(calls.length,1);
  menu.value='fr';
  menu.emit('change',{});
  m.advance(600);
  assert.equal(calls[1].request.language,'fr');
  calls[1].port.postMessage({language:'fr',duration:300,cues:[[53,63,'Bonjour']]});
  assert.equal(line(),'Bonjour');
  menu.value='off';
  menu.emit('change',{});
  assert.equal(line(),'');
});

test('only a trusted active VidSrc player can request an app subtitle search', async () => {
  const m=make(false,null,false,'intomovies.vercel.app');
  const source={}, frame=el('iframe',{contentWindow:source,src:'https://vidsrc.to/embed/movie/8'});
  const requests=[];
  m.nodes.push(frame);
  m.window.__imStartup={lookupVidCaptions:async(f,q)=>{assert.equal(f,frame);requests.push({...q});return null;}};
  for(const overrides of [{source:{}},{origin:'https://player.example'},{isTrusted:false},{}]){
    m.window.emit('message',{isTrusted:true,origin:'https://vidsrc.to',source,
      data:{imFindCaptions:{duration:3580,language:'en',url:'https://example.org',id:'another movie'}},
      ports:[{close(){},postMessage(){}}],...overrides});
  }
  await Promise.resolve();
  assert.deepEqual(requests,[{language:'en',duration:3580}]);
});

test('VidSrc skips Off, cached files and healthy subtitles, and discards late or mismatched files', () => {
  for(const tv of [true,false]) for(const why of ['off','native','stale','late','wrong','cached','timing']){
    const file={language:'es',duration:300,cues:[[58,59.5,'Early'],[60,61,'Current']]};
    const {calls,tick,line,v}=firstVidSrc(tv,{language:why==='off'?'off':'Spanish',timing:1,
      sessionTrack:why==='cached'?file:undefined});
    const active=[{kind:'subtitles',language:'es',mode:'showing',cues:[{}]}];
    if(why==='native')v.textTracks=active;
    tick(7000);
    if(['native','cached','off'].includes(why)){
      assert.equal(calls.length,0,why);
      continue;
    }
    assert.equal(calls[0].request.language,'es');
    if(why==='late')v.textTracks=active;
    if(why==='stale')v.currentSrc='other';
    if(why==='wrong')file.language='en';
    calls[0].port.postMessage(file);
    tick(1000);
    assert.equal(line(),why==='timing'?'Early':undefined,why);
  }
});

test('VidSrc can present the same-episode captions inside KeepFast without the old language menu', () => {
  for (const tv of [false,true]) for (const reason of ['same','off','runtime','native']) {
    const m=make(tv,{postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions && data.needSessionTrack) ports[0].postMessage({
        language:reason==='off'?'off':'en',sessionTrack:{language:'English',duration:reason==='runtime'?420:300,
          cues:[[0,70,'Dialogue']]}
      });
    }});
    const root=el('div'), v=root.appendChild(m.video());
    m.nodes.push(v);
    Object.assign(v,{parentElement:root,currentSrc:'episode',readyState:4,paused:false,
      textTracks:reason==='native'?[{kind:'captions',mode:'showing',cues:[{}]}]:[]});
    m.document.emit('playing',{target:v});
    m.advance(6800);
    m.document.emit('timeupdate',{target:v});
    const line = root.children.find(el=>el.className==='im-session-captions');
    assert.equal(line?.textContent,reason==='same'?'Dialogue':undefined,reason);
  }
});

function vidSrcSessionFixture(tv, language = 'en') {
  const sessionTrack = {language,duration:300,cues:[[0,70,'First'],[71,77,'Next']]};
  const {m,v,root,panel,cc} = vidSrcFixture({postMessage(data,origin,ports) {
    if (data.imEpisodeCaptions) ports[0].postMessage({language:'English',sessionTrack});
  }},tv);
  const state = {currentCues:[]};
  m.window.__JW = {video:v,state,SUB:{results:[]}};
  Object.assign(v,{currentSrc:'episode',paused:false,readyState:4});
  const overlay = () => root.children.find(node => node.tagName === 'DIV' &&
    (node.className === 'im-session-captions' || node.classList.contains('im-session-captions')));
  const query = root.querySelector;
  root.querySelector = s => s === 'video' ? v : s === '.im-session-captions' ? overlay() || null : query(s);
  root.querySelectorAll = panel.querySelectorAll = () => [];
  function textAt(time) {
    v.currentTime = time;
    m.document.emit('timeupdate',{target:v});
    v.emit('timeupdate',{target:v});
    const node = overlay();
    return !node || node.hidden || node.style.display === 'none' ? '' : node.textContent;
  }
  function off() {
    const control = {closest:()=>root,matches:s=>s.includes('data-key="off"')};
    m.window.emit('click',{type:'click',target:{closest:()=>control}});
    cc.classList.remove('active');
    assert.equal(overlay()?.textContent,'');
  }
  m.document.emit('playing',{target:v});
  m.advance(6500);
  return {v,state,textAt,off};
}

test('VidSrc uses the episode session captions after an empty search and follows seeks and gaps', () => {
  for (const tv of [false,true]) {
    const {textAt} = vidSrcSessionFixture(tv);
    assert.equal(textAt(60),'First');
    assert.equal(textAt(70.5),'');
    assert.equal(textAt(73),'Next');
    assert.equal(textAt(80),'');
    assert.equal(textAt(50),'First');
  }
});

test('VidSrc clears session captions on Off, provider recovery or source replacement', () => {
  for (const tv of [false,true]) for (const reason of ['off','recovered','replaced']) {
    const {v,state,textAt,off} = vidSrcSessionFixture(tv);
    assert.equal(textAt(60),'First');
    if (reason === 'off') off();
    if (reason === 'recovered') state.currentCues = [{}];
    if (reason === 'replaced') v.currentSrc = 'another-episode';
    assert.equal(textAt(61),'',reason);
    assert.equal(textAt(73),'',reason);
  }
});

test('VidSrc does not show a session track in a different language', () => {
  for (const tv of [false,true]) {
    const {textAt} = vidSrcSessionFixture(tv,'es');
    assert.equal(textAt(60),'');
  }
});

test('confirming a sampled VidSrc language is an edit even when its value stays the same', () => {
  for (const tv of [false,true]) {
    const messages = [];
    const {m,v} = vidSrcFixture({postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) ports[0].postMessage(null);
      if (data.imCaptionUpdate) messages.push(data);
    }},tv);
    Object.assign(v,{currentSrc:'movie',paused:false,readyState:4});
    m.document.emit('playing',{target:v});
    m.advance(650);
    assert.equal(messages[0].imCaptionUpdate.language,'eng');
    assert.equal(messages[0].imCaptionEdits,undefined);
    const control = {value:'eng',matches:s=>s.includes('.jw-select'),closest:()=>({querySelector:()=>v})};
    m.window.emit('change',{type:'change',target:{closest:()=>control}});
    m.advance(1);
    assert.equal(messages[1].imCaptionUpdate.language,'eng');
    assert.deepEqual({...messages[1].imCaptionEdits},{language:true});
  }
});

test('late VidSrc cues keep saved timing without a language and after browsing TV captions', () => {
  for (const tv of [false,true]) for (const reason of ['timing','early','menu']) {
    if (reason === 'menu' && !tv) continue;
    let reply;
    const {m,v,root,changes,panel,open,press} = vidSrcFixture({postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) reply = ports[0];
    }},tv);
    Object.assign(v,{currentSrc:'movie',readyState:4});
    const state = {currentCues:[],subOffset:0};
    m.window.__JW = {video:v,state,SUB:{results:[]}};
    let color = 'white';
    root.style = {length:1,item:()=>'--sub-color',getPropertyValue:()=>color,setProperty:(key,x)=>{color=x;}};
    const timing = el('div',{querySelector:()=>({textContent:'0s'}),querySelectorAll:()=>[-1,1].map(n=>({
      click(){state.subOffset+=n*0.25;}
    }))});
    panel.closest = ()=>({querySelector:()=>timing});
    panel.querySelectorAll = ()=>[];
    if (reason === 'early') {
      const control = {value:'eng',matches:s=>s.includes('.jw-select'),closest:()=>({querySelector:()=>v})};
      m.window.emit('change',{type:'change',target:{closest:()=>control}});
      m.advance(1);
    }
    v.paused = false;
    m.document.emit('playing',{target:v});
    reply.postMessage({language:reason==='early'?'spa':reason==='menu'?'eng':undefined,
      timing:0.5,vid:{'--sub-color':'yellow'}});
    if (reason === 'menu') open();
    m.advance(500);
    state.currentCues = [{}];
    state.subOffset = 0;
    panel.notifyClass?.();
    m.advance(500);
    if (reason === 'menu') press('back');
    m.advance(1000);
    assert.equal(state.subOffset,0.5,reason);
    assert.equal(color,'yellow',reason);
    assert.deepEqual(changes,[],reason);
  }
});

test('a lost startup request gets one retry, but an empty reply or replaced video never does', () => {
  for (const reason of ['retry','empty','replaced','dropped']) {
    let count = 0;
    const {m,v,changes} = vidSrcFixture({postMessage(data,origin,ports) {
      if (!data.imEpisodeCaptions) return;
      count++;
      if (reason === 'empty') ports[0].postMessage(null);
      if (reason === 'retry' && count === 2) ports[0].postMessage({language:'off'});
    }});
    Object.assign(v,{currentSrc:'first',readyState:4,paused:false});
    m.document.emit('playing',{target:v});
    if (reason === 'replaced') v.currentSrc = 'new';
    m.advance(6000);
    assert.equal(count,reason==='retry'||reason==='dropped'?2:1);
    assert.deepEqual(changes,reason==='retry'?['off']:[]);
  }
});

test('VidSrc autoplay waits for new cues before restoring style and sync, without seeking or changing audio', () => {
  for (const tv of [false,true]) {
    let reply, original, ended;
    const {m,v,root,changes,panel} = vidSrcFixture({postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) reply = ports[0];
      if (data.imLanguage) original = ports[0];
      if (data.imEnded) ended = data.captions;
    }},tv);
    Object.assign(v,{currentSrc:'next',paused:false,readyState:4,currentTime:41,duration:1204,
      audioTracks:[{language:'ja',enabled:true},{language:'en',enabled:false}]});
    const state = {currentCues:[{}],subOffset:0};
    const results = [{SubLanguageID:'eng'}];
    m.window.__JW = {video:v,state,SUB:{results}};
    const active = el('div',{dataset:{idx:0},textContent:'Episode 2'});
    active.classList.add('active');
    const query = root.querySelector;
    root.querySelector = s=>s.includes('.jw-result.active') ? active : query(s);
    root.querySelectorAll = panel.querySelectorAll = ()=>[active];
    let color = 'white';
    root.style = {length:1,item:()=>'--sub-color',getPropertyValue:()=>color,setProperty:(k,x)=>{color=x;}};
    const timing = el('div',{querySelector:()=>({textContent:'0s'}),querySelectorAll:()=>[-1,1].map(n=>({
      click(){state.subOffset+=n*0.25;}
    }))});
    panel.closest = ()=>({querySelector:()=>timing});
    m.document.emit('playing',{target:v});
    reply.postMessage({language:'spa',timing:0.5,vid:{'--sub-color':'yellow'}});
    original.postMessage('en');
    m.advance(1500);
    assert.deepEqual(changes,['spa']);
    assert.equal(state.subOffset,0);
    state.currentCues = [{}];
    m.advance(300);
    assert.equal(state.subOffset,0);
    results[0].SubLanguageID = 'spa';
    m.advance(350);
    assert.equal(state.subOffset,0.5);
    assert.equal(color,'yellow');
    assert.equal(v.audioTracks[1].enabled,true);
    assert.equal(v.currentTime,41);
    v.ended = true;
    v.currentTime = v.duration;
    m.document.emit('ended',{target:v});
    assert.equal(ended.language,'spa');
    assert.equal(ended.timing,0.5);
    assert.equal(ended.vid['--sub-color'],'yellow');
    assert.equal(ended.file,undefined);
  }
});

test('VidSrc autoplay keeps Off and drops delayed replies after a manual choice or source replacement', () => {
  for (const tv of [false,true]) for (const reason of ['off','edited','replaced']) {
    let reply;
    const {m,v,root,cc,changes} = vidSrcFixture({postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) reply = ports[0];
    }},tv);
    Object.assign(v,{currentSrc:'next',readyState:4,paused:false});
    const query = root.querySelector;
    root.querySelector = s=>s==='video' ? v : query(s);
    m.document.emit('playing',{target:v});
    if (reason === 'replaced') v.currentSrc = 'newer';
    if (reason === 'edited') m.window.emit('change',{target:{closest:()=>({closest:()=>root})}});
    reply.postMessage({language:'off'});
    m.advance(1500);
    assert.equal(cc.classList.contains('active'),reason !== 'off');
    assert.deepEqual(changes,reason === 'off' ? ['off'] : []);
  }
});

test('a late VidSrc default can be corrected once without fighting a new choice', () => {
  for (const language of ['off','spa']) for (const edit of [false,true]) {
    let reply;
    const {m,v,root,panel,cc,changes} = vidSrcFixture({postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) reply = ports[0];
    }});
    Object.assign(v,{currentSrc:'next',readyState:4,paused:false});
    cc.classList.remove('active');
    const active = el('div',{dataset:{idx:0},textContent:'File'});
    const query = root.querySelector;
    root.querySelector = s=>s === 'video' ? v : s.includes('.jw-result.active') ? active : query(s);
    root.querySelectorAll = panel.querySelectorAll = ()=>[active];
    const state = {currentCues:[]}, results = [{SubLanguageID:'spa'}];
    m.window.__JW = {video:v,state,SUB:{results}};
    m.document.emit('playing',{target:v});
    reply.postMessage({language});
    if (language === 'spa') state.currentCues = [{}];
    m.advance(1300);
    if (edit) m.window.emit('change',{target:{closest:()=>({closest:()=>root})}});
    results[0].SubLanguageID = 'eng';
    state.currentCues = [{}];
    cc.classList.add('active');
    panel.notifyClass();
    m.advance(800);
    assert.deepEqual(changes,[...(language==='spa'?['spa']:[]),...(edit?[]:[language])]);
  }
});

test('on a server switch, late VidSrc cues respect Off and a new timing edit without losing the previous look', () => {
  for (const tv of [false,true]) for (const off of [false,true]) {
    let reply, sent;
    const {m,v,root,cc,panel,changes} = vidSrcFixture({postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) reply = ports[0];
      if (data.imCaptionUpdate) sent = data.imCaptionUpdate;
    }},tv);
    Object.assign(v,{currentSrc:'next',readyState:4,paused:false});
    const state = {currentCues:[{}],subOffset:0};
    m.window.__JW = {video:v,state,SUB:{results:[]}};
    const query = root.querySelector;
    root.querySelector = s=>s==='video' ? v : query(s);
    let color = 'white';
    root.style = {length:1,item:()=>'--sub-color',getPropertyValue:()=>color,setProperty:(key,x)=>{color=x;}};
    const timing = el('div',{querySelector:()=>({textContent:'0s'}),querySelectorAll:()=>[-1,1].map(n=>({
      click(){state.subOffset+=n*0.25;}
    }))});
    panel.closest = ()=>({querySelector:()=>timing});
    m.document.emit('playing',{target:v});
    reply.postMessage({language:'Spanish',timing:0.5,vid:{'--sub-color':'yellow'},wave:{Size:1,Color:1}});
    m.advance(300);
    assert.deepEqual(changes,['spa']);
    const control = {closest:()=>root,matches:s=>off ? s.includes('data-key="off"') : s.includes('.jw-sync')};
    m.window.emit('click',{target:{closest:()=>control}});
    if (off) cc.classList.remove('active');
    else state.subOffset = 1;
    m.advance(500);
    assert.equal(sent.language,off?'off':'Spanish');
    assert.equal(sent.timing,off?0.5:1);
    assert.equal(sent.vid['--sub-color'],'yellow');
    assert.equal(sent.wave.Size,1);
    state.currentCues = [{}];
    state.subOffset = 0;
    cc.classList.add('active');
    panel.notifyClass();
    m.advance(800);
    assert.equal(cc.classList.contains('active'),!off);
    assert.equal(state.subOffset,off?0.5:1);
    assert.equal(color,'yellow');
  }
});

test('server switches round timing to the nearest supported step and keep the exact original for the trip back', () => {
  for (const [requested,visible] of [[0.1,0],[-0.3,-0.25],[0.5,0.5]]) {
    let reply, sent;
    const {m,v,panel} = vidSrcFixture({postMessage(data,origin,ports) {
      if (data.imEpisodeCaptions) reply = ports[0];
      if (data.imCaptionUpdate) sent = data.imCaptionUpdate;
    }});
    Object.assign(v,{currentSrc:'movie',readyState:4,paused:false});
    const state = {currentCues:[{}],subOffset:0};
    m.window.__JW = {video:v,state,SUB:{results:[]}};
    const timing = el('div',{querySelector:()=>({textContent:'0s'}),querySelectorAll:()=>[-1,1].map(n=>({
      click(){state.subOffset+=n*0.25;}
    }))});
    panel.closest = ()=>({querySelector:()=>timing});
    m.document.emit('playing',{target:v});
    reply.postMessage({language:'English',timing:requested});
    assert.equal(state.subOffset,visible);
    v.paused = true;
    const control = {closest:()=>({querySelector:()=>v}),matches:()=>false};
    m.window.emit('click',{target:{closest:()=>control}});
    m.advance(1);
    assert.equal(sent.timing,requested);
  }
});

test('VidSrc waits for the preferred language before matching the new default', () => {
  let request;
  const {m,v,root,changes} = vidSrcFixture({postMessage(data,origin,ports){
    if (data.imLanguage) request = ports[0];
  }});
  Object.assign(v,{paused:false,readyState:4,currentSrc:'film'});
  const results = ['Show.HDTV.srt','Show.WEBRip.srt'].map(SubFileName=>({SubFileName,SubLanguageID:'eng'}));
  const rows = results.map((_,idx)=>el('button',{isConnected:true,dataset:{idx},click(){changes.push(idx);}}));
  const query = root.querySelector;
  root.querySelector = s=>s.includes('.jw-result.active') ? rows[0] : query(s);
  root.querySelectorAll = ()=>rows;
  const state = {currentCues:[{}]};
  m.window.__JW = {video:v,state,SUB:{fileName:'Show.WEB-DL.mkv',results}};
  m.document.emit('playing',{target:v});
  request.postMessage('es');
  m.advance(800);
  assert.deepEqual(changes,['spa']);
  results.forEach(item=>{item.SubLanguageID='spa';});
  m.advance(800);
  assert.deepEqual(changes,['spa']);
  state.currentCues = [{}];
  m.advance(800);
  assert.deepEqual(changes,['spa',1]);
});

test('VidSrc waits for loaded cues and only corrects an untouched default once, on TV and phone', () => {
  for (const tv of [false,true]) for (const reason of ['default','offset','early','manual','off','saved','stale','late']) {
    const m = make(tv), v = Object.assign(m.video(),{paused:false,readyState:4,currentSrc:'movie'});
    const root = el('div'), menu = el('div'), cc = el('button'), changes = [];
    m.nodes.push(v);
    const rows = [1,0].map((idx,i)=>el('div',{isConnected:true,dataset:{idx},click(){changes.push(i);}}));
    const selected = rows[reason === 'saved' ? 1 : 0];
    const off = el('button',{closest:s=>s === '.jw-menu' ? menu : null});
    if (reason !== 'off') cc.classList.add('active');
    v.closest = s=>s === '#player.jw' ? root : null;
    root.querySelector = s=>s === 'video' ? v : s.includes('data-key="off"') ? off : s === '#ccBtn' ? cc :
      s.includes('.jw-result.active') ? selected : null;
    root.querySelectorAll = ()=>rows;
    const state = {currentCues:[],subOffset:reason === 'offset' ? 0.25 : 0};
    const jw = {video:v,state,SUB:{fileName:'Show.WEB-DL.mkv',
      results:[{SubFileName:'Show.WEBRip.srt'},{SubFileName:'Show.HDTV.srt'}]}};
    if (reason !== 'late') m.window.__JW = jw;
    if (reason === 'early') m.window.emit('click',{target:{closest:()=>({closest:()=>root})}});
    m.document.emit('playing',{target:v});
    m.advance(700);
    assert.deepEqual(changes,[]);
    if (reason === 'manual') root.emit('click',{target:{closest:()=>menu}});
    if (reason === 'stale') v.currentSrc = 'other';
    if (reason === 'late') m.window.__JW = jw;
    state.currentCues.push({});
    m.advance(500);
    if (reason !== 'stale') m.document.emit('playing',{target:v});
    m.advance(13000);
    assert.deepEqual(changes,['default','late'].includes(reason) ? [1] : [],reason);
  }
});

test('VidSrc restores a working file once if an automatic download fails, respecting Off and new results', () => {
  for (const tv of [true,false]) for (const reason of ['failed','slow failure','off','new list','loading']) {
    const m = make(tv), root = el('div'), cc = el('button'), changes = [];
    const v = Object.assign(m.video(),{paused:false,readyState:4,currentSrc:'movie'});
    m.nodes.push(v);
    cc.classList.add('active');
    v.closest = s=>s === '#player.jw' ? root : null;
    const state = {currentCues:[{}]};
    const results = [{SubFileName:'Show.HDTV.srt'},{SubFileName:'Show.WEBRip.srt'}];
    m.window.__JW = {video:v,state,SUB:{fileName:'Show.WEB-DL.mkv',results}};
    const rows = results.map((_,idx)=>el('button',{isConnected:true,dataset:{idx},click(){changes.push(idx);}}));
    let active = rows[0];
    root.querySelector = s=>s === '#ccBtn' ? cc : s.includes('.jw-result.active') ? active : null;
    root.querySelectorAll = ()=>rows;
    m.document.emit('playing',{target:v});
    m.advance(1000);
    assert.deepEqual(changes,[1]);
    active = rows[1];
    if (reason === 'slow failure') m.advance(3500);
    state.currentCues = [];
    if (reason !== 'loading') active = null;
    cc.classList.remove('active');
    if (reason === 'off') root.emit('click',{target:{closest:()=>cc}});
    if (reason === 'new list') results[0] = {SubFileName:'Other.srt'};
    m.advance(13000);
    assert.deepEqual(changes,['failed','slow failure'].includes(reason) ? [1,0] : [1],reason);
  }
});

test('VidSrc TV timing moves earlier or later, resets and never seeks the video', () => {
  const {panel,open,press,v,changes} = vidSrcFixture();
  const value = {textContent:'0s'};
  const group = {
    querySelector:()=>value,
    querySelectorAll:()=>[-0.25,0.25].map(delta=>({click(){value.textContent = (parseFloat(value.textContent) + delta)+'s';}})),
    closest:()=>({querySelector:()=>({textContent:'Reset timing',click(){value.textContent='0s';}})})
  };
  panel.closest = ()=>({querySelector:()=>group});
  panel.querySelectorAll = ()=>[];
  open();
  press('left','left','left','right');
  assert.equal(value.textContent,'-0.25s');
  press('down','ok');
  assert.equal(value.textContent,'0s');
  press('up','right','ok');
  assert.equal(value.textContent,'0.25s');
  assert.deepEqual(changes,[]);
  assert.equal(v.paused,true);
  assert.equal(v.currentTime,60);
});

test('an idle subtitle menu gets out of the way without changing the playing file', () => {
  const {m,v,open,changes} = vidSrcFixture();
  v.paused = false;
  open();
  assert.equal(m.document.documentElement.classList.contains('im-osd-open'),true);
  m.advance(20100);
  assert.equal(m.document.documentElement.classList.contains('im-osd-open'),false);
  assert.deepEqual(changes,[]);
});

test('TV VidSrc uses its own languages and Off even with no browser tracks', () => {
  const {changes,press,open} = vidSrcFixture();
  open(); press('down','back','back');
  assert.deepEqual(changes,[]);
  open(); press('up','ok');
  open(); press('down','ok');
  open(); press('down','ok');
  assert.deepEqual(changes,['off','eng','spa']);
});

test('VidSrc and Wave keep regional captions when one uses a code and the other uses a name', () => {
  for (const tv of [false,true]) {
    const {tick,calls,line}=firstVidSrc(tv,{language:'Portuguese (BR)'});
    tick(7000);
    assert.equal(calls[0]?.request.language,'pt-BR');
    calls[0].port.postMessage({language:'pt-BR',duration:300,cues:[[53,63,'Olá']]});
    assert.equal(line(),'Olá');
    const {m,v,rows,changes}=waveTv({postMessage(data,origin,ports){
      if(data.imEpisodeCaptions) ports[0].postMessage({language:'pt-BR'});
    }},tv);
    rows.splice(3);
    rows[1].textContent='Portuguese (BR)';
    rows[2].textContent='Portuguese';
    Object.assign(v,{currentSrc:'episode',paused:false,readyState:4});
    m.document.emit('playing',{target:v});
    m.advance(4000);
    assert.deepEqual(changes,[1]);
  }
});

test('a native TV subtitle choice keeps its region across episodes and older server handoffs', () => {
  function episode(prefs,legacy) {
    const changes=[];
    const parent={postMessage(data,origin,ports) {
      if(data.imEpisodeCaptions) ports[0].postMessage(prefs);
      if(data.imCaptionUpdate) changes.push(data.imCaptionUpdate);
      if(data.imPosition===0) ports[0].postMessage(legacy ? {at:30,caption:legacy} : 0);
    }};
    const m=make(true,parent,false,'vidlink.pro'),v=m.video();
    if (legacy) v.currentTime=0;
    Object.assign(v,{paused:false,readyState:4,currentSrc:'episode',textTracks:[
      {kind:'subtitles',language:'pt-PT',mode:'showing',label:'Portuguese'},
      {kind:'subtitles',language:prefs||legacy?'pt-br':'pt-BR',mode:'disabled',label:'Brazilian Portuguese'}
    ]});
    m.nodes.push(v);
    m.document.fullscreenElement=v;
    m.window.__imFs(true);
    m.document.emit('playing',{target:v});
    if (legacy) m.document.emit('timeupdate',{target:v});
    m.advance(11000);
    return {m,v,changes};
  }
  const {m,v,changes}=episode();
  for(const key of ['up','right','right','ok','down','ok']) m.window.__imTvKey(key);
  m.advance(600);
  assert.equal(v.textTracks[1].mode,'showing');
  const prefs=changes.at(-1);
  assert.equal(prefs.language,'pt-BR');
  assert.equal(episode(prefs).v.textTracks[1].mode,'showing');
  assert.equal(episode(null,prefs.language).v.textTracks[1].mode,'showing');
});

test('VidSrc carries a language change across servers even when the viewer uses the default file', () => {
  const captions = [];
  const {m,v,panel,press,open} = vidSrcFixture({postMessage(data) {
    if (data.imPosition) captions.push(data.caption);
  }});
  Object.assign(v,{currentTime:60,duration:1308,readyState:4,paused:false,currentSrc:'episode'});
  panel.querySelectorAll = ()=>[];
  open();
  press('up','ok');
  assert.equal(captions.at(-1),'off');
  open();
  press('right','down','down','ok');
  const row = el('div',{textContent:'Spanish'});
  row.classList.add('active');
  panel.querySelectorAll = ()=>[row];
  m.advance(550);
  press('back','back');
  v.currentTime = 70;
  m.document.emit('timeupdate',{target:v});
  assert.equal(captions.at(-1),'es');
});

test('VidSrc scrolling reuses the list and OK rejects a file that has since been replaced', () => {
  const {m,v,panel,changes,press,open} = vidSrcFixture();
  v.getRootNode = ()=>m.document;
  let scans = 0;
  const file = n => el('div',{textContent:'File '+n,click(){changes.push(n);}});
  const rows = Array.from({length:60},(_,i)=>file(i));
  rows[0].classList.add('active');
  panel.querySelectorAll = ()=>{scans++;return rows;};
  open();
  const initial = scans;
  press(...Array(40).fill('down'));
  assert.equal(scans,initial);
  rows[40] = file(99);
  press('ok');
  assert.ok(scans > initial);
  assert.deepEqual(changes,[]);
  press(...Array(40).fill('down'),'ok');
  assert.deepEqual(changes,[99]);
});

test('VidSrc TV retries the checked language once when a search ended without files or cues', () => {
  const {m,v,panel,changes,press,open} = vidSrcFixture();
  m.window.__JW = {video:v,state:{currentCues:[]},SUB:{results:[]}};
  panel.querySelectorAll = () => [];
  open();
  m.advance(6500);
  assert.deepEqual(changes,[]);
  press('right','ok');
  assert.deepEqual(changes,['eng']);
  // Confirming English again while that search is pending must not start a second one.
  press('right','ok');
  assert.deepEqual(changes,['eng']);
});

test('VidSrc TV keeps a working file when confirming the checked language and release', () => {
  const {m,v,panel,changes,press,open} = vidSrcFixture();
  m.window.__JW = {video:v,state:{currentCues:[{}]},SUB:{results:[{SubLanguageID:'eng'}]}};
  const row = el('div',{dataset:{idx:0},textContent:'English.srt',click:()=>changes.push('file')});
  row.classList.add('active');
  panel.querySelectorAll = () => [row];
  open();
  press('right','ok','ok');
  assert.deepEqual(changes,[]);
  assert.equal(m.document.documentElement.classList.contains('im-osd-open'),false);
});

test('VidSrc waits for the requested language and fresh cues after an out-of-order response', () => {
  const {m,v,panel,changes,press,open} = vidSrcFixture();
  const state = {currentCues:[{}]}, SUB = {};
  m.window.__JW = {video:v,state,SUB};
  function respond(language) {
    SUB.results = [1,2].map(()=>({SubLanguageID:language}));
    const rows = SUB.results.map((_,idx)=>el('div',{dataset:{idx},textContent:language+idx,
      click(){changes.push(language+idx);}}));
    rows[0].classList.add('active');
    panel.querySelectorAll = ()=>rows;
  }
  respond('eng');
  open();
  press('right','down','ok');
  for (const code of ['eng','spa']) {
    respond(code);
    if (code === 'spa') state.currentCues = [];
    m.advance(550);
    press('down','ok');
    assert.deepEqual(changes,['spa']);
    press('back');
  }
  state.currentCues = [{}];
  m.advance(550);
  press('down','ok');
  assert.deepEqual(changes,['spa','spa1']);
});

test('VidSrc shows every file per language and never applies stale search results', () => {
  const {m,changes,panel,cc,select,press,open} = vidSrcFixture();
  const files = lang => [1,2,3].map(n => {
    const row = el('div',{textContent:'Title.S01E06.'+lang+'.HDTV.srt', click() {
      changes.push(lang+n);
      rows.forEach(r=>r.classList.toggle('active',r===row));
      cc.classList.add('active');
    }});
    if (n===1) row.classList.add('active');
    return row;
  });
  let rows = files('eng');
  panel.querySelectorAll = () => rows;
  const visible = () => m.document.documentElement.classList.contains('im-osd-open');
  open(); press('down','ok');
  assert.deepEqual(changes,['eng2']);
  assert.equal(visible(),false);
  open(); press('ok');
  assert.deepEqual(changes,['eng2']);
  open(); press('right','down','ok');
  assert.equal(select.value,'spa');
  assert.equal(visible(),true);
  press('back','back');
  open();
  press('down','ok');
  assert.deepEqual(changes,['eng2','spa']);
  press('back');
  rows = files('spa');
  rows[0].classList.remove('active');
  m.advance(550);
  // A slow default download must finish before an alternate can be chosen.
  press('down','ok');
  assert.deepEqual(changes,['eng2','spa']);
  press('back');
  rows[0].classList.add('active');
  m.advance(550);
  press('down','down','ok');
  assert.deepEqual(changes,['eng2','spa','spa3']);
  assert.equal(visible(),false);
  // A redraw with no provider check mark must retain focus on file 3.
  rows = files('spa');
  rows[0].classList.remove('active');
  open(); press('ok');
  assert.deepEqual(changes,['eng2','spa','spa3','spa3']);
  open(); press('up','up','up','ok');
  assert.equal(changes.at(-1),'off');
  assert.equal(visible(),false);
});

test('a TV server switch can carry a paused caption choice, scoped to one episode and matching runtime', () => {
  const m = make(true,null,false,'intomovies.vercel.app');
  const source = {}, frame = el('iframe',{contentWindow:source,closest:()=>({})});
  m.nodes.push(frame);
  const post = (imPosition,lengthSeconds) => {
    let result;
    const port = {postMessage:data=>{result=data;},close(){}};
    m.window.emit('message',{source,data:{imPosition,lengthSeconds,paused:true,caption:'es'},ports:imPosition?[]:[port]});
    return result;
  };
  frame.src = 'https://embedwave.cc/embed/tv/8592/1/6';
  post(32,1308);
  frame.src = 'https://vidsrc.to/embed/tv/8592/1/6';
  assert.deepEqual({...post(0,1308)}, {at:32,paused:true,caption:'es'});
  // Do not let an older resume record override a more recent menu edit.
  m.window.__imStartup = {episodeCaptions:()=>({language:'off',timing:0.5})};
  assert.deepEqual({...post(0,1308)}, {at:32,paused:true,caption:undefined});
  assert.equal(post(0,1608),0);
  frame.src = 'https://vidsrc.to/embed/tv/8592/1/7';
  assert.equal(post(0,1308),0);
});

test('a paused replacement video waits for delayed captions and ignores a changed source', () => {
  for (const changed of [false,true]) {
    const m = make(true,{postMessage(data,origin,ports) {
      if (data.imPosition === 0) ports[0].postMessage({at:32,paused:true,caption:'es'});
    }});
    const v = Object.assign(m.video(), {currentSrc:'one',currentTime:0,readyState:4,paused:false,textTracks:[]});
    m.nodes.push(v);
    m.document.emit('playing',{target:v});
    assert.deepEqual([v.currentTime,v.paused],[32,true]);
    m.advance(1500);
    if (changed) v.currentSrc = 'two';
    v.textTracks = [{language:'en',mode:'showing'},{language:'es',mode:'disabled'}];
    m.advance(300);
    assert.deepEqual(v.textTracks.map(t=>t.mode), changed ? ['showing','disabled'] : ['disabled','showing']);
  }
});

test('TV speed uses VidSrc’s own menu so its saved rate and the player agree', () => {
  const m = make(), box = el('section'), v = box.appendChild(m.video());
  m.nodes.push(v);
  m.document.fullscreenElement = box;
  v.playbackRate = 1;
  let opened = false;
  let selected = false;
  const menu = {querySelector: () => ({click() {opened = false;}}), querySelectorAll: () =>
    [{textContent:'1.25×', click(){selected = true; v.playbackRate=1.25;}}]};
  const root = {
    querySelector: () => null,
    querySelectorAll: s => s.includes('.jw-nav') ? [{textContent:'Speed', click(){ opened = true; }}] :
      opened ? [{textContent:'Speed', closest:()=>menu}] : []
  };
  v.closest = s => s === '#player.jw' ? root : null;
  for (const key of ['ok','right','right','ok']) m.window.__imTvKey(key);
  assert.equal(v.playbackRate,1.25);
  assert.ok(selected);
  assert.equal(opened,false);
});

test('embedded wrappers cannot duplicate remote presses, even on two fast Right presses', () => {
  const parent = {postMessage() {}};
  const m = make(true, parent), received = [];
  m.nodes.push(el('iframe', {contentWindow:{postMessage(data) {
    if (data.imTvKey) received.push(data.imTvKey);
  }}}));
  for (const imTvKey of ['ok', 'right', 'right', 'ok']) {
    let consumed = false;
    m.window.emit('message', {source:parent, data:{imTvKey, imOuter:true},
      stopImmediatePropagation() { consumed = true; }});
    if (!consumed) received.push(imTvKey);
  }
  assert.deepEqual(received, ['ok', 'right', 'right', 'ok']);
});

test('the TV CC shortcut offers a server change instead of changing speed on a stream with no tracks', () => {
  const sent = [], parent = {postMessage(data){sent.push(data);}};
  const m = make(true,parent), box = el('section'), film = box.appendChild(m.video());
  m.nodes.push(film);
  m.document.fullscreenElement = box;
  for (const imTvKey of ['up','right','right','ok']) {
    m.window.emit('message',{source:parent,stopImmediatePropagation(){},data:{imTvKey,imOuter:true,imServer:'AnimePahe'}});
  }
  assert.equal(film.playbackRate,1);
  assert.equal(sent.filter(msg=>msg.imServerRequest).length,1);
});

test('TV provider name travels to the fullscreen clock and a recovery prompt clears paused controls', () => {
  const parent = {postMessage() {}};
  const m = make(true, parent), box = el('section');
  const film = box.appendChild(m.video());
  film.paused = true;
  m.nodes.push(film);
  m.document.fullscreenElement = box;
  const send = imTvKey => m.window.emit('message', {source:parent, stopImmediatePropagation() {},
    data:{imTvKey, imOuter:true, imServer:'Wave'}});
  send('up');
  const labels = node => [node.textContent, ...node.children.flatMap(labels)];
  assert.ok(labels(box).includes('Wave  ↓ Servers  ·  1:00'));
  assert.ok(m.document.documentElement.classList.contains('im-osd-open'));
  send('dismiss_controls');
  m.advance(1000);
  assert.ok(!m.document.documentElement.classList.contains('im-osd-open'));
  assert.equal(film.paused, true);
});

test('TV clock, captions and transport stay with the same front video between presses', () => {
  const m = make(), box = el('section');
  const behind = box.appendChild(m.video()), film = box.appendChild(m.video());
  m.document.fullscreenElement = box;
  m.nodes.push(behind,film);
  behind.currentTime = 600;
  behind.textTracks = [{label:'French',mode:'showing'}];
  film.textTracks = [{label:'English',mode:'showing'}];
  film.getBoundingClientRect = () => ({left:100,top:30,right:1820,bottom:1050});
  m.document.elementsFromPoint = () => [film,behind,box];
  const labels = node => [node.textContent, ...node.children.flatMap(labels)];
  m.window.__imTvKey('ok');
  assert.ok(labels(box).includes('1:00'));
  m.advance(1000);
  assert.ok(labels(box).includes('1:00'));
  assert.ok(labels(box).includes('CC: English'));
  m.window.__imTvKey('media_fwd');
  m.advance(500);
  assert.ok(labels(box).includes('1:15'));
  assert.equal(behind.currentTime,600);
});

test('a hidden server cannot keep the picker hidden while the visible film is paused', () => {
  const m = make(true, null, false, 'embedwave.cc');
  let visible = 0;
  const servers = [0,1].map(i => el('iframe', {contentWindow:{},checkVisibility:()=>visible===i}));
  m.nodes.push(...servers);
  const playing = (i,value) => m.window.emit('message',{source:servers[i].contentWindow,data:{imPlaying:value}});
  const hidden = () => m.document.documentElement.classList.contains('im-playing');
  playing(0,true);
  assert.equal(hidden(),true);
  playing(1,true);
  playing(0,false);
  assert.equal(hidden(),false);
  playing(1,true);
  assert.equal(hidden(),false);
  visible = 1;
  m.window.__imTvKey('wake');
  assert.equal(hidden(),true);
  playing(0,false);
  assert.equal(hidden(),true);
  visible = 0;
  m.window.__imTvKey('wake');
  assert.equal(hidden(),false);
});

test('Back accepts one matching reply from the visible child and ignores stale replies', () => {
  const m = make(), box = el('section'), sent = [];
  const source = {postMessage(data){ sent.push(data.imBackRequest); }};
  const frame = box.appendChild(el('iframe',{contentWindow:source}));
  m.document.fullscreenElement = box;
  m.nodes.push(frame);
  m.window.emit('message',{source,data:{imOsdOpen:true}});
  frame.checkVisibility = () => false;
  assert.equal(m.window.__imTvOsdBack(1), false);
  frame.checkVisibility = () => true;
  assert.equal(m.window.__imTvOsdBack(2), null);
  const reply = (sender, id, handled) => m.window.emit('message',{source:sender,data:{imBackReply:id,handled}});
  reply({}, 2, false);
  reply(source, 1, false);
  assert.equal(m.window.__imTvBackResult(2), null);
  reply(source, 2, true);
  reply(source, 2, false);
  assert.equal(m.window.__imTvBackResult(2), true);
  assert.deepEqual(sent,[2]);
  m.window.__imTvOsdBack(3);
  frame.checkVisibility = () => false;
  reply(source, 3, false);
  assert.equal(m.window.__imTvBackResult(3), true);
});

test('a replacement video does not inherit another video’s open captions or controls', () => {
  for (const delay of [0, 550]) {
    const m = make(), box = el('section');
    m.document.fullscreenElement = box;
    const videos = ['English','French'].map(label => {
      const v = box.appendChild(m.video());
      v.textTracks = [{label,kind:'captions',mode:'showing'}];
      return v;
    });
    m.nodes.push(...videos);
    let front = 0;
    m.document.elementsFromPoint = () => [videos[front], videos[1-front], box];
    for (const key of ['ok','right','right','ok']) m.window.__imTvKey(key);
    assert.ok(m.document.documentElement.classList.contains('im-osd-open'));
    front = 1;
    m.advance(delay);
    assert.equal(m.window.__imTvOsdBack(), false);
    assert.equal(m.document.documentElement.classList.contains('im-osd-open'), false);
    assert.equal(videos[1].textTracks[0].mode, 'showing');
  }
});

test('queued Exit from a hidden server cannot close the active fullscreen player', () => {
  const m = make(), box = el('section');
  m.document.fullscreenElement = box;
  let exits = 0;
  m.document.exitFullscreen = async () => { exits++; };
  const frames = [0,1].map(i => box.appendChild(el('iframe', {
    contentWindow:{}, checkVisibility:()=>i === 1
  })));
  m.nodes.push(...frames);
  frames.forEach((frame, i) => {
    m.window.emit('message',{source:frame.contentWindow,data:{imExitFs:true}});
    assert.equal(exits, i);
  });
});

test('Back follows a nested server switch even without a playback or visibility report', () => {
  const site = make(true, null, false, 'intomovies.vercel.app');
  const queue = [];
  function flush() { while (queue.length) queue.shift()(); }
  function attach(parent, host, visible) {
    const upstream = {postMessage(data) {
      queue.push(() => parent.window.emit('message', {source:downstream, data}));
    }};
    const downstream = {postMessage(data) {
      queue.push(() => child.window.emit('message', {source:upstream, data, stopImmediatePropagation() {}}));
    }};
    const child = make(true, upstream, false, host);
    const frame = el('iframe',{contentWindow:downstream, checkVisibility:visible});
    parent.nodes.push(frame);
    return child;
  }
  const wrapper = attach(site, 'embedwave.cc', ()=>true);
  site.document.fullscreenElement = site.nodes[0];
  let visible = 0;
  const servers = [0,1].map(i => {
    const leaf = attach(wrapper, 'player.example', ()=>visible === i);
    leaf.nodes.push(leaf.video());
    return leaf;
  });
  site.window.__imFs(true);
  flush();
  for (const frame of [wrapper, ...servers]) frame.advance(3100);
  flush();
  const controls = i => servers[i].document.documentElement.classList.contains('im-osd-open');
  function back(id, expected) {
    assert.equal(site.window.__imTvOsdBack(id), null);
    flush();
    assert.equal(site.window.__imTvBackResult(id), expected);
  }
  site.window.__imTvKey('ok');
  flush();
  assert.equal(controls(0), true);
  visible = 1;
  back(1, false);
  assert.equal(controls(0), true);
  visible = 0;
  back(2, true);
  assert.equal(controls(0), false);
  back(3, false);
  visible = 1;
  site.window.__imTvKey('ok');
  flush();
  visible = 0;
  servers[0].document.emit('playing',{target:servers[0].nodes[0]});
  flush();
  back(4, false);
  visible = 1;
  back(5, true);
  assert.equal(controls(1), false);
});

test('double tap preserves playback when the provider toggles it on the first tap', () => {
  for (const paused of [true, false]) {
    const m = make(false), v = m.video();
    v.paused = paused;
    m.document.fullscreenElement = v;
    m.nodes.push(v);
    for (let i = 0; i < 2; i++) {
      let prevented = false;
      m.document.emit('touchstart', {touches:[{clientX:1500,clientY:500}], composedPath:() => [v]});
      m.document.emit('touchend', {preventDefault(){prevented = true;}, stopPropagation(){}});
      if (!prevented) v.paused = !v.paused;
      m.advance(120);
    }
    assert.equal(v.currentTime,75);
    assert.equal(v.paused,paused);
  }
});

test('a replacement stream on the same element never inherits taps or the old hold speed', () => {
  const m = make(false), v = m.video();
  m.document.fullscreenElement = v;
  m.nodes.push(v);
  const down = () => m.document.emit('touchstart',{touches:[{clientX:1500,clientY:300}],composedPath:()=>[v]});
  const up = () => m.document.emit('touchend',{preventDefault(){},stopPropagation(){}});
  v.currentSrc = 'film-one';
  v.paused = false;
  down(); up(); m.advance(120);
  v.currentSrc = 'film-two';
  v.currentTime = 0;
  v.paused = true;
  down(); up();
  assert.deepEqual([v.currentTime,v.paused],[0,true]);
  v.playbackRate = 1.5;
  v.paused = false;
  down(); m.advance(500);
  assert.equal(v.playbackRate,2);
  v.currentSrc = 'film-three';
  v.playbackRate = 1;
  up();
  assert.equal(v.playbackRate,1);
  down();
  m.document.emit('emptied',{target:v});
  m.document.emit('loadstart',{target:v});
  m.advance(500);
  assert.equal(v.playbackRate,1);
});

test('VidSrc wakes on pointerdown and a second bare tap hides the bar without pausing', () => {
  const m = make(false), root = el('div'), v = root.appendChild(m.video());
  m.document.fullscreenElement = root;
  m.nodes.push(v);
  root.classList.add('jw');
  v.paused = false;
  v.closest = s => s.includes('.show-ui') && root.classList.contains('show-ui') ? root : null;
  function tap() {
    let consumed = false;
    m.window.emit('pointerdown', {pointerType:'touch',target:v});
    root.classList.add('show-ui');
    m.document.emit('touchstart',{touches:[{clientX:960,clientY:200}],composedPath:()=>[v]});
    m.document.emit('touchend',{preventDefault(){consumed = true;},stopPropagation(){}});
    return consumed;
  }
  assert.equal(tap(), false);
  assert.ok(root.classList.contains('show-ui'));
  assert.equal(tap(), true);
  assert.equal(root.classList.contains('show-ui'), false);
  assert.ok(root.classList.contains('mouse-idle'));
  assert.equal(v.paused, false);
  root.querySelector = () => el('div');
  assert.equal(tap(), false);
  assert.equal(tap(), false);
});

test('phone taps ignore options, the center and distant taps, and show only actual seek distance', () => {
  const m = make(false), v = m.video();
  const dialog = el('dialog', {showModal(){}, close(){}});
  m.document.createElement = tag => tag === 'dialog' ? dialog : el(tag);
  m.document.fullscreenElement = v;
  m.nodes.push(v);
  const option = el('div',{matches:s=>s.includes('[role="option"]')});
  const down = (x, target) => m.document.emit('touchstart',{
    touches:[{clientX:x,clientY:300}],composedPath:()=>[target,v]});
  const up = () => m.document.emit('touchend',{preventDefault(){},stopPropagation(){}});
  const tap = (x, target) => { down(x,target); up(); m.advance(60); };
  tap(950); tap(950); tap(100); tap(500); tap(500,option); tap(500,option);
  assert.equal(v.currentTime,60);
  v.currentTime = 2;
  tap(100); tap(100); tap(100);
  assert.equal(v.currentTime,0);
  assert.match(dialog.children[0].textContent,/−2s/);
  down(1500); m.advance(500);
  assert.equal(v.playbackRate,1);
  assert.match(dialog.children[0].textContent,/Play to use/);
  up();
  v.paused = false;
  v.currentTime = 6;
  down(100); m.advance(1100);
  v.currentTime = 7;
  up();
  assert.equal(v.currentTime,3);
});

test('cancel discards rewind, restores speed and separates taps without breaking normal holds', () => {
  const m = make(false), v = m.video();
  m.document.fullscreenElement = v;
  m.nodes.push(v);
  const down = x => m.document.emit('touchstart',{touches:[{clientX:x,clientY:300}],composedPath:()=>[v]});
  const up = () => m.document.emit('touchend',{preventDefault(){},stopPropagation(){}});
  const cancel = () => m.document.emit('touchcancel');
  down(100); m.advance(1100); cancel();
  assert.equal(v.currentTime,60);
  down(100); m.advance(1100); up();
  assert.equal(v.currentTime,57);
  v.paused = false;
  v.playbackRate = 1.25;
  down(1500); m.advance(500);
  assert.equal(v.playbackRate,2);
  cancel();
  assert.equal(v.playbackRate,1.25);
  down(1500); up(); m.advance(70); down(1500); cancel(); m.advance(70); down(1500); up();
  assert.equal(v.currentTime,57);
});

test('VidSrc TV fullscreen hides Vidstack media-controls/.vds-controls and KeepFast #sv/#sh', () => {
  const inner = make(true, {}, false, 'stellardraftnexus.com');
  const innerCss = inner.document.head.children[0].textContent;
  assert.match(innerCss, /html\.im-fs \[data-media-player\] :is\(\[data-media-controls\],media-controls,\.vds-controls\).*\{display:none!important\}/);
  assert.match(innerCss, /:root\.im-osd-open \.jw-captions,:root\.im-osd-open :is\(\[data-media-captions\],\.vds-captions\)\{bottom:25vh!important\}/);
  assert.doesNotMatch(innerCss, /html\.im-fs :is\(#sv,#sh\)/);

  const kf = make(true, {}, false, 'keepfast.st');
  assert.match(kf.document.head.children[0].textContent, /html\.im-fs :is\(#sv,#sh,#pk,#nx\)\{display:none!important\}/);
});

test('KeepFast inner frame removes AdMaven empty-src floater wrapper and keeps real containers', () => {
  let addedFn;
  const removed = [];
  const adFrame = el('iframe', {getAttribute: k => k === 'src' ? '' : null});
  const adBox = el('div', {
    childElementCount: 1, firstElementChild: adFrame,
    hasAttribute: () => false, querySelector: () => null,
    remove() { removed.push('ad'); }
  });
  const realFrame = el('iframe', {getAttribute: k => k === 'src' ? 'https://player.example/x' : null});
  const realBox = el('div', {
    childElementCount: 1, firstElementChild: realFrame,
    hasAttribute: () => false, querySelector: () => null,
    remove() { removed.push('real-src'); }
  });
  const controlBox = el('div', {
    childElementCount: 1, firstElementChild: adFrame,
    hasAttribute: () => false, querySelector: s => s.includes('button') ? el('button') : null,
    remove() { removed.push('control'); }
  });
  const document = el('doc', {
    body: el('body'), head: el('head'), documentElement: el('html'),
    createElement: el, readyState: 'complete',
    querySelector: () => null,
    querySelectorAll(s) {
      if (s === 'body>div[style*="2147483647"]') return [adBox, realBox, controlBox];
      return [];
    }
  });
  const window = el('window', {__imTv: false, document, innerHeight: 915, innerWidth: 412});
  window.top = window.parent = {};
  vm.runInNewContext(src, {
    document, window,
    location: {hostname: 'stellardraftnexus.com', pathname: '/embed/p/movie/550', search: '', ancestorOrigins: ['https://keepfast.st']},
    MutationObserver: class {
      constructor(fn) { this.fn = fn; }
      observe(target, opts) { if (target === document && opts.attributeFilter?.includes('id')) addedFn = this.fn; }
      disconnect() {}
    },
    requestAnimationFrame() {},
    performance: {now: () => 1000}, setTimeout() { return 1; }, clearTimeout() {},
    Event, URL, URLSearchParams, getComputedStyle: () => ({opacity: '1', display: 'block'})
  });
  const css = document.head.children[0].textContent;
  assert.match(css, /body>div\[style\*="2147483647"\]:has\(>iframe:only-child:is\(:not\(\[src\]\),\[src=""\]\)\)\{display:none!important;pointer-events:none!important\}/);
  assert.ok(addedFn);
  addedFn([{target: document.body, addedNodes: [adBox]}]);
  assert.deepEqual(removed, ['ad']);
});

test('VidFast TV fullscreen hides control chrome without hiding .vf-subtitles and lifts captions for OSD', () => {
  const m = make(true, {}, false, 'player.vidfast.vc');
  const css = m.document.head.children[0].textContent;
  assert.doesNotMatch(css, /html\.im-fs\.im-started :is\(\[data-vf-player\],\.vf-player\) :is\(\.vf-controls/);
  assert.match(css, /html\.im-fs\.im-started :is\(\[data-vf-player\],\.vf-player\) :is\(\.vf-control-top,\.vf-center-controls,\.vf-center-play,\.vf-control-shelf,\.vf-control-bottom,\.vf-next-episode\)\{display:none!important\}/);
  assert.match(css, /:root\.im-osd-open :is\(\[data-vf-player\],\.vf-player\) \.vf-subtitles\{transform:translateY\(-25vh\)!important\}/);
  const phone = make(false, {}, false, 'player.vidfast.vc');
  const phoneCss = phone.document.head.children[0].textContent;
  assert.match(phoneCss, /html:not\(\.im-started\):not\(\.im-vf-manual\) :is\(\[data-vf-player\],\.vf-player\) :is\(\.vf-controls,\.vf-center-play\)\{display:none!important\}/);
});

test('VidFast TV CC detects hidden active tracks, switches via showing, and restores Off', () => {
  let savedPrefs = null;
  const parent = {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage(savedPrefs);
    }
  };
  const m = make(true, parent, false, 'player.vidfast.vc', null, '', null, null, '/movie/550');
  m.location.href = 'https://player.vidfast.vc/movie/550';
  let changes = 0;
  const tracks = [
    {kind: 'subtitles', label: 'English', language: 'en', mode: 'hidden'},
    {kind: 'subtitles', label: 'Spanish', language: 'es', mode: 'disabled'}
  ];
  tracks.dispatchEvent = event => { if (event.type === 'change') changes++; };
  const v = Object.assign(m.video(), {textTracks: tracks, readyState: 4, paused: false});
  m.document.fullscreenElement = v;
  m.nodes.push(v);

  // Open TV OSD and move focus to CC button (index 3)
  m.window.__imTvKey('wake', true);
  m.window.__imTvKey('right', true);
  m.window.__imTvKey('right', true);
  const findText = (node, re) => {
    if (re.test(node.textContent || '')) return node.textContent;
    for (const c of node.children || []) { const hit = findText(c, re); if (hit) return hit; }
  };
  assert.ok(findText(m.document.body, /CC: English/));

  // Open CC menu, move to Spanish (index 2), press OK -> must set mode='showing', not 'hidden'
  m.window.__imTvKey('ok', true);
  m.window.__imTvKey('down', true);
  m.window.__imTvKey('ok', true);
  assert.deepEqual(tracks.map(t => t.mode), ['disabled', 'showing']);
  assert.equal(v._imTrackMode, undefined);
  assert.equal(changes, 1);

  // Simulate VidFast flipping the newly active Spanish track back to 'hidden'
  tracks[1].mode = 'hidden';
  m.window.__imTvKey('wake', true);
  m.window.__imTvKey('right', true);
  m.window.__imTvKey('right', true);
  assert.ok(findText(m.document.body, /CC: Spanish/));

  // Open CC menu, move up to Off (index 0), press OK -> all disabled + change event
  m.window.__imTvKey('ok', true);
  m.window.__imTvKey('up', true);
  m.window.__imTvKey('up', true);
  m.window.__imTvKey('ok', true);
  assert.deepEqual(tracks.map(t => t.mode), ['disabled', 'disabled']);
  assert.equal(changes, 2);

  // restoreEpisodeCaptions with saved 'off' disables hidden active VidFast track
  savedPrefs = {language: 'off'};
  const m2 = make(true, parent, false, 'player.vidfast.vc', null, '', null, null, '/movie/550');
  m2.location.href = 'https://player.vidfast.vc/movie/550';
  let changes2 = 0;
  const tracks2 = [{kind: 'subtitles', label: 'English', language: 'en', mode: 'hidden'}];
  tracks2.dispatchEvent = event => { if (event.type === 'change') changes2++; };
  const v2 = Object.assign(m2.video(), {textTracks: tracks2, readyState: 4, paused: false});
  m2.nodes.push(v2);
  m2.document.emit('playing', {target: v2});
  m2.advance(50);
  assert.equal(tracks2[0].mode, 'disabled');
  assert.equal(changes2, 1);
});

test('TV fullscreen hides KeepFast fallback controls, LightServ overlays, and covers vidfast.vc and nested multi frames', () => {
  const vf = make(true, {}, false, 'vidfast.vc');
  assert.match(vf.document.head.children[0].textContent, /html\.im-fs\.im-started :is\(\[data-vf-player\],\.vf-player\) :is\(\.vf-control-top/);

  const nested = el('doc', {
    body: el('body'), head: el('head'), documentElement: el('html'),
    createElement: el, readyState: 'complete',
    querySelector: () => null, querySelectorAll: () => []
  });
  const win = el('window', {__imTv: true, document: nested, innerHeight: 1080, innerWidth: 1920});
  win.top = win.parent = {};
  vm.runInNewContext(src, {
    document: nested, window: win,
    location: {hostname: 'player.vidmario.net', pathname: '/embed/movie/550', search: '',
      ancestorOrigins: ['https://111movies.net', 'https://keepfast.st']},
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame() {},
    performance: {now: () => 1000}, setTimeout() { return 1; }, clearTimeout() {},
    Event, URL, URLSearchParams, getComputedStyle: () => ({opacity: '1', display: 'block'})
  });
  const nestedCss = nested.head.children[0].textContent;
  assert.match(nestedCss, /html\.im-fs :is\(#r\.resume,\.snd\)\{display:none!important\}/);
  assert.match(nestedCss, /html\.im-fs #root \.relative>:is\(\.top-3\.right-3,\.bottom-0\.left-0\):has\(button\)\{display:none!important\}/);
  assert.match(nestedCss, /html\.im-fs \[class\*="Controls-module__"\]\[class\*="__controls"\]/);
  assert.match(nestedCss, /html\.im-fs \.vidy-container :is\(\.pointer-events-auto,button\)/);
  assert.match(nestedCss, /html\.im-fs \.vl-player>:is\(\.cz-titlebar,\.bottom-0:has\(button\)\)/);
  assert.match(nestedCss, /:root\.im-osd-open \[class\*="VideoLayout-module__"\]\[class\*="__captions"\]\{bottom:25vh!important\}/);
  assert.match(nestedCss, /body>div\[style\*="2147483647"\]:has\(>iframe:only-child/);

  const rock = make(true, {}, false, 'vidrock.net');
  assert.match(rock.document.head.children[0].textContent, /html\.im-fs #root \.relative>:is\(\.top-3\.right-3,\.bottom-0\.left-0\):has\(button\)\{display:none!important\}/);
});

test('VidFast phone CC dialog syncs Off and language choices while ignoring Settings and Customize', () => {
  const updates = [];
  const parent = {
    postMessage(data) {
      if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
    }
  };
  const m = make(false, parent, false, 'player.vidfast.vc', null, '', null, null, '/movie/550');
  const tracks = [{kind: 'subtitles', label: 'English', language: 'en', mode: 'hidden'}];
  const v = Object.assign(m.video(), {textTracks: tracks, readyState: 4, paused: false});
  m.nodes.push(v);
  m.document.querySelector = s => s === 'video' ? v : null;

  const clickItem = (heading, text) => {
    const dialog = {firstElementChild: {textContent: heading}};
    const item = {textContent: text, closest: s => s.includes('[role="dialog"]') ? dialog : null};
    const target = {closest: s => s.includes('.vf-menu-item') ? item : null};
    m.window.emit('click', {type: 'click', target});
  };
  clickItem('Settings', 'Aspect ratio');
  clickItem('Subtitles', 'Customize');
  clickItem('Subtitles', 'OpenSubtitles');
  m.advance(200);
  assert.deepEqual(updates, []);

  clickItem('Subtitles', 'Danish');
  m.advance(200);
  assert.deepEqual(updates, ['da']);

  clickItem('Subtitles', 'Turn off subtitles');
  m.advance(200);
  assert.deepEqual(updates, ['da', 'off']);
});

test('VidFast restoreEpisodeCaptions corrects stale language mismatch and retries late OpenSubtitles tracks', () => {
  let savedPrefs = {language: 'en'};
  const parent = {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage(savedPrefs);
    }
  };
  // Stale Danish active despite ?sub=en -> switches to English
  const m = make(false, parent, false, 'player.vidfast.vc', null, '?sub=en', null, null, '/movie/550');
  m.location.href = 'https://player.vidfast.vc/movie/550?sub=en';
  const tracks = [
    {kind: 'subtitles', label: 'Danish', language: 'da', mode: 'hidden'},
    {kind: 'subtitles', label: 'English', language: 'en', mode: 'disabled'}
  ];
  tracks.dispatchEvent = () => {};
  const v = Object.assign(m.video(), {textTracks: tracks, readyState: 4, paused: false});
  m.nodes.push(v);
  m.document.emit('playing', {target: v});
  m.advance(50);
  assert.deepEqual(tracks.map(t => t.mode), ['disabled', 'showing']);

  // Matching active language is left untouched
  const mMatch = make(false, parent, false, 'player.vidfast.vc', null, '?sub=en', null, null, '/movie/550');
  mMatch.location.href = 'https://player.vidfast.vc/movie/550?sub=en';
  const matchTracks = [
    {kind: 'subtitles', label: 'English', language: 'en', mode: 'hidden'},
    {kind: 'subtitles', label: 'Spanish', language: 'es', mode: 'disabled'}
  ];
  matchTracks.dispatchEvent = () => {};
  const vMatch = Object.assign(mMatch.video(), {textTracks: matchTracks, readyState: 4, paused: false});
  mMatch.nodes.push(vMatch);
  mMatch.document.emit('playing', {target: vMatch});
  mMatch.advance(50);
  assert.deepEqual(matchTracks.map(t => t.mode), ['hidden', 'disabled']);

  // Late OpenSubtitles track (?sub=th) is retried until it appears
  savedPrefs = {language: 'th'};
  const mLate = make(true, parent, false, 'player.vidfast.vc', null, '?sub=th', null, null, '/movie/550');
  mLate.location.href = 'https://player.vidfast.vc/movie/550?sub=th';
  const lateTracks = [{kind: 'subtitles', label: 'English', language: 'en', mode: 'disabled'}];
  lateTracks.dispatchEvent = () => {};
  const vLate = Object.assign(mLate.video(), {textTracks: lateTracks, readyState: 4, paused: false});
  mLate.nodes.push(vLate);
  mLate.document.emit('playing', {target: vLate});
  mLate.advance(50);
  assert.equal(lateTracks[0].mode, 'disabled');
  lateTracks.push({kind: 'subtitles', label: 'Thai 1 · OpenSubtitles', language: 'th', mode: 'disabled'});
  mLate.advance(300);
  assert.deepEqual(lateTracks.map(t => t.mode), ['disabled', 'showing']);
});

test('LightServ Vidstack tracks activate via media-player.textTracks instead of TSDB fallback', () => {
  const calls = [];
  const parent = {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true, language: 'en'});
      if (data.imFindCaptions && ports?.[0]) calls.push(data.imFindCaptions);
    }
  };
  const m = make(true, parent, false, 'stellardraftnexus.com');
  const mpTracks = [
    {kind: 'subtitles', label: 'English · sister release', language: 'en', mode: 'disabled'},
    {kind: 'subtitles', label: 'Spanish · OpenSubtitles', language: 'es', mode: 'disabled'}
  ];
  const mp = {textTracks: mpTracks};
  const v = Object.assign(m.video(), {
    textTracks: [], readyState: 4, paused: false, currentSrc: 'blob:1', duration: 300,
    closest: s => s.includes('media-player') ? mp : null
  });
  m.document.fullscreenElement = v;
  m.nodes.push(v);
  m.document.emit('playing', {target: v});
  m.advance(3000);
  m.document.emit('timeupdate', {target: v});
  assert.deepEqual(mpTracks.map(t => t.mode), ['showing', 'disabled']);
  assert.equal(calls.length, 0);

  // TV OSD CC switches Vidstack tracks directly
  m.window.__imTvKey('wake', true);
  m.window.__imTvKey('right', true);
  m.window.__imTvKey('right', true);
  m.window.__imTvKey('ok', true);
  m.window.__imTvKey('down', true);
  m.window.__imTvKey('ok', true);
  assert.deepEqual(mpTracks.map(t => t.mode), ['disabled', 'showing']);
});

test('captionPreferences persists VidLink subtitle choices across servers', () => {
  const store = captionStorage();
  reopenCaptions(false, store, 'movie/5', 'vidlink.pro').change({language: 'es', label: 'Spanish'}, {language: true});
  assert.deepEqual(reopenCaptions(false, store, 'movie/5', 'vidsrc.to').read(), {language: 'es', label: 'Spanish'});
  reopenCaptions(false, store, 'movie/5', 'vidfast.vc').change({language: 'fr', label: 'French'}, {language: true});
  assert.deepEqual(reopenCaptions(false, store, 'movie/5', 'vidsrc.to').read(), {language: 'fr', label: 'French'});
});

test('VidFast inside VidSrc never triggers TSDB double subtitles or phone .im-vid-language when active track is hidden with 0 cues', () => {
  for (const tv of [false, true]) {
    const calls = [];
    const parent = {
      postMessage(data, origin, ports) {
        if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true, language: 'en'});
        if (data.imFindCaptions && ports?.[0]) calls.push(data.imFindCaptions);
      }
    };
    const m = make(tv, parent, false, 'vidfast.vc', null, '?autoplay=true', null, null, '/movie/550');
    const tracks = [
      {kind: 'subtitles', label: 'English', language: 'en', mode: 'hidden', cues: []},
      {kind: 'subtitles', label: 'Spanish', language: 'es', mode: 'disabled', cues: []}
    ];
    const v = Object.assign(m.video(), {
      textTracks: tracks, readyState: 4, paused: false, currentSrc: 'blob:vf', duration: 300,
      parentElement: el('div', {appendChild(n) { this.children.push(n); }, children: [], addEventListener() {}, removeEventListener() {}})
    });
    m.document.fullscreenElement = v;
    m.nodes.push(v);
    m.document.emit('playing', {target: v});
    m.advance(3500);
    m.document.emit('timeupdate', {target: v});
    assert.equal(calls.length, 0);
    assert.equal(v.parentElement.children.some(n => n.className === 'im-vid-language'), false);
    if (tv) {
      m.window.__imTvKey('wake', true);
      m.window.__imTvKey('right', true);
      m.window.__imTvKey('right', true);
      m.window.__imTvKey('ok', true);
      const rows = [];
      const collect = node => {
        if (node.textContent) rows.push(node.textContent);
        for (const c of node.children || []) collect(c);
      };
      collect(m.document.body);
      assert.equal(rows.some(t => t.includes('Retry')), false);
      assert.equal(rows.some(t => t.includes('Spanish')), true);
      assert.equal(rows.some(t => t.includes('French')), false);
    }
  }
});

test('LightServ Vidstack syncs Phone Off/switch via mode-change, uses remoteControl, resets vsTried, and hides aria-hidden captions', () => {
  const updates = [];
  const calls = [];
  const mpListeners = {};
  const mpTracks = [
    {kind: 'subtitles', label: 'English · sister release', language: 'en', mode: 'showing'},
    {kind: 'subtitles', label: 'Spanish · OpenSubtitles', language: 'es', mode: 'disabled'}
  ];
  mpTracks.addEventListener = (k, fn) => { (mpListeners[k] ||= []).push(fn); };
  mpTracks.removeEventListener = (k, fn) => {
    mpListeners[k] = (mpListeners[k] || []).filter(f => f !== fn);
  };
  const remoteCalls = [];
  const mp = {
    textTracks: mpTracks,
    remoteControl: {
      disableCaptions() {
        remoteCalls.push('disable');
        mpTracks.forEach(t => { t.mode = 'disabled'; });
      },
      changeTextTrackMode(i, mode) {
        remoteCalls.push(['mode', i, mode]);
        mpTracks.forEach((t, idx) => { t.mode = idx === i ? mode : 'disabled'; });
      }
    }
  };
  const parent = {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true});
      if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
      if (data.imFindCaptions && ports?.[0]) calls.push(data.imFindCaptions);
    }
  };
  const m = make(false, parent, false, 'stellardraftnexus.com');
  assert.match(m.document.head.children[0].textContent, /media-captions\.vds-captions\[aria-hidden="true"\]/);
  const vRoot = el('div');
  const v = Object.assign(m.video(), {
    parentElement: vRoot, textTracks: [], readyState: 4, paused: false, currentSrc: 'blob:ls', duration: 300,
    closest: s => s.includes('media-player') ? mp : null
  });
  m.nodes.push(v);
  m.document.emit('playing', {target: v});
  m.advance(50);
  assert.equal(mpListeners['mode-change'].length, 1);
  assert.equal(vRoot.children.some(n => n.className === 'im-vid-language'), false);

  mpTracks[0].mode = 'disabled';
  mpListeners['mode-change'].forEach(fn => fn());
  m.advance(3500);
  m.document.emit('timeupdate', {target: v});
  assert.deepEqual(updates, ['off']);
  assert.equal(calls.length, 0);
  assert.equal(vRoot.children.some(n => n.className === 'im-vid-language'), false);

  mpTracks[1].mode = 'showing';
  mpListeners['mode-change'].forEach(fn => fn());
  m.advance(50);
  assert.deepEqual(updates, ['off', 'es']);

  // TV OSD uses remoteControl and deduplicates existing Vidstack languages
  const tvCalls = [];
  const tvParent = {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true, language: 'en'});
      if (data.imFindCaptions && ports?.[0]) tvCalls.push(data.imFindCaptions);
    }
  };
  const tvTracks = [
    {kind: 'subtitles', label: 'English · sister release', language: 'en', mode: 'disabled'},
    {kind: 'subtitles', label: 'Spanish · OpenSubtitles', language: 'es', mode: 'disabled'}
  ];
  const tvRemoteCalls = [];
  const tvMp = {
    textTracks: tvTracks,
    remoteControl: {
      disableCaptions() { tvRemoteCalls.push('off'); tvTracks.forEach(t => { t.mode = 'disabled'; }); },
      changeTextTrackMode(i, mode) { tvRemoteCalls.push([i, mode]); tvTracks.forEach((t, idx) => { t.mode = idx === i ? mode : 'disabled'; }); }
    }
  };
  const mt = make(true, tvParent, false, 'stellardraftnexus.com');
  const vt = Object.assign(mt.video(), {
    textTracks: [], readyState: 4, paused: false, currentSrc: 'blob:lstv', duration: 300,
    closest: s => s.includes('media-player') ? tvMp : null
  });
  mt.document.fullscreenElement = vt;
  mt.nodes.push(vt);
  mt.document.emit('playing', {target: vt});
  mt.advance(3000);
  mt.document.emit('timeupdate', {target: vt});
  assert.deepEqual(tvRemoteCalls, [[0, 'showing']]);
  assert.equal(tvCalls.length, 0);

  // Off via TV OSD calls disableCaptions, then reopening CC shows no duplicate English, then picking row 1 re-enables Vidstack
  mt.window.__imTvKey('wake', true);
  mt.window.__imTvKey('right', true);
  mt.window.__imTvKey('right', true);
  mt.window.__imTvKey('ok', true);
  mt.window.__imTvKey('up', true);
  mt.window.__imTvKey('ok', true);
  assert.equal(tvRemoteCalls.includes('off'), true);
  mt.advance(500);
  mt.window.__imTvKey('wake', true);
  mt.window.__imTvKey('right', true);
  mt.window.__imTvKey('right', true);
  mt.window.__imTvKey('ok', true);
  const ccRows = [];
  const collectText = node => {
    if (node.textContent) ccRows.push(node.textContent);
    for (const c of node.children || []) collectText(c);
  };
  collectText(mt.document.body);
  assert.equal(ccRows.filter(t => t === 'English').length, 0);
  assert.equal(ccRows.filter(t => t.includes('English · sister release · Player')).length, 1);
  mt.window.__imTvKey('down', true);
  mt.window.__imTvKey('ok', true);
  mt.advance(600);
  assert.deepEqual(tvTracks.map(t => t.mode), ['showing', 'disabled']);
  assert.equal(tvCalls.length, 0);
});

test('VidFast phone OpenSubtitles nested submenu saves slow fetches via textTracks change and ignores Quality/Settings', () => {
  const updates = [];
  const parent = {
    postMessage(data) {
      if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
    }
  };
  const m = make(false, parent, false, 'player.vidfast.vc', null, '', null, null, '/movie/550');
  const ttListeners = {};
  const tracks = [{kind: 'subtitles', label: 'English', language: 'en', mode: 'hidden'}];
  tracks.addEventListener = (k, fn) => { (ttListeners[k] ||= []).push(fn); };
  const v = Object.assign(m.video(), {textTracks: tracks, readyState: 4, paused: false});
  m.nodes.push(v);
  m.document.querySelector = s => s === 'video' ? v : null;

  const clickItem = (backText, text, role = 'menuitem', cls = 'vf-menu-item') => {
    const dialog = {
      firstElementChild: {textContent: backText + text},
      querySelector: s => s === '.vf-menu-back' ? {textContent: backText} : null
    };
    const item = {
      textContent: text,
      classList: {contains: c => c === cls},
      getAttribute: k => k === 'role' ? role : null,
      closest: s => s.includes('[role="dialog"]') ? dialog : null
    };
    const target = {closest: s => s.includes('[role="menuitemradio"]') ? item : null};
    m.window.emit('click', {type: 'click', target});
  };
  clickItem('Quality', '1080p');
  clickItem('Playback speed', '1.25x');
  clickItem('Audio', 'English');
  m.advance(300);
  assert.deepEqual(updates, []);

  // Nested OpenSubtitles submenu item where the heading is 'Thai' and track arrives after 500ms
  clickItem('Thai', 'Thai 1Fight Club', 'menuitemradio');
  m.advance(500);
  tracks[0].mode = 'disabled';
  tracks.push({kind: 'subtitles', label: 'Thai 1 · OpenSubtitles', language: 'th', mode: 'hidden'});
  ttListeners.change.forEach(fn => fn());
  m.advance(50);
  assert.deepEqual(updates, ['th']);
});

test('TV fullscreen CSS hides VidLink, 4K, Vidspark, and Vidcore controls while protecting app overlays in .vidy-container', () => {
  const nested = el('doc', {
    body: el('body'), head: el('head'), documentElement: el('html'),
    createElement: el, readyState: 'complete',
    querySelector: () => null, querySelectorAll: () => []
  });
  const win = el('window', {__imTv: true, document: nested, innerHeight: 1080, innerWidth: 1920});
  win.top = win.parent = {};
  vm.runInNewContext(src, {
    document: nested, window: win,
    location: {hostname: 'embed.vidrift.net', pathname: '/embed/movie/550', search: '',
      ancestorOrigins: ['https://keepfast.st']},
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame() {},
    performance: {now: () => 1000}, setTimeout() { return 1; }, clearTimeout() {},
    Event, URL, URLSearchParams, getComputedStyle: () => ({opacity: '1', display: 'block'})
  });
  const css = nested.head.children[0].textContent;
  assert.match(css, /#player\.player\.layout-labeled>:is\(\.top-bar,\.bottom-bar,\.center-toggle,\.panel\)\{display:none!important\}/);
  assert.match(css, /\[data-media-player\]>:is\(\[role="group"\],\[class\*="video-layout_controls__"\]\):not\(\.im-osd\)/);
  assert.match(css, /\[data-media-player\]>div:not\(\.im-osd\):has\(>\[class\*="_cluster_"\]\)/);
  assert.match(css, /html\.im-fs \.vc-player \.ui-overlay/);
  assert.match(css, /\.vidy-container :is\(\.pointer-events-auto,button\):not\(\.im-sound-btn\):not\(\.im-osd\):not\(\.im-osd \*\):not\(\.im-skip-hl\)/);
  assert.match(css, /:root\.im-osd-open \[data-media-player\] :is\(\[class\*="captions_captions__"\],\[class\*="_captions_"\]\)\{bottom:25vh!important\}/);
});

test('LightServ phone hides .im-vid-language if Vidstack tracks appear after initial install', () => {
  const mpTracks = [];
  const mp = { textTracks: mpTracks };
  const parent = {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true});
    }
  };
  const m = make(false, parent, false, 'stellardraftnexus.com');
  const vRoot = el('div');
  const v = Object.assign(m.video(), {
    parentElement: vRoot, textTracks: [], readyState: 4, paused: false, currentSrc: 'blob:ls2', duration: 300,
    closest: s => s.includes('media-player') ? mp : null
  });
  m.nodes.push(v);
  m.document.emit('playing', {target: v});
  m.advance(50);
  const menu = vRoot.children.find(n => n.className === 'im-vid-language');
  assert.ok(menu);
  assert.equal(menu.hidden, false);

  mpTracks.push({kind: 'subtitles', label: 'English', language: 'en', mode: 'disabled'});
  vRoot.emit('pointerdown', {target: vRoot});
  assert.equal(menu.hidden, true);
});

test('KeepFast 4K empty hidden placeholder tracks are dropped from TV OSD CC and app captions still work', () => {
  const calls = [];
  const parent = {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true});
      if (data.imFindCaptions && ports?.[0]) calls.push({request: data.imFindCaptions, port: ports[0]});
    }
  };
  const m = make(true, parent, false, 'embed.vidrift.net');
  const vRoot = el('div');
  const placeholderTracks = [];
  for (let i = 0; i < 40; i++) {
    placeholderTracks.push({kind: 'subtitles', label: i === 0 ? 'English' : 'Lang ' + i, language: i === 0 ? 'en' : 'x' + i, mode: 'hidden', cues: []});
  }
  const v = Object.assign(m.video(), {
    parentElement: vRoot, textTracks: placeholderTracks, readyState: 4, paused: true, currentSrc: 'blob:4k', duration: 300
  });
  m.document.fullscreenElement = v;
  m.nodes.push(v);
  m.document.emit('playing', {target: v});
  m.advance(3000);
  m.document.emit('timeupdate', {target: v});
  assert.equal(calls.length, 1);
  calls[0].port.postMessage({language: 'en', duration: 300, cues: [[50, 70, 'Hello from app']]});
  m.window.__imTvKey('wake', true);
  m.window.__imTvKey('right', true);
  m.window.__imTvKey('right', true);
  m.window.__imTvKey('ok', true);
  const rows = [];
  const collect = node => {
    if (node.textContent && node.style?.cssText?.includes('padding:1.1vh 1.4vw')) rows.push(node.textContent);
    for (const c of node.children || []) collect(c);
  };
  collect(m.document.body);
  assert.equal(rows.some(t => t.includes('· Player')), false);
  assert.equal(rows[0], 'Off');
  assert.equal(rows.length, 36);
  assert.equal(vRoot.children.find(n => n.className === 'im-session-captions')?.textContent, 'Hello from app');
});

test('VidFast phone watchVfTracks ignores intermediate disable and scopes bare Off to Subtitles', () => {
  const updates = [];
  const parent = {
    postMessage(data) {
      if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
    }
  };
  const store = { language: 'en' };
  const ls = { getItem: k => store[k] ?? null, setItem: (k, val) => { store[k] = val; } };
  const m = make(false, parent, false, 'player.vidfast.vc', null, '', ls, null, '/movie/550');
  const ttListeners = {};
  const tracks = [{kind: 'subtitles', label: 'English', language: 'en', mode: 'hidden'}];
  tracks.addEventListener = (k, fn) => { (ttListeners[k] ||= []).push(fn); };
  const v = Object.assign(m.video(), {textTracks: tracks, readyState: 4, paused: false});
  m.nodes.push(v);
  m.document.querySelector = s => s === 'video' ? v : null;

  const clickItem = (backText, text, role = 'menuitem', cls = 'vf-menu-item') => {
    const dialog = {
      firstElementChild: {textContent: backText + text},
      querySelector: s => s === '.vf-menu-back' ? {textContent: backText} : null
    };
    const item = {
      textContent: text,
      classList: {contains: c => c === cls},
      getAttribute: k => k === 'role' ? role : null,
      closest: s => s.includes('[role="dialog"]') ? dialog : null
    };
    const target = {closest: s => s.includes('[role="menuitemradio"]') ? item : null};
    m.window.emit('click', {type: 'click', target});
  };

  // Non-Subtitles bare "Off" must NOT clear captions
  clickItem('Autoplay', 'Off');
  m.advance(200);
  assert.deepEqual(updates, []);

  // Nested OpenSubtitles selection with intermediate old-track disable before new track arrives
  clickItem('Portuguese (Brazil)', 'Portuguese (Brazil) 1', 'menuitemradio');
  tracks[0].mode = 'disabled';
  ttListeners.change.forEach(fn => fn());
  m.advance(200);
  assert.deepEqual(updates, [], 'stale localStorage language must not be saved during intermediate disable');

  tracks.push({kind: 'subtitles', label: 'Portuguese (Brazil) 1 · OpenSubtitles', language: 'pt-BR', mode: 'hidden'});
  ttListeners.change.forEach(fn => fn());
  m.advance(50);
  assert.deepEqual(updates, ['pt-BR']);

  // Bare "Off" inside Subtitles dialog DOES clear captions
  clickItem('Subtitles', 'Off');
  m.advance(50);
  assert.deepEqual(updates, ['pt-BR', 'off']);
});

test('CineSrc expands raw ISO language codes like mk and saves Spanish as es for multi-track restore', () => {
  const updates = [];
  const {m, v, languages, variants, cc, press} = cineTv(false, {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true});
      if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
    }
  }, true);
  // Replace one language button label with raw 'mk'
  languages[3].textContent = 'mk';
  languages[3].querySelectorAll = () => [{textContent: 'mk'}];
  cc();
  const ctrl = v.closest('media-controller');
  const rows = [];
  const collect = node => {
    if (node.textContent && node.style?.cssText?.includes('padding:1.1vh 1.4vw')) rows.push(node.textContent);
    for (const c of node.children || []) collect(c);
  };
  collect(ctrl);
  assert.equal(rows.some(r => r === 'mk'), false);
  assert.equal(rows.some(r => r.includes('Macedonian')), true);

  // Pick Spanish relative to the initially selected row
  const curIdx = Math.max(0, rows.findIndex(r => r.startsWith('✓')));
  const spIdx = rows.findIndex(r => r.includes('Spanish'));
  assert.ok(spIdx > 0);
  for (let i = curIdx; i < spIdx; i++) press('down');
  for (let i = curIdx; i > spIdx; i--) press('up');
  press('ok');
  m.advance(50);
  assert.equal(updates.at(-1), 'es');

  // Verify legacy 'Spanish' pref matches multi-track provider (VidFast) via bare tag fallback
  const store = { 'im-subtitles-v1': JSON.stringify({defaults: {language: 'Spanish'}}) };
  const ls = { getItem: k => store[k] ?? null, setItem: (k, val) => { store[k] = val; } };
  const vfParent = {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({language: 'Spanish'});
    }
  };
  const vf = make(false, vfParent, false, 'player.vidfast.vc', null, '', ls, null, '/movie/671');
  const vfTracks = [
    {kind: 'subtitles', label: 'Spanish 1 · OpenSubtitles', language: 'es', mode: 'disabled'},
    {kind: 'subtitles', label: 'Spanish 2 · OpenSubtitles', language: 'es', mode: 'disabled'}
  ];
  const vfv = Object.assign(vf.video(), {textTracks: vfTracks, readyState: 4, paused: false, currentSrc: 'vf:671'});
  vf.nodes.push(vfv);
  vf.document.emit('playing', {target: vfv});
  vf.advance(50);
  assert.equal(vfTracks[0].mode, 'showing');
});

test('CineSrc missing-subtitle fallback loads English on Phone and TV, clears on Off, and hides Phone dropdown until active', () => {
  for (const tv of [false, true]) {
    const calls = [];
    const updates = [];
    const {m, v, languages, press, cc} = cineTv(false, {
      postMessage(data, origin, ports) {
        if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true});
        if (data.imFindCaptions && ports?.[0]) calls.push({request: data.imFindCaptions, port: ports[0]});
        if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
      }
    }, tv);
    // Match HP1 on CineSrc where native English is absent
    languages.splice(1, 1);
    const ctrl = v.closest('media-controller');
    v.parentElement = ctrl;
    v.textTracks = [];
    v.currentSrc = 'blob:hp1';
    v.duration = 9531;
    v.readyState = 4;
    v.paused = false;
    m.document.emit('playing', {target: v});
    m.advance(100);
    const phoneMenu = ctrl.children.find(n => n.className === 'im-vid-language');
    if (!tv) assert.equal(phoneMenu.hidden, true, 'phone dropdown stays hidden while CineSrc settles');
    m.advance(3600);
    m.document.emit('timeupdate', {target: v});
    assert.equal(calls.length, 1);
    assert.equal(calls[0].request.language, 'en');
    v.currentTime = 165;
    calls[0].port.postMessage({language: 'en', duration: 9531, cues: [[160, 175, 'Mr. and Mrs. Dursley']]});
    const overlay = ctrl.children.find(n => n.className === 'im-session-captions');
    assert.equal(overlay?.textContent, 'Mr. and Mrs. Dursley');
    if (!tv) {
      assert.equal(phoneMenu.hidden, false, 'phone dropdown reveals once fallback activates');
    } else {
      cc();
      const rows = [];
      const collect = node => {
        if (node.textContent && node.style?.cssText?.includes('padding:1.1vh 1.4vw')) rows.push(node.textContent);
        for (const c of node.children || []) collect(c);
      };
      collect(ctrl);
      assert.equal(rows.includes('✓  English · App'), true, 'expected English · App in ' + JSON.stringify(rows));
      // Select Off (index 0)
      press('up', 'ok');
      m.advance(50);
      assert.equal(overlay.textContent, '');
      assert.equal(updates.at(-1), 'off');
    }
  }
});

test('CineSrc Phone native Off syncs .im-vid-language without poisoning later app picks, and hides while menu is open', () => {
  const calls = [];
  const updates = [];
  const {m, v, languages} = cineTv(false, {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true});
      if (data.imFindCaptions && ports?.[0]) calls.push({request: data.imFindCaptions, port: ports[0]});
      if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
    }
  }, false);
  languages.splice(1, 1);
  const ctrl = v.closest('media-controller');
  const menuPanel = {closest: s => s === 'media-controller' ? ctrl : null};
  let menuOpen = false;
  const origQS = m.document.querySelector.bind(m.document);
  m.document.querySelector = s => s.includes('.notflix-settings-menu') ? (menuOpen ? menuPanel : null) : origQS(s);
  const subBtn = {
    getAttribute: k => k === 'aria-label' ? 'Subtitle settings' : null,
    closest: s => s === 'button,input' ? subBtn : s === 'media-controller' ? ctrl : null
  };
  v.parentElement = ctrl;
  v.textTracks = [];
  v.currentSrc = 'blob:hp1';
  v.duration = 9531;
  v.readyState = 4;
  v.paused = false;
  m.document.emit('playing', {target: v});
  m.advance(100);
  const phoneMenu = ctrl.children.find(n => n.className === 'im-vid-language');
  assert.equal(phoneMenu.hidden, true);
  m.advance(3600);
  m.document.emit('timeupdate', {target: v});
  v.currentTime = 165;
  calls[0].port.postMessage({language: 'en', duration: 9531, cues: [[160, 175, 'Mr. and Mrs. Dursley']]});
  assert.equal(phoneMenu.hidden, false);

  // Opening CineSrc's subtitle menu hides .im-vid-language
  menuOpen = true;
  m.window.emit('click', {type: 'click', target: subBtn, preventDefault(){}, stopImmediatePropagation(){}});
  m.advance(10);
  assert.equal(phoneMenu.hidden, true);

  // Click native Off -> syncs dropdown to 'off' and reports 'off'
  const offBtn = languages[0];
  const offList = {parentElement: {querySelector: s => s === 'input[type="file"]' ? {} : null}};
  offBtn.parentElement = offList;
  offBtn.closest = s => s === 'button,input' ? offBtn : s === '.notflix-settings-menu' ? menuPanel : s === '[data-lenis-prevent]' ? offList : null;
  m.window.emit('click', {type: 'click', target: offBtn});
  m.advance(200);
  assert.equal(phoneMenu.value, 'off');
  assert.equal(updates.at(-1), 'off');

  // Closing menu reveals dropdown again (since fallback file exists)
  menuOpen = false;
  m.window.emit('click', {type: 'click', target: subBtn, preventDefault(){}, stopImmediatePropagation(){}});
  m.advance(10);
  assert.equal(phoneMenu.hidden, false);

  // Picking French in .im-vid-language clears stale waveLanguage='off' and requests 'fr'
  phoneMenu.value = 'fr';
  phoneMenu.emit('change', {target: phoneMenu});
  m.advance(450);
  assert.equal(updates.at(-1), 'fr');
  assert.equal(calls.at(-1).request.language, 'fr');
  calls.at(-1).port.postMessage({language: 'fr', duration: 9531, cues: [[160, 175, 'M. et Mme Dursley']]});
  const overlay = ctrl.children.find(n => n.className === 'im-session-captions');
  assert.equal(overlay?.textContent, 'M. et Mme Dursley');

  // Switching to a native track and back to English disables native track and keeps dropdown reachable
  v.textTracks = [{kind: 'subtitles', label: 'Spanish', language: 'es', mode: 'hidden', cues: [{text: 'Hola'}]}];
  phoneMenu.value = 'en';
  phoneMenu.emit('change', {target: phoneMenu});
  assert.equal(v.textTracks[0].mode, 'disabled');
});

test('CineSrc TV keeps English · App after native Spanish, clicks native Off to return, preserves mk ISO, and centers readable paused toast', () => {
  const calls = [];
  const updates = [];
  const {m, v, languages, press, cc} = cineTv(false, {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true});
      if (data.imFindCaptions && ports?.[0]) calls.push({request: data.imFindCaptions, port: ports[0]});
      if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
    }
  }, true);
  languages.splice(1, 1);
  // Swap French slot (index 2 after removing English) with raw 'mk'
  languages[2] = el('button', {
    textContent: 'mk',
    querySelectorAll: () => [{textContent: 'mk'}],
    querySelector: () => null,
    click() { v.textTracks = [{label: 'mk', language: 'mk', kind: 'captions', mode: 'showing'}]; }
  });
  const ctrl = v.closest('media-controller');
  let offClicks = 0;
  const origOffClick = languages[0].click.bind(languages[0]);
  languages[0].click = () => { offClicks++; origOffClick(); };
  v.parentElement = ctrl;
  v.textTracks = [];
  v.currentSrc = 'blob:hp1';
  v.duration = 9531;
  v.readyState = 4;
  v.paused = false;
  m.document.emit('playing', {target: v});
  m.advance(3600);
  m.document.emit('timeupdate', {target: v});
  v.currentTime = 165;
  calls[0].port.postMessage({language: 'en', duration: 9531, cues: [[160, 175, 'Mr. and Mrs. Dursley']]});

  // Switch to native Spanish
  cc();
  const collect = () => {
    const out = [];
    const walk = node => {
      if (node.textContent && node.style?.cssText?.includes('padding:1.1vh 1.4vw')) out.push(node.textContent);
      for (const c of node.children || []) walk(c);
    };
    walk(ctrl);
    const start = out.lastIndexOf('Loading subtitles…');
    return start >= 0 ? out.slice(start + 1) : out;
  };
  let rows = collect();
  const spIdx = rows.findIndex(r => r.includes('Spanish'));
  const curIdx = Math.max(0, rows.findIndex(r => r.startsWith('✓')));
  for (let i = curIdx; i < spIdx; i++) press('down');
  for (let i = curIdx; i > spIdx; i--) press('up');
  press('ok');
  m.advance(50);
  assert.equal(updates.at(-1), 'es');

  // Reopen CC while native Spanish is active -> English · App must remain visible!
  v.textTracks = [{kind: 'subtitles', label: 'Spanish', language: 'es', mode: 'hidden', cues: [{text: 'Hola'}]}];
  v.paused = true;
  cc();
  rows = collect();
  const enIdx = rows.findIndex(r => r.includes('English · App'));
  assert.ok(enIdx > 0, 'expected English · App to stay visible in ' + JSON.stringify(rows));
  // Select English · App while paused -> clicks native Off, restores English, centers toast, keeps visible past 650ms
  const cur2 = Math.max(0, rows.findIndex(r => r.startsWith('✓')));
  for (let i = cur2; i < enIdx; i++) press('down');
  for (let i = cur2; i > enIdx; i--) press('up');
  press('ok');
  m.advance(50);
  assert.ok(offClicks >= 1, 'expected native Off to be clicked');
  assert.equal(updates.at(-1), 'en');
  const findToast = () => {
    let found = null;
    const walk = node => {
      if (node.textContent === 'Paused · Press OK to play') found = node;
      for (const c of node.children || []) walk(c);
    };
    walk(m.document.body);
    walk(ctrl);
    return found;
  };
  const toast = findToast();
  assert.ok(toast, 'expected paused toast');
  assert.equal(toast.style.left, '50%');
  assert.equal(toast.style.transform, 'translate(-50%,-50%)');
  m.advance(1200);
  assert.equal(toast.style.opacity, '1');
  m.document.emit('play', {target: v});
  assert.equal(toast.style.opacity, '0');

  // Pick raw 'mk' (displayed as Macedonian) -> saves normalized ISO 'mk'
  v.textTracks = [];
  v.paused = false;
  cc();
  rows = collect();
  const mkIdx = rows.findIndex(r => r.includes('Macedonian'));
  const cur3 = Math.max(0, rows.findIndex(r => r.startsWith('✓')));
  assert.ok(mkIdx > 0);
  for (let i = cur3; i < mkIdx; i++) press('down');
  for (let i = cur3; i > mkIdx; i--) press('up');
  press('ok');
  m.advance(50);
  assert.equal(updates.at(-1), 'mk');
});

test('VidFast Servers dialog click does not arm vfPending caption tracking', () => {
  const updates = [];
  const vf = make(false, {
    postMessage(data) { if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language); }
  }, false, 'player.vidfast.vc', null, '', null, null, '/movie/671');
  const listListeners = {};
  const v = Object.assign(vf.video(), {
    textTracks: Object.assign([], { addEventListener: (t, fn) => { listListeners[t] = fn; } }),
    readyState: 4, paused: false, currentSrc: 'vf:671'
  });
  vf.nodes.push(v);
  const dialog = {
    firstElementChild: { textContent: 'Servers' },
    querySelector: () => null
  };
  const item = {
    textContent: 'French',
    classList: { contains: () => false },
    getAttribute: () => 'menuitem',
    closest: s => s.includes('role="dialog"') ? dialog : s.includes('vf-menu-item') ? item : null
  };
  vf.window.emit('click', {target: item});
  // Simulate an automatic track appearing after a server switch
  v.textTracks.push({kind: 'subtitles', label: 'Spanish', language: 'es', mode: 'showing', cues: [{text: 'Hola'}]});
  listListeners.change?.();
  vf.advance(250);
  assert.deepEqual(updates, []);
});

test('CineSrc Phone switching from native Spanish to English in .im-vid-language stays en and draws App captions', () => {
  const calls = [], updates = [], trackListeners = {};
  const {m, v, languages} = cineTv(false, {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true});
      if (data.imFindCaptions && ports?.[0]) calls.push({request: data.imFindCaptions, port: ports[0]});
      if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
    }
  }, false);
  languages.splice(1, 1);
  const ctrl = v.closest('media-controller');
  v.parentElement = ctrl;
  const nativeTrack = {
    kind: 'subtitles', label: 'Spanish', language: 'es', cues: [{text: 'Hola'}],
    _mode: 'hidden',
    get mode() { return this._mode; },
    set mode(val) { this._mode = val; trackListeners.change?.(); }
  };
  v.textTracks = Object.assign([nativeTrack], {
    addEventListener: (t, fn) => { trackListeners[t] = fn; },
    removeEventListener: (t) => { delete trackListeners[t]; }
  });
  v.currentSrc = 'blob:hp1';
  v.duration = 9531;
  v.readyState = 4;
  v.paused = false;
  m.document.emit('playing', {target: v});
  m.advance(3600);
  const phoneMenu = ctrl.children.find(n => n.className === 'im-vid-language');
  assert.ok(phoneMenu);
  phoneMenu.value = 'en';
  phoneMenu.emit('change', {target: phoneMenu});
  m.advance(450);
  assert.equal(nativeTrack.mode, 'disabled');
  assert.equal(phoneMenu.value, 'en');
  assert.equal(updates.at(-1), 'en');
  assert.equal(calls.at(-1)?.request.language, 'en');
  v.currentTime = 165;
  calls.at(-1).port.postMessage({language: 'en', duration: 9531, cues: [[160, 175, 'Mr. and Mrs. Dursley']]});
  const overlay = ctrl.children.find(n => n.className === 'im-session-captions');
  assert.equal(overlay?.textContent, 'Mr. and Mrs. Dursley');
});

test('CineSrc Phone .im-vid-language dynamically adds non-36 ISO option (mk) instead of turning blank', () => {
  const updates = [];
  const {m, v, languages} = cineTv(false, {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true});
      if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
    }
  }, false);
  languages.splice(1, 1);
  languages.push(el('button', {
    textContent: 'mk',
    querySelectorAll: () => [{textContent: 'mk'}],
    querySelector: () => null,
    click() {}
  }));
  const ctrl = v.closest('media-controller');
  const menuPanel = {closest: s => s === 'media-controller' ? ctrl : null};
  const origQS = m.document.querySelector.bind(m.document);
  m.document.querySelector = s => s.includes('.notflix-settings-menu') ? menuPanel : origQS(s);
  v.parentElement = ctrl;
  v.textTracks = [];
  v.currentSrc = 'blob:hp1';
  v.duration = 9531;
  v.readyState = 4;
  v.paused = false;
  m.document.emit('playing', {target: v});
  m.advance(100);
  const phoneMenu = ctrl.children.find(n => n.className === 'im-vid-language');
  assert.ok(phoneMenu);
  Object.defineProperty(phoneMenu, 'options', {get() { return this.children; }});
  const mkBtn = languages.at(-1);
  const mkList = {parentElement: {querySelector: s => s === 'input[type="file"]' ? {} : null}};
  mkBtn.parentElement = mkList;
  mkBtn.closest = s => s === 'button,input' ? mkBtn : s === '.notflix-settings-menu' ? menuPanel : s === '[data-lenis-prevent]' ? mkList : null;
  m.window.emit('click', {type: 'click', target: mkBtn});
  m.advance(200);
  assert.equal(phoneMenu.value, 'mk');
  const mkOpt = phoneMenu.children.find(o => o.value === 'mk');
  assert.ok(mkOpt, 'expected dynamic mk option');
  assert.equal(mkOpt.textContent, 'CC · Macedonian');
  assert.equal(updates.at(-1), 'mk');
});

test('CineSrc Phone saved es reveals .im-vid-language on missing-English movie but keeps it hidden with native English', () => {
  for (const hasEnglish of [false, true]) {
    const {m, v, languages} = cineTv(false, {
      postMessage(data, origin, ports) {
        if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({language: 'es', directCaptions: true});
      }
    }, false);
    if (!hasEnglish) languages.splice(1, 1);
    const ctrl = v.closest('media-controller');
    v.parentElement = ctrl;
    v.textTracks = [{kind: 'subtitles', label: 'Spanish', language: 'es', mode: 'hidden', cues: [{text: 'Hola'}]}];
    v.currentSrc = 'blob:movie';
    v.duration = 9531;
    v.readyState = 4;
    v.paused = false;
    m.document.emit('playing', {target: v});
    m.advance(120);
    const phoneMenu = ctrl.children.find(n => n.className === 'im-vid-language');
    assert.ok(phoneMenu);
    ctrl.emit('pointerdown', {bubbles: true});
    assert.equal(phoneMenu.hidden, hasEnglish, `hasEnglish=${hasEnglish}`);
  }
});

test('CineSrc TV redraws cached App captions while paused when native track is removed asynchronously', () => {
  const calls = [], updates = [], trackListeners = {};
  const {m, v, languages, press, cc} = cineTv(false, {
    postMessage(data, origin, ports) {
      if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({directCaptions: true});
      if (data.imFindCaptions && ports?.[0]) calls.push({request: data.imFindCaptions, port: ports[0]});
      if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
    }
  }, true);
  languages.splice(1, 1);
  const ctrl = v.closest('media-controller');
  v.parentElement = ctrl;
  const trackList = Object.assign([], {
    addEventListener: (t, fn) => { trackListeners[t] = fn; },
    removeEventListener: (t) => { delete trackListeners[t]; }
  });
  v.textTracks = trackList;
  let removeAsync = null;
  languages[0].click = () => {
    removeAsync = () => {
      trackList.length = 0;
      trackListeners.removetrack?.();
    };
  };
  languages[1].click = () => {
    trackList.length = 0;
    trackList.push({label: 'Spanish', language: 'es', kind: 'captions', mode: 'showing'});
  };
  v.currentSrc = 'blob:hp1';
  v.duration = 9531;
  v.readyState = 4;
  v.paused = false;
  m.document.emit('playing', {target: v});
  m.advance(3600);
  m.document.emit('timeupdate', {target: v});
  v.currentTime = 165;
  calls[0].port.postMessage({language: 'en', duration: 9531, cues: [[160, 175, 'Mr. and Mrs. Dursley']]});

  // Switch to native Spanish
  trackList.push({kind: 'subtitles', label: 'Spanish', language: 'es', mode: 'hidden', cues: [{text: 'Hola'}]});
  cc();
  const collect = () => {
    const out = [];
    const walk = node => {
      if (node.textContent && node.style?.cssText?.includes('padding:1.1vh 1.4vw')) out.push(node.textContent);
      for (const c of node.children || []) walk(c);
    };
    walk(ctrl);
    const start = out.lastIndexOf('Loading subtitles…');
    return start >= 0 ? out.slice(start + 1) : out;
  };
  let rows = collect();
  const spIdx = rows.findIndex(r => r.includes('Spanish'));
  let cur = Math.max(0, rows.findIndex(r => r.startsWith('✓')));
  for (let i = cur; i < spIdx; i++) press('down');
  for (let i = cur; i > spIdx; i--) press('up');
  press('ok');
  m.advance(50);

  // Pause, reopen CC, return to English · App -> native track disappears 30ms later while still paused
  v.paused = true;
  cc();
  rows = collect();
  const enIdx = rows.findIndex(r => r.includes('English · App'));
  cur = Math.max(0, rows.findIndex(r => r.startsWith('✓')));
  assert.ok(enIdx > 0);
  for (let i = cur; i < enIdx; i++) press('down');
  for (let i = cur; i > enIdx; i--) press('up');
  press('ok');
  assert.ok(removeAsync, 'expected native Off click');
  m.advance(30);
  removeAsync();
  m.advance(50);
  const overlay = ctrl.children.find(n => n.className === 'im-session-captions');
  assert.equal(v.paused, true);
  assert.equal(overlay?.textContent, 'Mr. and Mrs. Dursley');
  assert.equal(updates.at(-1), 'en');
});

test('VidLink endonym subtitle labels restore from ISO prefs and normalize back to ISO codes', () => {
  for (const [iso, endonym] of [['es', 'Español'], ['fr', 'Français'], ['ar', 'اَلْعَرَبِيَّةُ']]) {
    const updates = [];
    const vl = make(true, {
      postMessage(data, origin, ports) {
        if (data.imEpisodeCaptions && ports?.[0]) ports[0].postMessage({language: iso});
        if (data.imCaptionUpdate) updates.push(data.imCaptionUpdate.language);
      }
    }, false, 'vidlink.pro', null, '', null, null, '/movie/550');
    const v = vl.video();
    v.currentSrc = 'vl:550';
    v.duration = 8348;
    v.readyState = 4;
    v.paused = false;
    v.textTracks = [
      {kind: 'subtitles', label: 'English', language: 'English', mode: 'disabled'},
      {kind: 'subtitles', label: endonym, language: endonym, mode: 'disabled'}
    ];
    vl.nodes.push(v);
    vl.document.fullscreenElement = v;
    vl.document.emit('playing', {target: v});
    vl.advance(100);
    assert.equal(v.textTracks[1].mode, 'showing', `expected ${endonym} selected for ${iso}`);
    // Picking the same endonym via TV CC saves normalized ISO code
    vl.window.__imFs(true);
    vl.window.__imTvKey('up');
    vl.window.__imTvKey('right');
    vl.window.__imTvKey('right');
    vl.window.__imTvKey('ok');
    vl.window.__imTvKey('ok');
    vl.advance(50);
    assert.equal(updates.at(-1), iso, `expected ${endonym} saved as ${iso}`);
  }
});

test('TV fullscreen CSS hides VidLink center Seek/Play buttons wrapper', () => {
  const vl = make(true, {postMessage(){}}, false, 'vidlink.pro', null, '', null, null, '/movie/550');
  const css = vl.document.head.children.map(n => n.textContent || '').join('\n');
  assert.ok(css.includes('[data-media-player]>div:not(.im-osd):has(>button[aria-label^="Seek "])'));
});


