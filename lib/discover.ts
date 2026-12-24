// Discover and book search, backed by two catalogues side by side: Open Library
// (https://openlibrary.org/developers/api) and Google Books, which has far more indie and ebook-only titles.
import type { CatalogBook } from './bookFacts';
import { GENRES, TROPES } from './genres';
import { hardcoverSearchCover, type HardcoverBook } from './hardcover';
import { normalizeReleaseDate } from './releases';
import { supabase } from './supabase';
import { kindOf, labelOf, traitById, traitsFromSubjects } from './traits';

export { GENRES, TROPES };

export type DiscoverResult = {
  key: string;
  title: string;
  author: string;
  year: number | null;
  /** When it was or will be released, as precisely as the catalogue knows: '2027', '2027-03' or '2027-03-04'. */
  released: string | null;
  pages: number | null;
  coverUrl: string | null;
  /** The catalogue's subjects or categories, as it lists them. */
  subjects: string[];
  /** The blurb, when the catalogue gave one with the search (Google Books does). */
  description: string | null;
  series?: string | null;
  seriesPosition?: number | null;
  /** How many people keep it on a shelf at Open Library. */
  popularity?: number;
  /** Traits known some other way: Readark lists it under them, or its title says so. */
  traits?: string[];
  /** Readark's spice, when that's where it was found. */
  spice?: { level: number; from: 'readark' } | null;
  readarkId?: number | null;
  /** What the shared catalogue has on it, readers' reports included (lib/catalog.ts). */
  catalog?: CatalogBook | null;
};

const quote = (s: string) => `"${s.replace(/"/g, '')}"`;

/** What to ask the catalogues for: words typed, or ids to browse by (lib/traits.ts). */
export type CatalogQuery = { text?: string; ids?: string[]; any?: boolean; author?: string };

const LENGTH_PAGES: Record<string, string> = { 'length:short': '[1 TO 299]', 'length:medium': '[300 TO 499]', 'length:long': '[500 TO 5000]' };
/** The headings a catalogue files a trait under; null for what they don't keep (spice, or whether a series is finished). */
const headingsOf = (id: string): string[] | null => {
  const t = traitById(id);
  if (t) return t.kind === 'series' ? null : t.subjects;
  return kindOf(id) === 'tag' ? [labelOf(id).toLowerCase()] : null;
};

/**
 * The query in each catalogue's own words; null when it has nothing to go on. Different kinds must all
 * match; `any` lets either of two of the same kind do. What to leave out isn't asked, but done
 * afterwards (matchBook in lib/bookFacts.ts): catalogues know too little to be trusted with it.
 */
export function buildQueries(q: CatalogQuery): { openLibrary: string | null; google: string | null } {
  if (q.author) return { openLibrary: `author:${quote(q.author)}`, google: `inauthor:${quote(q.author)}` };
  const text = q.text?.trim();
  if (text) return { openLibrary: text, google: text };
  const kinds = new Map<string, string[]>();
  for (const id of [...(q.ids ?? [])].sort()) if (headingsOf(id)) kinds.set(kindOf(id), [...(kinds.get(kindOf(id)) ?? []), id]);
  if (!kinds.size) return { openLibrary: null, google: null };
  const one = (id: string) => headingsOf(id)!.map((h) => `subject:${quote(h)}`);
  const either = (parts: string[]) => (parts.length > 1 ? `(${parts.join(' OR ')})` : parts[0]);
  const ol: string[] = [];
  const google: string[] = [];
  for (const [kind, ids] of kinds) {
    if (q.any || kind === 'audience') ol.push(either(ids.flatMap(one)));
    else ol.push(...ids.map((id) => either(one(id))));
    google.push(...(q.any ? ids.slice(0, 1) : ids).map((id) => one(id)[0]));
  }
  const lengths = (q.ids ?? []).filter((id) => LENGTH_PAGES[id]).sort();
  if (lengths.length) ol.push(either(lengths.map((id) => `number_of_pages_median:${LENGTH_PAGES[id]}`)));
  return { openLibrary: ol.join(' AND '), google: google.join(' ') };
}

type OpenLibrarySearchDoc = { key: string; title: string; author_name?: string[]; first_publish_year?: number; number_of_pages_median?: number; cover_i?: number; subject?: string[]; series_name?: string[]; series_position?: string[]; readinglog_count?: number };

