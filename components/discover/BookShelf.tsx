// A shelf of suggestions: covers standing on a plank of your own bookcase's wood, each with why it's there.
import { useRef, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Cover, coverMetrics } from '@/components/library/Cover';
import { Icon, usePalette } from '@/components/ui';
import { shade, WOODS } from '@/lib/design';
import { serif } from '@/lib/fonts';
import { useLibrary } from '@/lib/library';
import type { Suggestion, SuggestionShelf } from '@/lib/recommendations';
import type { Scored } from '@/lib/recommend';
import type { Book } from '@/lib/types';

const SHELF_HEIGHT = 170;
const ITEM = 128;

export function BookShelf({ shelf, onOpen, onDismiss }: { shelf: SuggestionShelf; onOpen: (s: Scored<Suggestion>) => void; onDismiss: (s: Scored<Suggestion>) => void }) {
  const p = usePalette();
  const { design } = useLibrary();
  const wood = WOODS[design.wood];
  const list = useRef<FlatList<Scored<Suggestion>>>(null);
  const at = useRef(0);
  const [wide, setWide] = useState(0);
  // With a mouse there's nothing to swipe with, so wide screens get arrows.
  const screen = useWindowDimensions().width;
  const arrows = Platform.OS === 'web' && screen >= 700 && shelf.items.length * ITEM > wide;

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={[styles.title, { color: p.paperInk }]}>{shelf.title}</Text>
          {!!shelf.sub && <Text numberOfLines={2} style={{ color: p.paperInk, opacity: 0.65, fontSize: 13 }}>{shelf.sub}</Text>}
        </View>
        {arrows &&
          ([-1, 1] as const).map((by) => (
            <Pressable key={by} onPress={() => list.current?.scrollToOffset({ offset: Math.max(0, at.current + by * (wide - ITEM)), animated: true })} hitSlop={6} style={{ padding: 4 }} accessibilityRole="button" accessibilityLabel={`${by < 0 ? 'Back' : 'Further'} along ${shelf.title}`}>
              <Icon name={by < 0 ? 'chevron-left' : 'chevron-right'} size={26} color={p.accent} />
            </Pressable>
          ))}
      </View>
      <View onLayout={(e) => setWide(e.nativeEvent.layout.width)}>
        <View pointerEvents="none" style={[styles.back, { backgroundColor: shade(wood.dark, -0.25) }]} />
        <View pointerEvents="none" style={[styles.plank, { backgroundColor: wood.base, borderTopColor: wood.light, borderBottomColor: wood.dark }]} />
        <FlatList
          ref={list}
          horizontal
          data={shelf.items}
          keyExtractor={(s) => s.book.key}
          showsHorizontalScrollIndicator={false}
          onScroll={(e) => (at.current = e.nativeEvent.contentOffset.x)}
          scrollEventThrottle={32}
          initialNumToRender={6}
          getItemLayout={(_, i) => ({ length: ITEM, offset: ITEM * i, index: i })}
          renderItem={({ item }) => <Standing item={item} onOpen={onOpen} onDismiss={onDismiss} />}
        />
      </View>
    </View>
  );
}

function Standing({ item, onOpen, onDismiss }: { item: Scored<Suggestion>; onOpen: (s: Scored<Suggestion>) => void; onDismiss: (s: Scored<Suggestion>) => void }) {
  const p = usePalette();
  const { design } = useLibrary();
  const r = item.book.result;
  const book = { id: item.book.key, title: r.title, author: r.author, cover_url: r.coverUrl } as Book;
  const { width } = coverMetrics(book, p, SHELF_HEIGHT);
  return (
    <View style={{ width: ITEM }}>
      <View style={styles.standing}>
        <View style={{ width: width + 4 }}>
          <Cover book={book} palette={p} spineStyle={design.spines.style} shelfHeight={SHELF_HEIGHT} onPress={() => onOpen(item)} />
        </View>
      </View>
      <View style={styles.under}>
        <Text numberOfLines={3} style={{ color: p.paperInk, fontSize: 12, lineHeight: 16, flex: 1 }}>{item.reasons[0] ?? r.author}</Text>
        <Pressable onPress={() => onDismiss(item)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Hide ${r.title} from suggestions`}>
          <Icon name="close" size={16} color={p.paperInk} style={{ opacity: 0.55 }} />
        </Pressable>
      </View>
    </View>
  );
}

const PLANK = 12;
const styles = StyleSheet.create({
  section: { marginTop: 22 },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  title: { fontFamily: serif, fontSize: 18, fontWeight: '700' },
  back: { position: 'absolute', left: 0, right: 0, top: 0, height: SHELF_HEIGHT, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  plank: { position: 'absolute', left: 0, right: 0, top: SHELF_HEIGHT, height: PLANK, borderTopWidth: 2, borderBottomWidth: 2, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
  standing: { height: SHELF_HEIGHT, alignItems: 'center', justifyContent: 'flex-end' },
  under: { flexDirection: 'row', gap: 4, paddingHorizontal: 8, marginTop: PLANK + 6, minHeight: 50, alignItems: 'flex-start' },
});
