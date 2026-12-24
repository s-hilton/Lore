// The day's blind dates (lib/blindDate.ts), kept on this device so they're still there when you come back.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';

import { chooseDate, onDay, readDay, refreshesLeft, reveal, step, withBook, type DateDay, type DateOption } from './blindDate';

/** `settled`: no more books to choose from are on their way. */
export function useBlindDate(owner: string | null, options: DateOption[], settled: boolean, today: string) {
  const [saved, setSaved] = useState<DateDay | null>(null);
  const store = `blind-date:${owner}`;
  const day = useMemo(() => (saved ? onDay(saved, today) : null), [saved, today]);

  useEffect(() => {
    let gone = false;
    AsyncStorage.getItem(store)
      .catch(() => null)
      .then((raw) => !gone && setSaved(readDay(raw, today)));
    return () => {
      gone = true;
    };
    // Only read once: a new day is dealt with by onDay().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  const change = (d: DateDay) => {
    setSaved(d);
    AsyncStorage.setItem(store, JSON.stringify(d)).catch(() => {});
  };

  // The day's first book is wrapped and waiting, once Discover's shelves are full: so it's not one that's on them.
  const due = !!day && !day.books.length && settled;
  useEffect(() => {
    if (!due || !day) return;
    const t = setTimeout(() => {
      const first = chooseDate(options, day);
      if (first) change(withBook(day, first));
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, day, options]);

  const left = day ? refreshesLeft(day) : 0;
  const more = useMemo(() => !!day && left > 0 && !!chooseDate(options, day, () => 0), [day, left, options]);
  /** Books still wrapped, to be kept off the shelves meanwhile. */
  const wrapped = useMemo(() => new Set(day?.books.filter((b) => !b.revealed).map((b) => b.key)), [day]);
  return {
    day,
    wrapped,
    book: day?.books[day.at] ?? null,
    left,
    /** Another book can still be had today; if not, `another` goes round the ones you've had. */
    more,
    another: () => {
      if (!day) return;
      const next = more ? chooseDate(options, day) : null;
      change(next ? withBook(day, next) : step(day, 1));
    },
    turn: (by: 1 | -1) => day && change(step(day, by)),
    unwrap: () => day && change(reveal(day)),
  };
}
