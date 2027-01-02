const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeSuggestions, parseTmdbSuggestions, parseAnimeSuggestions,
  rankSuggestions, createSearch, activeTab, findPoster, savedTitles
} = require('../../main/assets/search.js');

function local(titles, query, alternatives) {
  return rankSuggestions(query, alternatives, [], titles.map(title => ({title, meta: ''})));
}

test('predictive search helpers normalize, parse TMDB/AniList, and rank local fallback', () => {
  assert.deepStrictEqual(
    parseTmdbSuggestions({
      results: [
        { media_type: 'person', name: 'Tom Hanks' },
        { title: 'Inception', release_date: '2010-07-16' },
        { media_type: 'tv', name: 'Arcane', first_air_date: '2021-11-06' },
        { title: 'Inception', release_date: '2010-07-16' }
      ]
    }, 'movie', 6),
    [
      { title: 'Inception', meta: 'Movie · 2010' },
      { title: 'Arcane', meta: 'TV · 2021' }
    ]
  );

  assert.deepStrictEqual(
    parseAnimeSuggestions({
      data: { Page: { media: [{ title: { english: null, romaji: 'Bleach' }, startDate: { year: 2004 } }] } }
    }, 6),
    [{ title: 'Bleach', meta: 'Anime · 2004' }]
  );

  assert.deepStrictEqual(
    local(['Inside Out', 'Oppenheimer', 'Oprah'], 'op'),
    [{ title: 'Oppenheimer', meta: '' }, { title: 'Oprah', meta: '' }]
  );
  assert.strictEqual(normalizeSuggestions([{ title: 'X' }, { title: 'Y' }], 1).length, 1);
});

test('predictive search helpers parse TMDB, AniList, and local fallback titles', () => {
  const tmdb = parseTmdbSuggestions({
    results: [
      { media_type: 'person', name: 'Keanu Reeves' },
      { media_type: 'movie', title: 'Dune', release_date: '2021-10-22' },
      { media_type: 'movie', title: 'Dune', release_date: '2021-10-22' },
      { media_type: 'tv', name: 'Dark', first_air_date: '2017-12-01' },
      { title: 'Fallout', first_air_date: '2024-04-10' }
    ]
  }, 'tv', 6);
  assert.deepStrictEqual(tmdb, [
    { title: 'Dune', meta: 'Movie · 2021' },
    { title: 'Dark', meta: 'TV · 2017' },
    { title: 'Fallout', meta: 'TV · 2024' }
  ]);

  const anime = parseAnimeSuggestions({
    data: {
      Page: {
        media: [
          { title: { english: 'Attack on Titan', romaji: 'Shingeki no Kyojin' }, startDate: { year: 2013 } },
          { title: { english: null, romaji: 'Frieren' }, startDate: { year: 2023 } }
        ]
      }
    }
  }, 6);
  assert.deepStrictEqual(anime, [
    { title: 'Attack on Titan', meta: 'Anime · 2013', alias: 'Shingeki no Kyojin' },
    { title: 'Frieren', meta: 'Anime · 2023' }
  ]);

  assert.deepStrictEqual(
    local(['The Batman', 'Batman Begins', 'batMAN begins', 'Superman'], 'bat'),
    [{ title: 'Batman Begins', meta: '' }, { title: 'The Batman', meta: '' }]
  );
  assert.strictEqual(normalizeSuggestions([{ title: 'A' }, { title: 'B' }, { title: 'C' }], 2).length, 2);
});

test('matches swaps, dropped letters, extra spaces, accents and misheard words', () => {
  for (const [query, title] of [
    ['batamn', 'Batman'], ['Interstelar', 'Interstellar'], ['spider man', 'Spider-Man'],
    ['amelie', 'Amélie'], ['stranger rings', 'Stranger Things'], ['the dark night', 'The Dark Knight'],
    ['house of dragon', 'House of the Dragon'], ['dune part 2', 'Dune: Part Two'],
    ['hary poter', 'Harry Potter and the Prisoner of Azkaban'], ['進擊', '進擊的巨人']
  ]) {
    assert.equal(local(['Heat', 'Drive', title], query)[0]?.title, title, query);
  }
  assert.deepEqual(local(['Up', 'It', 'Batman', 'Harry Potter', 'Cars 3'], 'ip'), []);
  assert.deepEqual(local(['Cars 3'], 'cars 2'), []);
  assert.deepEqual(local(['Heat', 'Drive', 'Gone Girl'], 'inception'), []);
});

