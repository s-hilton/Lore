// Discover's filters: pick what a book should have, cross out what it mustn't, and save the lot to use again.
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Fold, MarkChip, TraitFolds, type Mark } from '@/components/discover/TraitChips';
import { Sheet } from '@/components/Sheet';
import { Body, Button, Chip, ChipRow, ErrorText, Field, Icon, Toggle, usePalette } from '@/components/ui';
import { cycle, filterCount, NO_FILTER, type DiscoverFilter } from '@/lib/bookFacts';
import { confirm } from '@/lib/confirm';
import type { DiscoverStore } from '@/lib/discoverStore';
import { labelOf, LENGTH_IDS, SPICE_IDS, type TraitKind } from '@/lib/traits';

const WORDS = { yes: 'included', no: 'left out' };
const PLAIN_KINDS: TraitKind[] = ['genre', 'subgenre', 'trope', 'mood', 'dynamic'];

type Props = { visible: boolean; value: DiscoverFilter; store: DiscoverStore; onApply: (f: DiscoverFilter) => void; onClose: () => void };

/** Mounted afresh each time it opens, so it starts from the filter in use. */
export function FilterSheet(props: Props) {
  return props.visible ? <Open {...props} /> : null;
}

function Open({ value, store, onApply, onClose }: Props) {
  const p = usePalette();
  const [f, setF] = useState(value);
  const [open, setOpen] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const markOf = (id: string): Mark => (f.include.includes(id) ? 'yes' : f.exclude.includes(id) ? 'no' : null);
  const press = (id: string) => setF((x) => cycle(x, id));
  const count = filterCount(f);
  const picked = (ids: readonly string[]) => ids.filter((id) => markOf(id)).length;
  const fold = (id: string) => ({ open: open.includes(id), onToggle: () => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id])) });
  const chips = (ids: readonly string[]) => (
    <ChipRow>
      {ids.map((id) => (
        <MarkChip key={id} label={labelOf(id)} mark={markOf(id)} words={WORDS} onPress={() => press(id)} />
      ))}
    </ChipRow>
  );
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const tags = [...f.include, ...f.exclude].filter((id) => id.startsWith('tag:'));

  return (
    <Sheet
      visible
      title="Filters"
      sub="Tap once to include, again to leave out, and once more to clear."
      onClose={onClose}
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button label="Clear" kind="secondary" disabled={!count} onPress={() => setF(NO_FILTER)} />
          <Button label={count ? `Show books (${count})` : 'Show books'} icon="book-search-outline" onPress={() => onApply(f)} style={{ flex: 1 }} />
        </View>
      }>
      {store.saved.length > 0 && (
        <View style={{ marginBottom: 14 }}>
          <Text style={{ color: p.paperInk, fontWeight: '700', marginBottom: 6 }}>Your saved filters</Text>
          <ChipRow>
            {store.saved.map((s) => (
              <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                <Chip label={s.name} icon="bookmark-outline" selected={JSON.stringify(s.filter) === JSON.stringify(f)} onPress={() => setF(s.filter)} />
                <Pressable
                  hitSlop={6}
                  style={{ padding: 4 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete the saved filter ${s.name}`}
                  onPress={async () => {
                    if (await confirm('Delete this filter?', `“${s.name}” will be removed from your saved filters.`, 'Delete')) await run(() => store.deleteFilter(s.id));
                  }}>
                  <Icon name="close" size={16} color={p.paperInk} style={{ opacity: 0.6 }} />
                </Pressable>
              </View>
            ))}
          </ChipRow>
        </View>
      )}

      <TraitFolds kinds={PLAIN_KINDS} markOf={markOf} onPress={press} words={WORDS} open={['genre']} />
      <Fold title="Spice" count={picked(SPICE_IDS)} {...fold('spice')}>{chips(SPICE_IDS)}</Fold>
      <Fold title="Book length" count={picked(LENGTH_IDS)} {...fold('length')}>{chips(LENGTH_IDS)}</Fold>
      <TraitFolds kinds={['series', 'audience', 'warning']} markOf={markOf} onPress={press} words={WORDS} />
      {f.exclude.some((id) => id.startsWith('warning:')) && (
        <Body muted style={{ fontSize: 13, marginBottom: 10 }}>
          Leaving a content warning out hides every book anyone has flagged for it. A book nobody has checked can still slip through: its page says when nothing has been reported.
        </Body>
      )}
      {tags.length > 0 && <Fold title="Other tags" count={tags.length} {...fold('tag')}>{chips(tags)}</Fold>}

      <View style={{ marginTop: 10 }}>
        <Text style={{ color: p.paperInk, fontWeight: '700', marginBottom: 6 }}>When you pick several of one kind</Text>
        <ChipRow>
          <Chip label="Match all of them" selected={f.match === 'all'} onPress={() => setF({ ...f, match: 'all' })} />
          <Chip label="Match any of them" selected={f.match === 'any'} onPress={() => setF({ ...f, match: 'any' })} />
        </ChipRow>
        <View style={{ marginTop: 8 }}>
          <Toggle label="Hide books already in my library" value={f.hideOwned} onChange={(hideOwned) => setF({ ...f, hideOwned })} />
          <Toggle label="Also show books with details still unknown" value={f.includeUnknown} onChange={(includeUnknown) => setF({ ...f, includeUnknown })} />
          <Toggle label="Only details confirmed by readers" value={f.confirmedOnly} onChange={(confirmedOnly) => setF({ ...f, confirmedOnly })} />
        </View>
      </View>

      {count > 0 && store.online && (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end', marginTop: 12 }}>
          <View style={{ flex: 1 }}>
            <Field label="Save these filters as" value={name} onChangeText={setName} maxLength={40} placeholder="e.g. Cozy, no heartbreak" returnKeyType="done" />
          </View>
          <Button label="Save" kind="secondary" icon="bookmark-plus-outline" busy={busy} disabled={!name.trim()} onPress={() => run(async () => { await store.saveFilter(name, f); setName(''); })} style={{ marginBottom: 12 }} />
        </View>
      )}
      <ErrorText>{error}</ErrorText>
    </Sheet>
  );
}
