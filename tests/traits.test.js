const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const { TRAITS, catalogKey, labelOf, traitsFromBlurb, traitsFromSubjects } = require('../lib/traits.ts');
const { GENRES, TROPES } = require('../lib/genres.ts');

const here = path.dirname(require.resolve('./keys.json'));
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8');

test('one key per book, and the same examples are checked in the database', () => {
  const sql = read('catalog.sql');
  const quote = (s) => (s === null ? 'null' : `'${s.replace(/'/g, "''")}'`);
  for (const [title, author, key] of JSON.parse(read('keys.json'))) {
    assert.equal(catalogKey(title, author), key, title);
    assert.ok(sql.includes(`(${[title, author, key].map(quote).join(', ')})`), `catalog.sql lacks ${title}`);
  }
});

test('the database knows exactly the same traits', () => {
  const dir = path.join(here, '../supabase/migrations');
  const known = new Set();
  for (const f of fs.readdirSync(dir)) {
    for (const [, block] of read(`../supabase/migrations/${f}`).matchAll(/insert into public\.catalog_vocabulary \(id\) values([^;]+);/g)) {
      for (const [, id] of block.matchAll(/'([^']+)'/g)) known.add(id);
    }
  }
  assert.deepEqual([...known].sort(), TRAITS.map((t) => t.id).sort());
});

test('every genre and trope the rest of the app uses is a trait', () => {
  for (const g of GENRES) assert.ok(TRAITS.some((t) => t.kind === 'genre' && t.label === g), g);
  for (const g of TROPES) assert.ok(TRAITS.some((t) => t.kind === 'trope' && t.label === g), g);
});

test('traits from subjects, Readark names and blurbs', () => {
  const has = (list, ...ids) => ids.forEach((id) => assert.ok(list.includes(id), `${id} in ${list}`));
  has(traitsFromSubjects(['Enemies To Lovers', 'Dark Romance', 'New Adult']), 'trope:enemies-to-lovers', 'subgenre:dark-romance', 'mood:dark', 'audience:new-adult', 'genre:romance');
  has(traitsFromSubjects(['Morally Grey MC', 'Captive / Captor', 'Forced Marriage', 'Why Choose / Reverse Harem (Dark)', 'Sexual Assault / Non-Con']),
    'trope:morally-grey', 'trope:captive-and-captor', 'trope:arranged-marriage', 'dynamic:why-choose', 'warning:sexual-assault');
  has(traitsFromBlurb('A slow-burn, enemies-to-lovers romantasy.'), 'trope:slow-burn', 'trope:enemies-to-lovers');
  assert.deepEqual(traitsFromBlurb('A villain with a second chance and a dragon.'), []);
  assert.deepEqual(traitsFromSubjects([]), []);
  // Being found under "bully" isn't the same as every dark word.
  assert.ok(!traitsFromSubjects(['Darkness and light']).includes('mood:dark'));
});

test('labels for anything that can be filtered by', () => {
  assert.equal(labelOf('spice:3'), 'Spice 3');
  assert.equal(labelOf('tag:Pirates'), 'Pirates');
  assert.equal(labelOf('dynamic:siblings-best-friend'), 'Sibling’s best friend');
});

test('a book found under a trait’s heading is recognised as having it', () => {
  for (const t of TRAITS.filter((x) => x.kind !== 'series')) for (const h of t.subjects) assert.ok(traitsFromSubjects([h]).includes(t.id), `${t.id}: ${h}`);
});
