// What Discover remembers about you: what you like and avoid, filters you've saved, and books you've
// said no to. All of it private to you (row level security), kept in Supabase so it follows you around.
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useAuth } from './auth';
import { readFilter, type DiscoverFilter } from './bookFacts';
import { NO_PREFERENCES, type Dismissed, type Preferences } from './recommend';
import { supabase } from './supabase';

export type SavedFilter = { id: string; name: string; filter: DiscoverFilter };

type Data = { userId: string; preferences: Preferences | null; saved: SavedFilter[]; dismissed: Dismissed[] };

function fail(error: { message: string } | null): asserts error is null {
  if (error) throw new Error(error.message);
}

/** Kept between visits to the screen, so coming back to Discover doesn't start from nothing. */
let kept: Data | null = null;

async function load(userId: string): Promise<Data> {
  const [p, f, d] = await Promise.all([
    supabase.from('discover_preferences').select('likes,avoids,authors,include_finished,include_dnf').maybeSingle(),
    supabase.from('saved_filters').select('id,name,filter').order('created_at'),
    supabase.from('dismissed_books').select('book_key,title,author,reason,traits,created_at').order('created_at', { ascending: false }).limit(1000),
  ]);
  fail(p.error);
  fail(f.error);
  fail(d.error);
  return {
    userId,
    preferences: p.data as Preferences | null,
    saved: (f.data as { id: string; name: string; filter: unknown }[]).map((x) => ({ ...x, filter: readFilter(x.filter) })),
    dismissed: d.data as Dismissed[],
  };
}

export function useDiscoverStore() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [data, setData] = useState<Data | null>(kept);
  const [failed, setFailed] = useState(false);
  const mine = data && data.userId === userId ? data : null;

  const update = useCallback((fn: (d: Data) => Partial<Data>) => {
    setData((d) => {
      if (!d) return d;
      kept = { ...d, ...fn(d) };
      return kept;
    });
  }, []);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    load(userId)
      .then((d) => {
        kept = d;
        if (live) {
          setData(d);
          setFailed(false);
        }
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [userId]);

  const savePreferences = useCallback(
    async (next: Preferences) => {
      const { error } = await supabase.from('discover_preferences').upsert({ user_id: userId!, ...next, updated_at: new Date().toISOString() });
      fail(error);
      update(() => ({ preferences: next }));
    },
    [userId, update]
  );

  /** Saves a filter under a name; the same name again replaces it. */
  const saveFilter = useCallback(
    async (name: string, filter: DiscoverFilter) => {
      const clean = name.trim();
      const same = kept?.saved.find((s) => s.name.trim().toLowerCase() === clean.toLowerCase());
      const { data: row, error } = same
        ? await supabase.from('saved_filters').update({ name: clean, filter }).eq('id', same.id).select('id,name').single()
        : await supabase.from('saved_filters').insert({ name: clean, filter }).select('id,name').single();
      fail(error);
      const saved = { ...(row as { id: string; name: string }), filter };
      update((d) => ({ saved: same ? d.saved.map((s) => (s.id === same.id ? saved : s)) : [...d.saved, saved] }));
    },
    [update]
  );

  const deleteFilter = useCallback(
    async (id: string) => {
      fail((await supabase.from('saved_filters').delete().eq('id', id)).error);
      update((d) => ({ saved: d.saved.filter((s) => s.id !== id) }));
    },
    [update]
  );

  /** Hides a book from suggestions straight away; put back if it couldn't be saved. */
  const dismiss = useCallback(
    async (book: Dismissed) => {
      const row = { ...book, title: book.title.slice(0, 300), author: book.author.slice(0, 300), book_key: book.book_key.slice(0, 400), traits: book.traits.slice(0, 100) };
      const others = (d: Data) => d.dismissed.filter((x) => x.book_key !== row.book_key);
      update((d) => ({ dismissed: [row, ...others(d)] }));
      const { error } = await supabase.from('dismissed_books').upsert({ ...row, user_id: userId! });
      if (error) {
        update((d) => ({ dismissed: others(d) }));
        throw new Error(error.message);
      }
    },
    [userId, update]
  );

  const restore = useCallback(
    async (keys: string[]) => {
      const gone = new Set(keys);
      for (let i = 0; i < keys.length; i += 50) fail((await supabase.from('dismissed_books').delete().in('book_key', keys.slice(i, i + 50))).error);
      update((d) => ({ dismissed: d.dismissed.filter((x) => !gone.has(x.book_key)) }));
    },
    [update]
  );

  return useMemo(
    () => ({
      /** Loaded (or known to be out of reach, in which case Discover carries on without). */
      ready: !!mine || failed,
      /** Whether changes can be saved. */
      online: !!mine,
      /** Whether you've ever told us what you like. */
      asked: !!mine?.preferences,
      preferences: mine?.preferences ?? NO_PREFERENCES,
      saved: mine?.saved ?? [],
      dismissed: mine?.dismissed ?? [],
      savePreferences,
      saveFilter,
      deleteFilter,
      dismiss,
      restore,
    }),
    [mine, failed, savePreferences, saveFilter, deleteFilter, dismiss, restore]
  );
}
export type DiscoverStore = ReturnType<typeof useDiscoverStore>;
