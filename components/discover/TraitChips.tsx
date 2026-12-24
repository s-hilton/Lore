// Chips that can be picked, crossed out, or left alone: for filters (include, leave out), tastes (like,
// avoid) and reports (has this, doesn't). Told apart by an icon as well as colour.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ChipRow, Icon, usePalette } from '@/components/ui';
import { shade } from '@/lib/design';
import { KINDS, traitsOfKind, type TraitKind } from '@/lib/traits';

export type Mark = 'yes' | 'no' | null;

export function MarkChip({ label, mark, words, onPress }: { label: string; mark: Mark; words: { yes: string; no: string }; onPress: () => void }) {
  const p = usePalette();
  const fg = mark === 'yes' ? '#fff' : p.paperInk;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityState={{ selected: !!mark }}
      accessibilityLabel={mark ? `${label}: ${words[mark]}` : label}
      style={({ pressed }) => [
        styles.chip,
        { borderColor: mark === 'yes' ? p.accent : mark === 'no' ? p.paperInk : shade(p.paper, -0.2), backgroundColor: mark === 'yes' ? p.accent : mark === 'no' ? shade(p.paper, -0.12) : 'transparent', opacity: pressed ? 0.7 : 1 },
      ]}>
      {mark && <Icon name={mark === 'yes' ? 'check' : 'close-thick'} size={14} color={fg} />}
      <Text style={[{ color: fg, fontSize: 13 }, mark === 'no' && { textDecorationLine: 'line-through' }]}>{label}</Text>
    </Pressable>
  );
}

/** A heading that folds open, saying how many are picked inside. */
export function Fold({ title, count, open, onToggle, children }: { title: string; count: number; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const p = usePalette();
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: shade(p.paper, -0.12) }}>
      <Pressable onPress={onToggle} style={styles.fold} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={count ? `${title}, ${count} picked` : title}>
        <Text style={{ color: p.paperInk, fontWeight: '700', fontSize: 15, flex: 1 }}>{title}</Text>
        {count > 0 && (
          <View style={[styles.count, { backgroundColor: p.accent }]}>
            <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>{count}</Text>
          </View>
        )}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={22} color={p.paperInk} />
      </Pressable>
      {open && <View style={{ paddingBottom: 14 }}>{children}</View>}
    </View>
  );
}

type Props = {
  kinds: TraitKind[];
  markOf: (id: string) => Mark;
  onPress: (id: string) => void;
  words: { yes: string; no: string };
  /** Kinds open to begin with. */
  open?: TraitKind[];
};

/** Every trait of these kinds, a fold for each. */
export function TraitFolds({ kinds, markOf, onPress, words, open: first = [] }: Props) {
  const [open, setOpen] = useState<TraitKind[]>(first);
  return (
    <>
      {KINDS.filter((k) => kinds.includes(k.kind)).map(({ kind, title }) => {
        const traits = traitsOfKind(kind);
        return (
          <Fold key={kind} title={title} count={traits.filter((t) => markOf(t.id)).length} open={open.includes(kind)} onToggle={() => setOpen((o) => (o.includes(kind) ? o.filter((x) => x !== kind) : [...o, kind]))}>
            <ChipRow>
              {traits.map((t) => (
                <MarkChip key={t.id} label={t.label} mark={markOf(t.id)} words={words} onPress={() => onPress(t.id)} />
              ))}
            </ChipRow>
          </Fold>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  fold: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  count: { minWidth: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
});