test('prefers the exact draft, keeps different years, and uses recognizer alternatives locally', () => {
  const remote = [{title:'Dune', meta:'Movie · 2021'}, {title:'Dune', meta:'Movie · 1984'}];
  const items = rankSuggestions('Doon', ['Dune'], remote, [{title:'Doon'}, {title:'Dune'}]);
  assert.equal(items[0].title, 'Doon');
  assert.deepEqual(items.slice(1), remote);
  assert.equal(local(['Twilight', 'The Whale'], 'the well', ['The Whale'])[0].title, 'The Whale');
  assert.deepEqual(local([], 'the well', ['The Whale']), [{title:'The Whale', meta:'Also heard'}]);
  assert.equal(local(Array.from({length:10}, (_, i) => 'Example ' + i), 'ex').length, 6);
});

test('uses the active site navigation tab on both devices', () => {
  for (const [text, tab] of [['Movies', 'movie'], ['TV Shows', 'tv'], ['Anime', 'anime'], ['Home', 'multi']]) {
    const doc = {querySelector: s => s.includes('.nav-pills') ? {textContent:text} : null};
    assert.equal(activeTab(doc), tab);
  }
});

test('My List matches only saved titles, including TV and anime, without a catalogue lookup', async () => {
  const tab = activeTab({querySelector:() => ({textContent:'My List'})});
  const saved = savedTitles([{title:'Alien',id:1,media_type:'movie',release_date:'1979-05-25'},
    {name:'Aliens',id:2,media_type:'tv'}, {title:'One Piece',id:3,media_type:'anime'}]);
  assert.deepEqual(saved.map(it => it.focusKey), ['movie-1','tv-2','anime-3']);
  let calls = 0, result;
  const search = createSearch(async () => { calls++; return []; }, () => saved);
  await search('Batman', ['Jaws'], tab, null, rows => result = rows);
  assert.deepEqual(result, []);
  await search('Alein', ['Alien','Jaws'], tab, null, rows => result = rows);
  assert.equal(result[0].title, 'Alien');
  assert.ok(result.every(it => it.focusKey));
  assert.equal(calls, 0);
});

test('shorter retry only returns close matches, is cached, and never sends alternate transcripts', async () => {
  const requests = [];
  const search = createSearch(async (q, tab) => {
    requests.push([q, tab]);
    return q === 'stranger' ? [{title:'Stranger Things',meta:'TV'}, {title:'Stranger Danger',meta:'TV'}] : [];
  }, () => []);
  const results = [];
  await search('stranger rings', ['unrelated phrase'], 'tv', undefined, rows => results.push(rows));
  assert.deepEqual(requests, [['stranger rings', 'tv'], ['stranger','tv']]);
  assert.deepEqual(results.at(-1).map(it=>it.title), ['Stranger Things', 'unrelated phrase']);
  await search('stranger', [], 'tv', undefined, () => {});
  assert.equal(requests.length, 2);
  await search('stranger', [], 'movie', undefined, () => {});
  assert.equal(requests.length, 3);
});

test('uses local matches when offline and never retries failed or cancelled searches', async () => {
  let calls = 0;
  const search = createSearch(async () => { calls++; throw Error('offline'); }, () => ['Inception']);
  const results = [];
  await search('incepion', [], 'movie', undefined, items => results.push(items));
  assert.equal(results.at(-1)[0].title, 'Inception');
  assert.equal(calls, 1);
  const ac = new AbortController();
  const pending = createSearch(async () => { calls++; ac.abort(); return []; }, () => []);
  await pending('stranger rings', [], 'tv', ac.signal, items => assert.fail('stale results'));
  assert.equal(calls, 2);
});

test('single voice guess can recover a title from a more reliable word on a fresh page', async () => {
  for (const [draft, word, title] of [
    ['strnger things', 'things', 'Stranger Things'],
    ['hary potter', 'potter', 'Harry Potter and the Goblet of Fire'],
    ['game of thrown', 'game', 'Game of Thrones']
  ]) {
    const requests = [], results = [];
    const search = createSearch(async q => {
      requests.push(q);
      return q === word ? [{title, meta: 'TV'}] : [];
    }, () => []);
    await search(draft, [], 'multi', undefined, items => results.push(items));
    assert.deepEqual(requests, [draft, word]);
    assert.equal(results.at(-1)[0].title, title);
  }
});

