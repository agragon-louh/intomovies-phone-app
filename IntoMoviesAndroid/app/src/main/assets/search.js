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
      const key = it.focusKey || title.toLowerCase() + '|' + meta.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({...it, title, meta});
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
      const item = {title, meta};
      if (r.id) item.focusKey = (isTvItem ? 'tv-' : 'movie-') + r.id;
      mapped.push(item);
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
      const item = {title, meta};
      if (m.id) item.focusKey = 'anime-' + m.id;
      if (m.title.romaji && m.title.romaji !== title) item.alias = m.title.romaji;
      mapped.push(item);
    }
    return normalizeSuggestions(mapped, limit);
  }

  const numberWords = 'zero one two three four five six seven eight nine'.split(' ');
  function titleKey(value) {
    return String(value || '').slice(0, 160).toLowerCase().normalize('NFKD')
      .replace(/[\u0300-\u036f'’]/g, '').replace(/&/g, ' and ')
      .replace(/[\s!"#$%()*+,./:;<=>?@[\\\]^_\x60{|}~·–—-]+/g, ' ').trim();
  }

  function sequelKey(key) {
    // A stand-alone "one" should still find One Piece. Only fold a suffix.
    return key.replace(/ (one|two|three|four|five|six|seven|eight|nine)$/,
      (_, word) => ' ' + numberWords.indexOf(word));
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
    const numberedQuery = sequelKey(query), numberedTitle = sequelKey(title);
    if (numberedQuery === numberedTitle) return 1;
    if (title.startsWith(query)) return 10;
    if (title.includes(query)) return 20;
    if (/\d$/.test(numberedQuery) && numberedQuery.replace(/\D/g, '') !== numberedTitle.replace(/\D/g, '')) {
      return Infinity;
    }
    const compact = s => s.replace(/\b(the|a|an)\b/g, '').replace(/ /g, '');
    const q = compact(numberedQuery), t = compact(numberedTitle);
    if (q.length < 3) return Infinity;
    if (q === t) return 2;
    if (t.includes(q)) return 22;
    // Avoid guessing short words or substituting a different sequel.
    if (q.length < 4 || q.length > 60 || (/\d/.test(q) && q.replace(/\D/g, '') !== t.replace(/\D/g, ''))) {
      return Infinity;
    }
    const budget = q.length >= 15 ? 3 : q.length >= 8 ? 2 : 1;
    const distance = prefixDistance(q, t, budget);
    return distance <= budget
      ? (Math.abs(q.length - t.length) <= budget ? 12 : 30) + distance
      : fuzzyWordScore(numberedQuery, numberedTitle);
  }

  function fuzzyWordScore(qStr, tStr) {
    const clean = s => s.split(' ').filter(w => w.length >= 3 && !/^(and|the|a|an|of)$/.test(w));
    const norm = w => w.replace(/ph/g, 'f');
    const qWords = clean(qStr), tWords = clean(tStr);
    if (qWords.length < 2 || tWords.length < qWords.length) return Infinity;
    let pos = 0, total = 0;
    for (const qw of qWords) {
      const nq = norm(qw);
      const wordBudget = nq.length >= 8 ? 2 : nq.length >= 4 ? 1 : 0;
      let matched = -1, cost = Infinity;
      for (let j = pos; j < tWords.length; j++) {
        const nt = norm(tWords[j]);
        if (nt.startsWith(nq)) { matched = j; cost = 0; break; }
        if (wordBudget && nt.length >= nq.length - wordBudget && nt.length <= nq.length + wordBudget + 2) {
          const d = prefixDistance(nq, nt, wordBudget);
          if (d <= wordBudget) { matched = j; cost = d; break; }
        }
      }
      if (matched < 0) return Infinity;
      pos = matched + 1;
      total += cost;
    }
    return 32 + total;
  }

  function rankSuggestions(query, alternatives, remote, local) {
    const queries = [query].concat((alternatives || []).slice(0, 2)).map(titleKey).filter(Boolean);
    if (!queries.length) return [];
    const ranked = [];
    const seen = new Set(), titles = new Set();
    function add(item, fromSearch) {
      const key = titleKey(item.title);
      if (!key || (!item.focusKey && !item.meta && titles.has(key))) return;
      const id = item.focusKey || key + '|' + (item.meta || '');
      if (seen.has(id)) return;
      seen.add(id);
      let score = fromSearch ? 60 : Infinity;
      const alias = item.alias && titleKey(item.alias);
      queries.forEach((q, i) => {
        score = Math.min(score, matchScore(q, key) + 4 * i);
        if (alias) score = Math.min(score, matchScore(q, alias) + 4 * i);
      });
      if (!isFinite(score)) return;
      titles.add(key);
      ranked.push({ item, score });
    }
    remote.forEach(it => add(it, true));
    local.forEach(it => add(it, false));
    // Keep a separate budget for speech corrections so six matches cannot
    // displace an alternative. Only the first transcript is sent to a provider.
    const rows = ranked.sort((a, b) => a.score - b.score).slice(0, 6).map(r => r.item);
    const displayed = new Set(rows.map(it => titleKey(it.title)));
    (alternatives || []).slice(0, 2).forEach(title => {
      const key = titleKey(title);
      if (key && key !== queries[0] && !displayed.has(key)) {
        rows.push({title, meta: 'Also heard'});
        displayed.add(key);
      }
    });
    return rows;
  }

  function activeTab(doc) {
    const btn = doc.querySelector('.nav-pills [aria-current="page"], .nav-pills button.active, .nav-links button.active');
    const txt = btn ? btn.textContent || '' : '';
    if (/my list/i.test(txt)) return 'list';
    if (/history/i.test(txt)) return 'history';
    if (/anime/i.test(txt)) return 'anime';
    if (/tv/i.test(txt)) return 'tv';
    if (/movie/i.test(txt)) return 'movie';
    return 'multi';
  }

  // Discover shelves and History add a prefix to the same catalogue ID.
  function posterKey(el) {
    return (el.getAttribute('data-focus-key') || '')
      .replace(/^(?:top10|continue|hist|love|pop|ani)-(?=(?:movie|tv|anime)-\d+$)/, '');
  }

  function posterItem(el) {
    const focusKey = posterKey(el);
    let title = (el._imTitle || el.getAttribute('aria-label') || '').replace(/^View\s+/i, '').trim();
    if (el.getAttribute('data-focus-key')?.startsWith('top10-')) title = title.replace(/^#\d+\s+/, '');
    const card = el.closest('article');
    const meta = card && card.querySelector && card.querySelector('.card-meta');
    const text = meta ? meta.textContent : (card && card.innerText) || '';
    const year = text.match(/\b\d{4}\b/);
    const kind = focusKey.split('-')[0] || text.split('·').pop().trim().toLowerCase();
    const type = kind === 'movie' ? 'Movie' : kind === 'anime' ? 'Anime' : /^tv\b/.test(kind) ? 'TV' : '';
    return {title, focusKey, meta: type && year ? type + ' · ' + year[0] : type};
  }

  function findPoster(posters, choice) {
    if (choice.focusKey) {
      for (const el of posters) {
        if (posterKey(el) === choice.focusKey) return el;
      }
    }
    const name = titleKey(choice.title);
    const identified = choice.focusKey || (choice.meta && choice.meta !== 'Also heard');
    for (const el of posters) {
      if (choice.focusKey && el.getAttribute('data-focus-key')) continue;
      const candidate = posterItem(el);
      if (titleKey(candidate.title) !== name) continue;
      if (!identified || (choice.meta && candidate.meta === choice.meta)) return el;
    }
    return null;
  }

  function savedTitles(items) {
    if (!Array.isArray(items)) return [];
    return items.filter(it => it && (it.title || it.name)).map(it => {
      const kind = it.media_type || 'movie';
      const label = kind === 'tv' ? 'TV' : kind === 'anime' ? 'Anime' : 'Movie';
      const year = String(it.release_date || it.first_air_date || '').slice(0, 4);
      return {title:it.title || it.name, focusKey:kind + '-' + it.id,
        meta:label + (/^\d{4}$/.test(year) ? ' · ' + year : '')};
    });
  }

  function posterTitles(tab) {
    if (tab === 'list' || tab === 'history') {
      // Both tabs filter locally. Include titles already filtered out of the grid.
      try {
        const saved = JSON.parse(localStorage.getItem('intomovies-' + tab));
        if (Array.isArray(saved)) {
          return savedTitles(tab === 'history' ? saved.map(entry => entry?.media) : saved);
        }
      } catch (e) {}
    }
    const els = document.querySelectorAll(tab === 'history'
      ? '.movie-grid .continue-card .poster-button[aria-label]' : '.poster-button[aria-label]');
    const titles = [];
    for (let i = 0; i < Math.min(els.length, 120); i++) {
      titles.push(posterItem(els[i]));
    }
    return titles;
  }

  async function requestTitles(query, tab, signal) {
    if (tab === 'anime') {
      const resp = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          query: 'query($search:String){Page(page:1,perPage:12){media(type:ANIME,isAdult:false,search:$search,sort:[SEARCH_MATCH]){id title{english romaji}startDate{year}}}}',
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
      if (tab === 'list' || tab === 'history') {
        const saved = rankSuggestions(query, alternatives, [], getPosters(tab));
        render(saved.filter(it => it.meta !== 'Also heard'));
        return;
      }
      // Keep a small set of recent titles even after the site replaces its grid.
      const local = [];
      for (const [key, items] of cache) {
        if (key.startsWith(tab + '|')) local.push(...items);
      }
      const recent = posters.get(tab) || new Map();
      const singleType = tab === 'movie' || tab === 'tv' || tab === 'anime';
      getPosters().forEach(poster => {
        const item = typeof poster === 'string' ? {title: poster, meta: ''} : poster;
        // The previous tab's grid can stay mounted while this tab loads.
        const type = /^(movie|tv|anime)(?:-|$)/i.exec(item.focusKey || '') ||
          /^(movie|tv|anime)\b/i.exec(item.meta || '');
        if (singleType && type && type[1].toLowerCase() !== tab) return;
        const id = item.focusKey || item.title + '|' + item.meta;
        recent.delete(id);
        recent.set(id, item);
      });
      while (recent.size > 150) recent.delete(recent.keys().next().value);
      posters.set(tab, recent);
      recent.forEach(it => local.push(it));

      const early = rankSuggestions(query, alternatives, [], local);
      if (early.length) render(early);
      // Only the query-specific cache in lookup can answer for the catalogue.
      // Even six strong local prefix matches might omit the exact title.
      const key = titleKey(query);
      const best = early.length ? matchScore(key, titleKey(early[0].title)) : Infinity;
      const items = await lookup(query, tab, signal).catch(() => null);
      if (cancelled() || !items) return;
      if (items.length) render(rankSuggestions(query, alternatives, items, local));

      // One broader lookup for misses or sparse single-transcript results.
      // Keep direct results and filter the extra titles against the full query.
      const matched = it => isFinite(matchScore(key, titleKey(it.title))) ||
        (it.alias && isFinite(matchScore(key, titleKey(it.alias))));
      const missed = (!items.length && (best >= 20 || early[0].meta === 'Also heard')) ||
        (items.length > 0 && items.length < 6 && !items.some(matched));
      const exact = it => titleKey(it.title) === key || (it.alias && titleKey(it.alias) === key);
      // A typo can itself name a different film. Retry a sparse speech result
      // with competing spellings, but skip a lone match or a family of sequels.
      if (!items.length && early.some(exact)) return;
      const singleGuess = alternatives && !alternatives.length && items.length > 0 && items.length < 6
        && !items.every(it => exact(it) || titleKey(it.title).startsWith(key + ' '));
      if (!missed && !singleGuess) return;
      const term = retryTerm(query);
      if (!term) return;
      const more = await lookup(term, tab, signal).catch(() => null);
      const ranked = !cancelled() && more && more.length
        ? rankSuggestions(query, alternatives, items, more.concat(local)) : [];
      if (ranked.some(r => r.meta !== 'Also heard') && (!items.length || (more && more.some(matched)))) {
        render(ranked);
        return;
      }
      const alt = !cancelled() && fallbackRetryTerm(query, term);
      if (!alt) return;
      const moreAlt = await lookup(alt, tab, signal).catch(() => null);
      if (!cancelled() && moreAlt && moreAlt.length) {
        const rankedAlt = rankSuggestions(query, alternatives, items, moreAlt.concat(local));
        if (rankedAlt.some(r => r.meta !== 'Also heard') && (!items.length || moreAlt.some(matched))) {
          render(rankedAlt);
        }
      }
    };
  }

  function fallbackRetryTerm(query, primary) {
    const words = titleKey(query).split(' ');
    const longOther = words.find(w => w !== primary && w.length >= 4 && !/^(with|from|part|what)$/.test(w));
    if (longOther) return longOther;
    const shortOther = words.find(w => w !== primary && w.length === 3 &&
      !/^(?:the|and|for|not|but|you|are|was|his|her|its|out|all|one|two)$/.test(w));
    if (shortOther) return shortOther;
    return primary.length >= 5 ? primary.slice(0, Math.min(4, primary.length - 1)) : '';
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {normalizeSuggestions, parseTmdbSuggestions, parseAnimeSuggestions,
      rankSuggestions, createSearch, activeTab, findPoster, savedTitles};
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
  // Open an explicitly chosen catalogue ID once its poster arrives.
  // Free text and approximate matches still stop at the result grid.
  let posterTimer;
  function cancelPoster() { clearTimeout(posterTimer); }
  for (const event of ['keydown', 'input', 'pointerdown', 'wheel', 'touchstart', 'pagehide']) {
    window.addEventListener(event, cancelPoster, {capture:true, passive:true});
  }
  function followSelection(choice, tv) {
    cancelPoster();
    const tab = activeTab(document);
    const gridSelector = '.movie-grid .poster-button';
    const identity = el => posterKey(el) || titleKey(el.getAttribute('aria-label'));
    const previous = new Set(Array.from(document.querySelectorAll(gridSelector), identity));
    const identified = choice.focusKey || (choice.meta && choice.meta !== 'Also heard');
    const query = titleKey(choice.title);
    let focused, deadline;
    function attempt() {
      if (Date.now() > deadline) return;
      if (activeTab(document) !== tab || document.querySelector('[data-tv-dialog],[data-tv-fullscreen],.watch-page')) return;
      const active = document.activeElement;
      if (active && active !== document.body && active !== focused &&
          !active.matches('.nav-pills [aria-current="page"], .tv-search, .im-voice-btn')) return;
      if (!focused || !focused.isConnected || !focused.matches(gridSelector)) {
        const posters = Array.from(document.querySelectorAll(gridSelector));
        const first = posters[0];
        const newResult = first && !previous.has(identity(first));
        let poster = findPoster(posters, choice);
        // An unrelated first result needs a new catalogue identity. A re-render
        // of the old grid can replace its elements without changing the results.
        if (!poster && !identified && tv && query) {
          poster = posters.find(el => titleKey(posterItem(el).title).includes(query)) || (newResult && first);
        }
        if (poster && poster.getClientRects().length) {
          poster.focus({preventScroll:true});
          try { poster.scrollIntoView({block:'center', behavior:'instant'}); } catch (e) {}
          if (choice.focusKey && posterKey(poster) === choice.focusKey && poster.click) {
            poster.click();
            return;
          }
          if (!previous.has(identity(poster))) return;
          // Keep a match already on screen highlighted while the new grid loads.
          focused = poster;
        }
      }
      const remaining = deadline - Date.now();
      if (remaining > 0) posterTimer = setTimeout(attempt, Math.min(250, remaining));
    }
    // The site's 350 ms search debounce starts after the watch page unmounts.
    // Wait for that transition before looking for the new result grid.
    const watch = document.querySelector('.watch-page');
    const watchDeadline = Date.now() + 1800;
    function waitForExit() {
      if (!watch || !watch.isConnected) {
        deadline = Date.now() + 6300;
        posterTimer = setTimeout(attempt, 450);
      } else if (Date.now() < watchDeadline) posterTimer = setTimeout(waitForExit, 50);
    }
    waitForExit();
  }
  window.__imSearch = {schedule, cancel, followSelection, cancelPoster};
})();
