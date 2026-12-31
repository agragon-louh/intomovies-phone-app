const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('../../main/assets/subtitles.js'),'utf8');

const api = 'https://api.thesubtitledb.org';
const episode = 'tv/8592/1/1';
const item = {id:12,language:'en',cues:11,duration_s:270,release_name:'Show.S01E01.WebDL'};
const title = {media_type:'tv',tmdb_id:8592};
function listing(items = [item], info = title) {
  return JSON.stringify({title:info,subtitles:{items}});
}

function vtt(end = '04:30.000') {
  const lines = ['WEBVTT', 'NOTE file comment', 'STYLE\n::cue {color:red}', 'REGION\nid:top',
    '1\n00:00:01.500 --> 00:00:03.250 line:90%\n<i>A &amp; B</i>\n&lt;Hello&gt;'];
  for (let i=1; i<10; i++) {
    const minute = Math.floor(i / 3), second = (i % 3) * 20;
    lines.push('0'+minute+':'+String(second).padStart(2,'0')+'.000 --> 0'+minute+':'+
      String(second+3).padStart(2,'0')+'.000\nLine '+i);
  }
  lines.push('04:10.000 --> '+end+'\nLast');
  return '\uFEFF'+lines.join('\r\n\r\n').replace(/([^\r])\n/g,'$1\r\n');
}

// The VM has no native fetch. Every response comes from this test's queue.
function helper(replies = [], host = 'intomovies.vercel.app', nested = false) {
  const window = {}, calls = [];
  window.top = nested ? {} : window;
  const fetch = async (url,options) => {
    calls.push({url,options});
    const next = replies.shift();
    if (typeof next === 'function') return next();
    return typeof next === 'string' ? new Response(next) : next;
  };
  vm.runInNewContext(source,{window,location:{hostname:host},fetch,TextDecoder});
  return {lookup:window.__imSubtitleLookup,calls};
}

test('standalone lookup is exposed only to the main catalogue', () => {
  assert.equal(helper([],'vidsrc.to').lookup,undefined);
  assert.equal(helper([],'intomovies.vercel.app.example').lookup,undefined);
  assert.equal(helper([],'intomovies.vercel.app',true).lookup,undefined);
});

test('episode lookup uses fixed TSDB routes, strips markup and permits silent credits', async () => {
  const {lookup,calls} = helper([listing([{...item,download_url:'https://example.org/untrusted'}]),vtt()]);
  const {signal} = new AbortController();
  const file = await lookup(episode,'en',300,signal);
  assert.deepEqual(calls.map(c=>c.url),[
    api+'/v1/by-tmdb/tv/8592/season/1/episode/1?lang=en&limit=40&response_class=standard',
    api+'/get/12?format=vtt'
  ]);
  for (const {options} of calls) {
    assert.equal(options.signal,signal);
    assert.equal(options.credentials,'omit');
    assert.equal(options.cache,'no-store');
    assert.equal(options.referrer,'');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.redirect,'follow');
  }
  assert.equal(file.language,'en');
  assert.equal(file.duration,300);
  assert.equal(file.cues.length,11);
  assert.deepEqual([...file.cues[0]],[1.5,3.25,'A & B\n<Hello>']);
  assert.deepEqual([...file.cues.at(-1)],[250,270,'Last']);
});

test('movie lookup keeps the language region and rejects another region or media type', async () => {
  const info = {media_type:'movie',tmdb_id:123};
  const movie = {...item,language:'pt-BR',release_name:'Movie.2022'};
  const {lookup,calls} = helper([listing([{...movie,id:3,language:'pt-PT'},movie],info),vtt()]);
  assert.equal((await lookup('movie/123','pt-br',300)).language,'pt-BR');
  assert.equal(calls[0].url,api+'/v1/by-tmdb/movie/123?lang=pt-BR&limit=40&response_class=standard');
  assert.equal(calls[1].url,api+'/get/12?format=vtt');
});

test('invalid keys, Off, invalid languages or runtimes and pre-cancellation never fetch', async () => {
  const {lookup,calls} = helper();
  for (const key of ['tv/8592','tv/8592/1/0','movie/0','movie/123/1/1','anime/8592/1','tv/1/1/1?x']) {
    assert.equal(await lookup(key,'en',300),null);
  }
  for (const lang of ['off','OFF','mul','und','en,es','English','en?lang=fr','']) {
    assert.equal(await lookup(episode,lang,300),null);
  }
  for (const duration of [0,119,NaN,Infinity,'300',999999]) {
    assert.equal(await lookup(episode,'en',duration),null);
  }
  assert.equal(await lookup(episode,'en',300,AbortSignal.abort()),null);
  assert.equal(calls.length,0);
});