test('multi-word typo recovers Harry Potter and the Philosopher\'s Stone when longest word misses', async () => {
  const requests = [], results = [];
  const hp = [
    {title: 'Harry Potter and the Chamber of Secrets', meta: 'Movie · 2002'},
    {title: "Harry Potter and the Philosopher's Stone", meta: 'Movie · 2001'},
    {title: 'Harry Potter', meta: 'TV · 2027'}
  ];
  const search = createSearch(async q => {
    requests.push(q);
    return q === 'harry' ? hp : [];
  }, () => []);
  await search('harry poter filosopher', [], 'multi', undefined, items => results.push(items));
  assert.deepEqual(requests, ['harry poter filosopher', 'filosopher', 'harry']);
  assert.equal(results.at(-1)[0].title, "Harry Potter and the Philosopher's Stone");
});

test('cold-cache multi-word typos fall back when primary retry returns unrelated results or has one long word', async () => {
  const stoneRequests = [], stoneResults = [];
  const stonesSearch = createSearch(async q => {
    stoneRequests.push(q);
    if (q === 'stones') return [{title: 'The Rolling Stones', meta: 'Movie · 1972'}];
    if (q === 'harry') return [{title: "Harry Potter and the Philosopher's Stone", meta: 'Movie · 2001'}];
    return [];
  }, () => []);
  await stonesSearch('harry poter stones', [], 'multi', undefined, items => stoneResults.push(items));
  assert.deepEqual(stoneRequests, ['harry poter stones', 'stones', 'harry']);
  assert.equal(stoneResults.at(-1)[0].title, "Harry Potter and the Philosopher's Stone");

  const bbRequests = [], bbResults = [];
  const bbSearch = createSearch(async q => {
    bbRequests.push(q);
    return q === 'bad' ? [{title: 'Breaking Bad', meta: 'TV · 2008'}] : [];
  }, () => []);
  await bbSearch('breakng bad', [], 'multi', undefined, items => bbResults.push(items));
  assert.deepEqual(bbRequests, ['breakng bad', 'breakng', 'bad']);
  assert.equal(bbResults.at(-1)[0].title, 'Breaking Bad');

  const gfRequests = [], gfResults = [];
  const gfSearch = createSearch(async q => {
    gfRequests.push(q);
    return q === 'godf' ? [{title: 'The Godfather', meta: 'Movie · 1972'}] : [];
  }, () => []);
  await gfSearch('the godfther', [], 'multi', undefined, items => gfResults.push(items));
  assert.deepEqual(gfRequests, ['the godfther', 'godfther', 'godf']);
  assert.equal(gfResults.at(-1)[0].title, 'The Godfather');

  const jpRequests = [], jpResults = [];
  const jpSearch = createSearch(async q => {
    jpRequests.push(q);
    if (q === 'jurasic park') return [{title: 'Jurassic World Camp Cretaceous', meta: 'TV · 2020'}];
    if (q === 'park') return [{title: 'South Park', meta: 'TV · 1997'}, {title: 'Jurassic Park', meta: 'Movie · 1993'}];
    return [];
  }, () => []);
  await jpSearch('jurasic park', [], 'multi', undefined, items => jpResults.push(items));
  assert.deepEqual(jpRequests, ['jurasic park', 'jurasic', 'park']);
  assert.equal(jpResults.at(-1)[0].title, 'Jurassic Park');
});

test('a close speech alternative does not prevent the catalogue from confirming a title', async () => {
  const title = {title: 'Stranger Things', meta: 'TV · 2016'};
  const search = createSearch(async q => q === 'stranger' ? [title] : [], () => []);
  const results = [];
  await search('stranger rings', ['Stranger Things'], 'tv', undefined, items => results.push(items));
  assert.equal(results[0][0].meta, 'Also heard');
  assert.deepEqual(results.at(-1), [title]);
});

