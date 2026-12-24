// "Blind date with a book": a book wrapped in brown paper and tied with twine, with a sticky note of
// clues on the front. Its title, author and cover aren't anywhere on the screen until it's unwrapped,
// for screen readers either.
import { useFonts } from 'expo-font';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { Cover, coverMetrics } from '@/components/library/Cover';
import { Body, Button, Icon, Section, usePalette } from '@/components/ui';
import type { Clues, DateBook } from '@/lib/blindDate';
import type { DiscoverResult } from '@/lib/discover';
import { useLibrary } from '@/lib/library';
import { nativeDriver, useMotion } from '@/lib/motion';
import type { Book } from '@/lib/types';
import type { useBlindDate } from '@/lib/useBlindDate';

const W = 270;
const H = 392;
const INK = '#2b211b';

type Props = { date: ReturnType<typeof useBlindDate>; settled: boolean; onOpen: (r: DiscoverResult) => void };

export function BlindDate({ date, settled, onOpen }: Props) {
  const p = usePalette();
  const { day, book, left, more, another, turn, unwrap } = date;
  /** The one unwrapped just now, which opens with a flourish. */
  const [opened, setOpened] = useState<string | null>(null);
  if (!day) return null;
  const many = day.books.length;

  return (
    <Section title="Blind date with a book">
      <Body muted style={{ fontSize: 13, marginBottom: 12 }}>
        {book ? 'Picked to suit you, and wrapped up. Go by the clues, then unwrap it to see what it is.' : !settled ? 'Wrapping one up for you…' : 'Nothing to wrap just yet. Tell us what you like under “My tastes”, and one will be waiting here.'}
      </Body>
      {book && (
        <View style={{ alignItems: 'center', gap: 12 }}>
          {book.revealed ? <Unwrapped key={book.key} book={book} fresh={opened === book.key} onOpen={() => onOpen(book.result)} /> : <Parcel clues={book.clues} />}
          {many > 1 && (
            <View style={styles.turn}>
              <Turn label="The book before" icon="chevron-left" onPress={() => turn(-1)} />
              <Text accessibilityLiveRegion="polite" style={{ color: p.paperInk, fontSize: 13 }}>Book {day.at + 1} of {many} today</Text>
              <Turn label="The book after" icon="chevron-right" onPress={() => turn(1)} />
            </View>
          )}
          <View style={styles.buttons}>
            {book.revealed ? (
              <Button label="See the book" icon="book-open-page-variant-outline" onPress={() => onOpen(book.result)} />
            ) : (
              <Button label="Unwrap it" icon="gift-open-outline" onPress={() => { setOpened(book.key); unwrap(); }} />
            )}
            {(more || many > 1) && <Button label={more ? 'Try another' : 'Next book'} icon={more ? 'refresh' : 'arrow-right'} kind="secondary" onPress={another} />}
          </View>
          <Body muted style={{ fontSize: 13, textAlign: 'center' }}>
            {more ? `${left} more ${left === 1 ? 'try' : 'tries'} today` : left ? 'That’s every match for now. More turn up as you rate books and say what you like.' : 'That’s all for today. Look back through these, and there’ll be new ones tomorrow.'}
          </Body>
        </View>
      )}
    </Section>
  );
}

function Turn({ label, icon, onPress }: { label: string; icon: 'chevron-left' | 'chevron-right'; onPress: () => void }) {
  const p = usePalette();
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} style={{ padding: 6 }}>
      <Icon name={icon} size={26} color={p.accent} />
    </Pressable>
  );
}