async function openLibraryBooks(q: string, limit: number, signal?: AbortSignal, popular = false): Promise<FoundBook[]> {
  if (Date.now() < openLibraryBusyUntil) throw new Error('Open Library is busy');
  const params = new URLSearchParams({ q, limit: String(limit), fields: 'key,title,author_name,first_publish_year,number_of_pages_median,cover_i,subject,series_name,series_position,readinglog_count' });
  if (popular) params.set('sort', 'readinglog'); // most read first, when there are no words to rank by
  const res = await fetch(`https://openlibrary.org/search.json?${params}`, { signal });
  if (res.status === 429 || res.status === 403) openLibraryBusyUntil = Date.now() + OPEN_LIBRARY_REST_MS;
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const json = (await res.json()) as { docs: OpenLibrarySearchDoc[] };
  return json.docs.map((d) => ({
    key: d.key,
    title: d.title,
    author: d.author_name?.join(', ') ?? '',
    year: d.first_publish_year ?? null,
    released: d.first_publish_year ? String(d.first_publish_year) : null,
    pages: d.number_of_pages_median ?? null,
    coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
    genre: genreFromSubjects(d.subject ?? []),
    subjects: d.subject ?? [],
    description: null,
    series: d.series_name?.[0] ?? null,
    seriesPosition: Number.isFinite(parseFloat(d.series_position?.[0] ?? '')) ? parseFloat(d.series_position![0]) : null,
    popularity: d.readinglog_count ?? 0,
  }));
}

type GoogleVolume = {
  id: string;
  volumeInfo?: { title?: string; subtitle?: string; authors?: string[]; publishedDate?: string; pageCount?: number; categories?: string[]; description?: string; imageLinks?: { thumbnail?: string; smallThumbnail?: string } };
};

/** Google's cover links come over http with a page-curl effect; ask for https and a flat cover. */
const googleCoverUrl = (links?: { thumbnail?: string; smallThumbnail?: string }) => {
  const url = links?.thumbnail ?? links?.smallThumbnail;
  return url ? url.replace(/^http:/, 'https:').replace(/&edge=curl/, '') : null;
};

async function googleBooks(q: string, limit: number, signal?: AbortSignal): Promise<FoundBook[]> {
  if (Date.now() < googleBusyUntil) throw new Error('Google Books is busy');
  const params = new URLSearchParams({
    q,
    maxResults: String(Math.min(limit, 40)),
    printType: 'books',
    fields: 'items(id,volumeInfo(title,authors,publishedDate,pageCount,categories,description,imageLinks))',
  });
  if (GOOGLE_KEY) params.set('key', GOOGLE_KEY);
  const res = await fetch(`https://www.googleapis.com/books/v1/volumes?${params}`, { signal });
  if (res.status === 429 || res.status === 403) googleBusyUntil = Date.now() + GOOGLE_REST_MS;
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const json = (await res.json()) as { items?: GoogleVolume[] };
  return (json.items ?? [])
    .filter((i) => i.volumeInfo?.title)
    .map((i) => {
      const v = i.volumeInfo!;
      const year = parseInt(v.publishedDate ?? '', 10);
      return {
        key: `google:${i.id}`,
        title: v.title!,
        author: v.authors?.join(', ') ?? '',
        year: year > 0 ? year : null,
        released: normalizeReleaseDate(v.publishedDate),
        pages: v.pageCount && v.pageCount > 0 ? v.pageCount : null,
        coverUrl: googleCoverUrl(v.imageLinks),
        // "Fiction / Romance / Paranormal" reads as three subjects.
        genre: genreFromSubjects((v.categories ?? []).flatMap((c) => c.split('/'))),
        subjects: (v.categories ?? []).flatMap((c) => c.split('/')).map((c) => c.trim()).filter(Boolean),
        description: v.description ? plainText(v.description) : null,
      };
    });
}

/** The same book from either catalogue: its title (without subtitle) and its first author's surname. */
const sameBookKey = (r: { title: string; author: string }) =>
  `${plain(shortTitle(r.title))}|${plain(r.author.split(',')[0] ?? '').split(' ').pop() ?? ''}`;

/**
 * Asks both catalogues at once and takes turns between their answers, so the best of each comes
 * first, leaving out books the other already gave. If one can't be reached, the other's answers
 * still come back; only when both fail is it an error.
 */