test('typing after a voice search clears guesses and still checks for a better match', async () => {
  const posters = Array.from({length: 6}, (_, i) => 'Harry Potter and the ' + i);
  let calls = 0;
  const search = createSearch(async () => { calls++; return []; }, () => posters);
  const results = [];
  await search('Hairy', ['Harry Potter'], 'movie', undefined, items => results.push(items));
  const beforeEdit = calls;
  await search('Harry Potter', undefined, 'movie', undefined, items => results.push(items));
  assert.equal(calls, beforeEdit + 1);
  assert.equal(results.at(-1).length, 6);
  assert.ok(results.at(-1).every(it => it.title.startsWith('Harry Potter')));
  await search('unrelated', undefined, 'movie', undefined, items => assert.fail('stale alternative'));
});

test('a close title wins over a longer match containing the same typo', () => {
  const result = local(['Interstellar Wars', 'Interstellar'], 'interstelar');
  assert.equal(result[0].title, 'Interstellar');
});

test('changing tabs keeps movie suggestions out of anime even when offline', async () => {
  let posters = ['Interstellar'];
  const search = createSearch(async () => null, () => posters);
  const results = [];
  await search('interstelar', undefined, 'movie', undefined, items => results.push(items));
  posters = [];
  await search('interstelar', undefined, 'anime', undefined, items => results.push(items));
  assert.equal(results.length, 1);
  assert.equal(results[0][0].title, 'Interstellar');
});

test('a single-type tab ignores mismatched posters before and after the grid clears', async () => {
  let posters = [
    {title:'Example Movie',focusKey:'movie-1',meta:'Movie'},
    {title:'Example TV',meta:'TV · 2020'},
    {title:'Example Anime',focusKey:'anime-3',meta:'Anime'},
    {title:'Example Untyped'}
  ];
  const search = createSearch(async () => [], () => posters);
  for (const [tab, expected] of [
    ['anime', ['Anime', 'Untyped']], ['movie', ['Movie', 'Untyped']],
    ['tv', ['TV', 'Untyped']], ['multi', ['Movie', 'TV', 'Anime', 'Untyped']],
    ['list', ['Movie', 'TV', 'Anime', 'Untyped']]
  ]) {
    const rows = [];
    await search('example', undefined, tab, undefined, items => rows.push(...items));
    assert.deepEqual(rows.map(item => item.title), expected.map(type => 'Example ' + type), tab);
  }
  posters = [];
  const rows = [];
  await search('example', undefined, 'anime', undefined, items => rows.push(...items));
  assert.deepEqual(rows.map(item => item.title), ['Example Anime', 'Example Untyped']);
});

test('number words keep literal prefix matches and also work as sequel numbers', () => {
  const names = ['101 Dalmatians', 'One Piece', 'One Punch Man', 'One Direction'];
  assert.deepEqual(local(names, 'one').map(t => t.title), names.slice(1));
  assert.deepEqual(local(['Cars 2','Cars Two','Cars 3'], 'cars two').map(t => t.title), ['Cars Two', 'Cars 2']);
  assert.deepEqual(local(['Cars 3','Cars twenty'], 'cars two'), []);
  assert.deepEqual(local(['2001: A Space Odyssey'], '20').map(t => t.title), ['2001: A Space Odyssey']);
  assert.equal(local(['One Piece: One World'], 'one piece one').length, 1);
});

test('an exact single voice result never triggers a second lookup', async () => {
  const calls = [];
  const search = createSearch(async q => { calls.push(q); return [{title:'Batman',meta:'Movie · 1989'}]; }, () => []);
  await search('Batman', [], 'multi', undefined, () => {});
  assert.deepEqual(calls, ['Batman']);
});

test('a spoken typo that is also a film title keeps a competing close match', async () => {
  const calls = [], results = [];
  const search = createSearch(async q => {
    calls.push(q);
    return q === 'interst' ? [{title:'Interstellar',focusKey:'movie-157336'}] :
      [{title:'Interstelar',focusKey:'movie-1768657'}, {title:'Interstellar Wars',focusKey:'movie-398188'}];
  }, () => []);
  await search('Interstelar', [], 'multi', undefined, rows => results.push(rows));
  assert.deepEqual(calls, ['Interstelar', 'interst']);
  assert.deepEqual(results.at(-1).map(r => r.title), ['Interstelar', 'Interstellar', 'Interstellar Wars']);
});

test('exact titles with matching sequels do not need a broader provider query', async () => {
  const calls = [];
  const search = createSearch(async q => {
    calls.push(q);
    return [{title:'Batman'}, {title:'Batman Begins'}];
  }, () => []);
  await search('Batman', [], 'multi', undefined, () => {});
  assert.deepEqual(calls, ['Batman']);
});

