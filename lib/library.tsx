// Loads the signed-in user's library, books and tags, and exposes every change
// the app makes to them. Updates are applied locally after Supabase accepts them.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';

import { useAuth } from './auth';
import { resolveDesign, type Design } from './design';
import { cachedCovers } from './coverCache';
import { duplicateGroups, duplicateKey, planMerge } from './duplicates';
import { findSpice, spiceInFlight, spicePatch } from './spice';
import { loggedToday } from './streak';
import { supabase } from './supabase';
import type { Book, BookStatus, Library, Tag } from './types';

export type BookInput = Partial<Omit<Book, 'id' | 'created_at' | 'tagIds'>> & { title: string };

type LibraryState = {
  isLoading: boolean;
  error: string | null;
  library: Library | null;
  design: Design;
  books: Book[];
  tags: Tag[];
  /** Every book you're reading (they all live on the podium). */
  readingBooks: Book[];
  /** The one resting open on the podium; the rest float above it. */
  currentBook: Book | null;
  settleBook: (id: string) => Promise<void>;
  reload: () => Promise<void>;
  createLibrary: (name: string, design: Design) => Promise<Library>;
  /** Renames your library, and your username to match (with a few digits if someone else has it). */
  renameLibrary: (name: string) => Promise<Library>;
  updateLibrary: (patch: Partial<Pick<Library, 'custom_shelf_name' | 'custom_shelf_name_2' | 'custom_shelf_name_3' | 'tour_seen_at'>>) => Promise<void>;
  updateDesign: (change: (d: Design) => Design) => Promise<void>;
  addBook: (input: BookInput, tagIds?: string[]) => Promise<Book>;
  updateBook: (id: string, patch: Partial<BookInput>) => Promise<void>;
  setBookTags: (id: string, tagIds: string[]) => Promise<void>;
  deleteBook: (id: string) => Promise<void>;
  /** Puts a book on Currently Reading, starting today unless `startedOn` says another day. */
  startReading: (id: string, startedOn?: string | null) => Promise<void>;
  setStatus: (id: string, status: Exclude<BookStatus, 'reading'>, finishedOn?: string | null) => Promise<void>;
  createTag: (name: string) => Promise<Tag>;
  /**
   * Adds many books at once (an import), each with tags named in `tagNames`; tags that don't exist yet are created.
   * Saves in batches and reports how many are saved so far. If a batch fails, the books before it stay saved.
   */
  importBooks: (items: { input: BookInput; tagNames: string[] }[], onProgress?: (saved: number) => void) => Promise<Book[]>;
  /** Fills in many books' finish and start dates at once, from an import (one request per distinct date). */
  setImportDates: (dates: { id: string; finished_on?: string; started_on?: string }[]) => Promise<void>;
  deleteTag: (id: string) => Promise<void>;
};

const Ctx = createContext<LibraryState | null>(null);

export const BOOK_COLUMNS =
  'id,title,author,edition,status,spice,spice_source,spice_checked_at,genre,rating,owned,signed,signed_where,multiple_copies,copy_count,copy_links,started_on,finished_on,total_pages,progress_page,progress_percent,progress_minutes,progress_time_kind,total_minutes,progress_updated_at,cover_url,cover_checked_at,source_key,release_date,release_manual,release_checked_at,release_noticed_at,release_popped,series,series_position,series_checked_at,sequel_awaited_at,sequel_checked_at,sequel_found,created_at,book_tags(tag_id)';

export type BookRow = Omit<Book, 'tagIds'> & { book_tags?: { tag_id: string }[] };
export const toBook = ({ book_tags, ...row }: BookRow): Book => ({
  ...row,
  progress_percent: row.progress_percent == null ? null : Number(row.progress_percent),
  rating: row.rating == null ? null : Number(row.rating), // numeric columns arrive as strings
  series_position: row.series_position == null ? null : Number(row.series_position),
  tagIds: (book_tags ?? []).map((t) => t.tag_id),
});

