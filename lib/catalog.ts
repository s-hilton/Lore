// The shared book catalogue in Supabase (supabase/migrations/20270102000000_discover_catalog.sql): what
// every reader's searches have already found, and what readers have said about each book.
//
// Always asked first, then the free catalogues (Open Library, Google Books and Readark), and whatever
// they answer is taught back, so the next reader needn't ask them. If the shared catalogue can't be
// reached, everything still works straight from the free ones.
import { factsOf, type BookFacts, type CatalogBook } from './bookFacts';
import { askCatalogues, buildQueries, extraTags, type CatalogQuery, type DiscoverResult } from './discover';
import { readarkList, type ReadarkBook } from './spice';
import { supabase } from './supabase';
import { catalogKey, kindOf, traitById, traitsFromBlurb, traitsFromSubjects } from './traits';

/** One id for a result: the shared catalogue's key, or the catalogue's own when it has none (a title in another alphabet). */
export const bookKeyOf = (r: { title: string; author: string; key?: string | null }) => catalogKey(r.title, r.author) ?? `source:${r.key ?? r.title}`;

// ---- What's already known, remembered for the visit ----

const known = new Map<string, CatalogBook | null>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  listeners.forEach((l) => l());
};
/** For useSyncExternalStore: changes whenever anything known about a book does. */
export const catalogStore = {
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  version: () => version,
};
export const knownBook = (key: string | null) => (key ? (known.get(key) ?? null) : null);

const readRows = (data: unknown): CatalogBook[] => {
  const rows = Array.isArray(data) ? (data as CatalogBook[]) : [];
  rows.forEach((r) => known.set(r.key, r));
  if (rows.length) changed();
  return rows;
};

/** Looks these books up in the shared catalogue, except those already looked up this visit. Never throws. */
export async function lookUpBooks(keys: (string | null)[], again = false): Promise<void> {
  const wanted = [...new Set(keys)].filter((k): k is string => !!k && !k.startsWith('source:') && (again || !known.has(k)));
  for (let i = 0; i < wanted.length; i += 300) {
    const chunk = wanted.slice(i, i + 300);
    const { data, error } = await supabase.rpc('catalog_lookup', { p_keys: chunk });
    if (error) return;
    const found = new Set(readRows(data).map((r) => r.key));
    chunk.forEach((k) => !found.has(k) && known.set(k, null));
  }
}

/** A book from the shared catalogue, as a search result. */
export const toResult = (c: CatalogBook): DiscoverResult => ({
  key: c.source_key ?? `catalog:${c.key}`,
  title: c.title,
  author: c.author,
  year: c.release_date ? Number(c.release_date.slice(0, 4)) : null,
  released: c.release_date,
  pages: c.total_pages,
  coverUrl: c.cover_url,
  subjects: c.subjects,
  description: c.description,
  series: c.series,
  seriesPosition: c.series_position == null ? null : Number(c.series_position),
  popularity: c.popularity,
  readarkId: c.readark_id,
  catalog: c,
});

/** The source_key a result is saved with in your library; none for a book only readers have told us of. */
export const sourceKeyOf = (r: DiscoverResult) => (r.key.startsWith('catalog:') ? null : r.key);

