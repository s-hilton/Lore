// One book in Discover's search results: tap it for its page, or add it straight to your TBR.
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { SpiceLine } from '@/components/BookDetailsSheet';
import { Button, Icon, usePalette } from '@/components/ui';
import type { BookFacts, CatalogBook } from '@/lib/bookFacts';
import { shade } from '@/lib/design';
import type { DiscoverResult } from '@/lib/discover';
import type { ResultSpice } from '@/lib/discoverSpice';
import { serif } from '@/lib/fonts';
import { isReleased, releaseLabel } from '@/lib/releases';
import { kindOf, labelOf, traitById } from '@/lib/traits';

type Props = {
  result: DiscoverResult;
  spice: ResultSpice | undefined;
  facts: BookFacts;
  catalog: CatalogBook | null;
  owned: boolean;
  /** It's only here because something asked for isn't known about it. */
  unsure?: boolean;
  today: string;
  adding: boolean;
  onOpen: () => void;
  onAdd: () => void;
};

const SHOWN = new Set(['genre', 'subgenre', 'trope', 'mood', 'dynamic']);

export function ResultRow({ result: r, spice, facts, catalog, owned, unsure, today, adding, onOpen, onAdd }: Props) {
  const p = usePalette();
  const known = [...facts.facts.values()].filter((f) => traitById(f.id) && SHOWN.has(kindOf(f.id)) && f.standing !== 'disputed').sort((a, b) => b.yes - a.yes);
  const muted = { color: p.paperInk, opacity: 0.65, fontSize: 12 };
  const rating = catalog?.rating_avg == null ? null : Number(catalog.rating_avg).toFixed(1);
  return (
    <View style={[styles.result, { borderBottomColor: shade(p.paper, -0.12) }]}>
      <Pressable onPress={onOpen} style={({ pressed }) => [styles.open, { opacity: pressed ? 0.6 : 1 }]} accessibilityRole="button" accessibilityLabel={`${r.title}${r.author ? ` by ${r.author}` : ''}: open`}>
        {r.coverUrl ? <Image source={{ uri: r.coverUrl }} style={styles.cover} /> : <View style={[styles.cover, { backgroundColor: shade(p.paper, -0.15) }]} />}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.title, { color: p.paperInk }]} numberOfLines={2}>{r.title}</Text>
          <Text style={{ color: p.paperInk, opacity: 0.7 }} numberOfLines={1}>
            {r.author || 'Unknown author'}{r.released && isReleased(r.released, today) ? ` · ${r.released.slice(0, 4)}` : !r.released && r.year ? ` · ${r.year}` : ''}
          </Text>
          {!!r.released && !isReleased(r.released, today) && (
            <View style={[styles.upcoming, { backgroundColor: p.accent }]}>
              <Icon name="calendar-star" size={12} color="#fff" />
              <Text style={styles.upcomingText}>Not out yet · {releaseLabel(r.released, today)}</Text>
            </View>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, alignItems: 'center' }}>
            <SpiceLine spice={spice} compact />
            {rating && (
              <Text style={muted} accessibilityLabel={`Rated ${rating} by ${catalog!.rating_count} readers`}>★ {rating} ({catalog!.rating_count})</Text>
            )}
          </View>
          {known.length > 0 && <Text style={muted} numberOfLines={1}>{known.slice(0, 4).map((f) => labelOf(f.id)).join(' · ')}</Text>}
          {unsure && <Text style={[muted, { fontStyle: 'italic' }]}>Some of what you asked for isn’t known yet</Text>}
        </View>
        <Icon name="chevron-right" size={26} color={p.accent} />
      </Pressable>
      {owned ? (
        <Text style={{ color: p.accent, fontWeight: '700', fontSize: 12, width: 56, textAlign: 'center' }}>In library</Text>
      ) : (
        <Button label="TBR" icon="plus" kind="secondary" busy={adding} onPress={onAdd} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  result: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1 },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  cover: { width: 48, height: 72, borderRadius: 3 },
  title: { fontFamily: serif, fontSize: 16, fontWeight: '600' },
  upcoming: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1, marginVertical: 1 },
  upcomingText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