async function searchBoth(fromOpenLibrary: Promise<FoundBook[]>, fromGoogle: Promise<FoundBook[]>, limit: number): Promise<FoundBook[]> {
  const [ol, gb] = await Promise.allSettled([fromOpenLibrary, fromGoogle]);
  if (ol.status === 'rejected' && gb.status === 'rejected') throw ol.reason;
  const lists = [ol.status === 'fulfilled' ? ol.value : [], gb.status === 'fulfilled' ? gb.value : []];
  const seen = new Set<string>();
  const out: FoundBook[] = [];
  for (let i = 0; out.length < limit && i < Math.max(lists[0].length, lists[1].length); i++) {
    for (const list of lists) {
      const r = list[i];
      if (!r) continue;
      const k = sameBookKey(r);
      if (seen.has(k)) {
        // One book from both: fill in whatever the first answer was missing (cover, genre, pages, year).
        const j = out.findIndex((o) => sameBookKey(o) === k);
        if (j >= 0) {
          const o = out[j];
          out[j] = {
            ...o,
            coverUrl: o.coverUrl ?? r.coverUrl,
            genre: o.genre ?? r.genre,
            pages: o.pages ?? r.pages,
            year: o.year ?? r.year,
            released: betterReleaseDate(o.released, r.released),
            description: o.description ?? r.description,
            subjects: [...o.subjects, ...r.subjects],
            series: o.series ?? r.series,
            seriesPosition: o.series ? o.seriesPosition : r.seriesPosition,
            popularity: Math.max(o.popularity ?? 0, r.popularity ?? 0),
          };
        }
        continue;
      }
      seen.add(k);
      out.push(r);
    }
  }
  return out.slice(0, limit);
}

/**
 * Of two catalogues' release dates for one book: the earlier year (a later one is usually a reprint),
 * and in the same year the more exact date.
 */
export function betterReleaseDate(a: string | null, b: string | null) {
  if (!a || !b) return a ?? b;
  const ya = a.slice(0, 4);
  const yb = b.slice(0, 4);
  if (ya !== yb) return ya < yb ? a : b;
  return b.length > a.length ? b : a;
}

/**
 * Asks Open Library and Google Books. `complete`: both answered, or the only one missing is a Google
 * Books with no key of its own, whose shared allowance is nearly always used up.
 */
export async function askCatalogues(q: CatalogQuery, signal?: AbortSignal): Promise<{ books: FoundBook[]; complete: boolean }> {
  const { openLibrary, google } = buildQueries(q);
  if (!openLibrary || !google) return { books: [], complete: true };
  const ol = openLibraryBooks(openLibrary, 40, signal, !q.text);
  const gb = googleBooks(google, 40, signal);
  const books = await searchBoth(ol, gb, 60);
  const [a, b] = await Promise.allSettled([ol, gb]);
  return { books, complete: a.status === 'fulfilled' && (b.status === 'fulfilled' || !GOOGLE_KEY) };
}

/**
 * Several books by the IDs a library already has for them (Goodreads IDs from an import, or Open Library
 * works): one request for up to 40 books, instead of one each.
 */
export const booksByIds = (sourceKeys: string[], signal?: AbortSignal): Promise<FoundBook[]> => {
  const parts = sourceKeys.slice(0, 40).flatMap((k) => (goodreadsIdOf(k) ? [`id_goodreads:${goodreadsIdOf(k)}`] : /^\/works\/OL\d+W$/.test(k) ? [`key:"${k}"`] : []));
  return parts.length ? openLibraryBooks(parts.join(' OR '), 60, signal) : Promise.resolve([]);
};

/** One book by its title and author, for what the catalogues say it's like; null if neither lists it. */
export async function findOne(title: string, author: string, signal?: AbortSignal): Promise<FoundBook | null> {
  const books = await searchBoth(openLibraryBooks(hardcoverQuery(title, author), 5, signal), googleBooks(`intitle:${quote(shortTitle(title))} inauthor:${quote(author.split(',')[0])}`, 5, signal), 10);
  return books.find((b) => sameBook({ title: b.title, authors: b.author.split(', ') }, title, author.split(',')[0])) ?? null;
}

export type FoundBook = DiscoverResult & {
  /** One of the app's genres, when Open Library files the book under it. */
  genre: string | null;
};

/** The app's genre for a list of Open Library subjects ("Fantasy fiction" → "Fantasy"), or null. */
export function genreFromSubjects(subjects: string[]): string | null {
  const words = subjects.map((s) => s.trim().toLowerCase());
  const has = (re: RegExp) => words.some((w) => re.test(w));
  if (has(/\bromantasy\b|romantic fantasy/)) return 'Romantasy';
  if (has(/\b(young adult|juvenile fiction|ya)\b/)) return 'Young adult';
  if (has(/science fiction|\bsci-?fi\b/)) return 'Science fiction';
  if (has(/historical fiction/)) return 'Historical fiction';
  if (has(/\bparanormal\b|vampires|werewolves/)) return 'Paranormal';
  if (has(/\bfantasy\b/)) return 'Fantasy';
  if (has(/\bromance\b|love stories/)) return 'Romance';
  if (has(/\bthriller|suspense\b/)) return 'Thriller';
  if (has(/\bmystery|detective\b/)) return 'Mystery';
  if (has(/\bhorror\b/)) return 'Horror';
  return null;
}

