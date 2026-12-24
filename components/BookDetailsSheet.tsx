// A book from Discover, opened: its cover, synopsis, spice, why it was suggested and what readers say
// about it, with buttons to put it on any bookcase or ask for fewer like it.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Image, Linking, StyleSheet, Text, View } from 'react-native';

import { CommunityPanel } from '@/components/discover/CommunityPanel';
import { Sheet } from '@/components/Sheet';
import { Body, Button, Chip, ChipRow, ErrorText, Flames, Icon, usePalette } from '@/components/ui';
import { catalogStore, knownBook, resultFacts, teach } from '@/lib/catalog';
import { shade } from '@/lib/design';
import { bookDetails, type BookDetails, type DiscoverResult } from '@/lib/discover';
import type { ResultSpice } from '@/lib/discoverSpice';
import { serif } from '@/lib/fonts';
import { useLibrary } from '@/lib/library';
import { customShelves } from '@/lib/queries';
import { isReleased, releaseLabel } from '@/lib/releases';
import { READARK_URL, readarkDetails, type ReadarkDetails } from '@/lib/spice';
import { catalogKey, traitsFromSubjects } from '@/lib/traits';
import type { Book, BookStatus } from '@/lib/types';

type Props = {
  result: DiscoverResult | null;
  spice: ResultSpice | undefined;
  /** Why it was suggested, if it was. */
  reasons?: string[];
  /** Your copy, if you have it. */
  yours: Book | undefined;
  adding: boolean;
  error?: string | null;
  onAdd: (to: BookStatus) => void;
  onOpenInLibrary: () => void;
  /** Hides it from suggestions; `less`: and suggests fewer like it. */
  onDismiss?: (less: boolean) => void;
  onClose: () => void;
};

/** Synopses already loaded this visit. */
const loaded = new Map<string, BookDetails>();
/** Readark's pages already loaded this visit. */
const readarkLoaded = new Map<number, ReadarkDetails>();

/** The spice a lookup found, as a fact about the book. */
export const foundSpice = (s: ResultSpice | undefined) =>
  s?.state === 'done' && s.spice != null && (s.source === 'yours' || s.source === 'readark' || s.source === 'ai') ? { level: s.spice, from: s.source } : null;

