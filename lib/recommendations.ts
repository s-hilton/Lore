// Gathers the books Discover can suggest and sorts them onto its shelves (the choosing itself is in
// lib/recommend.ts). First from the shared catalogue, which is quick; then a handful of searches of the
// free catalogues, one after another, each remembered for everyone for two weeks.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import type { DateOption } from './blindDate';
import { bookKeyOf, catalogStore, knownBook, lookUpBooks, readersLikeYou, resultFacts, searchCatalog, sharedCandidates, teachResult } from './catalog';
import { factsOf, type BookFacts } from './bookFacts';
import { booksByIds, findOne, sameBook, type CatalogQuery, type DiscoverResult } from './discover';
import { authorId, becauseYouRead, buildTaste, isRomantic, makeAllowed, pick, score, seedBooks, topAuthors, topTraits, weightOf, type Candidate, type Dismissed, type Preferences, type Scored, type Taste } from './recommend';
import { catalogKey } from './traits';
import type { Book, Tag } from './types';

export type Suggestion = Candidate & { result: DiscoverResult };
export type SuggestionShelf = { id: string; title: string; sub?: string; items: Scored<Suggestion>[] };

const SHELF_SIZE = 16;
/** Pause between searches, so the free catalogues aren't hurried. */
const GAP_MS = 1200;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Where to start with a reader we know nothing about yet. */
const STARTERS = ['genre:fantasy', 'genre:mystery', 'genre:romance'];
const YOUNG = ['audience:children', 'audience:middle-grade', 'audience:teens', 'genre:young-adult'];

/** Readark lists only adult romance: asked for readers whose taste runs to it, never for one who says they read younger books. */
export const wantsReadark = (ids: string[], preferences: Preferences) =>
  isRomantic(ids) && ![...ids, ...preferences.likes].some((id) => YOUNG.includes(id)) && !preferences.avoids.some((id) => id === 'genre:romance' || id === 'audience:adults');

type Pool = { owner: string; results: Map<string, DiscoverResult>; readers: (DiscoverResult & { readers: number })[] };
let pool: Pool | null = null;
/** What the pool was last filled for, so coming back to Discover doesn't search all over again. */
let filledFor: string | null = null;

const factsForYours = (b: Pick<Book, 'title' | 'author'>): BookFacts | undefined => {
  const c = knownBook(catalogKey(b.title, b.author));
  return c ? factsOf({ catalog: c }) : undefined;
};

/** The searches worth making for a taste, most useful first. */
function planSearches(taste: Taste, seeds: { traits: string[] }[], preferences: Preferences): (CatalogQuery & { readark?: boolean })[] {
  const top = topTraits(taste, 6);
  const particular = top.filter((id) => !id.startsWith('genre:'));
  const genre = top.find((id) => id.startsWith('genre:'));
  const withGenre = (id: string | undefined) => (id ? [...new Set([...(genre ? [genre] : []), id])] : []);
  const plans: string[][] = [withGenre(particular[0]), ...seeds.map((s) => s.traits.filter((t) => !t.startsWith('mood:')).slice(-2)), withGenre(particular[1]), genre && !particular.length ? [genre] : []];
  const searches: (CatalogQuery & { readark?: boolean })[] = [
    ...topAuthors(taste, 3).map((a) => ({ author: a.name })),
    ...plans.filter((ids) => ids.length).slice(0, 4).map((ids) => ({ ids, readark: wantsReadark(ids, preferences) })),
  ];
  return searches.length ? searches : [{ ids: STARTERS, any: true }];
}

