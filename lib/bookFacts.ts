// What's known about a book, and how sure anyone is of it; and whether a book passes a set of filters.
// Pure: no network, so it's all tested (tests/filter.test.js).
import { kindOf, lengthId, traitById, traitsFromBlurb, traitsFromSubjects, type TraitKind } from './traits';

/** A book in the shared catalogue, as the database gives it (catalog_json()). */
export type CatalogBook = {
  key: string;
  title: string;
  author: string;
  source_key: string | null;
  cover_url: string | null;
  total_pages: number | null;
  release_date: string | null;
  description: string | null;
  subjects: string[];
  series: string | null;
  series_position: number | null;
  popularity: number;
  source_spice: number | null;
  source_spice_from: 'readark' | 'ai' | null;
  readark_id: number | null;
  rating_avg: number | null;
  rating_count: number;
  spice_avg: number | null;
  spice_count: number;
  /** [trait id, a catalogue says so, readers for, readers against] */
  traits: [string, boolean, number, number][];
};

/**
 * How sure we are of something about a book:
 * confirmed: at least two readers say so, and at least twice as many as disagree;
 * reported: a reader says so, but not enough yet to be sure;
 * listed: only a catalogue (or a book's blurb) says so, and no reader has checked;
 * disputed: as many readers disagree as agree, or more.
 */
export type Standing = 'confirmed' | 'reported' | 'listed' | 'disputed';
export const CONFIRMED_BY = 2;

export function standingOf(catalogue: boolean, yes: number, no: number): Standing {
  if (yes >= CONFIRMED_BY && yes >= no * 2) return 'confirmed';
  if (yes > no) return 'reported';
  if (catalogue && yes === no) return 'listed';
  return 'disputed';
}

export const STANDING_LABEL: Record<Standing, string> = {
  confirmed: 'Confirmed by readers',
  reported: 'Reported, not confirmed yet',
  listed: 'From catalogues, not checked by readers',
  disputed: 'Readers disagree',
};

export type Fact = { id: string; standing: Standing; yes: number; no: number };

export type BookFacts = {
  facts: Map<string, Fact>;
  /** Content warnings anyone has raised, even if disputed: enough to leave a book out by. */
  raised: Set<string>;
  /** Spice from readers' reports, else Readark, else an estimate; null when nobody has said. */
  spice: { level: number; from: 'readers' | 'readark' | 'ai' | 'yours'; count: number } | null;
  pages: number | null;
};

export type FactSource = {
  subjects?: string[];
  description?: string | null;
  pages?: number | null;
  /** The catalogue's own headings that aren't one of our traits: "Pirates". */
  tags?: string[];
  /** Spice you gave it, or that a lookup has just found. */
  spice?: { level: number; from: 'readark' | 'ai' | 'yours' } | null;
  catalog?: CatalogBook | null;
};

/** Everything known about a book, from the catalogues and from readers together. */
export function factsOf(s: FactSource): BookFacts {
  const c = s.catalog;
  const facts = new Map<string, Fact>();
  const listed = [...traitsFromSubjects([...(s.subjects ?? []), ...(c?.subjects ?? [])]), ...traitsFromBlurb(s.description ?? c?.description)];
  for (const id of listed) facts.set(id, { id, standing: 'listed', yes: 0, no: 0 });
  for (const [id, catalogue, yes, no] of c?.traits ?? []) facts.set(id, { id, yes, no, standing: standingOf(catalogue || facts.has(id), yes, no) });
  const raised = new Set([...facts.values()].filter((f) => kindOf(f.id) === 'warning' && (f.yes > 0 || f.standing !== 'disputed' || listed.includes(f.id))).map((f) => f.id));
  for (const [id, catalogue] of c?.traits ?? []) if (catalogue && kindOf(id) === 'warning') raised.add(id);
  for (const t of s.tags ?? []) facts.set(`tag:${t}`, { id: `tag:${t}`, standing: 'listed', yes: 0, no: 0 });

  const spice: BookFacts['spice'] =
    s.spice?.from === 'yours'
      ? { ...s.spice, count: 0 }
      : c?.spice_avg != null
        ? { level: Math.round(Number(c.spice_avg)), from: 'readers', count: c.spice_count }
        : s.spice
          ? { ...s.spice, count: 0 }
          : c?.source_spice != null
            ? { level: c.source_spice, from: c.source_spice_from ?? 'ai', count: 0 }
            : null;
  const sure: Standing = spice?.from === 'yours' || (spice?.from === 'readers' && spice.count >= CONFIRMED_BY) ? 'confirmed' : spice?.from === 'readers' ? 'reported' : 'listed';
  const spiceId = spice ? `spice:${spice.level}` : 'spice:unrated';
  facts.set(spiceId, { id: spiceId, standing: sure, yes: 0, no: 0 });
  const pages = s.pages ?? c?.total_pages ?? null;
  const length = lengthId(pages);
  // A page count is what the catalogues are for: nobody needs to confirm it.
  if (length) facts.set(length, { id: length, standing: 'confirmed', yes: 0, no: 0 });
  return { facts, raised, spice, pages };
}

