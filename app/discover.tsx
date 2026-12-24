import { router } from 'expo-router';
import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookDetailsSheet, foundSpice } from '@/components/BookDetailsSheet';
import { AwaitedBooks } from '@/components/discover/AwaitedBooks';
import { BlindDate } from '@/components/discover/BlindDate';
import { BookShelf } from '@/components/discover/BookShelf';
import { FilterSheet } from '@/components/discover/FilterSheet';
import { PreferencesSheet } from '@/components/discover/PreferencesSheet';
import { ResultRow } from '@/components/discover/ResultRow';
import { MarkChip } from '@/components/discover/TraitChips';
import { Body, Button, Chip, ChipRow, ErrorText, Field, Heading, Page, Section, usePalette } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { cycle, filterCount, matchBook, NO_FILTER, traitIdsOf, type DiscoverFilter } from '@/lib/bookFacts';
import { bookKeyOf, browseShared, canAsk, catalogStore, knownBook, resultFacts, searchCatalog, sourceKeyOf } from '@/lib/catalog';
import { shade } from '@/lib/design';
import type { DiscoverResult } from '@/lib/discover';
import { useResultSpice } from '@/lib/discoverSpice';
import { useDiscoverStore } from '@/lib/discoverStore';
import { GENRES } from '@/lib/genres';
import { today as todayDate, useLibrary } from '@/lib/library';
import { shelfLabel } from '@/lib/queries';
import { useRecommendations, wantsReadark, type Suggestion, type SuggestionShelf } from '@/lib/recommendations';
import type { Scored } from '@/lib/recommend';
import { useToday } from '@/lib/releases';
import { catalogKey, KINDS, kindOf, labelOf, traitById, traitsFromSubjects, traitsOfKind, type TraitKind } from '@/lib/traits';
import type { Book, BookStatus } from '@/lib/types';
import { useBlindDate } from '@/lib/useBlindDate';

/** How many tags to offer under results before "More tags". */
const TAGS_SHOWN = 14;
const BROWSE: TraitKind[] = ['genre', 'subgenre', 'trope', 'mood', 'dynamic'];
const WORDS = { yes: 'included', no: 'left out' };