function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(error.message);
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function fetchAll(userId: string) {
  const [lib, bk, tg] = await Promise.all([
    // Only your own: friends can read each other's libraries too (see the friends migration).
    supabase.from('libraries').select('*').eq('user_id', userId).maybeSingle(),
    supabase.from('books').select(BOOK_COLUMNS).eq('user_id', userId).order('created_at'),
    supabase.from('tags').select('id,name').eq('user_id', userId).order('name'),
  ]);
  fail(lib.error);
  fail(bk.error);
  fail(tg.error);
  return {
    userId,
    library: lib.data as Library | null,
    books: (bk.data as BookRow[]).map(toBook),
    tags: tg.data as Tag[],
  };
}

export function LibraryProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [data, setData] = useState<{ userId: string; library: Library | null; books: Book[]; tags: Tag[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Everything below belongs to the signed-in user; data for anyone else is ignored.
  const mine = data && data.userId === userId ? data : null;
  const isLoading = !!userId && !mine && !error;
  const library = mine?.library ?? null;
  const books = useMemo(() => mine?.books ?? [], [mine]);
  const tags = useMemo(() => mine?.tags ?? [], [mine]);

  const update = useCallback(
    (fn: (d: { library: Library | null; books: Book[]; tags: Tag[] }) => Partial<{ library: Library | null; books: Book[]; tags: Tag[] }>) =>
      setData((d) => (d ? { ...d, ...fn(d) } : d)),
    []
  );
  const setLibrary = useCallback((fn: (l: Library | null) => Library | null) => update((d) => ({ library: fn(d.library) })), [update]);
  const setBooks = useCallback((fn: (b: Book[]) => Book[]) => update((d) => ({ books: fn(d.books) })), [update]);
  const setTags = useCallback((fn: (t: Tag[]) => Tag[]) => update((d) => ({ tags: fn(d.tags) })), [update]);

  const reload = useCallback(async () => {
    if (!userId) return;
    try {
      setData(await fetchAll(userId));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchAll(userId)
      .then((d) => !cancelled && (setData(d), setError(null)))
      .catch((e) => !cancelled && setError((e as Error).message));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const design = useMemo(() => resolveDesign(library?.design), [library?.design]);
  const readingBooks = useMemo(
    () => books.filter((b) => b.status === 'reading').sort((a, b) => (b.progress_updated_at ?? b.created_at).localeCompare(a.progress_updated_at ?? a.created_at)),
    [books]
  );

  const patchLibrary = useCallback(async (patch: Partial<Library>) => {
    const { data, error } = await supabase.from('libraries').update(patch).eq('user_id', userId!).select('*').single();
    fail(error);
    setLibrary(() => data as Library);
  }, [userId, setLibrary]);

  const updateBook = useCallback(async (id: string, patch: Partial<BookInput>) => {
    const { data, error } = await supabase.from('books').update(patch).eq('id', id).select(BOOK_COLUMNS).single();
    fail(error);
    const book = toBook(data as BookRow);
    setBooks((all) => all.map((b) => (b.id === book.id ? book : b)));
  }, [setBooks]);

  /**
   * Today counts towards the reading streak (lib/streak.ts). Saved in the background: if it can't
   * be, the progress you logged still stands.
   */
  const logReadingDay = useCallback(() => {
    const patch = loggedToday(library, today());
    if (patch) patchLibrary(patch).catch(() => {});
  }, [library, patchLibrary]);

  /** Saves a change to a book; logging progress on a book you're reading counts as reading today. */
  const updateBookLogged = useCallback(
    async (id: string, patch: Partial<BookInput>) => {
      const reading = books.find((b) => b.id === id)?.status === 'reading';
      await updateBook(id, patch);
      if (patch.progress_updated_at && reading) logReadingDay();
    },
    [books, updateBook, logReadingDay]
  );

  /** Looks up a new book's spice straight away (rather than waiting its turn in the background finder). */
  const fillSpice = useCallback(
    (book: Book) => {
      if (spiceInFlight.has(book.id)) return;
      spiceInFlight.add(book.id);
      findSpice(book.title, book.author)
        .then(async (found) => {
          const patch = spicePatch(found);
          if (!patch) return;
          const { data } = await supabase.from('books').update(patch).eq('id', book.id).is('spice', null).select(BOOK_COLUMNS).maybeSingle();
          if (data) setBooks((all) => all.map((b) => (b.id === book.id ? toBook(data as BookRow) : b)));
        })
        .catch(() => {})
        .finally(() => spiceInFlight.delete(book.id));
    },
    [setBooks],
  );

  /** Merges copies of one book on one bookcase into a single book (see lib/duplicates.ts). */
  const podiumId = library?.current_book_id ?? null;
  const mergeCopies = useCallback(async (group: Book[]) => {
    const { keep, drop, patch, tagIds } = planMerge(group, podiumId);
    const added = tagIds.filter((t) => !keep.tagIds.includes(t));
    if (Object.keys(patch).length) {
      const { error } = await supabase.from('books').update(patch).eq('id', keep.id);
      fail(error);
    }
    // Move the tags over before the copies go, since deleting a book deletes its tags.
    if (added.length) fail((await supabase.from('book_tags').upsert(added.map((tag_id) => ({ book_id: keep.id, tag_id })), { ignoreDuplicates: true })).error);
    if (podiumId && drop.some((b) => b.id === podiumId)) await supabase.from('libraries').update({ current_book_id: keep.id }).eq('user_id', userId!);
    fail((await supabase.from('books').delete().in('id', drop.map((b) => b.id))).error);
    const gone = new Set(drop.map((b) => b.id));
    setBooks((all) => all.filter((b) => !gone.has(b.id)).map((b) => (b.id === keep.id ? { ...b, ...patch, tagIds } : b)));
    if (podiumId && gone.has(podiumId)) setLibrary((l) => (l ? { ...l, current_book_id: keep.id } : l));
    return { ...keep, ...patch, tagIds };
  }, [podiumId, userId, setBooks, setLibrary]);

  // A book may sit on different bookcases, but never twice on one: whenever copies turn up together
  // (from an import, a move or an edit), they're merged automatically.
  const merging = useRef(false);
  const groups = useMemo(() => duplicateGroups(books), [books]);
  useEffect(() => {
    if (!groups.length || merging.current) return;
    merging.current = true;
    (async () => {
      for (const g of groups) await mergeCopies(g).catch(() => {}); // a failed merge is tried again next time
    })().finally(() => {
      merging.current = false;
    });
  }, [groups, mergeCopies]);

  const value: LibraryState = {
    isLoading,
    error,
    library,
    design,
    books,
    tags,
    readingBooks,
    currentBook: readingBooks.length === 1 ? readingBooks[0] : readingBooks.find((b) => b.id === library?.current_book_id) ?? null,

    async settleBook(id) {
      if (library?.current_book_id === id) return;
      const previous = library?.current_book_id ?? null;
      setLibrary((l) => (l ? { ...l, current_book_id: id } : l)); // settle immediately; save in the background
      try {
        await patchLibrary({ current_book_id: id });
      } catch (e) {
        setLibrary((l) => (l ? { ...l, current_book_id: previous } : l));
        throw e;
      }
    },
    reload,

    async createLibrary(name, d) {
      const { data, error } = await supabase.rpc('create_library', { p_name: name, p_design: d });
      fail(error);
      setData((d) => ({ books: [], tags: [], ...d, userId: userId!, library: data as Library }));
      return data as Library;
    },

    async renameLibrary(name) {
      const { data, error } = await supabase.rpc('rename_library', { p_name: name });
      fail(error);
      setLibrary(() => data as Library);
      return data as Library;
    },

    updateLibrary: (patch) => patchLibrary(patch),

    async updateDesign(change) {
      const next = change(design);
      setLibrary((l) => (l ? { ...l, design: next } : l)); // feels instant while saving
      try {
        await patchLibrary({ design: next });
      } catch (e) {
        setLibrary((l) => (l ? { ...l, design } : l));
        throw e;
      }
    },

    async addBook(input, tagIds = []) {
      // Already on this bookcase (and not a different edition)? Fill in that copy instead of adding another.
      const status = input.status ?? 'tbr';
      const key = duplicateKey({ title: input.title, author: input.author ?? '', edition: input.edition ?? null });
      const same = books.find((b) => b.status === status && duplicateKey(b) === key);
      if (same) {
        const patch: Partial<BookInput> = {};
        for (const k of ['cover_url', 'rating', 'spice', 'genre', 'total_pages', 'finished_on', 'source_key', 'release_date'] as const) {
          if (same[k] == null && input[k] != null) (patch as Record<string, unknown>)[k] = input[k];
        }
        if (input.owned && !same.owned) patch.owned = true;
        if (input.signed && !same.signed) Object.assign(patch, { signed: true, signed_where: input.signed_where ?? null });
        if (input.multiple_copies && !same.multiple_copies) Object.assign(patch, { multiple_copies: true, copy_count: input.copy_count ?? null, copy_links: input.copy_links ?? [] });
        if (Object.keys(patch).length) await updateBook(same.id, patch);
        const newTags = tagIds.filter((t) => !same.tagIds.includes(t));
        if (newTags.length) {
          fail((await supabase.from('book_tags').insert(newTags.map((tag_id) => ({ book_id: same.id, tag_id })))).error);
          setBooks((all) => all.map((b) => (b.id === same.id ? { ...b, tagIds: [...b.tagIds, ...newTags] } : b)));
        }
        return { ...same, ...patch, tagIds: [...same.tagIds, ...newTags] };
      }
      const { data, error } = await supabase.from('books').insert(input).select(BOOK_COLUMNS).single();
      fail(error);
      let book = toBook(data as BookRow);
      if (tagIds.length) {
        const res = await supabase.from('book_tags').insert(tagIds.map((tag_id) => ({ book_id: book.id, tag_id })));
        fail(res.error);
        book = { ...book, tagIds };
      }
      setBooks((all) => [...all, book]);
      if (book.spice == null) fillSpice(book);
      return book;
    },

    updateBook: updateBookLogged,

    async setBookTags(id, tagIds) {
      const book = books.find((b) => b.id === id);
      if (!book) return;
      const removed = book.tagIds.filter((t) => !tagIds.includes(t));
      const added = tagIds.filter((t) => !book.tagIds.includes(t));
      if (removed.length) fail((await supabase.from('book_tags').delete().eq('book_id', id).in('tag_id', removed)).error);
      if (added.length) fail((await supabase.from('book_tags').insert(added.map((tag_id) => ({ book_id: id, tag_id })))).error);
      setBooks((all) => all.map((b) => (b.id === id ? { ...b, tagIds } : b)));
    },

    async deleteBook(id) {
      fail((await supabase.from('books').delete().eq('id', id)).error);
      setBooks((all) => all.filter((b) => b.id !== id));
      if (library?.current_book_id === id) setLibrary((l) => (l ? { ...l, current_book_id: null } : l));
    },

    async startReading(id, startedOn) {
      // Joins any other books in progress; the newly started one settles onto the podium.
      // Starting it (again) starts the clock on how long it takes to read.
      const already = books.find((b) => b.id === id)?.status === 'reading';
      await updateBook(id, already && !startedOn ? { status: 'reading' } : { status: 'reading', started_on: startedOn || today() });
      await patchLibrary({ current_book_id: id });
    },

    async setStatus(id, status, finishedOn) {
      const patch: Partial<BookInput> = { status };
      if (status === 'read') {
        const book = books.find((b) => b.id === id);
        let finished = finishedOn ?? book?.finished_on ?? today();
        // A finish date from before this read began belongs to an earlier read: this one ends today.
        if (book?.started_on && finished < book.started_on) finished = today();
        patch.finished_on = finished;
      }
      const wasReading = books.find((b) => b.id === id)?.status === 'reading';
      await updateBook(id, patch);
      if (library?.current_book_id === id) await patchLibrary({ current_book_id: null });
      // Finishing a book you were reading, today, counts as reading today, as logging progress does.
      if (status === 'read' && wasReading && patch.finished_on === today()) logReadingDay();
    },

    async createTag(name) {
      const { data, error } = await supabase.from('tags').insert({ name: name.trim() }).select('id,name').single();
      if (error?.code === '23505') throw new Error(`You already have a tag called “${name.trim()}”.`);
      fail(error);
      setTags((all) => [...all, data as Tag].sort((a, b) => a.name.localeCompare(b.name)));
      return data as Tag;
    },

    async importBooks(items, onProgress) {
      // Tags first, matched to your existing ones whatever their capitals.
      const tagId = new Map(tags.map((t) => [t.name.toLowerCase(), t.id]));
      const newNames = [...new Map(items.flatMap((i) => i.tagNames).map((n) => [n.trim().toLowerCase(), n.trim()])).entries()]
        .filter(([key]) => key && !tagId.has(key))
        .map(([, name]) => name);
      if (newNames.length) {
        const { data, error } = await supabase.from('tags').insert(newNames.map((name) => ({ name }))).select('id,name');
        fail(error);
        const created = data as Tag[];
        created.forEach((t) => tagId.set(t.name.toLowerCase(), t.id));
        setTags((all) => [...all, ...created].sort((a, b) => a.name.localeCompare(b.name)));
      }

      // Covers that any library has found before come in with the books, in one request; the rest are
      // found in the background afterwards (lib/covers.ts).
      const wanting = items.filter((i) => !i.input.cover_url);
      const known = await cachedCovers(wanting.map((i) => ({ title: i.input.title, author: i.input.author ?? null, source_key: i.input.source_key ?? null })));
      const checkedAt = new Date().toISOString();
      const coverFor = new Map(wanting.map((item, j) => [item, known[j]]));
      items = items.map((item) => {
        const url = coverFor.get(item);
        return url ? { ...item, input: { ...item.input, cover_url: url, cover_checked_at: checkedAt } } : item;
      });

      const saved: Book[] = [];
      const BATCH = 100;
      try {
        for (let i = 0; i < items.length; i += BATCH) {
          const batch = items.slice(i, i + BATCH);
          const { data, error } = await supabase.from('books').insert(batch.map((b) => b.input)).select(BOOK_COLUMNS);
          fail(error);
          // Rows come back in the order they were sent.
          const added = (data as BookRow[]).map(toBook).map((book, j) => ({
            ...book,
            tagIds: [...new Set(batch[j].tagNames.map((n) => tagId.get(n.trim().toLowerCase())).filter((t): t is string => !!t))],
          }));
          const links = added.flatMap((b) => b.tagIds.map((tag_id) => ({ book_id: b.id, tag_id })));
          if (links.length) fail((await supabase.from('book_tags').insert(links)).error);
          saved.push(...added);
          setBooks((all) => [...all, ...added]);
          onProgress?.(saved.length);
        }
      } catch (e) {
        if (!saved.length) throw e;
        throw new Error(`Saved ${saved.length} of ${items.length} books, then: ${(e as Error).message} Import the same file again to add the rest.`);
      }
      return saved;
    },

    async setImportDates(dates) {
      for (const column of ['finished_on', 'started_on'] as const) {
        const byDate = new Map<string, string[]>();
        dates.forEach((d) => {
          const date = d[column];
          if (date) byDate.set(date, [...(byDate.get(date) ?? []), d.id]);
        });
        for (const [date, ids] of byDate) {
          for (let i = 0; i < ids.length; i += 100) {
            const chunk = ids.slice(i, i + 100);
            fail((await supabase.from('books').update({ [column]: date }).in('id', chunk)).error);
            const set = new Set(chunk);
            setBooks((all) => all.map((b) => (set.has(b.id) ? { ...b, [column]: date } : b)));
          }
        }
      }
    },

    async deleteTag(id) {
      fail((await supabase.from('tags').delete().eq('id', id)).error);
      setTags((all) => all.filter((t) => t.id !== id));
      setBooks((all) => all.map((b) => ({ ...b, tagIds: b.tagIds.filter((t) => t !== id) })));
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLibrary() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useLibrary must be used inside <LibraryProvider>');
  return ctx;
}
