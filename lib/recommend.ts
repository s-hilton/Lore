// Which books to suggest, and why. All worked out on the device from your own books: no AI and nothing to
// pay for. Pure: no network, so it's tested (tests/recommend.test.js).
//
// Every book you've read, rated, given up on or set aside says something about its author and its traits.
// Those add up to a taste (buildTaste); each book you haven't read is scored against it (score), and the
// strongest reasons are kept to show you.
import { traitIdsOf, type BookFacts } from './bookFacts';
import { catalogKey, kindOf, labelOf, traitById, traitsFromSubjects } from './traits';
import type { Book } from './types';

export type Preferences = {
  likes: string[];
  avoids: string[];
  authors: string[];
  include_finished: boolean;
  include_dnf: boolean;
};
export const NO_PREFERENCES: Preferences = { likes: [], avoids: [], authors: [], include_finished: false, include_dnf: false };

export type Dismissed = { book_key: string; title: string; author: string; reason: 'hidden' | 'not_interested'; traits: string[]; created_at?: string };

type LibraryBook = Pick<Book, 'title' | 'author' | 'status' | 'rating' | 'spice' | 'genre' | 'tagIds' | 'finished_on' | 'created_at' | 'total_pages' | 'source_key'>;

/** A book that could be suggested. */
export type Candidate = { key: string; title: string; author: string; facts: BookFacts; popularity: number; rating: number | null; ratingCount: number };

/** What one of your books says about your taste, from about -1 (hated it) to 1 (loved it). */
export function weightOf(b: Pick<Book, 'status' | 'rating'>): number {
  if (b.rating != null) return b.status === 'dnf' ? Math.min(-0.3, (b.rating - 3) / 2) : (b.rating - 2.75) / 2.25;
  if (b.status === 'dnf') return -0.6;
  if (b.status === 'read') return 0.25;
  return 0.15; // on your TBR, being read, or on a bookcase of your own: you were drawn to it
}

