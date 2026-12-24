const assert = require('node:assert/strict');
const { test } = require('node:test');
const { NO_FILTER, cycle, factsOf, matchBook, readFilter, standingOf, traitIdsOf } = require('../lib/bookFacts.ts');

const cat = (over = {}) => ({ subjects: [], traits: [], spice_avg: null, spice_count: 0, source_spice: null, source_spice_from: null, total_pages: null, description: null, ...over });
const f = (over) => ({ ...NO_FILTER, ...over });

test('how sure we are', () => {
  assert.equal(standingOf(true, 0, 0), 'listed');
  assert.equal(standingOf(false, 1, 0), 'reported');
  assert.equal(standingOf(false, 2, 0), 'confirmed');
  assert.equal(standingOf(true, 2, 2), 'listed');
  assert.equal(standingOf(false, 1, 1), 'disputed');
  assert.equal(standingOf(true, 0, 1), 'disputed');
  assert.equal(standingOf(false, 3, 2), 'reported');
});

test('include and exclude several kinds at once', () => {
  const b = factsOf({ subjects: ['Fantasy', 'Slow burn', 'Found family'], pages: 520, spice: { level: 2, from: 'readark' } });
  assert.equal(matchBook(b, f({ include: ['genre:fantasy', 'trope:slow-burn', 'trope:found-family', 'length:long', 'spice:2', 'spice:3'] })), 'yes');
  assert.equal(matchBook(b, f({ include: ['trope:slow-burn', 'trope:heist'] })), 'no');
  assert.equal(matchBook(b, f({ include: ['trope:slow-burn', 'trope:heist'], match: 'any' })), 'yes');
  assert.equal(matchBook(b, f({ include: ['genre:fantasy'], exclude: ['trope:found-family'] })), 'no');
  assert.equal(matchBook(b, f({ include: ['genre:fantasy', 'mood:cozy'] })), 'unknown');
  assert.equal(matchBook(b, f({ include: ['length:short'] })), 'no');
  assert.equal(matchBook(b, f({ include: ['genre:fantasy'], confirmedOnly: true })), 'no');
});

test('unrated spice can be asked for, and is unknown otherwise', () => {
  const b = factsOf({ subjects: ['Fantasy'] });
  assert.equal(matchBook(b, f({ include: ['spice:unrated'] })), 'yes');
  assert.equal(matchBook(b, f({ include: ['spice:3'] })), 'unknown');
  assert.equal(matchBook(b, f({ exclude: ['spice:5'] })), 'yes');
});

test('a disputed trait no longer matches, but a disputed warning still leaves a book out', () => {
  const b = factsOf({ catalog: cat({ subjects: ['Suicide', 'Fantasy'], traits: [['warning:suicide', true, 0, 2], ['genre:fantasy', true, 0, 1]] }) });
  assert.ok(!traitIdsOf(b).includes('genre:fantasy'));
  assert.equal(matchBook(b, f({ exclude: ['genre:fantasy'] })), 'yes');
  assert.equal(matchBook(b, f({ exclude: ['warning:suicide'] })), 'no');
  const reported = factsOf({ catalog: cat({ traits: [['warning:torture', false, 1, 3]] }) });
  assert.equal(matchBook(reported, f({ exclude: ['warning:torture'] })), 'no');
});

test('spice: yours, then readers, then Readark', () => {
  const c = cat({ spice_avg: 3.6, spice_count: 2, source_spice: 1, source_spice_from: 'readark' });
  assert.deepEqual(factsOf({ catalog: c }).spice, { level: 4, from: 'readers', count: 2 });
  assert.equal(factsOf({ catalog: c, spice: { level: 0, from: 'yours' } }).spice.level, 0);
  assert.equal(factsOf({ catalog: cat({ source_spice: 1, source_spice_from: 'readark' }) }).spice.from, 'readark');
});

test('tapping goes include, exclude, off; saved filters are cleaned', () => {
  let x = cycle(NO_FILTER, 'mood:dark');
  assert.deepEqual([x.include, x.exclude], [['mood:dark'], []]);
  x = cycle(x, 'mood:dark');
  assert.deepEqual([x.include, x.exclude], [[], ['mood:dark']]);
  assert.deepEqual(cycle(x, 'mood:dark'), NO_FILTER);
  assert.deepEqual(readFilter({ include: ['mood:dark', 'mood:gone', 7], exclude: ['mood:dark', 'spice:9', 'tag:Pirates'], match: 'x' }), { ...NO_FILTER, include: ['mood:dark'], exclude: ['tag:Pirates'] });
  assert.deepEqual(readFilter(null), NO_FILTER);
});