export default function DiscoverScreen() {
  const { session } = useAuth();
  const { books, tags: myTags, library, addBook, startReading } = useLibrary();
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const today = useToday();
  const store = useDiscoverStore();
  // Drawn again whenever more is known about a book.
  useSyncExternalStore(catalogStore.subscribe, catalogStore.version, catalogStore.version);

  const [text, setText] = useState('');
  /** What's being looked at: words searched for, or filters alone; null on the front page of Discover. */
  const [asked, setAsked] = useState<{ words: string } | null>(null);
  const [filter, setFilter] = useState<DiscoverFilter>(NO_FILTER);
  const [results, setResults] = useState<DiscoverResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [open, setOpen] = useState<{ result: DiscoverResult; reasons?: string[]; suggested?: boolean } | null>(null);
  const [sheet, setSheet] = useState<'filters' | 'tastes' | null>(null);
  const [allTags, setAllTags] = useState(false);
  const [kind, setKind] = useState<TraitKind | 'yours'>('genre');
  /** What just happened, along the bottom, with a way to take it back. */
  const [notice, setNotice] = useState<{ text: string; hidden?: Suggestion } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const lastSearch = useRef<string | null>(null);

  const { shelves, dates, busy } = useRecommendations(session?.user.id ?? null, books, myTags, store.preferences, store.dismissed, store.ready);

  const settled = store.ready && !busy;
  const date = useBlindDate(session?.user.id ?? null, dates, settled, today);
  // A blind date mustn't be standing on a shelf with its name on while it's still wrapped.
  const shown = shelves.map((s) => ({ ...s, items: s.items.filter((x) => !date.wrapped.has(x.book.key)) })).filter((s) => s.items.length);

  /** Your books by catalogue key and by where they came from. */
  const mine = useMemo(() => {
    const m = new Map<string, Book>();
    for (const b of books) {
      const k = catalogKey(b.title, b.author);
      if (k && !m.has(k)) m.set(k, b);
      if (b.source_key) m.set(b.source_key, b);
    }
    return m;
  }, [books]);
  const inLibrary = (r: DiscoverResult) => mine.get(r.key) ?? mine.get(bookKeyOf(r));
  const { spiceOf, lookUpNow } = useResultSpice(results, (r) => inLibrary(r)?.spice);

  const home = () => {
    abort.current?.abort();
    lastSearch.current = null;
    setAsked(null);
    setResults(null);
    setFilter(NO_FILTER);
    setLoading(false);
    setError(null);
  };

  /** Looks for words, or for whatever the filters include. Filters on a word search only narrow what it found. */
  const look = async (words: string, f: DiscoverFilter) => {
    setNotice(null);
    setFilter(f);
    if (!words && !f.include.length && !f.exclude.length) return home();
    setAsked({ words });
    const name = words ? `text:${words}` : JSON.stringify([f.include, f.exclude, f.match, f.includeUnknown]);
    if (name === lastSearch.current) return;
    lastSearch.current = name;
    abort.current?.abort();
    const stop = new AbortController();
    abort.current = stop;
    setLoading(true);
    setError(null);
    setAllTags(false);
    try {
      let found: DiscoverResult[];
      if (words) found = await searchCatalog({ text: words }, stop.signal);
      else {
        // What the shared catalogue knows (spice and readers' reports included), and what the free ones list.
        const ids = f.include.length ? f.include : GENRES.slice(0, 3).flatMap((g) => traitsFromSubjects([g]));
        const readark = wantsReadark(ids, store.preferences) || (f.include.some((id) => /^spice:[1-5]$/.test(id)) && wantsReadark([...ids, 'genre:romance'], store.preferences));
        const [shared, asked] = await Promise.allSettled([browseShared(f), canAsk(ids) ? searchCatalog({ ids, any: f.match === 'any' || !f.include.length, readark }, stop.signal) : Promise.resolve([])]);
        const ours = shared.status === 'fulfilled' ? shared.value : [];
        if (asked.status === 'rejected' && !ours.length) throw asked.reason;
        const seen = new Set<string>();
        found = [...(asked.status === 'fulfilled' ? asked.value : []), ...ours].filter((r) => !seen.has(bookKeyOf(r)) && seen.add(bookKeyOf(r)));
      }
      if (!stop.signal.aborted) setResults(found);
    } catch (e) {
      if (stop.signal.aborted || (e as Error).name === 'AbortError') return;
      lastSearch.current = null; // so trying again asks again
      setResults([]);
      setError('Search isn’t reachable right now. Check your connection and try again.');
    } finally {
      if (!stop.signal.aborted) setLoading(false);
    }
  };
  const words = asked?.words ?? '';

  const rows = (results ?? []).map((r) => {
    const spice = spiceOf(r);
    const facts = resultFacts({ ...r, traits: [...(r.traits ?? []), ...(spice?.state === 'done' ? traitsFromSubjects((spice.readark?.subgenres ?? []).map((g) => g.name)) : [])] }, foundSpice(spice));
    return { r, spice, facts, owned: inLibrary(r), match: matchBook(facts, filter), catalog: knownBook(catalogKey(r.title, r.author)) ?? r.catalog ?? null };
  });
  const matching = rows.filter((x) => (x.match === 'yes' || (x.match === 'unknown' && filter.includeUnknown)) && !(filter.hideOwned && x.owned)).sort((a, b) => Number(a.match === 'unknown') - Number(b.match === 'unknown'));
  const unknown = filter.includeUnknown ? 0 : rows.filter((x) => x.match === 'unknown' && !(filter.hideOwned && x.owned)).length;
  const picked = [...filter.include, ...filter.exclude];
  const checking = picked.some((id) => id.startsWith('spice:')) ? rows.filter((x) => !x.spice || x.spice.state === 'checking').length : 0;

  // Ways to narrow what was found: what the results share, the app's own words first.
  const counts = new Map<string, number>();
  for (const x of matching) for (const f of x.facts.facts.values()) if (f.standing !== 'disputed' && !['spice', 'length', 'warning'].includes(kindOf(f.id))) counts.set(f.id, (counts.get(f.id) ?? 0) + 1);
  const offered = [...counts]
    .filter(([id, n]) => !picked.includes(id) && n >= (matching.length > 12 ? 2 : 1) && n < matching.length)
    .sort(([a, x], [b, y]) => Number(!!traitById(b)) - Number(!!traitById(a)) || y - x || labelOf(a).localeCompare(labelOf(b)));

  const add = async (r: DiscoverResult, to: BookStatus) => {
    setAdding(r.key);
    setError(null);
    const s = spiceOf(r);
    const found = s?.state === 'done' && s.spice != null && (s.source === 'readark' || s.source === 'ai') ? s : null;
    const facts = resultFacts(r);
    const now = new Date().toISOString();
    try {
      const book = await addBook({
        title: r.title.slice(0, 300),
        author: r.author.slice(0, 200),
        // "Reading" starts below, which also puts it on the podium.
        status: to === 'reading' ? 'tbr' : to,
        cover_url: r.coverUrl,
        total_pages: r.pages,
        source_key: sourceKeyOf(r),
        release_date: r.released,
        release_checked_at: r.released ? now : null,
        genre: traitIdsOf(facts).map(labelOf).find((g) => GENRES.includes(g)) ?? null,
        ...(r.series ? { series: r.series.slice(0, 200), series_position: r.seriesPosition ?? null, series_checked_at: now } : {}),
        ...(found ? { spice: found.spice, spice_source: found.source as 'readark' | 'ai', spice_checked_at: now } : {}),
      });
      if (to === 'reading') await startReading(book.id, todayDate());
      setNotice({ text: `${r.title} is on ${to === 'reading' ? 'your podium' : shelfLabel(to, library)}.` });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(null);
    }
  };

  const dismiss = async (s: { key: string; title: string; author: string; traits: string[] }, less: boolean, hidden?: Suggestion) => {
    setError(null);
    try {
      setNotice({ text: less ? `Got it: fewer like ${s.title}.` : `${s.title} is hidden.`, hidden });
      await store.dismiss({ book_key: s.key, title: s.title, author: s.author, reason: less ? 'not_interested' : 'hidden', traits: s.traits });
    } catch (e) {
      setNotice(null);
      setError(`Couldn’t hide it: ${(e as Error).message}`);
    }
  };
  const dismissSuggestion = (b: Suggestion, less: boolean) => dismiss({ key: b.key, title: b.title, author: b.author, traits: traitIdsOf(b.facts) }, less, b);

  const openBook = (result: DiscoverResult, reasons?: string[], suggested = false) => {
    setOpen({ result, reasons, suggested });
    lookUpNow(result);
  };
  const openSuggestion = (s: Scored<Suggestion>) => openBook(s.book.result, s.reasons, true);

  /** One of your own tags: understood as one of the app's words if it's one, else looked for as it is. */
  const browseTag = (name: string) => {
    const trait = traitsFromSubjects([name]).find((id) => labelOf(id).toLowerCase() === name.toLowerCase());
    look('', { ...NO_FILTER, include: [trait ?? `tag:${name}`] });
  };

  const shelf = (s: SuggestionShelf) => <BookShelf key={s.id} shelf={s} onOpen={openSuggestion} onDismiss={(x) => dismissSuggestion(x.book, false)} />;

  return (
    <View style={{ flex: 1 }}>
      <Page contentStyle={notice ? { paddingBottom: insets.bottom + 110 } : undefined}>
        <Heading sub={asked ? undefined : 'Books picked for you, and everything else worth finding.'}>Discover</Heading>
        <Field
          label="Search (title, author, series, topic, anything)"
          value={text}
          onChangeText={setText}
          placeholder="e.g. vampire court, Sarah J. Maas, dragons"
          onSubmitEditing={() => text.trim() && look(text.trim(), NO_FILTER)}
          returnKeyType="search"
        />
        <View style={styles.buttons}>
          <Button label="Search" icon="magnify" onPress={() => look(text.trim(), NO_FILTER)} busy={loading && !!words} disabled={!text.trim()} style={styles.grow} />
          <Button label={filterCount(filter) ? `Filters (${filterCount(filter)})` : 'Filters'} icon="tune-variant" kind="secondary" onPress={() => setSheet('filters')} />
          <Button label="My tastes" icon="heart-cog-outline" kind="secondary" onPress={() => setSheet('tastes')} />
        </View>
        <ErrorText>{error}</ErrorText>

        {!asked && (
          <>
            {store.saved.length > 0 && (
              <Section title="Your saved filters">
                <ChipRow>{store.saved.map((s) => <Chip key={s.id} label={s.name} icon="bookmark-outline" onPress={() => look('', s.filter)} />)}</ChipRow>
              </Section>
            )}
            {store.online && !store.asked && (
              <View style={[styles.welcome, { backgroundColor: shade(p.paper, -0.05), borderColor: shade(p.paper, -0.18) }]}>
                <Text style={{ color: p.paperInk, fontWeight: '700', fontSize: 16 }}>What do you like to read?</Text>
                <Body muted style={{ fontSize: 14 }}>
                  {books.length < 5 ? 'Pick a few genres, tropes or authors, and these shelves fill with books to suit you.' : 'Your shelves already say a lot. Add what you love, and what you’d rather avoid, to sharpen these.'}
                </Body>
                <Button label="Choose what I like" icon="heart-outline" onPress={() => setSheet('tastes')} style={{ alignSelf: 'flex-start' }} />
              </View>
            )}
            {shown.slice(0, 1).map(shelf)}
            <BlindDate date={date} settled={settled} onOpen={(r) => openBook(r, undefined, true)} />
            {shown.slice(1).map(shelf)}
            {(busy || !store.ready) && (
              <View style={styles.busy}>
                <ActivityIndicator color={p.accent} />
                <Body muted style={{ fontSize: 13 }}>{shelves.length ? 'Looking for more…' : 'Finding books for you…'}</Body>
              </View>
            )}
            {!busy && store.ready && !shelves.length && <Body muted style={{ marginTop: 16 }}>No suggestions just now. Tell us what you like under “My tastes”, or browse below.</Body>}
            {!busy && shelves.length > 0 && !shelves.some((s) => s.id === 'readers') && (
              <Body muted style={{ fontSize: 13, marginTop: 16 }}>“Readers like you” appears here once enough Lore readers have finished and rated the same books as you.</Body>
            )}

            <AwaitedBooks today={today} />

            <Section title="Browse">
              <View accessibilityRole="tablist" style={{ marginBottom: 12 }}>
                <ChipRow>
                  {KINDS.filter((k) => BROWSE.includes(k.kind)).map((k) => <Chip key={k.kind} label={k.title} selected={kind === k.kind} onPress={() => setKind(k.kind)} />)}
                  {myTags.length > 0 && <Chip label="Your tags" selected={kind === 'yours'} onPress={() => setKind('yours')} />}
                </ChipRow>
              </View>
              <View style={[styles.shelfLabels, { borderTopColor: shade(p.paper, -0.12) }]}>
                <ChipRow>
                  {kind === 'yours'
                    ? myTags.map((t) => <Chip key={t.id} label={t.name} icon="tag-outline" onPress={() => browseTag(t.name)} />)
                    : traitsOfKind(kind).map((t) => <Chip key={t.id} label={t.label} onPress={() => look('', { ...NO_FILTER, include: [t.id] })} />)}
                </ChipRow>
              </View>
            </Section>
          </>
        )}

        {asked && (
          <>
            <View style={styles.browsing}>
              <Button label="Back to Discover" icon="arrow-left" kind="ghost" onPress={home} style={{ paddingHorizontal: 0 }} />
            </View>
            {picked.length > 0 && (
              <ChipRow>
                {picked.map((id) => (
                  <MarkChip key={id} label={labelOf(id)} mark={filter.include.includes(id) ? 'yes' : 'no'} words={WORDS} onPress={() => look(words, { ...filter, include: filter.include.filter((x) => x !== id), exclude: filter.exclude.filter((x) => x !== id) })} />
                ))}
              </ChipRow>
            )}
            {loading && <ActivityIndicator style={{ marginTop: 16 }} color={p.accent} />}
            {results && !loading && (
              <>
                {offered.length > 0 && (
                  <Section title="Narrow it down">
                    <ChipRow>
                      {(allTags ? offered : offered.slice(0, TAGS_SHOWN)).map(([id, n]) => (
                        <MarkChip key={id} label={`${labelOf(id)} (${n})`} mark={null} words={WORDS} onPress={() => look(words, cycle(filter, id))} />
                      ))}
                      {offered.length > TAGS_SHOWN && (
                        <Chip label={allTags ? 'Fewer tags' : `More tags (${offered.length - TAGS_SHOWN})`} icon={allTags ? 'chevron-up' : 'chevron-down'} onPress={() => setAllTags((v) => !v)} />
                      )}
                    </ChipRow>
                  </Section>
                )}
                <Section title={!matching.length ? 'No results' : `${matching.length} ${matching.length === 1 ? 'book' : 'books'}${words ? ` for “${words}”` : ''}`}>
                  {!error && !results.length && <Body muted>{words ? 'Try other words, or fewer of them.' : 'Nothing matches all of that yet. Try removing a filter.'}</Body>}
                  {results.length > 0 && !matching.length && <Body muted>Nothing is known to match every filter. Try removing one.</Body>}
                  {checking > 0 && <Body muted style={{ fontSize: 13, marginBottom: 6 }}>Still finding spice for {checking} more…</Body>}
                  {matching.map((x) => (
                    <ResultRow
                      key={bookKeyOf(x.r)}
                      result={x.r}
                      spice={x.spice}
                      facts={x.facts}
                      catalog={x.catalog}
                      owned={!!x.owned}
                      unsure={x.match === 'unknown'}
                      today={today}
                      adding={adding === x.r.key}
                      onOpen={() => openBook(x.r)}
                      onAdd={() => add(x.r, 'tbr')}
                    />
                  ))}
                  {unknown > 0 && (
                    <View style={{ marginTop: 14, gap: 8 }}>
                      <Body muted style={{ fontSize: 13 }}>{unknown} more might match, but not enough is known about {unknown === 1 ? 'it' : 'them'} yet.</Body>
                      <Button label="Show them too" kind="secondary" onPress={() => look(words, { ...filter, includeUnknown: true })} style={{ alignSelf: 'flex-start' }} />
                    </View>
                  )}
                </Section>
              </>
            )}
          </>
        )}
      </Page>

      {notice && (
        <View style={[styles.notice, { backgroundColor: p.paperInk, bottom: insets.bottom + 16 }]} accessibilityLiveRegion="polite">
          <Text style={{ color: p.paper, flex: 1, fontSize: 14 }} numberOfLines={2}>{notice.text}</Text>
          {notice.hidden && (
            <>
              {notice.text.endsWith('is hidden.') && <NoticeButton label="Fewer like it" onPress={() => dismissSuggestion(notice.hidden!, true)} />}
              <NoticeButton label="Undo" onPress={() => { store.restore([notice.hidden!.key]).catch((e) => setError((e as Error).message)); setNotice(null); }} />
            </>
          )}
          <NoticeButton label="OK" onPress={() => setNotice(null)} />
        </View>
      )}

      <FilterSheet visible={sheet === 'filters'} value={filter} store={store} onClose={() => setSheet(null)} onApply={(f) => { setSheet(null); look(words, f); }} />
      <PreferencesSheet visible={sheet === 'tastes'} store={store} onClose={() => setSheet(null)} />
      <BookDetailsSheet
        result={open?.result ?? null}
        spice={open ? spiceOf(open.result) : undefined}
        reasons={open?.reasons}
        yours={open ? inLibrary(open.result) : undefined}
        adding={!!open && adding === open.result.key}
        error={error}
        onAdd={(to) => open && add(open.result, to)}
        onDismiss={
          open?.suggested && store.online
            ? (less) => {
                const r = open.result;
                setOpen(null);
                const facts = resultFacts(r);
                dismissSuggestion({ key: bookKeyOf(r), title: r.title, author: r.author, facts, popularity: 0, rating: null, ratingCount: 0, result: r }, less);
              }
            : undefined
        }
        onOpenInLibrary={() => {
          const b = open && inLibrary(open.result);
          setOpen(null);
          if (b) router.push({ pathname: '/book/[id]', params: { id: b.id } });
        }}
        onClose={() => setOpen(null)}
      />
    </View>
  );
}

function NoticeButton({ label, onPress }: { label: string; onPress: () => void }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={{ paddingVertical: 4 }}>
      <Text style={{ color: p.paper, fontWeight: '700', textDecorationLine: 'underline' }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  grow: { flexGrow: 1 },
  welcome: { marginTop: 18, borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  shelfLabels: { borderTopWidth: 1, paddingTop: 12 },
  browsing: { flexDirection: 'row', marginTop: 8 },
  notice: { position: 'absolute', left: 16, right: 16, maxWidth: 688, marginHorizontal: 'auto', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 14, boxShadow: '0px 4px 14px rgba(0,0,0,0.35)' },
});