test('six cached prefixes do not suppress an exact film from the provider', async () => {
  const names = ['Begins','Returns','Forever','& Robin','Beyond','The Dark Knight Returns'];
  const search = createSearch(async () => [{title:'Batman',meta:'Movie · 1989'}], () => names.map(n=>'Batman '+n));
  const results = [];
  await search('Batman', undefined, 'movie', undefined, rows => results.push(rows));
  assert.equal(results.at(-1)[0].title, 'Batman');
});

test('alternatives remain selectable alongside six results even if a matching title ranks seventh', () => {
  const films = Array.from({length:6}, (_,i) => ({title:'Dune',meta:'Movie · '+(1980+i)}));
  for (const remote of [films, films.concat({title:'June', meta:'Movie'})]) {
    const rows = rankSuggestions('Dune', ['June','Doom'], remote, []);
    assert.equal(rows.length, 8);
    assert.deepEqual(rows.slice(6).map(r=>r.title), ['June','Doom']);
  }
});

test('an anime retry still recognizes the original romanized title and preserves its ID', async () => {
  const anime = parseAnimeSuggestions({data:{Page:{media:[{id:16498,
    title:{english:'Attack on Titan',romaji:'Shingeki no Kyojin'}, startDate:{year:2013}}]}}});
  const search = createSearch(async q => q === 'shingeki' ? anime : [], () => []);
  const renders = [];
  await search('Shingeki no Kyojn', [], 'anime', undefined, rows => renders.push(rows));
  assert.equal(renders.at(-1)[0].title, 'Attack on Titan');
  assert.equal(renders.at(-1)[0].focusKey, 'anime-16498');
});

function card(id,year,type='Movie') {
  return {
    getAttribute(name) { return name==='data-focus-key' ? id : 'View Dune'; },
    closest() { return {innerText:'Dune\n'+year+' · '+type}; },
    matches(selector) { return selector === '.movie-grid .poster-button'; }
  };
}
test('same-title posters are resolved by type and catalogue ID, with safe metadata fallback', () => {
  const rows = parseTmdbSuggestions({results:[
    {media_type:'movie',id:438631,title:'Dune',release_date:'2021'},
    {media_type:'movie',id:841,title:'Dune',release_date:'1984'}
  ]});
  const a=card('movie-438631',2021), b=card('movie-841',1984), other=card('tv-841',1984,'TV Series');
  assert.equal(rows[1].focusKey, 'movie-841');
  assert.equal(findPoster([a,other,b], rows[1]), b);
  assert.equal(findPoster([a,other], rows[1]), null);
  const missingKey=card(null,1984);
  assert.equal(findPoster([a,other,missingKey], rows[1]), missingKey);
  assert.equal(findPoster([a,other,b], {title:'Dune',meta:'Movie · 1984'}), b);
  assert.equal(findPoster([a,other,card('movie-999',1984)], rows[1]), null);
});

// Run the browser-side focus timers deterministically, without a live site.
function searchPage(history) {
  const listeners = {};
  const win = {addEventListener(type, fn) { listeners[type] = fn; }};
  win.top = win;
  let timer;
  const page = {
    cards: [], watch: null, now: 0,
    querySelector(selector) {
      if (history && selector.startsWith('.nav-pills')) return {textContent:'History'};
      if (selector === '.movie-grid .poster-button') return this.cards[0];
      return selector.includes('.watch-page') && this.watch && this.watch.isConnected ? this.watch : null;
    },
    querySelectorAll() { return this.cards; },
    advance(ms) {
      const until = this.now + ms;
      while (timer && timer.at <= until) {
        const {fn, at} = timer;
        this.now = at;
        timer = null;
        fn();
      }
      this.now = until;
    }
  };
  const script = require('node:fs').readFileSync(require.resolve('../../main/assets/search.js'), 'utf8');
  require('node:vm').runInNewContext(script, {
    window:win, document:page, location:{hostname:'intomovies.vercel.app'},
    localStorage:{getItem:key => key === 'intomovies-history' ? JSON.stringify(history) : null},
    Date:{now:() => page.now},
    setTimeout(fn, delay) { timer = {fn, at:page.now + delay}; return timer; },
    clearTimeout(id) { if (timer === id) timer = null; }
  });
  return {page, win, follow:win.__imSearch.followSelection, schedule:win.__imSearch.schedule, listeners};
}