/** Finds books by title, author or ISBN, best matches first, for adding one to your library. */
export async function findBooks(text: string, signal?: AbortSignal): Promise<FoundBook[]> {
  const q = text.trim();
  if (!q) return [];
  const isbn = q.replace(/[-\s]/g, '');
  const byIsbn = /^(\d{9}[\dxX]|\d{13})$/.test(isbn);
  const readers = byIsbn ? Promise.resolve([]) : readersBooks(q);
  const catalogues = searchBoth(openLibraryBooks(byIsbn ? `isbn:${isbn}` : q, 20, signal), googleBooks(byIsbn ? `isbn:${isbn}` : q, 20, signal), 30);
  const [fromReaders, fromCatalogues] = await Promise.allSettled([readers, catalogues]);
  const added = fromReaders.status === 'fulfilled' ? fromReaders.value : [];
  if (fromCatalogues.status === 'rejected' && !added.length) throw fromCatalogues.reason;
  const found = fromCatalogues.status === 'fulfilled' ? fromCatalogues.value : [];
  // A book the catalogues also have: theirs, with the cover a reader added if they had none.
  const out = found.map((r) => {
    const mine = added.find((a) => sameBookKey(a) === sameBookKey(r));
    return mine && !r.coverUrl ? { ...r, coverUrl: mine.coverUrl } : r;
  });
  // Books only readers have added come first: those are the ones the catalogues missed.
  return [...added.filter((a) => !found.some((r) => sameBookKey(r) === sameBookKey(a))), ...out];
}

/** Books other Lore readers added by hand because the catalogues didn't have them. Never throws. */
async function readersBooks(q: string): Promise<FoundBook[]> {
  type Row = { key: string; title: string; author: string; cover_url: string | null; total_pages: number | null; genre: string | null; release_date: string | null };
  const { data, error } = await supabase.rpc('search_community_books', { q });
  if (error || !Array.isArray(data)) return [];
  return (data as Row[]).map((r) => ({
    key: `lore:${r.key}`,
    title: r.title,
    author: r.author,
    year: r.release_date ? Number(r.release_date.slice(0, 4)) : null,
    released: r.release_date,
    pages: r.total_pages,
    coverUrl: r.cover_url,
    subjects: [],
    description: null,
    genre: r.genre,
  }));
}

const COVER_TIMEOUT_MS = 8000;

/** "Chosen (Nightmare Misfits Book 2)" → "Chosen"; "Maria  Warren" → "Maria Warren". */
export const forSearch = (s: string) => s.replace(/\s*[([][^()[\]]*[)\]]\s*$/, '').replace(/\s+/g, ' ').trim();

/**
 * The title as catalogues usually list it: no subtitle or series note.
 * "Midnight Bane: A Dark Paranormal Academy Romance" → "Midnight Bane";
 * "Whispers of Power: Diremount University Book 1" → "Whispers of Power".
 */
export const shortTitle = (s: string) => {
  const t = forSearch(s);
  const cut = t.split(/\s*[:–—]\s+|\s+-\s+/)[0].replace(/,?\s+(book|volume|vol\.?|part)\s+\d+$/i, '').trim();
  return cut.length >= 3 ? cut : t;
};

/** Letters and digits only, lower case: for comparing titles and names the way people read them. */
export const plain = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * A cover was found; there is none to find; the lookup failed (offline or slow), so stop for now;
 * or not every catalogue could be asked this time (one turned us away), so look again on a later visit.
 */
export type CoverLookup = { url: string } | 'none' | 'failed' | 'later';

async function getJson<T>(url: string): Promise<T | 'failed' | 'busy'> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), COVER_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: abort.signal });
    if (res.status === 429 || res.status === 403) return 'busy'; // over a limit or quota: asking again now won't help
    return res.ok ? ((await res.json()) as T) : 'failed';
  } catch {
    return 'failed';
  } finally {
    clearTimeout(timer);
  }
}

type OpenLibraryDoc = { cover_i?: number; title?: string; author_name?: string[] };
const olCover = (id: number) => ({ url: `https://covers.openlibrary.org/b/id/${id}-M.jpg` });

