// Blind date with a book: a wrapped book with only a few clues on it. The rules, with no network or
// screen in them, so they're tested (tests/blindDate.test.js). useBlindDate.ts keeps the day's books.
import { traitIdsOf, type BookFacts } from './bookFacts';
import type { DiscoverResult } from './discover';
import { kindOf, labelOf, lengthId } from './traits';

/** How many times a day you can ask for a different book, after the first. */
export const REFRESHES = 10;
const CLUES = 4;
/** How many books from earlier days to remember, so they don't come straight back. */
const REMEMBERED = 80;

/** What's written on the paper. Never anything from the catalogue in its own words, which could name names. */
export type Clues = { note: string[]; audience: string | null; length: string | null };
export type DateBook = { key: string; result: DiscoverResult; clues: Clues; revealed: boolean };
export type DateDay = {
  day: string;
  /** Which of the day's books is on show. */
  at: number;
  books: DateBook[];
  /** Keys from earlier days. */
  past: string[];
};
/** A book that could be wrapped, best suited first. `seen`: it's on one of Discover's shelves just now. */
export type DateOption = { key: string; result: DiscoverResult; facts: BookFacts; seen: boolean };

/** True of the book, but it would spoil the story. */
const SPOILERS = new Set(['trope:secret-identity', 'trope:hidden-royalty', 'trope:secret-baby', 'trope:amnesia', 'trope:redemption-arc', 'trope:love-triangle']);
const LENGTHS: Record<string, string> = { 'length:short': 'Short read', 'length:medium': 'Medium read', 'length:long': 'Long read' };

export function cluesOf(facts: BookFacts): Clues {
  const ids = traitIdsOf(facts).filter((id) => !SPOILERS.has(id));
  const of = (kind: string) => ids.filter((id) => kindOf(id) === kind);
  const [genres, subgenres, tropes, moods, dynamics] = ['genre', 'subgenre', 'trope', 'mood', 'dynamic'].map(of);
  // One of each kind first, so the note says a little about everything.
  const order = [genres[0], subgenres[0], tropes[0], moods[0], dynamics[0], tropes[1], moods[1], subgenres[1], genres[1]].filter((id): id is string => !!id);
  const note = order.slice(0, CLUES).map(labelOf);
  if (facts.spice && facts.spice.level > 0) note.push(`Spice ${facts.spice.level} of 5`);
  const audience = of('audience')[0];
  const length = lengthId(facts.pages);
  return { note, audience: audience ? labelOf(audience) : null, length: length ? (LENGTHS[length] ?? null) : null };
}

/** The next book to wrap: one that suits you, not one of today's, and best of all one you haven't just seen on a shelf. */
export function chooseDate(options: DateOption[], day: DateDay, random: () => number = Math.random): DateBook | null {
  const today = new Set(day.books.map((b) => b.key));
  const past = new Set(day.past);
  const left = options
    // Not the middle of a series: nobody wants to be set up with book four.
    .filter((o) => !today.has(o.key) && !((o.result.seriesPosition ?? 1) > 1))
    .map((o) => ({ o, clues: cluesOf(o.facts) }));
  const telling = left.filter((x) => x.clues.note.length >= 3);
  const from = telling.length ? telling : left.filter((x) => x.clues.note.length >= 2);
  const fresh = from.filter((x) => !past.has(x.o.key));
  const unseen = fresh.filter((x) => !x.o.seen);
  const best = (unseen.length ? unseen : fresh.length ? fresh : from).slice(0, 30);
  const chosen = best[Math.min(best.length - 1, Math.floor(random() * best.length))];
  return chosen ? { key: chosen.o.key, result: chosen.o.result, clues: chosen.clues, revealed: false } : null;
}

export const refreshesLeft = (d: DateDay) => Math.max(0, REFRESHES - Math.max(0, d.books.length - 1));

/** The day as it stands: yesterday's books are put away and the count starts again. */
export const onDay = (d: DateDay, today: string): DateDay =>
  d.day === today ? d : { day: today, at: 0, books: [], past: [...d.books.map((b) => b.key), ...d.past].slice(0, REMEMBERED) };

export const withBook = (d: DateDay, b: DateBook): DateDay => ({ ...d, books: [...d.books, b], at: d.books.length });
/** Round to the next (or the one before) of the day's books. */
export const step = (d: DateDay, by: 1 | -1): DateDay => (d.books.length ? { ...d, at: (d.at + by + d.books.length) % d.books.length } : d);
export const reveal = (d: DateDay): DateDay => ({ ...d, books: d.books.map((b, i) => (i === d.at ? { ...b, revealed: true } : b)) });

/** What was saved on the device, or a blank day if there's nothing (or nothing readable) there. */
export function readDay(raw: string | null, today: string): DateDay {
  const blank: DateDay = { day: today, at: 0, books: [], past: [] };
  try {
    const d = raw ? (JSON.parse(raw) as DateDay) : null;
    if (!d || typeof d.day !== 'string' || !Array.isArray(d.books) || !Array.isArray(d.past) || !d.books.every((b) => b?.key && b.result?.title && Array.isArray(b.clues?.note))) return blank;
    return onDay({ ...d, at: d.books[d.at] ? d.at : 0 }, today);
  } catch {
    return blank;
  }
}