test('History suggestions read only watched titles and forget deleted ones while the grid is filtered', async () => {
  const history = [null, {}, {media:{id:1,media_type:'movie',title:'Alpha 1'}},
    {media:{id:2,media_type:'tv',name:'Alpha 2'}}, {media:{id:3,media_type:'anime',title:'Alpha 3'}}];
  const tab = activeTab({querySelector:() => ({textContent:'History'})});
  assert.equal(tab,'history');
  let requests = 0;
  const search = createSearch(async () => { requests++; return []; }, () => []);
  await search('Alpha 8', [], tab, null, () => {});
  assert.equal(requests,0);
  const {page,schedule} = searchPage(history);
  const results = query => {
    let rows;
    schedule(query, null, items => rows=Array.from(items, item=>item.focusKey));
    page.advance(200);
    return rows;
  };
  assert.deepEqual(results('Alpha 8'),[]);
  assert.deepEqual(results('Alpha'),['movie-1','tv-2','anime-3']);
  history.pop();
  assert.deepEqual(results('Alpha 3'),[]);
});

test('choosing a History suggestion opens only the matching prefixed card on phone and TV', () => {
  for (const tv of [false, true]) for (const prefix of ['hist-', 'continue-']) {
    const {page, schedule, follow} = searchPage([
      {media:{id:841,media_type:'movie',title:'Dune',release_date:'1984'}}
    ]);
    let choice;
    schedule('Dun', null, items => choice = items[0]);
    page.advance(200);
    const actions = [];
    const poster = (key, year) => ({
      ...card(prefix + key, year), getClientRects:() => [{}],
      focus() { actions.push('focus ' + key); }, click() { actions.push('open ' + key); }
    });
    page.cards = [poster('movie-438631', 2021), poster('tv-841', 1984)];
    follow(choice, tv);
    page.advance(800);
    assert.deepEqual(actions, []);
    page.cards.push(poster('movie-841', 1984));
    page.advance(7000);
    assert.deepEqual(actions, ['focus movie-841', 'open movie-841']);
  }
});

test('recommendation and popular shelves use the same title IDs as search results', async () => {
  const {page, schedule, follow} = searchPage();
  page.cards = ['love-movie-841','pop-movie-841','top10-movie-841','ani-anime-841','love-tv-841']
    .map(id=>card(id,1984));
  let choices;
  schedule('Dun',null,items=>{choices=Array.from(items);});
  page.advance(200);
  await Promise.resolve();
  assert.deepEqual(choices.map(it=>it.focusKey),['movie-841','anime-841','tv-841']);
  const opened = [];
  page.cards = [card('movie-438631',2021),card('movie-841',1984)].map(el=>({
    ...el,getClientRects:()=>[{}],focus(){},click(){opened.push(el.getAttribute('data-focus-key'))}
  }));
  follow(choices[0],true);
  page.advance(7500);
  assert.deepEqual(opened,['movie-841']);
});

test('an explicit suggestion opens the correct catalogue item once and ignores a remake', () => {
  const {page, follow} = searchPage();
  const opened = [];
  page.cards = [card('movie-438631',2021),card('movie-841',1984)].map(el => ({
    ...el, getClientRects:()=>[{}], focus(){}, click(){opened.push(el.getAttribute('data-focus-key'))}
  }));
  follow({title:'Dune',focusKey:'movie-841'},true);
  page.advance(7500);
  assert.deepEqual(opened,['movie-841']);
});

test('Done focuses an already-loaded partial title on the first attempt', () => {
  const {page, follow} = searchPage();
  const poster = card('movie-841', 1984);
  poster.getClientRects = () => [{}];
  poster.focus = () => { page.focused = poster; };
  page.cards = [poster];
  follow({title:'Dun'}, true);
  page.advance(500);
  assert.equal(page.focused, poster);
});

test('a late grid replacement recovers focus from a removed partial match', () => {
  for (const delay of [650, 750, 1200, 6100]) {
    const {page, follow} = searchPage();
    const stale = {...card('movie-1',2021), isConnected:true, getClientRects:() => [{}],
      focus() { page.focused = 'old'; page.activeElement = this; }};
    page.cards = [stale];
    follow({title:'dun'}, true);
    page.advance(delay);
    assert.equal(page.focused, 'old');
    stale.isConnected = false;
    page.activeElement = page.body;
    page.cards = [{...card('movie-841',1984), getClientRects:() => [{}],
      focus() { page.focused = 'new'; }}];
    page.advance(250);
    assert.equal(page.focused, 'new', `grid replaced at ${delay} ms`);
  }
});

