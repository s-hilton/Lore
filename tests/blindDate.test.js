const assert = require('node:assert/strict');
const { test } = require('node:test');
const { REFRESHES, chooseDate, cluesOf, onDay, readDay, refreshesLeft, reveal, step, withBook } = require('../lib/blindDate.ts');
const { factsOf } = require('../lib/bookFacts.ts');

const facts = (subjects, over = {}) => factsOf({ subjects, pages: 320, ...over });
const option = (key, over = {}) => ({ key, result: { key, title: `Title ${key}`, author: `Author ${key}`, seriesPosition: null }, facts: facts(['Fantasy', 'Slow burn', 'Fae']), seen: false, ...over });
const many = Array.from({ length: 40 }, (_, i) => option(`k${i}`));
const blank = readDay(null, '2026-12-24');

test('the clues give nothing away', () => {
  const c = cluesOf(facts(['Fantasy', 'Slow burn', 'Fae', 'Secret identity', 'Enemies to lovers', 'Feyre Archeron'], { tags: ['Feyre Archeron'] }));
  assert.ok(c.note.includes('Fantasy') && c.note.length >= 3 && c.note.length <= 5);
  assert.doesNotMatch(JSON.stringify(c), /Feyre|Secret identity|Title|Author/);
  assert.equal(c.length, 'Medium read');
});

test('ten refreshes a day after the first book, all different, then round the day’s books', () => {
  let d = blank;
  for (let i = 0; i <= REFRESHES; i++) {
    assert.equal(refreshesLeft(d), i ? REFRESHES - i + 1 : REFRESHES);
    d = withBook(d, chooseDate(many, d));
  }
  assert.equal(refreshesLeft(d), 0);
  assert.equal(new Set(d.books.map((b) => b.key)).size, REFRESHES + 1);
  assert.equal(d.at, REFRESHES);
  assert.equal(step(d, 1).at, 0);
  assert.equal(step(step(d, 1), -1).at, REFRESHES);
});

test('a new day starts again with other books', () => {
  const d = reveal(withBook(blank, chooseDate(many, blank, () => 0)));
  assert.ok(d.books[0].revealed);
  const next = onDay(d, '2026-12-25');
  assert.equal(refreshesLeft(next), REFRESHES);
  assert.equal(next.books.length, 0);
  assert.notEqual(chooseDate(many, next, () => 0).key, d.books[0].key);
  assert.equal(chooseDate([many[0]], next).key, 'k0', 'one from before beats none at all');
});

test('prefers books not on show, skips later books in a series, and stops when there are none', () => {
  const list = [option('shelf', { seen: true }), option('later', { result: { title: 'x', seriesPosition: 4 } }), option('good'), option('bare', { facts: facts([]) })];
  const first = chooseDate(list, blank, () => 0);
  assert.equal(first.key, 'good');
  const second = chooseDate(list, withBook(blank, first));
  assert.equal(second.key, 'shelf');
  assert.equal(chooseDate(list, withBook(withBook(blank, first), second)), null);
});

test('what was saved comes back, and anything unreadable is a blank day', () => {
  const d = withBook(blank, chooseDate(many, blank));
  assert.deepEqual(readDay(JSON.stringify(d), d.day), d);
  for (const bad of ['{', 'null', '{"day":"2026-12-24","books":[{}],"past":[]}']) assert.deepEqual(readDay(bad, blank.day), blank);
});
