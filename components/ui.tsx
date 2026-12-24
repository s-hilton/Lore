import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PALETTES, shade, type Palette } from '@/lib/design';
import { useTopRoom } from '@/lib/safeArea';
import { serif } from '@/lib/fonts';
import { useLibrary } from '@/lib/library';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];
export const Icon = MaterialCommunityIcons;

export function usePalette(): Palette {
  return PALETTES[useLibrary().design.palette];
}

/**
 * Scrollable parchment page used by every non-room screen. `noHeader`: the screen has no header bar
 * above it, so the page keeps its own room clear of the top of the screen.
 */
export function Page({ children, contentStyle, noHeader }: PropsWithChildren<{ contentStyle?: StyleProp<ViewStyle>; noHeader?: boolean }>) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const top = useTopRoom();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: p.wall }}
      contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + 32 }, noHeader && { paddingTop: top }, contentStyle]}
      keyboardShouldPersistTaps="handled">
      <View style={[styles.sheet, { backgroundColor: p.paper }]}>{children}</View>
    </ScrollView>
  );
}

/**
 * A full-screen form with no header bar (signing in, creating an account, setting up the library):
 * what you read and fill in sits in the middle of the screen, well clear of the top, and the buttons
 * sit along the bottom, where a thumb reaches them easily.
 */
export function FormScreen({ children, footer }: PropsWithChildren<{ footer: ReactNode }>) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const top = useTopRoom();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: p.wall }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.page, { flexGrow: 1, justifyContent: 'center', paddingTop: top, paddingBottom: 16 }]}
        keyboardShouldPersistTaps="handled">
        <View style={[styles.sheet, { backgroundColor: p.paper }]}>{children}</View>
      </ScrollView>
      <View
        style={[
          styles.footer,
          { backgroundColor: p.paper, borderTopColor: shade(p.paper, -0.12), paddingBottom: insets.bottom + 14, paddingLeft: insets.left + 16, paddingRight: insets.right + 16 },
        ]}>
        <View style={styles.footerInner}>{footer}</View>
      </View>
    </KeyboardAvoidingView>
  );
}

export function Heading({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  const p = usePalette();
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={[styles.heading, { color: p.paperInk }]}>{children}</Text>
      {sub ? <Text style={[styles.sub, { color: p.paperInk }]}>{sub}</Text> : null}
    </View>
  );
}

export function Section({ title, children, right }: PropsWithChildren<{ title: string; right?: ReactNode }>) {
  const p = usePalette();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={[styles.sectionTitle, { color: p.paperInk }]}>{title}</Text>
        {right}
      </View>
      {children}
    </View>
  );
}

