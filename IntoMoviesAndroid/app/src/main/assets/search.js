// Shared only by the site's main frame. Player embeds never need the search code.
(() => {
  'use strict';

  function normalizeSuggestions(items, limit) {
    const cap = Math.max(1, Number(limit) || 6);
    const out = [];
    const seen = new Set();
    for (let i = 0; i < (items ? items.length : 0); i++) {
      const it = items[i];
      if (!it) continue;
      const title = String(it.title || '').replace(/\s+/g, ' ').trim();
      if (!title) continue;
      const meta = String(it.meta || '').replace(/\s+/g, ' ').trim();
      const key = title.toLowerCase() + '|' + meta.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ title, meta });
      if (out.length >= cap) break;
    }
    return out;
  }

  function parseTmdbSuggestions(data, fallbackType, limit) {
    const raw = data && Array.isArray(data.results) ? data.results : [];
    const mapped = [];
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      if (!r || (r.media_type && r.media_type !== 'movie' && r.media_type !== 'tv')) continue;
      const title = String(r.title || r.name || '').trim();
      if (!title) continue;
      const isTvItem = r.media_type === 'tv' || (!r.media_type && fallbackType === 'tv');
      const year = String(r.release_date || r.first_air_date || '').slice(0, 4);
      const meta = (isTvItem ? 'TV' : 'Movie') + (/^\d{4}$/.test(year) ? ' · ' + year : '');
      mapped.push({ title, meta });
    }
    return normalizeSuggestions(mapped, limit);
  }

  function parseAnimeSuggestions(data, limit) {
    const media = data && data.data && data.data.Page && Array.isArray(data.data.Page.media)
      ? data.data.Page.media : [];
    const mapped = [];
    for (let i = 0; i < media.length; i++) {
      const m = media[i];
      if (!m) continue;
      const title = String((m.title && (m.title.english || m.title.romaji)) || '').trim();
      if (!title) continue;
      const yr = m.startDate && m.startDate.year ? String(m.startDate.year) : '';
      const meta = 'Anime' + (/^\d{4}$/.test(yr) ? ' · ' + yr : '');
      mapped.push({ title, meta });
    }
    return normalizeSuggestions(mapped, limit);
  }

  const numberWords = 'zero one two three four five six seven eight nine'.split(' ');
  function titleKey(value) {
    return String(value || '').slice(0, 160).toLowerCase().normalize('NFKD')
      .replace(/[\u0300-\u036f'’]/g, '').replace(/&/g, ' and ')
      .replace(/[\s!"#$%()*+,./:;<=>?@[\\\]^_\x60{|}~·–—-]+/g, ' ').trim()
      .replace(/\b(one|two|three|four|five|six|seven|eight|nine)$/g,
        word => String(numberWords.indexOf(word)));
  }

  // Bounded edit distance with adjacent swaps. Compare just the beginning of a
  // long title so "hary poter" can still match a specific Harry Potter film.
  function prefixDistance(query, title, budget) {
    const end = Math.min(title.length, query.length + budget);
    if (end < query.length - budget) return Infinity;
    let older, prev = [], row = [];
    for (let j = 0; j <= end; j++) prev[j] = j;
    for (let i = 1; i <= query.length; i++) {
      const left = Math.max(1, i - budget), right = Math.min(end, i + budget);
      row[left - 1] = left === 1 ? i : Infinity;
      let min = Infinity;
      for (let j = left; j <= right; j++) {
        let cost = Math.min(row[j - 1] + 1, prev[j] + 1,
          prev[j - 1] + (query[i - 1] === title[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && query[i - 1] === title[j - 2] && query[i - 2] === title[j - 1]) {
          cost = Math.min(cost, older[j - 2] + 1);
        }
        row[j] = cost;
        min = Math.min(min, cost);
      }
      if (min > budget) return Infinity;
      row[right + 1] = Infinity;
      if (i === query.length) return min;
      const spare = older || [];
      older = prev;
      prev = row;
      row = spare;
    }
    return Infinity;
  }

  // Lower is better. Leave room between groups for the recognizer's second
  // and third guesses, and prefer near-complete titles over fuzzy prefixes.
  function matchScore(query, title) {
    if (query === title) return 0;
    if (title.startsWith(query)) return 10;
    if (title.includes(query)) return 20;
    const compact = s => s.replace(/\b(the|a|an)\b/g, '').replace(/ /g, '');
    const q = compact(query), t = compact(title);
    if (q.length < 3) return Infinity;
    if (q === t) return 2;
    if (t.includes(q)) return 22;
    // Avoid guessing short words or substituting a different sequel.
    if (q.length < 4 || q.length > 60 || (/\d/.test(q) && q.replace(/\D/g, '') !== t.replace(/\D/g, ''))) {
      return Infinity;
    }
    const budget = q.length >= 15 ? 3 : q.length >= 8 ? 2 : 1;
    const distance = prefixDistance(q, t, budget);
    return (Math.abs(q.length - t.length) <= budget ? 12 : 30) + distance;
  }

  function rankSuggestions(query, alternatives, remote, local) {
    const queries = [query].concat((alternatives || []).slice(0, 2)).map(titleKey).filter(Boolean);
    if (!queries.length) return [];
    const ranked = [];
    const seen = new Set(), titles = new Set();
    function add(item, fromSearch) {
      const key = titleKey(item.title);
      if (!key || (!item.meta && titles.has(key))) return;
      const id = key + '|' + (item.meta || '');
      if (seen.has(id)) return;
      seen.add(id);
      let score = fromSearch ? 60 : Infinity;
      queries.forEach((q, i) => { score = Math.min(score, matchScore(q, key) + 4 * i); });
      if (!isFinite(score)) return;
      titles.add(key);
      ranked.push({ item, score });
    }
    remote.forEach(it => add(it, true));
    local.forEach(it => add(it, false));
    // A recognizer may know a title that isn't on the current page. Offer that
    // spelling explicitly, without sending any unchosen alternatives to a provider.
    (alternatives || []).slice(0, 2).forEach(title => {
      const key = titleKey(title);
      if (key && key !== queries[0] && !titles.has(key)) {
        ranked.push({item: {title, meta: 'Also heard'}, score: 50});
        titles.add(key);
      }
    });
    return ranked.sort((a, b) => a.score - b.score).slice(0, 6).map(r => r.item);
  }

  function activeTab(doc) {
    const btn = doc.querySelector('.nav-pills [aria-current="page"], .nav-pills button.active, .nav-links button.active');
    const txt = btn ? btn.textContent || '' : '';
    if (/anime/i.test(txt)) return 'anime';
    if (/tv/i.test(txt)) return 'tv';
    if (/movie/i.test(txt)) return 'movie';
    return 'multi';
  }

  function posterTitles() {
    const els = document.querySelectorAll('.poster-button[aria-label]');
    const titles = [];
    for (let i = 0; i < Math.min(els.length, 120); i++) {
      titles.push(els[i].getAttribute('aria-label').replace(/^View\s+/i, '').trim());
    }
    return titles;
  }

  async function requestTitles(query, tab, signal) {
    if (tab === 'anime') {
      const resp = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          query: 'query($search:String){Page(page:1,perPage:12){media(type:ANIME,isAdult:false,search:$search,sort:[SEARCH_MATCH]){title{english romaji}startDate{year}}}}',
          variables: { search: query }
        }),
        signal
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      return data.errors ? null : parseAnimeSuggestions(data, 12);
    }
    const params = new URLSearchParams({path: 'search/' + tab, page: '1', query});
    const resp = await fetch('/api/tmdb?' + params, {signal});
    return resp.ok ? parseTmdbSuggestions(await resp.json(), tab, 20) : null;
  }

  function retryTerm(query) {
    const key = titleKey(query);
    if (key.length < 6) return '';
    if (key.includes(' ')) {
      // Prefer a distinctive word. "Hary Potter" is more likely to be found
      // under "potter" and "strnger things" under "things".
      const words = key.split(' ').filter(w => w.length >= 4 && !/^(with|from|part|what)$/.test(w));
      if (!words.length) return '';
      if (key.includes(' of ')) return words[0];
      const score = w => /^[a-z]+$/.test(w) && (!/[aeiouy]/.test(w) || /^[^aeiouy]{5}/.test(w))
        ? 0 : w.length;
      return words.reduce((best, w) => score(w) > score(best) ? w : best);
    }
    return key.slice(0, Math.min(key.length - 3, Math.floor(key.length * 2 / 3)));
  }

  function createSearch(request, getPosters) {
    const cache = new Map();
    const posters = new Map();
    async function lookup(query, tab, signal) {
      const key = tab + '|' + query.toLowerCase();
      if (cache.has(key)) return cache.get(key);
      const items = await request(query, tab, signal);
      if (items && items.length && !(signal && signal.aborted)) {
        if (cache.size >= 40) cache.delete(cache.keys().next().value);
        cache.set(key, items);
      }
      return items;
    }

    return async function search(query, alternatives, tab, signal, render) {
      const cancelled = () => signal && signal.aborted;
      if (cancelled()) return;
      // Keep a small set of recent titles even after the site replaces its grid.
      const local = [];
      for (const [key, items] of cache) {
        if (key.startsWith(tab + '|')) local.push(...items);
      }
      const recent = posters.get(tab) || new Set();
      getPosters().forEach(title => recent.add(title));
      while (recent.size > 150) recent.delete(recent.values().next().value);
      posters.set(tab, recent);
      recent.forEach(title => local.push({title, meta: ''}));

      const early = rankSuggestions(query, alternatives, [], local);
      if (early.length) render(early);
      // While typing, the site also loads its own grid. A full list with a strong
      // match from this tab needs no duplicate request from the suggestion menu.
      const key = titleKey(query);
      const best = early.length ? matchScore(key, titleKey(early[0].title)) : Infinity;
      if (!alternatives && early.length === 6 && query.length >= 4 && best < 20) return;
      const items = await lookup(query, tab, signal).catch(() => null);
      if (cancelled() || !items) return;
      if (items.length) render(rankSuggestions(query, alternatives, items, local));

      // One broader lookup for misses or sparse single-transcript results.
      // Keep direct results and filter the extra titles against the full query.
      const missed = !items.length && (best >= 20 || early[0].meta === 'Also heard');
      const singleGuess = alternatives && !alternatives.length && items.length > 0 && items.length < 6
        && !items.every(it => titleKey(it.title).startsWith(key + ' '));
      if (!missed && !singleGuess) return;
      const term = retryTerm(query);
      if (!term) return;
      const more = await lookup(term, tab, signal).catch(() => null);
      if (!cancelled() && more && more.length) {
        render(rankSuggestions(query, alternatives, items, more.concat(local)));
      }
    };
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {normalizeSuggestions, parseTmdbSuggestions, parseAnimeSuggestions,
      rankSuggestions, createSearch, activeTab};
  }
  if (typeof window === 'undefined' || window !== window.top ||
      location.hostname !== 'intomovies.vercel.app' || window.__imSearch) return;

  const search = createSearch(requestTitles, posterTitles);
  let timer, controller, generation = 0;
  function cancel() {
    generation++;
    clearTimeout(timer);
    if (controller) controller.abort();
    controller = null;
  }
  function schedule(text, alternatives, render) {
    cancel();
    const query = String(text || '').trim().slice(0, 100);
    if (query.length < 2 && !(alternatives && alternatives.length)) return;
    const gen = generation, tab = activeTab(document);
    timer = setTimeout(() => {
      controller = typeof AbortController === 'function' ? new AbortController() : null;
      search(query, alternatives, tab, controller ? controller.signal : undefined, items => {
        if (gen === generation && tab === activeTab(document)) render(items);
      });
    }, alternatives ? 0 : 180);
  }
  window.__imSearch = {schedule, cancel};
})();