/** Whether a catalogue's author is ours. Surnames are what catalogues agree on ("K.C. Kean", "K. C. Kean" and "Kean, K.C."). */
export function sameAuthor(authors: string[] | undefined, author: string) {
  if (!author) return true;
  const surname = plain(author).split(' ').pop() ?? '';
  return (authors ?? []).some((a) => plain(a).split(' ').includes(surname));
}

/** Whether a catalogue's book is the one we mean: the same title (give or take a subtitle) by the same author. */
export function sameBook(found: { title?: string; authors?: string[] }, title: string, author: string) {
  const want = plain(shortTitle(title));
  const got = plain(shortTitle(found.title ?? ''));
  if (!want || !got || !(got === want || got.startsWith(want + ' ') || want.startsWith(got + ' '))) return false;
  return sameAuthor(found.authors, author);
}

/** `check`: 'book' needs the title and author to match; 'author' only the author (an ID search is exact, but titles differ between catalogues). */
async function openLibrarySearch(params: Record<string, string>, title: string, author: string, check: 'book' | 'author'): Promise<CoverLookup | 'busy'> {
  const q = new URLSearchParams({ ...params, limit: '10', fields: 'cover_i,title,author_name' });
  const json = await getJson<{ docs?: OpenLibraryDoc[] }>(`https://openlibrary.org/search.json?${q}`);
  if (json === 'failed' || json === 'busy') return json;
  const doc = json.docs?.find((d) => d.cover_i && (check === 'author' ? sameAuthor(d.author_name, author) : sameBook({ title: d.title, authors: d.author_name }, title, author)));
  return doc?.cover_i ? olCover(doc.cover_i) : 'none';
}

/** Once Open Library asks us to slow down, give it a minute. */
let openLibraryBusyUntil = 0;
const OPEN_LIBRARY_REST_MS = 60 * 1000;

/** Asks Open Library each way in turn until one finds the cover. */
async function openLibraryTries(attempts: [Record<string, string>, 'book' | 'author'][], title: string, author: string): Promise<CoverLookup | 'busy'> {
  let failed = false;
  for (const [params, check] of attempts) {
    if (Date.now() < openLibraryBusyUntil) return 'busy';
    const r = await openLibrarySearch(params, title, author, check);
    if (r === 'busy') {
      openLibraryBusyUntil = Date.now() + OPEN_LIBRARY_REST_MS;
      return 'busy';
    }
    if (r === 'failed') failed = true;
    else if (r !== 'none') return r;
  }
  return failed ? 'failed' : 'none';
}

/** Open Library by Goodreads ID: exact, for books imported from Goodreads. */
const openLibraryById = (title: string, author: string, goodreadsId: string | null) =>
  goodreadsId ? openLibraryTries([[{ q: `id_goodreads:${goodreadsId}` }, 'author']], title, author) : Promise.resolve<CoverLookup>('none');

/** Open Library by title and author, then a looser search whose results must still match both. */
function openLibraryByTitle(title: string, author: string) {
  const short = shortTitle(title);
  return openLibraryTries(
    [
      [author ? { title: short, author } : { title: short }, 'book'],
      [{ q: author ? `${short} ${author}` : short }, 'book'],
    ],
    title,
    author
  );
}

/**
 * Google Books has far more indie and ebook-only titles than Open Library. Without a key, every app
 * shares one small daily allowance that is often used up; with EXPO_PUBLIC_GOOGLE_BOOKS_API_KEY set
 * (a key from Google Cloud with the Books API turned on), this app gets its own.
 */
const GOOGLE_KEY = process.env.EXPO_PUBLIC_GOOGLE_BOOKS_API_KEY;
/** Once Google Books turns us away, leave it alone for a while rather than ask for every book. */
let googleBusyUntil = 0;
const GOOGLE_REST_MS = 60 * 60 * 1000;

async function googleBooksCover(title: string, author: string): Promise<CoverLookup | 'busy'> {
  if (Date.now() < googleBusyUntil) return 'busy';
  const short = shortTitle(title);
  const q = `intitle:"${short.replace(/"/g, '')}"` + (author ? ` inauthor:"${author.replace(/"/g, '')}"` : '');
  const params = new URLSearchParams({ q, maxResults: '10', printType: 'books', fields: 'items(volumeInfo(title,authors,imageLinks))' });
  if (GOOGLE_KEY) params.set('key', GOOGLE_KEY);
  type Item = { volumeInfo?: { title?: string; authors?: string[]; imageLinks?: { thumbnail?: string; smallThumbnail?: string } } };
  const json = await getJson<{ items?: Item[] }>(`https://www.googleapis.com/books/v1/volumes?${params}`);
  if (json === 'busy') {
    googleBusyUntil = Date.now() + GOOGLE_REST_MS;
    return 'busy';
  }
  if (json === 'failed') return 'failed';
  const url = googleCoverUrl(json.items?.find((i) => i.volumeInfo?.imageLinks && sameBook(i.volumeInfo, title, author))?.volumeInfo?.imageLinks);
  return url ? { url } : 'none';
}