/** Everything known about a result. `spice`: yours, or one a lookup has just found. */
export function resultFacts(r: DiscoverResult, spice?: { level: number; from: 'readark' | 'ai' | 'yours' } | null): BookFacts {
  return factsOf({
    subjects: r.subjects,
    description: `${r.title}\n${r.description ?? ''}`,
    pages: r.pages,
    tags: extraTags(r.subjects),
    spice: spice ?? r.spice ?? null,
    catalog: withTraits(knownBook(catalogKey(r.title, r.author)) ?? r.catalog ?? null, r.traits),
  });
}
/** Traits found with a result, added to what the catalogue has on it as something a catalogue says. */
function withTraits(c: CatalogBook | null, traits: string[] | undefined): CatalogBook | null {
  if (!traits?.length) return c;
  const had = new Set((c?.traits ?? []).map(([id]) => id));
  const more = traits.filter((id) => !had.has(id)).map((id): CatalogBook['traits'][number] => [id, true, 0, 0]);
  if (!c) return { ...EMPTY, traits: more };
  return more.length ? { ...c, traits: [...c.traits, ...more] } : c;
}
const EMPTY: CatalogBook = {
  key: '', title: '', author: '', source_key: null, cover_url: null, total_pages: null, release_date: null, description: null, subjects: [], series: null, series_position: null,
  popularity: 0, source_spice: null, source_spice_from: null, readark_id: null, rating_avg: null, rating_count: 0, spice_avg: null, spice_count: 0, traits: [],
};

// ---- Teaching it ----

type Lesson = {
  title: string;
  author: string;
  source_key?: string | null;
  cover_url?: string | null;
  total_pages?: number | null;
  release_date?: string | null;
  description?: string | null;
  subjects?: string[];
  series?: string | null;
  series_position?: number | null;
  popularity?: number;
  spice?: number | null;
  spice_from?: 'readark' | 'ai' | null;
  readark_id?: number | null;
  traits?: string[];
};

const lessonOf = (r: DiscoverResult): Lesson => ({
  title: r.title,
  author: r.author,
  source_key: r.key,
  cover_url: r.coverUrl,
  total_pages: r.pages,
  release_date: r.released,
  // A long blurb is left for its own page to look up, rather than kept cut short.
  description: r.description && r.description.length <= 2000 ? r.description : null,
  subjects: r.subjects.slice(0, 40),
  series: r.series,
  series_position: r.seriesPosition,
  popularity: r.popularity ?? 0,
  spice: r.spice?.level ?? null,
  spice_from: r.spice?.from ?? null,
  readark_id: r.readarkId ?? null,
  traits: [...new Set([...(r.traits ?? []), ...traitsFromSubjects(r.subjects), ...traitsFromBlurb(`${r.title}\n${r.description ?? ''}`)])],
});

/** Teaches the shared catalogue what the free ones said. Never throws: it's a favour to the next search. */
async function learn(lessons: Lesson[], query?: string, complete = true) {
  const { error } = await supabase.rpc('learn_catalog', { p_books: lessons.slice(0, 100), p_query: query ?? null, p_complete: complete });
  return !error;
}

let waiting = new Map<string, Lesson>();
let timer: ReturnType<typeof setTimeout> | null = null;
/** Something found out about one book (its spice, its tropes), sent along with others a few seconds later. */
export function teach(lesson: Lesson) {
  const key = catalogKey(lesson.title, lesson.author);
  if (!key) return;
  const before = waiting.get(key);
  waiting.set(key, { ...before, ...lesson, traits: [...new Set([...(before?.traits ?? []), ...(lesson.traits ?? [])])] });
  timer ??= setTimeout(async () => {
    const batch = waiting;
    waiting = new Map();
    timer = null;
    const lessons = [...batch];
    for (let i = 0; i < lessons.length; i += 100) {
      const part = lessons.slice(i, i + 100);
      if (!(await learn(part.map(([, l]) => l)))) return;
      await lookUpBooks(part.map(([k]) => k), true);
    }
  }, 4000);
}
export const teachResult = (r: DiscoverResult) => teach(lessonOf(r));

// ---- Searching ----

/** One name for a search, however its parts were picked. */
export const queryName = (q: CatalogQuery & { readark?: boolean }) =>
  (q.author ? `author:${q.author}` : q.text?.trim() ? `text:${q.text.trim().replace(/\s+/g, ' ')}` : `${q.any ? 'any' : 'all'}:${[...new Set(q.ids)].sort().join(',')}${q.readark ? ':r' : ''}`).toLowerCase().slice(0, 400);

