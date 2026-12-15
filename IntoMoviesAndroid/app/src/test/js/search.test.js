const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeSuggestions, parseTmdbSuggestions, parseAnimeSuggestions,
  rankSuggestions, createSearch, activeTab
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
    { title: 'Attack on Titan', meta: 'Anime · 2013' },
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

test('a close speech alternative does not prevent the catalogue from confirming a title', async () => {
  const title = {title: 'Stranger Things', meta: 'TV · 2016'};
  const search = createSearch(async q => q === 'stranger' ? [title] : [], () => []);
  const results = [];
  await search('stranger rings', ['Stranger Things'], 'tv', undefined, items => results.push(items));
  assert.equal(results[0][0].meta, 'Also heard');
  assert.deepEqual(results.at(-1), [title]);
});

test('typing after a voice search drops alternate guesses and can reuse a full list locally', async () => {
  const posters = Array.from({length: 6}, (_, i) => 'Harry Potter and the ' + i);
  let calls = 0;
  const search = createSearch(async () => { calls++; return []; }, () => posters);
  const results = [];
  await search('Hairy', ['Harry Potter'], 'movie', undefined, items => results.push(items));
  const beforeEdit = calls;
  await search('Harry Potter', undefined, 'movie', undefined, items => results.push(items));
  assert.equal(calls, beforeEdit);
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