test('Done needs current results before focusing an unrelated title', () => {
  const {page, follow} = searchPage();
  const poster = (id, year) => ({...card(id, year), getClientRects:() => [{}],
    focus() { page.focused = this; }});
  page.cards = [poster('movie-841', 1984)];
  follow({title:'Jaws'}, true);
  page.advance(2300);
  assert.equal(page.focused, undefined);
  page.cards = [poster('movie-841', 1984)];
  page.advance(700);
  assert.equal(page.focused, undefined);
  const replacement = poster('movie-2', 1978);
  page.cards = [replacement];
  page.advance(250);
  assert.equal(page.focused, replacement);
});

test('Android TV Back cancels pending poster focus and opening even without a DOM keydown', () => {
  const {page, win, follow} = searchPage();
  const tab = {
    textContent:'Movies', getClientRects:() => [{}], closest:s => s === '.site-header',
    matches:s => s.includes('aria-current'), focus() { page.activeElement = this; }
  };
  Object.assign(page, {
    readyState:'loading', documentElement:{appendChild(){}, classList:{contains:() => true}},
    createElement:() => ({}), addEventListener(){},
    querySelector:s => s.startsWith('.nav-pills') ? tab : null
  });
  Object.assign(win, {document:page, scrollTo(){}});
  const boot = require('node:fs').readFileSync(require.resolve('../../main/assets/tvboot.js'), 'utf8');
  require('node:vm').runInNewContext(boot, {
    document:page, window:win, location:{hostname:'intomovies.vercel.app'}, MutationObserver:class {observe(){}}
  });
  const poster = id => ({
    ...card(id, 1984), isConnected:true, getClientRects:() => [{}],
    closest:s => s === 'main' ? {} : null, focus() { page.activeElement = this; },
    click() { assert.fail('Back must cancel the pending selection'); }
  });
  const old = poster('movie-1');
  page.cards = [old];
  follow({title:'Dun'}, true);
  page.advance(500);
  assert.equal(page.activeElement, old);
  assert.equal(win.__imBackToTabs(), true);
  assert.equal(page.activeElement, tab);
  old.isConnected = false;
  page.cards = [poster('movie-841')];
  page.advance(7000);
  assert.equal(page.activeElement, tab);

  // Back can also arrive before an explicit selection finds its result.
  page.cards = [];
  follow({title:'Dune', focusKey:'movie-841'}, true);
  assert.equal(win.__imBackToTabs(), false);
  page.cards = [poster('movie-841')];
  page.advance(7000);
  assert.equal(page.activeElement, tab);
});

test('Done leaves a replacement alone after the viewer moves focus or the retry window expires', () => {
  for (const stop of ['keydown', 'timeout']) {
    const {page, follow, listeners} = searchPage();
    const poster = id => ({...card('movie-841',1984), isConnected:true, getClientRects:() => [{}],
      focus() { page.focused = id; }});
    const stale = poster('old');
    page.cards = [stale];
    follow({title:'Dun'}, true);
    page.advance(800);
    assert.equal(page.focused, 'old');
    if (stop === 'keydown') listeners.keydown();
    else page.advance(5500);
    stale.isConnected = false;
    page.cards = [poster('new')];
    page.advance(7000);
    assert.equal(page.focused, 'old', stop);
  }
});

test('poster focus waits for watch exit and search debounce, and stops on new input', () => {
  const {page, follow, listeners} = searchPage();
  const selection = {title:'Dune', focusKey:'movie-841'};
  const poster = id => ({...card('movie-841',1984), getClientRects:() => [{}],
    focus() { page.focused = id; }});
  page.watch = {isConnected:true};
  follow(selection, false);
  page.advance(420);
  page.watch.isConnected = false;
  page.cards = [poster('old')];
  page.advance(350);
  assert.equal(page.focused, undefined);
  page.cards = [poster('new')];
  page.advance(300);
  assert.equal(page.focused, 'new');
  page.cards = [poster('cancelled')];
  follow(selection, false);
  listeners.pointerdown();
  page.advance(7000);
  assert.equal(page.focused, 'new');
});