/** What a book is like, leaving out anything readers have outvoted. */
export const traitIdsOf = (f: BookFacts) => [...f.facts.values()].filter((x) => x.standing !== 'disputed' && traitById(x.id)).map((x) => x.id);

/** Whether anything at all is known of a kind ("mood"): no content warnings listed isn't the same as none. */
export const knows = (f: BookFacts, kind: string) => [...f.facts.values()].some((x) => kindOf(x.id) === kind && x.standing !== 'disputed' && x.id !== 'spice:unrated');

// ---- Filters ----

export type DiscoverFilter = {
  /** Ids a book should have: traits, 'spice:3', 'length:long', or a catalogue's heading ('tag:Pirates'). */
  include: string[];
  /** Ids a book mustn't have. */
  exclude: string[];
  /** Within one kind (two tropes, say): every one, or any of them. Different kinds must always all match. */
  match: 'all' | 'any';
  /** Only count what readers have confirmed. */
  confirmedOnly: boolean;
  /** Also show books nothing is known about yet for something you picked. */
  includeUnknown: boolean;
  hideOwned: boolean;
};

export const NO_FILTER: DiscoverFilter = { include: [], exclude: [], match: 'all', confirmedOnly: false, includeUnknown: false, hideOwned: false };
export const filterCount = (f: DiscoverFilter) => f.include.length + f.exclude.length + Number(f.confirmedOnly) + Number(f.hideOwned) + Number(f.includeUnknown);

/** Kinds a book has only one of, so picking two always means either. */
const ONE_OF = new Set<string>(['spice', 'length', 'audience', 'series'] satisfies (TraitKind | 'spice' | 'length')[]);

/** 'yes'; 'unknown' when it's only missing because nothing is known about a kind you picked; or 'no'. */
export function matchBook(b: BookFacts, f: DiscoverFilter): 'yes' | 'unknown' | 'no' {
  const has = (id: string) => {
    const x = b.facts.get(id);
    return !!x && (f.confirmedOnly ? x.standing === 'confirmed' : x.standing !== 'disputed') ;
  };
  // Leaving out goes by the least hint, not only by what's confirmed.
  if (f.exclude.some((id) => b.raised.has(id) || (b.facts.has(id) && b.facts.get(id)!.standing !== 'disputed'))) return 'no';
  let unknown = false;
  const kinds = new Map<string, string[]>();
  for (const id of f.include) kinds.set(kindOf(id), [...(kinds.get(kindOf(id)) ?? []), id]);
  for (const [kind, ids] of kinds) {
    if (f.match === 'any' || ONE_OF.has(kind) ? ids.some(has) : ids.every(has)) continue;
    if (kind !== 'tag' && !knows(b, kind)) unknown = true;
    else return 'no';
  }
  return unknown ? 'unknown' : 'yes';
}

/** Tapping a filter goes round: include it, leave it out, back to neither. */
export function cycle(f: DiscoverFilter, id: string): DiscoverFilter {
  const include = f.include.filter((x) => x !== id);
  const exclude = f.exclude.filter((x) => x !== id);
  if (f.include.includes(id)) return { ...f, include, exclude: [...exclude, id] };
  if (f.exclude.includes(id)) return { ...f, include, exclude };
  return { ...f, include: [...include, id], exclude };
}

/** A filter saved a while ago (or by a newer version of the app), made safe to use. */
export function readFilter(raw: unknown): DiscoverFilter {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ids = (v: unknown) =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && (!!traitById(x) || /^(spice:([0-5]|unrated)|length:(short|medium|long)|tag:.{1,60})$/.test(x))))].slice(0, 100) : [];
  const include = ids(r.include);
  return {
    include,
    exclude: ids(r.exclude).filter((x) => !include.includes(x)),
    match: r.match === 'any' ? 'any' : 'all',
    confirmedOnly: r.confirmedOnly === true,
    includeUnknown: r.includeUnknown === true,
    hideOwned: r.hideOwned === true,
  };
}