/** The one name an author goes by in the catalogue's keys: "Sarah J. Maas" → "sarah j maas". */
export const authorId = (author: string) =>
  (author.split(/,|;|\s+&\s+|\s+and\s+/i)[0] ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const firstAuthor = (author: string) => (author.split(/,|;|\s+&\s+|\s+and\s+/i)[0] ?? '').trim();

export type Taste = {
  /** How much you like each trait: above 0 likes, below 0 not. */
  traits: Map<string, number>;
  authors: Map<string, { name: string; score: number; books: number }>;
  /** The spice you tend to enjoy, once there's enough to tell. */
  spice: number | null;
  /** How many books it's built from. */
  books: number;
  preferences: Preferences;
};

/** The traits of a book of yours: what the catalogue knows, and your own genre and tags for it (which stay with you). */
export function traitsOfYours(b: LibraryBook, facts: BookFacts | undefined, tagNames: Map<string, string>): string[] {
  const own = [b.genre, ...b.tagIds.map((t) => tagNames.get(t))].filter((x): x is string => !!x);
  return [...new Set([...(facts ? traitIdsOf(facts) : []), ...traitsFromSubjects(own)])];
}

/** Traits that describe what a book is like to read; a content warning or audience isn't something to love a book for. */
const TASTE_KINDS = new Set(['genre', 'subgenre', 'trope', 'mood', 'dynamic']);
/** The more particular a trait, the more it says: sharing "Fated mates" means more than sharing "Romance". */
const KIND_WEIGHT: Record<string, number> = { genre: 0.7, subgenre: 1, trope: 1.1, mood: 0.7, dynamic: 0.9 };

export function buildTaste(books: LibraryBook[], factsFor: (b: LibraryBook) => BookFacts | undefined, tagNames: Map<string, string>, dismissed: Dismissed[], preferences: Preferences): Taste {
  const sums = new Map<string, { w: number; n: number }>();
  const authors = new Map<string, { name: string; w: number; n: number }>();
  const spices: [number, number][] = [];
  const note = (id: string, w: number, n = 1) => {
    if (!TASTE_KINDS.has(kindOf(id))) return;
    const s = sums.get(id) ?? { w: 0, n: 0 };
    sums.set(id, { w: s.w + w, n: s.n + n });
  };
  const noteAuthor = (name: string, w: number) => {
    const id = authorId(name);
    if (!id) return;
    const a = authors.get(id) ?? { name: firstAuthor(name), w: 0, n: 0 };
    authors.set(id, { ...a, w: a.w + w, n: a.n + 1 });
  };
  for (const b of books) {
    const w = weightOf(b);
    for (const id of traitsOfYours(b, factsFor(b), tagNames)) note(id, w);
    noteAuthor(b.author, w);
    if (w > 0.2 && b.spice != null) spices.push([b.spice, w]);
  }
  for (const d of dismissed) {
    if (d.reason !== 'not_interested') continue;
    for (const id of d.traits) note(id, -0.35);
    noteAuthor(d.author, -0.5);
  }
  // What you told us you like counts as much as a few loved books, so it matters most while there's little else.
  for (const id of preferences.likes) note(id, 2.4, 2);
  for (const name of preferences.authors) {
    const id = authorId(name);
    const a = authors.get(id) ?? { name, w: 0, n: 0 };
    if (id) authors.set(id, { ...a, w: a.w + 2, n: a.n + 1 });
  }
  // An average pulled towards nothing until there are a few books behind it, and stronger the more there are.
  const settle = (w: number, n: number) => (w / (n + 2)) * Math.min(1.6, 0.8 + Math.log10(1 + n));
  const spiceWeight = spices.reduce((s, [, w]) => s + w, 0);
  return {
    traits: new Map([...sums].map(([id, s]) => [id, settle(s.w, s.n)])),
    authors: new Map([...authors].map(([id, a]) => [id, { name: a.name, score: a.w / (a.n + 1), books: a.n }])),
    spice: spices.length >= 3 ? spices.reduce((s, [v, w]) => s + v * w, 0) / spiceWeight : null,
    books: books.length,
    preferences,
  };
}

/** The traits you like most, strongest first. */
export const topTraits = (t: Taste, n: number) =>
  [...t.traits].filter(([id, w]) => w > 0.05 && !t.preferences.avoids.includes(id)).sort((a, b) => b[1] * (KIND_WEIGHT[kindOf(b[0])] ?? 1) - a[1] * (KIND_WEIGHT[kindOf(a[0])] ?? 1)).slice(0, n).map(([id]) => id);

/** Your favourite authors: those you named, and those whose books you've rated well. */
export const topAuthors = (t: Taste, n: number) =>
  [...t.authors.values()].filter((a) => a.score > 0.3).sort((a, b) => b.score * Math.log2(2 + b.books) - a.score * Math.log2(2 + a.books) || a.name.localeCompare(b.name)).slice(0, n);

export type Scored<C extends Candidate = Candidate> = { book: C; score: number; reasons: string[] };

const join = (words: string[]) => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** How well a book suits you, and the strongest reasons why, in words. */
export function score<C extends Candidate>(c: C, taste: Taste): Scored<C> {
  const pulls = traitIdsOf(c.facts)
    .map((id) => ({ id, w: (taste.traits.get(id) ?? 0) * (KIND_WEIGHT[kindOf(id)] ?? 0) * (c.facts.facts.get(id)?.standing === 'confirmed' ? 1.2 : 1) }))
    .filter((x) => x.w !== 0)
    .sort((a, b) => b.w - a.w);
  // Divided gently, so a book with thirty tags doesn't win just by having them.
  let total = pulls.reduce((s, x) => s + x.w, 0) / Math.sqrt(Math.max(4, pulls.length));
  const author = taste.authors.get(authorId(c.author));
  if (author) total += author.score * 0.9;
  if (taste.spice != null && c.facts.spice) total -= Math.max(0, Math.abs(c.facts.spice.level - taste.spice) - 1) * 0.12;
  // Readers' ratings, pulled towards the middle until there are a few; and a nudge for widely read books.
  if (c.rating != null) total += ((c.rating - 3) * c.ratingCount) / (c.ratingCount + 3) / 5;
  total += Math.min(0.15, Math.log10(1 + c.popularity) * 0.04);

  const reasons: string[] = [];
  if (author && author.score > 0.3) {
    const named = taste.preferences.authors.some((a) => authorId(a) === authorId(c.author));
    reasons.push(named ? `By ${author.name}, one of your favorite authors` : `By ${author.name}, whose books you’ve enjoyed`);
  }
  const liked = pulls.filter((x) => x.w > 0.08).slice(0, 3).map((x) => x.id);
  if (liked.length) {
    const picked = liked.filter((id) => taste.preferences.likes.includes(id));
    reasons.push(picked.length === liked.length ? `Matches what you like: ${join(liked.map(labelOf))}` : `You enjoy ${join(liked.map(labelOf))}`);
  }
  if (c.rating != null && c.rating >= 4 && c.ratingCount >= 2) reasons.push(`Rated ${c.rating.toFixed(1)} by ${c.ratingCount} Lore readers`);
  return { book: c, score: total, reasons };
}

/** How alike two books are, 0 to 1: what they share, with particular traits counting for more. */
export function likeness(a: string[], b: string[]): { score: number; shared: string[] } {
  const w = (id: string) => (TASTE_KINDS.has(kindOf(id)) ? (KIND_WEIGHT[kindOf(id)] ?? 0) : 0);
  const inB = new Set(b);
  const shared = a.filter((id) => inB.has(id) && w(id) > 0);
  const both = shared.reduce((s, id) => s + w(id), 0);
  const all = [...new Set([...a, ...b])].reduce((s, id) => s + w(id), 0);
  return { score: all ? both / all : 0, shared: shared.sort((x, y) => w(y) - w(x)) };
}

/** Whether a book can be suggested at all: not one you have (unless you asked for those), dismissed, or with something you avoid. */
export function makeAllowed(books: LibraryBook[], dismissed: Dismissed[], preferences: Preferences) {
  const blocked = new Set(dismissed.map((d) => d.book_key));
  for (const b of books) {
    if (b.status === 'read' && preferences.include_finished) continue;
    if (b.status === 'dnf' && preferences.include_dnf) continue;
    const key = catalogKey(b.title, b.author);
    if (key) blocked.add(key);
    if (b.source_key) blocked.add(b.source_key);
  }
  return (c: { key: string; sourceKey?: string | null; facts: BookFacts }) =>
    !blocked.has(c.key) &&
    !(c.sourceKey && blocked.has(c.sourceKey)) &&
    !preferences.avoids.some((id) => c.facts.raised.has(id) || (c.facts.facts.has(id) && c.facts.facts.get(id)!.standing !== 'disputed'));
}

/** The best `n`, at most `perAuthor` by any one author so a shelf isn't all one name. */
export function pick<C extends Candidate>(scored: Scored<C>[], n: number, perAuthor = 2): Scored<C>[] {
  const by = new Map<string, number>();
  const seen = new Set<string>();
  const out: Scored<C>[] = [];
  for (const s of [...scored].sort((a, b) => b.score - a.score || a.book.key.localeCompare(b.book.key))) {
    const a = authorId(s.book.author);
    if (seen.has(s.book.key) || (by.get(a) ?? 0) >= perAuthor) continue;
    seen.add(s.book.key);
    by.set(a, (by.get(a) ?? 0) + 1);
    out.push(s);
    if (out.length === n) break;
  }
  return out;
}

/** Books to build "Because you read…" on: ones you loved and we know something about, latest first, by different authors. */
export function seedBooks(books: LibraryBook[], factsFor: (b: LibraryBook) => BookFacts | undefined, tagNames: Map<string, string>, n: number): { book: LibraryBook; traits: string[] }[] {
  const seen = new Set<string>();
  return books
    .filter((b) => b.status === 'read' && (b.rating == null ? false : b.rating >= 4))
    .sort((a, b) => (b.finished_on ?? b.created_at).localeCompare(a.finished_on ?? a.created_at) || (b.rating ?? 0) - (a.rating ?? 0))
    .map((book) => ({ book, traits: traitsOfYours(book, factsFor(book), tagNames).filter((id) => TASTE_KINDS.has(kindOf(id))) }))
    .filter((s) => {
      const a = authorId(s.book.author);
      // One genre alone would match half the catalogue.
      if (s.traits.length < 2 || seen.has(a)) return false;
      seen.add(a);
      return true;
    })
    .slice(0, n);
}

/** Books like one you loved. */
export function becauseYouRead<C extends Candidate>(seed: { book: LibraryBook; traits: string[] }, candidates: C[], taste: Taste, n: number): Scored<C>[] {
  const own = authorId(seed.book.author);
  const scored = candidates.flatMap((c) => {
    if (authorId(c.author) === own) return []; // those are under "More from your favorite authors"
    const like = likeness(seed.traits, traitIdsOf(c.facts));
    if (like.shared.length < 2 || like.score < 0.12) return [];
    const s = score(c, taste);
    return [{ book: c, score: like.score * 2 + s.score * 0.5, reasons: [`Shares ${join(like.shared.slice(0, 3).map(labelOf))} with ${seed.book.title}`, ...s.reasons.filter((r) => r.startsWith('By ') || r.startsWith('Rated '))] }];
  });
  return pick(scored, n, 1);
}

export const isRomantic = (ids: string[]) => ids.some((id) => /romance|romantasy|lovers|love|mates|marriage|smut|erotic/i.test(traitById(id)?.id ?? ''));