/** Your books' shelves of suggestions. `enabled`: once your preferences are in. */
export function useRecommendations(owner: string | null, books: Book[], tags: Tag[], preferences: Preferences, dismissed: Dismissed[], enabled: boolean) {
  const [filled, setFilled] = useState(0); // counts up as the pool fills
  const [busy, setBusy] = useState(false);
  const known = useSyncExternalStore(catalogStore.subscribe, catalogStore.version, catalogStore.version);
  const tagNames = useMemo(() => new Map(tags.map((t) => [t.id, t.name])), [tags]);
  const latest = useRef({ books, tagNames, dismissed, preferences });
  useEffect(() => {
    latest.current = { books, tagNames, dismissed, preferences };
  });

  const wanted = owner && enabled ? `${owner}|${JSON.stringify([preferences.likes, preferences.avoids, preferences.authors, preferences.include_finished])}` : null;
  useEffect(() => {
    if (!wanted || !owner || filledFor === wanted) return;
    const stop = new AbortController();
    const add = (list: DiscoverResult[]) => {
      if (pool?.owner !== owner) pool = { owner, results: new Map(), readers: [] };
      const into = pool.results;
      list.forEach((r) => into.has(bookKeyOf(r)) || into.set(bookKeyOf(r), r));
    };
    const show = () => !stop.signal.aborted && setFilled((n) => n + 1);
    (async () => {
      setBusy(true);
      const yours = () => latest.current.books;
      await lookUpBooks(yours().map((b) => catalogKey(b.title, b.author)));
      const taste = () => buildTaste(yours(), factsForYours, latest.current.tagNames, latest.current.dismissed, preferences);
      add([]);
      const traits = topTraits(taste(), 12);
      const [shared, readers] = await Promise.all([sharedCandidates(traits.length ? traits : STARTERS, preferences.avoids), readersLikeYou(preferences.include_finished)]);
      if (stop.signal.aborted) return;
      add(shared);
      pool!.readers = readers;
      show();
      // What your own books are like, for those nobody has looked up yet: the better that's known, the better the rest.
      await describeYours(yours(), stop.signal);
      if (stop.signal.aborted) return;
      const t = taste();
      for (const q of planSearches(t, seedBooks(yours(), factsForYours, latest.current.tagNames, 2), preferences)) {
        const asked = Date.now();
        try {
          add(await searchCatalog(q, stop.signal));
        } catch {
          if (stop.signal.aborted) return;
          break; // offline, or asked to slow down: make do with what there is
        }
        if (Date.now() - asked > 400) await sleep(GAP_MS); // answered from memory: no need to wait
        if (stop.signal.aborted) return;
      }
      filledFor = wanted;
      show();
    })()
      .catch(() => {})
      .finally(() => !stop.signal.aborted && setBusy(false));
    return () => stop.abort();
  }, [wanted, owner, preferences]);

  const taste = useMemo(
    () => buildTaste(books, factsForYours, tagNames, dismissed, preferences),
    // `known`: what's known about your books has changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [books, tagNames, dismissed, preferences, known]
  );

  const { shelves, dates } = useMemo((): { shelves: SuggestionShelf[]; dates: DateOption[] } => {
    if (!owner || pool?.owner !== owner) return { shelves: [], dates: [] };
    const allowed = makeAllowed(books, dismissed, preferences);
    const toSuggestion = (r: DiscoverResult): Suggestion => {
      const c = knownBook(catalogKey(r.title, r.author));
      return { key: bookKeyOf(r), title: r.title, author: r.author, facts: resultFacts(r), popularity: Math.max(r.popularity ?? 0, c?.popularity ?? 0), rating: c?.rating_avg == null ? null : Number(c.rating_avg), ratingCount: c?.rating_count ?? 0, result: r };
    };
    const ok = (s: Suggestion) => allowed({ key: s.key, sourceKey: s.result.key, facts: s.facts });
    const all = [...pool.results.values()].map(toSuggestion).filter(ok);
    const out: SuggestionShelf[] = [];
    const used = new Set<string>();
    const put = (id: string, title: string, sub: string | undefined, items: Scored<Suggestion>[], least = 3) => {
      if (items.length < least) return;
      items.forEach((s) => used.add(s.book.key));
      out.push({ id, title, sub, items });
    };
    const fresh = (list: Suggestion[]) => list.filter((s) => !used.has(s.key));

    const personal = [...taste.traits.values(), ...[...taste.authors.values()].map((a) => a.score)].some((w) => w > 0.05);
    const favourites = topAuthors(taste, 4);
    const names = new Set(favourites.map((a) => authorId(a.name)));
    if (personal) {
      const scored = all.filter((c) => !names.has(authorId(c.author))).map((c) => score(c, taste)).filter((s) => s.score > 0.05 && s.reasons.length);
      put('for-you', 'Picked for you', 'From what you read, rate and like', pick(scored, SHELF_SIZE));
    } else {
      put('loved', 'Widely loved', 'Tell us what you like, and these become yours', pick(all.map((c) => ({ ...score(c, taste), score: c.popularity })), SHELF_SIZE));
    }
    for (const seed of seedBooks(books, factsForYours, tagNames, 2)) {
      put(`because:${seed.book.title}`, `Because you read ${seed.book.title}`, undefined, becauseYouRead(seed, fresh(all), taste, SHELF_SIZE));
    }
    const byFavourites = fresh(all.filter((c) => names.has(authorId(c.author)))).map((c) => score(c, taste));
    put('authors', 'More from your favorite authors', favourites.filter((a) => byFavourites.some((s) => authorId(s.book.author) === authorId(a.name))).map((a) => a.name).join(' · '), pick(byFavourites, SHELF_SIZE, 6), 1);
    const loved = pool.readers.map((r) => ({ s: toSuggestion(r), readers: r.readers })).filter((x) => ok(x.s));
    put(
      'readers',
      'Readers like you',
      'Loved by readers who rate books the way you do',
      loved.slice(0, SHELF_SIZE).map(({ s, readers }) => ({ book: s, score: 0, reasons: [readers === 1 ? 'Loved by a friend whose taste is like yours' : `Loved by ${readers} readers with taste like yours`] })),
      1
    );
    // Books for a blind date (lib/blindDate.ts): ones that suit you, and never one of your own, even if finished books are let in.
    const yours = new Set(books.flatMap((b) => [catalogKey(b.title, b.author), b.source_key]).filter((k): k is string => !!k));
    const dates = all
      .filter((c) => !yours.has(c.key) && !yours.has(c.result.key))
      .map((c) => score(c, taste))
      .filter((s) => !personal || s.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .map((s) => ({ key: s.book.key, result: s.book.result, facts: s.book.facts, seen: used.has(s.book.key) }));
    return { shelves: out, dates };
    // `filled` and `known`: the pool, or what's known about a book, has changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, books, tagNames, dismissed, preferences, taste, filled, known]);

  return { shelves, dates, busy, taste };
}

// ---- What your own books are like ----

const TRIED_KEY = 'discover:described';
const RETRY_MS = 30 * 24 * 60 * 60 * 1000;
/** Requests spent on this per visit: a few that ask about 40 books each, and a few single ones. */
const BATCHES = 3;
const SINGLES = 6;

/**
 * Finds out what your own books are like, for those the shared catalogue has nothing on: imports come
 * with only a title and author. The ones that say most about your taste go first, and each visit does a
 * few more. Only what the catalogues say is shared, never that you have the book.
 */
async function describeYours(books: Book[], signal: AbortSignal) {
  const raw = await AsyncStorage.getItem(TRIED_KEY).catch(() => null);
  let tried: Record<string, number> = {};
  try {
    tried = raw ? JSON.parse(raw) : {};
  } catch {
    // start again
  }
  const now = Date.now();
  const wanting = books
    .map((b) => ({ b, key: catalogKey(b.title, b.author) }))
    .filter((x): x is { b: Book; key: string } => !!x.key && !knownBook(x.key)?.subjects.length && !(now - (tried[x.key] ?? 0) < RETRY_MS))
    .sort((x, y) => Math.abs(weightOf(y.b)) - Math.abs(weightOf(x.b)) || (y.b.finished_on ?? '').localeCompare(x.b.finished_on ?? ''));
  if (!wanting.length) return;
  const described = new Set<string>();
  const learnt = (b: Book, key: string, found: DiscoverResult | null) => {
    if (!found) return;
    described.add(key);
    // Under the key your copy goes by, if the catalogue writes its title another way.
    const same = catalogKey(found.title, found.author) === key;
    teachResult(same ? found : { ...found, title: b.title, author: b.author });
  };
  try {
    const byId = wanting.filter(({ b, key }) => /^(goodreads:\d+|\/works\/OL\d+W)$/.test(b.source_key ?? '') && !(now - (tried[`id:${key}`] ?? 0) < RETRY_MS));
    for (let i = 0; i < BATCHES && byId.length > i * 40; i++) {
      const part = byId.slice(i * 40, (i + 1) * 40);
      const found = await booksByIds(part.map(({ b }) => b.source_key!), signal);
      part.forEach(({ b, key }) => {
        tried[`id:${key}`] = now; // one it hasn't got is looked for by its title, below or on another visit
        learnt(b, key, found.find((f) => f.key === b.source_key || sameBook({ title: f.title, authors: f.author.split(', ') }, b.title, b.author)) ?? null);
      });
      await sleep(GAP_MS);
      if (signal.aborted) return;
    }
    for (const { b, key } of wanting.filter((x) => !described.has(x.key)).slice(0, SINGLES)) {
      const found = await findOne(b.title, b.author, signal);
      tried[key] = now;
      learnt(b, key, found);
      await sleep(GAP_MS);
      if (signal.aborted) return;
    }
  } catch {
    // offline or asked to slow down: the rest wait for another visit
  } finally {
    AsyncStorage.setItem(TRIED_KEY, JSON.stringify(tried)).catch(() => {});
  }
}