function Parcel({ clues }: { clues: Clues }) {
  const [loaded] = useFonts({ Caveat: require('../../assets/fonts/Caveat-Regular.ttf') });
  const said = [clues.audience, ...clues.note, clues.length].filter(Boolean).join(', ');
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`A wrapped book. The note on it says: ${said}`} style={styles.parcel}>
      <Wrapping />
      <View style={styles.stamp}>
        <Text style={styles.stampText}>{'Blind\nDate\nwith a\nBook!'}</Text>
        {!!clues.audience && <Text style={styles.audience}>{clues.audience}</Text>}
      </View>
      {!!clues.length && <View style={styles.side}><Text style={styles.sideText}>{clues.length}</Text></View>}
      <View style={styles.sticky}>
        {clues.note.map((c) => (
          <Text key={c} numberOfLines={2} style={[styles.clue, c.length > 14 && styles.longClue, loaded && { fontFamily: 'Caveat' }]}>– {c}</Text>
        ))}
      </View>
    </View>
  );
}

/** Brown paper, twine tied in a bow, a wax seal, and a sprig drawn in the corner. */
function Wrapping() {
  const twine = (d: string, w = 3.4) => (
    <G fill="none" strokeLinecap="round">
      <Path d={d} stroke="#5d4526" strokeOpacity={0.45} strokeWidth={w + 1.6} transform="translate(1 1.6)" />
      <Path d={d} stroke="#b08d58" strokeWidth={w} />
      <Path d={d} stroke="#e0c594" strokeWidth={w * 0.55} strokeDasharray="2.5 3.5" />
    </G>
  );
  return (
    <Svg width={W} height={H} viewBox="0 0 270 392" style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id="bd-paper" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#cfa67c" />
          <Stop offset="0.55" stopColor="#bf9469" />
          <Stop offset="1" stopColor="#a97f56" />
        </LinearGradient>
        <RadialGradient id="bd-wax" cx="0.38" cy="0.32" r="0.75">
          <Stop offset="0" stopColor="#d6304a" />
          <Stop offset="0.6" stopColor="#a5122c" />
          <Stop offset="1" stopColor="#74081b" />
        </RadialGradient>
      </Defs>
      <Rect width={270} height={392} rx={4} fill="url(#bd-paper)" />
      {/* Folds and edges */}
      <Path d="M0 0H9V392H0Z" fill="#fff" fillOpacity={0.1} />
      <Path d="M261 0H270V392H261Z" fill="#3a2410" fillOpacity={0.16} />
      <Path d="M0 384H270V392H0Z" fill="#3a2410" fillOpacity={0.14} />
      <Path d="M9 0V392M0 12L20 0M270 12L250 0M0 380L20 392M270 380L250 392" stroke="#6b4a2a" strokeOpacity={0.25} strokeWidth={1} />
      <Path d="M30 60L52 58M200 96L214 99M70 240L88 236M228 214L236 230M34 196L40 208M180 24L196 22" stroke="#7d5833" strokeOpacity={0.22} strokeWidth={1.2} />
      {/* A sprig, in pen */}
      <G stroke={INK} strokeOpacity={0.75} strokeWidth={1.3} fill="none" strokeLinecap="round">
        <Path d="M226 372C224 344 228 318 222 288" />
        <Path d="M225 350C236 346 243 338 245 328C234 330 227 338 225 350M226 332C215 328 209 320 208 310C218 313 225 321 226 332M225 314C234 311 240 304 241 295C232 297 226 304 225 314" />
        <Circle cx={222} cy={281} r={3.4} />
        <Path d="M222 277C217 268 227 268 222 277M226 280C234 274 236 283 226 282M224 285C230 292 221 294 222 285M219 283C211 288 209 279 218 280" />
      </G>
      {twine('M176 0C173 60 178 120 175 188C172 250 177 320 174 392')}
      {twine('M0 194C60 189 120 192 175 188C210 186 240 190 270 186')}
      {/* The bow */}
      {twine('M175 188C150 150 108 140 112 160C116 178 150 186 175 188', 3)}
      {twine('M175 188C204 160 246 152 243 172C240 188 204 192 175 188', 3)}
      {twine('M175 190C196 204 214 214 232 238', 3)}
      {twine('M175 190C160 200 150 206 140 220', 3)}
      <Ellipse cx={177} cy={209} rx={29} ry={28} fill="#2a1005" fillOpacity={0.3} />
      <Path d="M175 178C189 176 202 186 203 199C207 211 197 226 186 230C173 237 158 231 151 221C143 210 147 193 156 186C161 180 168 178 175 178Z" fill="url(#bd-wax)" />
      <Circle cx={175.5} cy={205} r={19.5} fill="none" stroke="#5f0616" strokeOpacity={0.7} strokeWidth={2} />
      <Circle cx={175} cy={204.4} r={19.5} fill="none" stroke="#f0798a" strokeOpacity={0.4} strokeWidth={1} />
      {/* An open book pressed into the wax */}
      <Path d="M175.5 199C171 195 166 195 162.500 197V212C166 210 171 210 175.500 214C180 210 185 210 188.500 212V197C185 195 180 195 175.500 199V214" fill="none" stroke="#5f0616" strokeWidth={1.8} strokeLinejoin="round" />
    </Svg>
  );
}

