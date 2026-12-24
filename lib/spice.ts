// Spice levels for books: Readark's free ratings first, then an AI estimate from what's said about the book online.
// Readark (https://readark.app/developers/) rates dark romance 1–5 and asks for a visible credit link where its
// ratings are shown, and for about one request a second. The estimate comes from the `estimate-spice` edge function.
import { supabase } from './supabase';

/** Where a book's spice came from: Readark, an AI estimate, or (null) you. */
export type SpiceSource = 'readark' | 'ai';

/** A spice level was found, nothing could be found, or the lookup failed (offline, busy, or not set up). */
export type SpiceLookup = { spice: number; source: SpiceSource; note?: string } | 'none' | 'failed';

export const READARK_URL = 'https://readark.app';
const READARK_API = 'https://readark.app/wp-json/readark/v1/books';
const TIMEOUT_MS = 12 * 1000;

type Named = { name: string };
export type ReadarkBook = {
  id: number;
  title: string;
  author?: string;
  authors?: Named[];
  spice?: number;
  darkness?: number;
  subgenres?: Named[];
  permalink?: string;
  cover?: string;
  cover_lg?: string;
};
/** Readark's page for one book: its tropes, content warnings and a note from its editors. */
export type ReadarkDetails = ReadarkBook & { tropes?: Named[]; content_warnings?: string[]; editor_note?: string; series?: string; page_count?: number };

/** Lowercase letters and digits only, single-spaced: for comparing titles and names. */
const plain = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** A title without its subtitle or series note: "Saving Grace: A Paranormal Romance (State of Grace)" → "saving grace". */
export const mainTitle = (title: string) => plain(title.replace(/\s*[([].*$/, '').replace(/\s*:.*$/, '') || title);

/** Surnames are enough to tell authors apart, and survive "K.C. Kean" vs "KC Kean". */
const surname = (name: string) => plain(name).split(' ').filter(Boolean).pop() ?? '';

/** Whether a Readark entry is this book: same main title, and (when we know the author) the same author. */
export function sameBook(entry: Pick<ReadarkBook, 'title' | 'author' | 'authors'>, title: string, author: string) {
  if (mainTitle(entry.title) !== mainTitle(title)) return false;
  const want = surname(author);
  if (!want) return true;
  const names = [entry.author ?? '', ...(entry.authors ?? []).map((a) => a.name)];
  return names.some((n) => surname(n) === want);
}

/** The Readark entry for this book, rated or not; 'none' if Readark doesn't list it. */
export async function readarkBook(title: string, author: string): Promise<ReadarkBook | 'none' | 'failed'> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const q = new URLSearchParams({ search: mainTitle(title), per_page: '20' });
    const res = await fetch(`${READARK_API}?${q}`, { signal: abort.signal });
    if (!res.ok) return 'failed';
    const data = (await res.json()) as { books?: ReadarkBook[] };
    const matches = (data.books ?? []).filter((b) => sameBook(b, title, author));
    return matches.find((b) => (b.spice ?? 0) > 0) ?? matches[0] ?? 'none';
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}

/** Readark's full entry for one book, or null if it can't be loaded. */
export async function readarkDetails(id: number): Promise<ReadarkDetails | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${READARK_API}/${id}`, { signal: abort.signal });
    return res.ok ? ((await res.json()) as ReadarkDetails) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Readark's books under a trope or subgenre (their slugs) and in a spice range, best sellers first; null if it can't be asked. */
export async function readarkList(filter: { trope?: string; subgenre?: string; spiceMin?: number; spiceMax?: number }, signal?: AbortSignal): Promise<ReadarkBook[] | null> {
  const q = new URLSearchParams({ orderby: 'bestseller', per_page: '48' });
  if (filter.trope) q.set('trope', filter.trope);
  if (filter.subgenre) q.set('subgenre', filter.subgenre);
  if (filter.spiceMin) q.set('spice_min', String(filter.spiceMin));
  if (filter.spiceMax) q.set('spice_max', String(filter.spiceMax));
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  signal?.addEventListener('abort', () => abort.abort());
  try {
    const res = await fetch(`${READARK_API}?${q}`, { signal: abort.signal });
    return res.ok ? (((await res.json()) as { books?: ReadarkBook[] }).books ?? []) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Readark's spice for a book. 0 there means Readark hasn't rated it yet. */
export const readarkSpice = (b: ReadarkBook): SpiceLookup => ((b.spice ?? 0) > 0 ? { spice: Math.round(b.spice!), source: 'readark' } : 'none');

export async function readark(title: string, author: string): Promise<SpiceLookup> {
  const found = await readarkBook(title, author);
  return typeof found === 'object' ? readarkSpice(found) : found;
}

export async function estimateSpice(title: string, author: string): Promise<SpiceLookup> {
  try {
    const { data, error } = await supabase.functions.invoke('estimate-spice', { body: { title, author } });
    if (error || !data) return 'failed';
    const { spice, note } = data as { spice: number | null; note?: string };
    if (spice == null) return 'none';
    return { spice: Math.max(0, Math.min(5, Math.round(spice))), source: 'ai', note };
  } catch {
    return 'failed';
  }
}

/** Looks a book's spice up on Readark, and estimates it when Readark doesn't have it. */
export async function findSpice(title: string, author: string): Promise<SpiceLookup> {
  const rated = await readark(title, author);
  if (rated !== 'none') return rated;
  return estimateSpice(title, author);
}

/** A book with no spice found is looked for again after this long (new reviews and ratings appear). */
const RETRY_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

export const needsSpice = (b: { spice: number | null; spice_checked_at: string | null }, now = Date.now()) =>
  b.spice == null && (!b.spice_checked_at || now - Date.parse(b.spice_checked_at) > RETRY_AFTER_MS);

/** Books being looked up right now (by the background finder or straight after adding), so none is done twice. */
export const spiceInFlight = new Set<string>();

/** The columns to save for a lookup's result, or null to leave the book as it is and try again later. */
export function spicePatch(found: SpiceLookup) {
  const now = new Date().toISOString();
  if (found === 'failed') return null;
  if (found === 'none') return { spice_checked_at: now };
  return { spice: found.spice, spice_source: found.source, spice_checked_at: now };
}