test('the returned title and episode must match the request before a download', async () => {
  for (const wrong of [{tmdb_id:41},{media_type:'movie'},{season:2},{episode:2}]) {
    const {lookup,calls} = helper([listing([item],{...title,...wrong})]);
    assert.equal(await lookup(episode,'en',300),null);
    assert.equal(calls.length,1);
  }
});

test('reject partial, wrong episode, wrong language, unsafe and mismatched releases before ranking', async () => {
  const bad = ['Show.S01E02','Show.2x01','Show.S01E01E02','Show.S01E01-02','Show.CD1',
    'Show.Songs.and.Signs','Show.Songs.Only','Show.Partial','Show.Sign.Only','Show.Song.Only','Show.SignsAndSongs',
    'Show.Forced','Show.Signs & Songs','Show.Commentary','Show.foreign.parts.only']
    .map(release_name=>({release_name}));
  bad.push({episode:4},{id:'../1'},{language:'de'},{forced:true},{cues:2},{duration_s:150},{duration_s:390});
  const items = bad.map(change=>({...item,id:1,duration_s:300,...change}));
  const {lookup,calls} = helper([listing([...items,item,{...item,id:13,duration_s:295}]),vtt()]);
  assert.ok(await lookup(episode,'en',300));
  assert.deepEqual(calls.slice(1).map(c=>c.url),[api+'/get/13?format=vtt']);
});

test('a show title starting with Trailer is allowed while an episode trailer is skipped', async () => {
  const full={...item,release_name:'Trailer.Park.Boys.S01E01.WebDL'};
  const trailer={...full,id:1,release_name:full.release_name+'.Trailer',duration_s:300};
  const {lookup,calls}=helper([listing([trailer,full]),vtt()]);
  assert.ok(await lookup(episode,'en',300));
  assert.equal(calls[1].url,api+'/get/12?format=vtt');
});

test('broken, partial, truncated or oversized subtitle files allow one distinct alternate', async () => {
  for (const invalid of ['<html>error</html>', 'WEBVTT\n\n04:20.000 --> 04:40.000\nEnd',
    vtt('04:11.000'),vtt('09:00.000'),vtt().replace('01.500','01.9999'),vtt().replace('Last','x'.repeat(1001)),
    new Response('',{status:404}),new Response(vtt(),{headers:{'content-length':'3000000'}})]) {
    const {lookup,calls} = helper([listing([item,item,{...item,id:13}]),invalid,vtt()]);
    assert.ok(await lookup(episode,'en',300));
    assert.deepEqual(calls.slice(1).map(c=>c.url),[api+'/get/12?format=vtt',api+'/get/13?format=vtt']);
  }
});

test('malformed results and network failures return null, with at most two file attempts', async () => {
  for (const bad of ['not JSON','{}',()=>{ throw Error('offline'); }]) {
    const {lookup,calls} = helper([bad]);
    assert.equal(await lookup(episode,'en',300),null);
    assert.equal(calls.length,1);
  }
  const {lookup,calls} = helper([listing([item,{...item,id:13},{...item,id:14}]),'bad','bad',vtt()]);
  assert.equal(await lookup(episode,'en',300),null);
  assert.equal(calls.length,3);
});

test('stop on rate limits and server overload, and honor Retry-After for subsequent calls', async () => {
  for (const status of [429,503]) {
    const failure = new Response('',{status,headers:{'Retry-After':'360'}});
    const {lookup,calls} = helper([listing([item,{...item,id:13}]),failure,vtt()]);
    assert.equal(await lookup(episode,'en',300),null);
    assert.equal(await lookup(episode,'en',300),null);
    assert.equal(calls.length,2);
  }
});

test('cancellation during file download cannot publish a late track or request another file', async () => {
  const controller = new AbortController();
  const {lookup,calls} = helper([listing([item,{...item,id:13}]),()=>{
    controller.abort();
    return new Response(vtt());
  }]);
  assert.equal(await lookup(episode,'en',300,controller.signal),null);
  assert.equal(calls.length,2);
});