const fromReadark = (b: ReadarkBook, traits: string[]): DiscoverResult => {
  const names = (b.subgenres ?? []).map((g) => g.name);
  return {
    key: `readark:${b.id}`,
    title: b.title,
    author: b.authors?.map((a) => a.name).join(', ') || b.author || '',
    year: null,
    released: null,
    pages: null,
    coverUrl: b.cover_lg || b.cover || null,
    subjects: names,
    description: null,
    traits: [...new Set([...traits, ...traitsFromSubjects(names), 'genre:romance'])], // Readark lists nothing else
    spice: (b.spice ?? 0) > 0 ? { level: Math.min(5, Math.round(b.spice!)), from: 'readark' } : null,
    readarkId: b.id,
  };
};

/** Readark's books for the ids it knows (one trope, one subgenre and a spice range at a time); [] when it knows none. */
async function askReadark(ids: string[], signal?: AbortSignal): Promise<DiscoverResult[] | null> {
  const mapped = ids.flatMap((id) => {
    const r = traitById(id)?.readark;
    return r ? [{ id, ...r }] : [];
  });
  const trope = mapped.find((m) => m.by === 'trope');
  const subgenre = mapped.find((m) => m.by === 'subgenre');
  const spice = ids.flatMap((id) => (/^spice:[1-5]$/.test(id) ? [Number(id.slice(6))] : []));
  if (!trope && !subgenre && !spice.length) return [];
  const found = await readarkList({ trope: trope?.slug, subgenre: subgenre?.slug, ...(spice.length ? { spiceMin: Math.min(...spice), spiceMax: Math.max(...spice) } : {}) }, signal);
  const traits = [trope?.id, subgenre?.id].filter((x): x is string => !!x);
  return found && found.map((b) => fromReadark(b, traits));
}

const merge = (lists: DiscoverResult[][]) => {
  const seen = new Set<string>();
  const out: DiscoverResult[] = [];
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) {
    for (const list of lists) {
      const r = list[i];
      if (!r) continue;
      const k = bookKeyOf(r);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(r);
    }
  }
  return out;
};

/** Searches answered this visit. */
const answered = new Map<string, DiscoverResult[]>();

/**
 * Books for a search: remembered from this visit, else from the shared catalogue, else asked of the free
 * catalogues (and then remembered for everyone). `readark`: include Readark, whose books are all adult
 * romance, so only where that's wanted. Throws when nothing at all could be reached.
 */
