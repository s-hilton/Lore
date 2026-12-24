const assert = require('node:assert/strict');
const { test } = require('node:test');
const { factsOf } = require('../lib/bookFacts.ts');
const { NO_PREFERENCES, becauseYouRead, buildTaste, makeAllowed, pick, score, seedBooks, topAuthors, topTraits } = require('../lib/recommend.ts');
const { catalogKey } = require('../lib/traits.ts');

const book = (title, author, over = {}) => ({ title, author, status: 'read', rating: null, spice: null, genre: null, tagIds: [], finished_on: '2026-01-01', created_at: '2026-01-01', total_pages: null, source_key: null, subjects: [], ...over });
const cand = (title, author, subjects, over = {}) => ({ key: catalogKey(title, author), title, author, facts: factsOf({ subjects }), popularity: 0, rating: null, ratingCount: 0, ...over });
const factsFor = (b) => factsOf({ subjects: b.subjects });
const taste = (books, over = {}, dismissed = [], tags = new Map()) => buildTaste(books, factsFor, tags, dismissed, { ...NO_PREFERENCES, ...over });

const loved = [
  book('A', 'Ann One', { rating: 5, subjects: ['Fantasy', 'Slow burn', 'Fae'] }),
  book('B', 'Ann One', { rating: 4.5, subjects: ['Fantasy', 'Slow burn'], finished_on: '2026-03-01' }),
  book('C', 'Cat Two', { rating: 1, subjects: ['Thriller', 'Crime'] }),
  book('D', 'Dan Three', { status: 'dnf', subjects: ['Thriller', 'Horror'] }),
];

test('suggests what you rate highly over what you gave up on, and says why', () => {
  const t = taste(loved);
  const good = score(cand('X', 'New Name', ['Fantasy', 'Slow burn']), t);
  const bad = score(cand('Y', 'New Name', ['Thriller', 'Crime']), t);
  assert.ok(good.score > bad.score && bad.score < 0);
  assert.match(good.reasons[0], /You enjoy .*Slow burn/);
  assert.deepEqual(topAuthors(t, 3).map((a) => a.name), ['Ann One']);
  assert.match(score(cand('Z', 'Ann One', []), t).reasons[0], /By Ann One, whose books you’ve enjoyed/);
  assert.ok(!topTraits(t, 10).includes('genre:thriller'));
});

test('a new reader gets suggestions from what they pick', () => {
  const t = taste([], { likes: ['trope:found-family'], authors: ['T.J. Klune'] });
  const s = score(cand('X', 'T. J. Klune', ['Found family']), t);
  assert.ok(s.score > 0.5);
  assert.equal(s.reasons[0], 'By T.J. Klune, one of your favorite authors');
  assert.equal(s.reasons[1], 'Matches what you like: Found family');
  assert.equal(score(cand('Y', 'Nobody', []), taste([])).reasons.length, 0);
});

test('your own tags teach your taste', () => {
  const t = taste([book('A', 'Ann', { rating: 5, tagIds: ['1'] })], {}, [], new Map([['1', 'enemies to lovers']]));
  assert.deepEqual(topTraits(t, 1), ['trope:enemies-to-lovers']);
});

test('"not interested" counts against similar books; hiding one doesn’t', () => {
  const c = cand('X', 'New Name', ['Fantasy', 'Slow burn']);
  const d = { book_key: 'q|q', title: 'Q', author: 'Quinn', traits: ['genre:fantasy', 'trope:slow-burn'] };
  const plain = score(c, taste(loved)).score;
  assert.ok(score(c, taste(loved, {}, [{ ...d, reason: 'not_interested' }])).score < plain);
  assert.equal(score(c, taste(loved, {}, [{ ...d, reason: 'hidden' }])).score, plain);
});

test('leaves out finished, DNF, shelved, dismissed and avoided books unless asked', () => {
  const books = [book('Done', 'Ann'), book('Quit', 'Ann', { status: 'dnf' }), book('Later', 'Ann', { status: 'tbr' })];
  const gone = [{ book_key: 'nope|ann', title: 'Nope', author: 'Ann', reason: 'hidden', traits: [] }];
  const all = ['Done: A Novel', 'Quit', 'Later', 'Nope', 'Fresh'].map((t) => cand(t, 'Ann', []));
  const left = (p) => all.filter(makeAllowed(books, gone, { ...NO_PREFERENCES, ...p })).map((c) => c.title);
  assert.deepEqual(left({}), ['Fresh']);
  assert.deepEqual(left({ include_finished: true }), ['Done: A Novel', 'Fresh']);
  assert.deepEqual(left({ include_dnf: true }), ['Quit', 'Fresh']);
  assert.equal(makeAllowed([], [], { ...NO_PREFERENCES, avoids: ['warning:suicide'] })(cand('S', 'Ann', ['Suicide'])), false);
});

test('because you read: seeds are loved, known books; matches share particulars', () => {
  const seeds = seedBooks(loved, factsFor, new Map(), 2);
  assert.deepEqual(seeds.map((s) => s.book.title), ['B']);
  const got = becauseYouRead(seeds[0], [cand('X', 'New', ['Fantasy', 'Slow burn']), cand('Only genre', 'Other', ['Fantasy']), cand('Same author', 'Ann One', ['Fantasy', 'Slow burn'])], taste(loved), 5);
  assert.deepEqual(got.map((g) => g.book.title), ['X']);
  assert.equal(got[0].reasons[0], 'Shares Slow burn and Fantasy with B');
});

test('a shelf isn’t all one author, and has no repeats', () => {
  const s = (t, a, n) => ({ book: cand(t, a, []), score: n, reasons: [] });
  assert.deepEqual(pick([s('A', 'Q', 3), s('A', 'Q', 3), s('B', 'Q', 2), s('C', 'Q', 1), s('D', 'R', 0)], 5).map((x) => x.book.title), ['A', 'B', 'D']);
});