export function BookDetailsSheet({ result, spice, reasons, yours, adding, error, onAdd, onOpenInLibrary, onDismiss, onClose }: Props) {
  const p = usePalette();
  const { library } = useLibrary();
  const [fetched, setFetched] = useState<{ key: string; details: BookDetails } | null>(null);
  const [, setReadarkCount] = useState(0);
  const [elsewhere, setElsewhere] = useState<string | null>(null); // the book whose other bookcases are shown
  const known = useSyncExternalStore(catalogStore.subscribe, catalogStore.version, catalogStore.version);
  const catalog = result ? (knownBook(catalogKey(result.title, result.author)) ?? result.catalog ?? null) : null;
  const readarkId = (spice?.state === 'done' ? spice.readark?.id : undefined) ?? result?.readarkId ?? catalog?.readark_id ?? undefined;

  const details: BookDetails | 'loading' | null = !result ? null : (loaded.get(result.key) ?? (fetched?.key === result.key ? fetched.details : 'loading'));
  const readark = readarkId ? readarkLoaded.get(readarkId) : undefined;

  useEffect(() => {
    if (!result || loaded.has(result.key)) return;
    const abort = new AbortController();
    bookDetails(result, abort.signal)
      .then((d) => {
        loaded.set(result.key, d);
        setFetched({ key: result.key, details: d });
      })
      .catch(() => {
        if (!abort.signal.aborted) setFetched({ key: result.key, details: { description: null, subjects: result.subjects } });
      });
    return () => abort.abort();
  }, [result]);

  // Readark's own page for it has its tropes and content warnings: shared, so it's only asked for once.
  useEffect(() => {
    if (!readarkId || !result || readarkLoaded.has(readarkId)) return;
    let live = true;
    readarkDetails(readarkId).then((d) => {
      if (!d) return;
      readarkLoaded.set(readarkId, d);
      teach({ title: result.title, author: result.author, readark_id: readarkId, total_pages: d.page_count || null, series: d.series || null, traits: readarkTraits(d) });
      if (live) setReadarkCount((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [readarkId, result]);

  const facts = useMemo(() => {
    if (!result) return null;
    const more = details && details !== 'loading' ? details : null;
    return resultFacts(
      { ...result, subjects: more?.subjects ?? result.subjects, description: more?.description ?? result.description, traits: [...(result.traits ?? []), ...(readark ? readarkTraits(readark) : [])] },
      foundSpice(spice)
    );
    // `known`: what readers say about it has changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, details, readark, spice, known]);

  if (!result || !facts) return null;

  const loading = details === 'loading';
  const synopsis = details && details !== 'loading' ? details.description : null;
  const line = shade(p.paper, -0.12);
  const pages = facts.pages;
  const series = result.series ?? catalog?.series ?? readark?.series;
  const position = result.series ? result.seriesPosition : catalog?.series_position;
  const others: { to: BookStatus; label: string }[] = [
    { to: 'reading', label: 'Reading now' },
    { to: 'read', label: 'Already read' },
    { to: 'dnf', label: 'Didn’t finish' },
    ...customShelves(library).map((c) => ({ to: c.shelf as BookStatus, label: c.name })),
  ];

  return (
    <Sheet visible onClose={onClose}>
      <View style={styles.top}>
        {result.coverUrl ? (
          <Image source={{ uri: result.coverUrl }} style={styles.cover} />
        ) : (
          <View style={[styles.cover, { backgroundColor: shade(p.paper, -0.15), alignItems: 'center', justifyContent: 'center' }]}>
            <Icon name="book-open-page-variant" size={32} color={shade(p.paper, -0.4)} />
          </View>
        )}
        <View style={{ flex: 1, gap: 4 }}>
          <Text accessibilityRole="header" style={[styles.title, { color: p.paperInk }]}>{result.title}</Text>
          <Text style={{ color: p.paperInk, opacity: 0.75, fontSize: 15 }}>{result.author || 'Unknown author'}</Text>
          <Text style={{ color: p.paperInk, opacity: 0.6, fontSize: 13 }}>
            {[result.released ? null : result.year, pages ? `${pages} pages` : null, series ? `${series}${position != null ? ` #${position}` : ''}` : null].filter(Boolean).join(' · ')}
          </Text>
          {!!result.released && (
            <Text style={{ color: isReleased(result.released) ? p.paperInk : p.accent, opacity: isReleased(result.released) ? 0.6 : 1, fontSize: 13, fontWeight: isReleased(result.released) ? '400' : '700' }}>
              {isReleased(result.released) ? releaseLabel(result.released) : `Not out yet · ${releaseLabel(result.released)}`}
            </Text>
          )}
          <SpiceLine spice={spice} />
        </View>
      </View>

      {!!reasons?.length && (
        <View style={[styles.why, { backgroundColor: shade(p.paper, -0.05), borderLeftColor: p.accent }]}>
          <Text style={{ color: p.paperInk, fontWeight: '700', fontSize: 13 }}>Why this one</Text>
          {reasons.map((r) => (
            <Text key={r} style={{ color: p.paperInk, fontSize: 14, lineHeight: 20 }}>{r}.</Text>
          ))}
        </View>
      )}

      <View style={{ marginTop: 14, gap: 10 }}>
        {yours ? (
          <Button label="Open in your library" icon="bookshelf" kind="secondary" onPress={onOpenInLibrary} />
        ) : (
          <>
            <Button label="Add to TBR" icon="plus" busy={adding} onPress={() => onAdd('tbr')} />
            {elsewhere === result.key ? (
              <ChipRow>
                {others.map((o) => (
                  <Chip key={o.to} label={o.label} icon="bookshelf" onPress={adding ? undefined : () => onAdd(o.to)} />
                ))}
              </ChipRow>
            ) : (
              <Button label="Put it on another bookcase" icon="bookshelf" kind="secondary" onPress={() => setElsewhere(result.key)} />
            )}
          </>
        )}
        <ErrorText>{error}</ErrorText>
        {onDismiss && !yours && (
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <Button label="Not interested" icon="thumb-down-outline" kind="ghost" onPress={() => onDismiss(true)} />
            <Button label="Just hide it" icon="eye-off-outline" kind="ghost" onPress={() => onDismiss(false)} />
          </View>
        )}
      </View>

      <Text style={[styles.heading, { color: p.paperInk, borderTopColor: line }]}>Synopsis</Text>
      {loading ? (
        <ActivityIndicator color={p.accent} style={{ marginVertical: 12, alignSelf: 'flex-start' }} />
      ) : synopsis ? (
        <Body style={{ lineHeight: 22 }}>{synopsis}</Body>
      ) : (
        <Body muted>No synopsis found for this book in Open Library or Google Books.</Body>
      )}
      {readark?.editor_note ? (
        <Body muted style={{ marginTop: 10, fontStyle: 'italic' }}>
          “{readark.editor_note}” — Readark
        </Body>
      ) : null}

      <CommunityPanel title={result.title} author={result.author} facts={facts} catalog={catalog} yours={yours ? { rating: yours.rating, spice: yours.spice_source ? null : yours.spice } : undefined} />
      {!!readarkId && (
        <Text style={{ color: p.paperInk, opacity: 0.6, fontSize: 12, marginTop: 10 }}>
          Some details from{' '}
          <Text style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(READARK_URL)} accessibilityRole="link">
            Readark
          </Text>
        </Text>
      )}
    </Sheet>
  );
}

const readarkTraits = (d: ReadarkDetails) => traitsFromSubjects([...(d.tropes ?? []).map((t) => t.name), ...(d.subgenres ?? []).map((t) => t.name), ...(d.content_warnings ?? [])]);

/** The book's spice, and where it came from. */
export function SpiceLine({ spice, compact }: { spice: ResultSpice | undefined; compact?: boolean }) {
  const p = usePalette();
  const muted = { color: p.paperInk, opacity: 0.6, fontSize: compact ? 11 : 13 };
  if (!spice || spice.state === 'checking') {
    return (
      <View style={styles.spiceRow}>
        <ActivityIndicator size="small" color="#e2561f" />
        <Text style={muted}>{compact ? 'Spice…' : 'Finding spice…'}</Text>
      </View>
    );
  }
  if (spice.state === 'failed') return <Text style={muted}>{compact ? 'Spice ?' : 'Couldn’t look up spice right now.'}</Text>;
  if (spice.spice == null) {
    if (compact) return <Text style={muted}>{spice.estimated || spice.source === 'yours' ? 'Spice not rated' : 'Spice: tap to estimate'}</Text>;
    return <Text style={muted}>{spice.note ?? 'Not rated for spice yet.'}</Text>;
  }
  return (
    <View style={compact ? styles.spiceRow : { gap: 2, marginTop: 4 }}>
      <View style={styles.spiceRow}>
        <Flames value={spice.spice} size={compact ? 13 : 18} />
        {spice.spice === 0 && <Text style={muted}>No spice</Text>}
      </View>
      {!compact && (
        <Text style={muted}>
          {spice.source === 'yours' && 'Your spice rating'}
          {spice.source === 'readers' && `From ${spice.readers} ${spice.readers === 1 ? 'reader' : 'readers'}`}
          {spice.source === 'ai' && `Estimated from reviews online${spice.note ? `: ${spice.note}` : ''}`}
          {spice.source === 'readark' && (
            <>
              Spice from{' '}
              <Text style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(READARK_URL)} accessibilityRole="link">
                Readark
              </Text>
            </>
          )}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', gap: 14, paddingRight: 28 },
  cover: { width: 96, height: 144, borderRadius: 4 },
  title: { fontFamily: serif, fontSize: 21, fontWeight: '700' },
  why: { borderLeftWidth: 3, borderRadius: 4, paddingHorizontal: 12, paddingVertical: 8, marginTop: 14, gap: 2 },
  heading: { fontFamily: serif, fontSize: 17, fontWeight: '700', marginTop: 16, paddingTop: 12, marginBottom: 6, borderTopWidth: 1 },
  spiceRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