export function Body({ children, muted, style }: PropsWithChildren<{ muted?: boolean; style?: StyleProp<any> }>) {
  const p = usePalette();
  return <Text style={[{ color: p.paperInk, opacity: muted ? 0.65 : 1, fontSize: 15, lineHeight: 21 }, style]}>{children}</Text>;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost';
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
};
export function Button({ label, onPress, kind = 'primary', icon, disabled, busy, style }: ButtonProps) {
  const p = usePalette();
  const bg = kind === 'primary' ? p.accent : kind === 'danger' ? '#c8261f' : kind === 'secondary' ? shade(p.paper, -0.08) : 'transparent';
  const fg = kind === 'primary' || kind === 'danger' ? '#fff' : p.paperInk;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, icon, onLongPress, swatch }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName; onLongPress?: () => void; swatch?: string | null }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      style={[styles.chip, { borderColor: selected ? p.accent : shade(p.paper, -0.2), backgroundColor: selected ? p.accent : 'transparent' }]}>
      {icon && <Icon name={icon} size={14} color={selected ? '#fff' : p.paperInk} />}
      {swatch && <View style={[styles.swatch, { backgroundColor: swatch }]} />}
      <Text style={{ color: selected ? '#fff' : p.paperInk, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export const ChipRow = ({ children }: PropsWithChildren) => <View style={styles.chipRow}>{children}</View>;

export function Field({ label, ...input }: { label: string } & ComponentProps<typeof TextInput>) {
  const p = usePalette();
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={[styles.label, { color: p.paperInk }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={shade(p.paperInk, 0.55)}
        {...input}
        style={[styles.input, { color: p.paperInk, borderColor: shade(p.paper, -0.22), backgroundColor: shade(p.paper, 0.4) }, input.style]}
      />
    </View>
  );
}

/** Spice as 0–5 flames. Pass onChange to make it editable (tap the same flame again to clear). */
export function Flames({ value, onChange, size = 20 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }) {
  const p = usePalette();
  const lit = '#e2561f';
  return (
    <View style={styles.flames} accessibilityLabel={`Spice ${value ?? 'not set'} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = value != null && n <= value;
        const icon = <Icon name="fire" size={size} color={on ? lit : shade(p.paper, -0.22)} />;
        return onChange ? (
          <Pressable key={n} hitSlop={4} onPress={() => onChange(value === n ? null : n)} accessibilityLabel={`${n} flames`}>
            {icon}
          </Pressable>
        ) : (
          <View key={n}>{icon}</View>
        );
      })}
      {onChange && (
        <Pressable onPress={() => onChange(0)} style={{ marginLeft: 6 }} accessibilityLabel="No spice">
          <Text style={{ color: p.paperInk, opacity: value === 0 ? 1 : 0.5, fontSize: 12 }}>{value === 0 ? 'None ✓' : 'None'}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Star icon for a rating at position n (1–5): full, half or empty. */
const starIcon = (value: number | null, n: number) => (value == null || value < n - 0.5 ? 'star-outline' : value < n ? 'star-half-full' : 'star');

/**
 * Half-star rating, ½ to 5. Tap the left half of a star for a half, the right half for a whole
 * star; tap your current rating again to clear it.
 */
export function Stars({ value, onChange, size = 20 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }) {
  const p = usePalette();
  const lit = '#e0a526';
  const label = value ? `Rated ${formatRating(value)} of 5 stars` : 'Not rated';
  return (
    <View style={styles.flames} accessibilityLabel={onChange ? undefined : label}>
      {[1, 2, 3, 4, 5].map((n) => {
        const name = starIcon(value, n);
        const icon = <Icon name={name} size={size} color={name === 'star-outline' ? shade(p.paper, -0.22) : lit} />;
        if (!onChange) return <View key={n}>{icon}</View>;
        const pick = (v: number) => onChange(value === v ? null : v);
        return (
          <View key={n}>
            {icon}
            <Pressable style={[styles.half, { left: 0 }]} hitSlop={{ top: 6, bottom: 6, left: n === 1 ? 6 : 0 }} onPress={() => pick(n - 0.5)} accessibilityRole="button" accessibilityLabel={`${formatRating(n - 0.5)} stars`} />
            <Pressable style={[styles.half, { right: 0 }]} hitSlop={{ top: 6, bottom: 6, right: n === 5 ? 6 : 0 }} onPress={() => pick(n)} accessibilityRole="button" accessibilityLabel={`${n} ${n === 1 ? 'star' : 'stars'}`} />
          </View>
        );
      })}
      {onChange && value != null && <Text style={{ color: p.paperInk, marginLeft: 8, fontSize: 14, fontWeight: '700' }}>{formatRating(value)}</Text>}
    </View>
  );
}

/** 4.5 → "4½", 3 → "3", 0.5 → "½". */
export const formatRating = (v: number) => {
  const whole = Math.floor(v);
  return v - whole >= 0.5 ? `${whole || ''}½` : String(whole);
};

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const p = usePalette();
  return (
    <Pressable onPress={() => onChange(!value)} style={styles.toggle} accessibilityRole="switch" accessibilityState={{ checked: value }}>
      <Icon name={value ? 'checkbox-marked' : 'checkbox-blank-outline'} size={22} color={value ? p.accent : p.paperInk} />
      <Text style={{ color: p.paperInk, fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}

/** A row of labelled options; `swatch` draws a colour dot. */
export function OptionPicker<T extends string>({ options, value, onChange, swatch }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; swatch?: (id: T) => string | null }) {
  return (
    <ChipRow>
      {options.map((o) => (
        <Chip key={o.id} label={o.label} selected={o.id === value} onPress={() => onChange(o.id)} swatch={swatch?.(o.id) ?? null} />
      ))}
    </ChipRow>
  );
}

export function ErrorText({ children }: PropsWithChildren) {
  if (!children) return null;
  return <Text style={styles.error}>{children}</Text>;
}

export const entries = <K extends string>(rec: Record<K, string>) => (Object.keys(rec) as K[]).map((id) => ({ id, label: rec[id] }));

const styles = StyleSheet.create({
  half: { position: 'absolute', top: 0, bottom: 0, width: '50%' },
  page: { padding: 16, alignItems: 'center' },
  sheet: { width: '100%', maxWidth: 720, borderRadius: 14, padding: 18 },
  footer: { borderTopWidth: 1, paddingTop: 12 },
  footerInner: { width: '100%', maxWidth: 720, alignSelf: 'center', gap: 8 },
  heading: { fontFamily: serif, fontSize: 26, fontWeight: '700' },
  sub: { opacity: 0.65, marginTop: 4, fontSize: 14 },
  section: { marginTop: 18 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  sectionTitle: { fontFamily: serif, fontSize: 18, fontWeight: '700' },
  button: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12 },
  buttonText: { fontWeight: '700', fontSize: 15 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 4, opacity: 0.8 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  flames: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  swatch: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)' },
  error: { color: '#c8261f', marginVertical: 8 },
});