export async function searchCatalog(q: CatalogQuery & { readark?: boolean }, signal?: AbortSignal): Promise<DiscoverResult[]> {
  const name = queryName(q);
  const before = answered.get(name);
  if (before) return before;
  const cached = await supabase.rpc('cached_search', { p_query: name });
  if (signal?.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
  if (!cached.error && Array.isArray(cached.data)) {
    const books = readRows(cached.data).map(toResult);
    answered.set(name, books);
    return books;
  }

  const [catalogues, readark] = await Promise.allSettled([askCatalogues(q, signal), q.readark && q.ids ? askReadark(q.ids, signal) : Promise.resolve([])]);
  if (signal?.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
  const adult = readark.status === 'fulfilled' ? readark.value : null;
  if (catalogues.status === 'rejected' && !adult?.length) throw catalogues.reason;
  const books = merge([catalogues.status === 'fulfilled' ? catalogues.value.books : [], adult ?? []]);
  const complete = catalogues.status === 'fulfilled' && catalogues.value.complete && adult !== null;
  if (complete) answered.set(name, books);
  // Only remembered as this search's answer if the shared catalogue can hold (nearly) all of it.
  const keyed = books.filter((b) => catalogKey(b.title, b.author));
  const whole = catalogues.status === 'fulfilled' && keyed.length >= books.length * 0.9;
  if (keyed.length || whole) learn(keyed.map(lessonOf), whole ? name : undefined, complete).catch(() => {});
  await lookUpBooks(keyed.map(bookKeyOf));
  return books;
}

/** Whether the free catalogues have anything to go on for these ids (they know nothing of spice or series). */
export const canAsk = (ids: string[]) => !!buildQueries({ ids }).openLibrary || ids.some((id) => traitById(id)?.readark || kindOf(id) === 'spice');

/** Books already in the shared catalogue that match a filter. Never throws. */
export async function browseShared(f: { include: string[]; exclude: string[]; match: 'all' | 'any'; includeUnknown: boolean }): Promise<DiscoverResult[]> {
  const real = (ids: string[]) => ids.filter((id) => kindOf(id) !== 'tag');
  if (!f.include.length && !f.exclude.length) return [];
  if (f.include.length && !real(f.include).length) return []; // only catalogues' own headings, which aren't kept as traits
  const { data, error } = await supabase.rpc('browse_catalog', { p_include: real(f.include), p_exclude: real(f.exclude), p_any: f.match === 'any', p_unknown: f.includeUnknown, p_limit: 100 });
  return error ? [] : readRows(data).map(toResult);
}

/** Books in the shared catalogue sharing the most of these traits: the pool suggestions come from. Never throws. */
export async function sharedCandidates(traits: string[], avoid: string[]): Promise<DiscoverResult[]> {
  if (!traits.length) return [];
  const { data, error } = await supabase.rpc('catalog_candidates', { p_traits: traits, p_exclude: avoid, p_limit: 150 });
  return error ? [] : readRows(data).map(toResult);
}

/** Books loved by readers whose ratings agree with yours. Never says who. Never throws. */
export async function readersLikeYou(includeFinished: boolean): Promise<(DiscoverResult & { readers: number })[]> {
  const { data, error } = await supabase.rpc('readers_like_you', { p_include_finished: includeFinished });
  if (error || !Array.isArray(data)) return [];
  type Row = { key: string; title: string; author: string; cover_url: string | null; total_pages: number | null; release_date: string | null; readers: number };
  const rows = data as Row[];
  await lookUpBooks(rows.map((r) => r.key));
  return rows.map((r) => {
    const c = knownBook(r.key);
    const base = c ? toResult(c) : null;
    return {
      ...(base ?? { key: `catalog:${r.key}`, subjects: [], description: null }),
      title: base?.title ?? r.title,
      author: base?.author ?? r.author,
      year: base?.year ?? (r.release_date ? Number(r.release_date.slice(0, 4)) : null),
      released: base?.released ?? r.release_date,
      pages: base?.pages ?? r.total_pages,
      coverUrl: base?.coverUrl ?? r.cover_url,
      readers: r.readers,
    };
  });
}

// ---- What you share about a book ----

export type Report = { rating: number | null; spice: number | null; yes: string[]; no: string[] };
export const NO_REPORT: Report = { rating: null, spice: null, yes: [], no: [] };

/** What you've shared about a book before; null if it couldn't be loaded. */
export async function myReport(key: string): Promise<Report | null> {
  const [r, v] = await Promise.all([
    supabase.from('book_reports').select('rating,spice').eq('book_key', key).maybeSingle(),
    supabase.from('book_trait_votes').select('trait,agrees').eq('book_key', key),
  ]);
  if (r.error || v.error) return null;
  const votes = v.data as { trait: string; agrees: boolean }[];
  return {
    rating: r.data?.rating == null ? null : Number(r.data.rating),
    spice: r.data?.spice ?? null,
    yes: votes.filter((x) => x.agrees).map((x) => x.trait),
    no: votes.filter((x) => !x.agrees).map((x) => x.trait),
  };
}

/** Shares (or changes, or with nothing in it takes back) what you say about a book. */
export async function shareReport(book: { title: string; author: string }, report: Report): Promise<void> {
  const { data, error } = await supabase.rpc('share_book_report', { p_book: { title: book.title, author: book.author }, p_rating: report.rating, p_spice: report.spice, p_yes: report.yes, p_no: report.no });
  if (error) throw new Error(error.message);
  if (data) readRows([data]);
}