/**
 * Looks for a book's cover on Open Library, then on Google Books, then on Hardcover (strongest on
 * indie romance and fantasy).
 * 'failed': a catalogue couldn't be reached (offline or slow). 'later': one turned us away (over its
 * limit), so this book is worth another look on a later visit, but the others can carry on now.
 */
export async function lookUpCover(title: string, author?: string | null, goodreadsId?: string | null): Promise<CoverLookup> {
  const t = forSearch(title);
  const a = forSearch(author ?? '');
  if (!t) return 'none';
  // Quickest first: the exact Goodreads match, then Google Books (fast, and strong on indie titles),
  // then Open Library's slower title search.
  const byId = await openLibraryById(t, a, goodreadsId ?? null);
  if (typeof byId === 'object') return byId;
  const gb = await googleBooksCover(t, a);
  if (typeof gb === 'object') return gb;
  const byTitle = await openLibraryByTitle(t, a);
  if (typeof byTitle === 'object') return byTitle;
  // Hardcover last: it's asked through our own server, so it's the slowest. If it can't be asked,
  // the answer is whatever the other two gave.
  const hc = await hardcoverSearchCover(a ? `${shortTitle(t)} ${a}` : shortTitle(t), (b) => sameBook({ title: b.title, authors: b.authors }, t, a));
  if (typeof hc === 'object') return hc;
  const ol = byId === 'busy' || byTitle === 'busy' ? 'busy' : byId === 'failed' || byTitle === 'failed' ? 'failed' : 'none';
  if (ol === 'failed' && gb === 'failed') return 'failed';
  if (ol === 'none' && gb === 'none') return 'none';
  // Without a key of its own, Google Books' shared allowance is nearly always used up, so asking
  // again on every visit would only repeat Open Library's answer: settle for it until the usual retry.
  if (ol === 'none' && gb === 'busy' && !GOOGLE_KEY) return 'none';
  return 'later';
}

/** The Goodreads book ID from a book's source key ("goodreads:12345"), if it came from a Goodreads import. */
export const goodreadsIdOf = (sourceKey: string | null | undefined) => sourceKey?.match(/^goodreads:(\d+)$/)?.[1] ?? null;

/** The cover of a book, or null when none is found or the lookup fails. Never throws. */
export async function findCover(title: string, author?: string | null): Promise<string | null> {
  const r = await lookUpCover(title, author);
  return typeof r === 'object' ? r.url : null;
}

