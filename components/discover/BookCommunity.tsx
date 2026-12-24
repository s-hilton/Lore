// What readers say about a book in your library, from the shared catalogue, and a way to add your view.
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { CommunityPanel } from '@/components/discover/CommunityPanel';
import { factsOf } from '@/lib/bookFacts';
import { catalogStore, knownBook, lookUpBooks } from '@/lib/catalog';
import { catalogKey } from '@/lib/traits';
import type { Book } from '@/lib/types';

export function BookCommunity({ book }: { book: Book }) {
  useSyncExternalStore(catalogStore.subscribe, catalogStore.version, catalogStore.version);
  const key = catalogKey(book.title, book.author);
  const catalog = knownBook(key);
  useEffect(() => {
    lookUpBooks([key]).catch(() => {});
  }, [key]);
  const facts = useMemo(() => factsOf({ catalog, pages: book.total_pages }), [catalog, book.total_pages]);
  // Only spice you chose yourself is offered as yours, not one that was looked up.
  return <CommunityPanel title={book.title} author={book.author} facts={facts} catalog={catalog} yours={{ rating: book.rating, spice: book.spice_source ? null : book.spice }} />;
}