function Unwrapped({ book, fresh, onOpen }: { book: DateBook; fresh: boolean; onOpen: () => void }) {
  const p = usePalette();
  const { design } = useLibrary();
  const { reduced } = useMotion();
  const still = reduced || !fresh;
  const [out] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    if (still) return;
    const a = Animated.timing(out, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: nativeDriver });
    a.start();
    return () => a.stop();
  }, [out, still]);
  const r = book.result;
  const shown = { id: book.key, title: r.title, author: r.author, cover_url: r.coverUrl } as Book;
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', width: W, minHeight: H }}>
      {!still && (
        <Animated.View pointerEvents="none" aria-hidden style={[styles.parcel, { position: 'absolute', opacity: out.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0, 0] }), transform: [{ scale: out.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) }] }]}>
          <Wrapping />
        </Animated.View>
      )}
      <Animated.View style={{ alignItems: 'center', opacity: out, transform: [{ scale: out.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }}>
        <View style={{ width: coverMetrics(shown, p, 330).width + 4 }}>
          <Cover book={shown} palette={p} spineStyle={design.spines.style} shelfHeight={330} onPress={onOpen} />
        </View>
        <Text accessibilityLiveRegion="polite" style={[styles.name, { color: p.paperInk }]}>{r.title}</Text>
        <Text style={{ color: p.paperInk, opacity: 0.75, textAlign: 'center' }}>{r.author}</Text>
        <Text style={{ color: p.paperInk, opacity: 0.65, fontSize: 13, textAlign: 'center', marginTop: 4 }}>{book.clues.note.join(' · ')}</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  parcel: { width: W, height: H, borderRadius: 4, boxShadow: '0px 8px 18px rgba(0,0,0,0.35)' },
  stamp: { position: 'absolute', left: 22, top: 22, width: 140, alignItems: 'center' },
  stampText: { color: INK, fontSize: 25, lineHeight: 28, textAlign: 'center', letterSpacing: 0.5, opacity: 0.88 },
  audience: { color: INK, fontSize: 14, marginTop: 6, opacity: 0.88 },
  side: { position: 'absolute', right: -24, top: 62, width: 90, alignItems: 'center', transform: [{ rotate: '90deg' }] },
  sideText: { color: INK, fontSize: 12, opacity: 0.85 },
  sticky: { position: 'absolute', left: 16, top: 232, width: 142, minHeight: 138, paddingHorizontal: 10, paddingVertical: 12, justifyContent: 'center', backgroundColor: '#fbe98a', transform: [{ rotate: '-3deg' }], boxShadow: '1px 4px 7px rgba(50,30,10,0.4)' },
  clue: { color: '#26304f', fontSize: 20, lineHeight: 24 },
  longClue: { fontSize: 17, lineHeight: 20, paddingVertical: 1 },
  turn: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  name: { fontSize: 18, fontWeight: '700', textAlign: 'center', marginTop: 12 },
});