/** Catalogue blurbs can carry HTML (Google Books) or Markdown links (Open Library): plain paragraphs only. */
export function plainText(s: string) {
  return s
    .replace(/<br\s*\/?>|<\/p>\s*<p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // [text](link) → text
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, '$1$2') // **bold** → bold
    .replace(/\n-{3,}[\s\S]*$/, '') // Open Library's "----------\nAlso contained in: …" footers
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

type OpenLibraryWork = { type?: { key?: string }; location?: string; description?: string | { value?: string }; subjects?: string[] };

/** An Open Library work's blurb and subjects, following the redirect left when works are merged. */
async function openLibraryWork(key: string, signal?: AbortSignal): Promise<{ description: string | null; subjects: string[] }> {
  for (let hop = 0; hop < 3; hop++) {
    const res = await fetch(`https://openlibrary.org${key}.json`, { signal });
    if (!res.ok) throw new Error(`Couldn't load the book (${res.status})`);
    const w = (await res.json()) as OpenLibraryWork;
    if (w.type?.key === '/type/redirect' && w.location) {
      key = w.location;
      continue;
    }
    const raw = typeof w.description === 'string' ? w.description : w.description?.value;
    return { description: raw ? plainText(raw) : null, subjects: w.subjects ?? [] };
  }
  return { description: null, subjects: [] };
}

/** The blurb of a book from Google Books, found by title and author. */
async function googleDescription(title: string, author: string, signal?: AbortSignal): Promise<string | null> {
  if (Date.now() < googleBusyUntil) return null;
  const short = shortTitle(title);
  const q = `intitle:"${short.replace(/"/g, '')}"` + (author ? ` inauthor:"${author.split(',')[0].replace(/"/g, '')}"` : '');
  const params = new URLSearchParams({ q, maxResults: '10', printType: 'books', fields: 'items(volumeInfo(title,authors,description))' });
  if (GOOGLE_KEY) params.set('key', GOOGLE_KEY);
  const res = await fetch(`https://www.googleapis.com/books/v1/volumes?${params}`, { signal });
  if (res.status === 429 || res.status === 403) googleBusyUntil = Date.now() + GOOGLE_REST_MS;
  if (!res.ok) return null;
  type Item = { volumeInfo?: { title?: string; authors?: string[]; description?: string } };
  const json = (await res.json()) as { items?: Item[] };
  const hit = json.items?.find((i) => i.volumeInfo?.description && sameBook(i.volumeInfo, title, author.split(',')[0]));
  return hit?.volumeInfo?.description ? plainText(hit.volumeInfo.description) : null;
}

export type BookDetails = { description: string | null; subjects: string[] };

/**
 * The synopsis of a search result: the one that came with it, else its Open Library work's, else
 * Google Books' blurb for the same title and author. Never throws: a book with none found has null.
 */
export async function bookDetails(r: DiscoverResult, signal?: AbortSignal): Promise<BookDetails> {
  let description = r.description;
  let subjects = r.subjects;
  if (!description && r.key.startsWith('/works/')) {
    try {
      const work = await openLibraryWork(r.key, signal);
      description = work.description;
      subjects = [...subjects, ...work.subjects];
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
    }
  }
  if (!description) {
    try {
      description = await googleDescription(r.title, r.author, signal);
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
    }
  }
  return { description, subjects };
}

/** Subjects that say nothing about what a book is like. */
const DULL = /^(fiction|general|english|novel|novels|literature|large type books|in library|protected daisy|accessible book|lending library|open library staff picks|ebooks?|kindle|reading level|fiction in english|american fiction|english fiction|translations into english|man-woman relationships|women|men|nyt|new york times|love stories|romance fiction|fantasy fiction|imprints|essays|manners and customs|history|criticism|biography|domestic fiction|psychological fiction|popular|bestsellers?|award|book club|juvenile|american literature|english literature|children's|.* language materials|dragones|fantastique|romans|novela|roman|literatura)$/;

/** A catalogue subject as a short tag, or null if it's noise: "Vampires -- Fiction" → "Vampires". */
function subjectTag(raw: string): string | null {
  let t = raw.replace(/\s*(--|,)\s*(fiction|juvenile fiction|general|novela|roman)\b.*$/i, '').replace(/\s+fiction$/i, '').trim();
  // Library-catalogue headings ("England -- London", "Authors, English") aren't tags.
  if (!t || t.length > 26 || /[:=\d(),/]|--/.test(t) || t.split(' ').length > 3) return null;
  if (/[^\x20-\x7e'’]/.test(t)) return null; // other languages' headings ("Ficción", "Tłumaczenia polskie")
  if (DULL.test(t.toLowerCase())) return null;
  t = t.toLowerCase();
  return t[0].toUpperCase() + t.slice(1);
}

/** The catalogues' own headings worth filtering by that aren't one of the app's traits: "Pirates", "Libraries". */
export const extraTags = (subjects: string[]): string[] => [
  ...new Set(subjects.map(subjectTag).filter((t): t is string => !!t && !traitsFromSubjects([t]).length)),
].slice(0, 12);

/** A release date found; none in any catalogue; or no catalogue could be asked (offline, or all busy). */
export type ReleaseLookup = { date: string } | 'none' | 'failed';

/** Google Books' release date for a book: the earliest of its matching editions'. */
async function googleBooksRelease(title: string, author: string): Promise<ReleaseLookup | 'busy'> {
  if (Date.now() < googleBusyUntil) return 'busy';
  const q = `intitle:"${shortTitle(title).replace(/"/g, '')}"` + (author ? ` inauthor:"${author.replace(/"/g, '')}"` : '');
  const params = new URLSearchParams({ q, maxResults: '10', printType: 'books', fields: 'items(volumeInfo(title,authors,publishedDate))' });
  if (GOOGLE_KEY) params.set('key', GOOGLE_KEY);
  type Item = { volumeInfo?: { title?: string; authors?: string[]; publishedDate?: string } };
  const json = await getJson<{ items?: Item[] }>(`https://www.googleapis.com/books/v1/volumes?${params}`);
  if (json === 'busy') {
    googleBusyUntil = Date.now() + GOOGLE_REST_MS;
    return 'busy';
  }
  if (json === 'failed') return 'failed';
  const dates = (json.items ?? []).filter((i) => i.volumeInfo && sameBook(i.volumeInfo, title, author)).map((i) => normalizeReleaseDate(i.volumeInfo?.publishedDate));
  const date = dates.reduce<string | null>((best, d) => betterReleaseDate(best, d), null);
  return date ? { date } : 'none';
}

/** Open Library's year of first publication for a book. */
async function openLibraryRelease(title: string, author: string): Promise<ReleaseLookup | 'busy'> {
  if (Date.now() < openLibraryBusyUntil) return 'busy';
  const short = shortTitle(title);
  const q = new URLSearchParams({ ...(author ? { title: short, author } : { title: short }), limit: '10', fields: 'title,author_name,first_publish_year' });
  const json = await getJson<{ docs?: { title?: string; author_name?: string[]; first_publish_year?: number }[] }>(`https://openlibrary.org/search.json?${q}`);
  if (json === 'busy') {
    openLibraryBusyUntil = Date.now() + OPEN_LIBRARY_REST_MS;
    return 'busy';
  }
  if (json === 'failed') return 'failed';
  const doc = json.docs?.find((d) => d.first_publish_year && sameBook({ title: d.title, authors: d.author_name }, title, author));
  return doc?.first_publish_year ? { date: String(doc.first_publish_year) } : 'none';
}

/** The search query that finds a book on Hardcover. */
export const hardcoverQuery = (title: string, author?: string | null) => {
  const t = forSearch(title);
  const a = forSearch(author ?? '');
  return a ? `${shortTitle(t)} ${a}` : shortTitle(t);
};

/** The release date of our book among Hardcover's search results ('2027-03-04', or the year alone), or null. */
export function releaseAmong(found: HardcoverBook[], title: string, author?: string | null): string | null {
  const t = forSearch(title);
  const a = forSearch(author ?? '');
  const hit = found.find((b) => (b.release_date || b.release_year) && sameBook({ title: b.title, authors: b.authors }, t, a));
  return hit ? normalizeReleaseDate(hit.release_date ?? (hit.release_year ? String(hit.release_year) : null)) : null;
}

/**
 * A book's release date from Google Books and Open Library, the earlier year winning, together with
 * what Hardcover already said (`hardcover`, a year, or null). For books Hardcover hasn't an exact day for.
 */
export async function releaseFromOtherCatalogues(title: string, author: string | null | undefined, hardcover: string | null): Promise<ReleaseLookup> {
  const t = forSearch(title);
  const a = forSearch(author ?? '');
  if (!t) return 'none';
  const [gb, ol] = await Promise.all([googleBooksRelease(t, a), openLibraryRelease(t, a)]);
  const found = [hardcover, typeof gb === 'object' ? gb.date : null, typeof ol === 'object' ? ol.date : null].reduce<string | null>((best, d) => betterReleaseDate(best, d), null);
  if (found) return { date: found };
  return gb === 'none' || ol === 'none' ? 'none' : 'failed';
}

/** The Open Library work for a title and author, found by search: its key, or null. */
async function openLibraryWorkKey(title: string, author: string, signal?: AbortSignal): Promise<string | null> {
  const params = new URLSearchParams({ title: shortTitle(title), limit: '5', fields: 'key,title,author_name' });
  if (author) params.set('author', author.split(',')[0]);
  const res = await fetch(`https://openlibrary.org/search.json?${params}`, { signal });
  if (!res.ok) return null;
  const json = (await res.json()) as { docs?: { key?: string; title?: string; author_name?: string[] }[] };
  const hit = json.docs?.find((d) => d.key?.startsWith('/works/') && sameBook({ title: d.title, authors: d.author_name }, title, author.split(',')[0]));
  return hit?.key ?? null;
}

/**
 * The synopsis of a book in a library: its Open Library work's blurb (from its own key, or found by
 * title and author), else Google Books'. Null if none is found; throws only when aborted.
 */
export async function librarySynopsis(book: { title: string; author: string; source_key: string | null }, signal?: AbortSignal): Promise<string | null> {
  const attempt = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      return null;
    }
  };
  const key = book.source_key?.startsWith('/works/') ? book.source_key : await attempt(() => openLibraryWorkKey(book.title, book.author, signal));
  const fromOpenLibrary = key ? (await attempt(() => openLibraryWork(key, signal)))?.description : null;
  return fromOpenLibrary || (await attempt(() => googleDescription(book.title, book.author, signal)));
}
