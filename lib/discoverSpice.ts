// Spice for Discover's search results. Books in your library show the spice they already have; the rest
// are looked up on Readark one at a time (it asks for about one request a second), in the order shown.
// An AI estimate (which searches reviews online, and so costs more) is only asked for one book at a time,
// when you open its synopsis. Answers are remembered for the rest of the visit, and taught to the shared
// catalogue (lib/catalog.ts), so a book anyone has looked up before isn't asked about again.
import { useCallback, useEffect, useRef, useState } from 'react';

import { knownBook, teach } from './catalog';
import type { DiscoverResult } from './discover';
import { estimateSpice, mainTitle, readarkBook, readarkSpice, type ReadarkBook, type SpiceSource } from './spice';
import { catalogKey, traitsFromSubjects } from './traits';

export type ResultSpice =
  | { state: 'checking' }
  /** Looked up: `spice` is null when nobody has rated it. */
  | { state: 'done'; spice: number | null; source: SpiceSource | 'yours' | 'readers' | null; readers?: number; note?: string; readark: ReadarkBook | null; estimated?: boolean }
  | { state: 'failed' };

const GAP_MS = 1100;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const keyOf = (r: { title: string; author: string }) => `${mainTitle(r.title)}|${r.author.split(',')[0].trim().toLowerCase()}`;
const remembered = new Map<string, ResultSpice>();

/** The spice the shared catalogue already has for a book: readers' own reports first. */
function sharedSpice(r: { title: string; author: string }): ResultSpice | undefined {
  const c = knownBook(catalogKey(r.title, r.author));
  if (c?.spice_avg != null) return { state: 'done', spice: Math.round(Number(c.spice_avg)), source: 'readers', readers: c.spice_count, readark: null };
  if (c?.source_spice != null) return { state: 'done', spice: c.source_spice, source: c.source_spice_from, readark: null };
  return undefined;
}

/** Shares what a lookup found, so nobody needs to ask again. */
const share = (r: { title: string; author: string }, spice: number | null, from: SpiceSource | null, readark: ReadarkBook | null) => {
  if (spice == null && !readark) return;
  teach({ title: r.title, author: r.author, spice, spice_from: from, readark_id: readark?.id ?? null, traits: traitsFromSubjects((readark?.subgenres ?? []).map((g) => g.name)) });
};

/**
 * Spice for each result, by result key. `yours` gives the spice of a result already in your library
 * (undefined when it isn't there), which wins over any lookup.
 */
export function useResultSpice(results: DiscoverResult[] | null, yours: (r: DiscoverResult) => number | null | undefined) {
  const [, rerender] = useState(0);
  const bump = useCallback(() => rerender((n) => n + 1), []);
  const yoursRef = useRef(yours);
  useEffect(() => {
    yoursRef.current = yours;
  });

  // Readark, one book at a time, for this list of results; a new search stops the old run.
  useEffect(() => {
    if (!results?.length) return;
    let stopped = false;
    (async () => {
      let failures = 0;
      for (const r of results) {
        if (stopped || failures >= 3) break;
        const k = keyOf(r);
        if (remembered.has(k) || r.spice || yoursRef.current(r) != null || sharedSpice(r)) continue;
        remembered.set(k, { state: 'checking' });
        bump();
        const found = await readarkBook(r.title, r.author);
        if (found === 'failed') {
          failures++;
          remembered.delete(k); // try again on a later search
        } else {
          failures = 0;
          const rated = typeof found === 'object' ? readarkSpice(found) : 'none';
          remembered.set(k, {
            state: 'done',
            spice: typeof rated === 'object' ? rated.spice : null,
            source: typeof rated === 'object' ? 'readark' : null,
            readark: typeof found === 'object' ? found : null,
          });
          if (typeof found === 'object') share(r, typeof rated === 'object' ? rated.spice : null, typeof rated === 'object' ? 'readark' : null, found);
        }
        if (!stopped) bump();
        await sleep(GAP_MS);
      }
    })();
    return () => {
      stopped = true;
      // Anything this run was still checking is looked up afresh next time.
      for (const [k, v] of remembered) if (v.state === 'checking') remembered.delete(k);
    };
  }, [results, bump]);

  const spiceOf = useCallback((r: DiscoverResult): ResultSpice | undefined => {
    const mine = yoursRef.current(r);
    if (mine !== undefined && mine !== null) return { state: 'done', spice: mine, source: 'yours', readark: null };
    const shared = sharedSpice(r);
    if (shared?.state === 'done' && shared.source === 'readers') return shared;
    const found = remembered.get(keyOf(r));
    if (found?.state === 'done' && found.spice != null) return found;
    if (shared) return shared;
    if (r.spice) return { state: 'done', spice: r.spice.level, source: r.spice.from, readark: null };
    return found;
  }, []);

  /**
   * Everything there is to find for one book, now: Readark (if the list hasn't got to it yet), then an AI
   * estimate from reviews online if Readark hasn't rated it. For the book whose synopsis is open.
   */
  const lookUpNow = useCallback(
    async (r: DiscoverResult) => {
      if (r.spice || yoursRef.current(r) != null || sharedSpice(r)) return;
      const k = keyOf(r);
      let readark: ReadarkBook | null = null;
      const before = remembered.get(k);
      if (before?.state === 'done') {
        if (before.spice != null || before.estimated) return;
        readark = before.readark;
      } else {
        remembered.set(k, { state: 'checking' });
        bump();
        const found = await readarkBook(r.title, r.author);
        readark = typeof found === 'object' ? found : null;
        const rated = readark ? readarkSpice(readark) : 'none';
        if (typeof rated === 'object') {
          remembered.set(k, { state: 'done', spice: rated.spice, source: 'readark', readark });
          share(r, rated.spice, 'readark', readark);
          bump();
          return;
        }
      }
      remembered.set(k, { state: 'checking' });
      bump();
      const found = await estimateSpice(r.title, r.author);
      if (typeof found === 'object') share(r, found.spice, 'ai', readark);
      remembered.set(
        k,
        found === 'failed'
          ? { state: 'failed' }
          : found === 'none'
            ? { state: 'done', spice: null, source: null, readark, estimated: true, note: 'Nobody online seems to have said how spicy this one is.' }
            : { state: 'done', spice: found.spice, source: 'ai', note: found.note, readark, estimated: true }
      );
      bump();
    },
    [bump]
  );

  return { spiceOf, lookUpNow };
}
