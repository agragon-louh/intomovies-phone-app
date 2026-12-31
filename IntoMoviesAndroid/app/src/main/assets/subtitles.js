// Subtitle-only lookup for the catalogue's current movie or episode.
// https://api.thesubtitledb.org/llms.txt
(() => {
  'use strict';
  if (window !== window.top || location.hostname !== 'intomovies.vercel.app' || window.__imSubtitleLookup) return;

  const api = 'https://api.thesubtitledb.org';
  let retryAt = 0;

  function languageTag(value) {
    if (typeof value !== 'string' || !/^[a-z]{2,3}(?:-[a-z]{4})?(?:-[a-z]{2}|-\d{3})?$/i.test(value) ||
        /^(off|und|mul|zxx)(?:-|$)/i.test(value)) return;
    try { return Intl.getCanonicalLocales(value)[0]; } catch (e) { return; }
  }

  async function read(url, signal, limit) {
    if (signal?.aborted || Date.now() < retryAt) return null;
    const response = await fetch(url, {
      signal, credentials:'omit', cache:'no-store', referrer:'', referrerPolicy:'no-referrer', redirect:'follow'
    });
    if (signal?.aborted) return null;
    if (!response.ok) {
      if (response.status === 429 || response.status === 503) {
        const after = response.headers.get('retry-after') || '';
        const next = /^\d+$/.test(after) ? Date.now() + Number(after) * 1000 : Date.parse(after);
        retryAt = Math.max(retryAt, next || Date.now() + 60000);
      }
      // A missing file does not invalidate the next release.
      return response.status === 404 || response.status === 410 ? '' : null;
    }
    if (Number(response.headers.get('content-length')) > limit) return '';
    if (!response.body?.getReader) {
      const text = await response.text();
      return text.length <= limit ? text : '';
    }
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let text = '', size = 0;
    for (;;) {
      const {done,value} = await reader.read();
      if (done) return text + decoder.decode();
      if (signal?.aborted || (size += value.byteLength) > limit) {
        await reader.cancel();
        return '';
      }
      text += decoder.decode(value,{stream:true});
    }
  }

  // TSDB's duration can end at the last line of dialogue, before the credits.
  function fits(end, duration) {
    return end >= duration - Math.min(600, duration * .15) && end <= duration + Math.max(5, duration * .005);
  }

  function fullRelease(item, language, duration, season, episode) {
    if (!Number.isSafeInteger(item?.id) || item.id <= 0 || languageTag(item.language) !== language ||
        item.forced || item.foreign_parts_only || item.commentary || item.bytes > 2000000 ||
        (item.cues != null && (item.cues < duration / 30 || item.cues > 6000)) ||
        (item.duration_s != null && !fits(item.duration_s,duration))) return false;
    const name = String(item.release_name || '').replace(/[._]/g,' ');
    if (name.length > 500) return false;
    const words = name.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/ (srt|ass|vtt|ssa|sub)$/,'');
    if (/\b(?:forced|commentary|foreign (?:parts?|dialogue|only)|signs? ?(?:only|(?:and ?)?songs?)|songs? ?(?:only|(?:and ?)?signs?)|partial|trailer$|(?:cd|disc|disk) ?\d+)\b/.test(words)) return false;
    if ((item.season != null && Number(item.season) !== season) ||
        (item.episode != null && Number(item.episode) !== episode)) return false;
    const marker = /\b(?:s(\d{1,3})[ -]*e(\d{1,4})|(\d{1,3})x(\d{1,4}))(?!\d)/ig;
    let match;
    while ((match = marker.exec(name))) {
      if (Number(match[1] || match[3]) !== season || Number(match[2] || match[4]) !== episode ||
          /^(?:\s*(?:e|x)|\s*-\s*e?)\d{1,3}\b/i.test(name.slice(marker.lastIndex))) return false;
    }
    return true;
  }

  function timestamp(value) {
    const m = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(value);
    return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : NaN;
  }

  const entities = {amp:'&', lt:'<', gt:'>', nbsp:' ', lrm:'\u200e', rlm:'\u200f'};
  function parseVtt(source, duration) {
    const blocks = source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split(/\n(?:[ \t]*\n)+/);
    if (!/^WEBVTT(?:[ \t\n]|$)/.test(blocks[0])) return;
    const cues = [];
    let size = 0, first = Infinity, last = 0;
    for (const block of blocks.slice(1)) {
      if (!block.trim() || /^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue;
      const lines = block.split('\n');
      if (!lines[0].includes('-->')) lines.shift();
      const range = /^(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/.exec(lines.shift() || '');
      if (!range) return;
      const start = timestamp(range[1]), end = timestamp(range[2]);
      if (!(start < end) || !Number.isFinite(end)) return;
      const text = lines.join('\n').replace(/<[^<>]*>/g,'')
        .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_,name) => entities[name]).trim();
      if (!text) continue;
      if (text.length > 1000 || (size += text.length) > 500000 || cues.length >= 6000) return;
      first = Math.min(first,start);
      last = Math.max(last,end);
      cues.push([start,end,text]);
    }
    if (cues.length >= duration / 30 && first <= duration * .25 && fits(last,duration)) return cues;
  }

  window.__imSubtitleLookup = async function(key, language, duration, signal) {
    const path = typeof key === 'string' && /^(?:movie\/([1-9]\d{0,9})|tv\/([1-9]\d{0,9})\/(\d{1,3})\/([1-9]\d{0,3}))$/.exec(key);
    language = languageTag(language);
    if (!path || !language || !Number.isFinite(duration) || duration < 120 || duration > 86400) return null;
    const type = path[1] ? 'movie' : 'tv', id = Number(path[1] || path[2]);
    const season = Number(path[3]), episode = Number(path[4]);
    const route = type === 'movie' ? 'movie/' + id : 'tv/' + id + '/season/' + season + '/episode/' + episode;
    try {
      const json = await read(api + '/v1/by-tmdb/' + route + '?lang=' + language +
        '&limit=40&response_class=standard', signal, 512000);
      if (!json || signal?.aborted) return null;
      const {title,subtitles} = JSON.parse(json);
      if (title?.tmdb_id !== id || title.media_type !== type ||
          (title.season != null && Number(title.season) !== season) ||
          (title.episode != null && Number(title.episode) !== episode) || !Array.isArray(subtitles?.items)) return null;
      const candidates = subtitles.items.slice(0,40).filter(item => fullRelease(item,language,duration,season,episode));
      const score = item => Math.abs(duration - (item.duration_s || 0)) + (item.ai || item.ai_transcribed ? 30 : 0);
      candidates.sort((a,b) => score(a) - score(b) || b.cues - a.cues);
      const ids = [...new Set(candidates.map(item => item.id))].slice(0,2);
      for (const id of ids) {
        const text = await read(api + '/get/' + id + '?format=vtt', signal, 2000000);
        if (text === null || signal?.aborted) return null;
        const cues = text && parseVtt(text,duration);
        if (cues) return {language,duration,cues};
      }
    } catch (e) { /* Cancellation and unavailable captions leave playback alone. */ }
    return null;
  };
})();
