// Books you said have more to come after them: the next one once it's announced, or still watching.
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { watchPatch } from '@/components/SequelWatch';
import { Body, Button, ErrorText, Icon, Section, usePalette } from '@/components/ui';
import { shade } from '@/lib/design';
import { serif } from '@/lib/fonts';
import { useLibrary } from '@/lib/library';
import { isReleased, releaseLabel } from '@/lib/releases';
import type { Book } from '@/lib/types';

const norm = (s: string) => s.trim().toLowerCase();

export function AwaitedBooks({ today }: { today: string }) {
  const { books, addBook, updateBook } = useLibrary();
  const p = usePalette();
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Books you said have more to come: the next one once it's announced, else still watching.
  const awaited = books
    .filter((b) => b.sequel_awaited_at)
    .sort((a, b) => Number(!!b.sequel_found) - Number(!!a.sequel_found) || (b.sequel_awaited_at ?? '').localeCompare(a.sequel_awaited_at ?? ''));
  const sequelOwned = (b: Book) => {
    const f = b.sequel_found;
    return f ? books.find((x) => x.source_key === f.key || (norm(x.title) === norm(f.title) && norm(x.author) === norm(f.author))) : undefined;
  };
  /** Puts the next book on your TBR and stops watching: its release day is celebrated when it comes. */
  const addSequel = async (b: Book) => {
    const f = b.sequel_found;
    if (!f) return;
    setAdding(`sequel:${b.id}`);
    setError(null);
    try {
      await addBook({
        title: f.title,
        author: f.author,
        status: 'tbr',
        cover_url: f.cover,
        source_key: f.key,
        release_date: f.released,
        release_checked_at: f.released ? new Date().toISOString() : null,
        genre: b.genre,
        ...(f.series ? { series: f.series.slice(0, 200), series_position: f.position, series_checked_at: new Date().toISOString() } : {}),
      });
      await updateBook(b.id, watchPatch(false));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(null);
    }
  };
  const stopWatching = (b: Book) => updateBook(b.id, watchPatch(false)).catch((e) => setError((e as Error).message));

  if (!awaited.length) return null;
  return (
    <Section title="Waiting for what’s next">
      <Body muted style={{ fontSize: 13, marginBottom: 4 }}>Books you said have more to come. We keep an eye out and the next one shows up here once it’s announced.</Body>
      {awaited.map((b) => {
        const f = b.sequel_found;
        const mine = sequelOwned(b);
        const cover = f?.cover ?? null;
        return (
          <View key={b.id} style={[styles.result, { borderBottomColor: shade(p.paper, -0.12) }]}>
            <Pressable
              onPress={() => router.push({ pathname: '/book/[id]', params: { id: mine?.id ?? b.id } })}
              style={({ pressed }) => [styles.open, { opacity: pressed ? 0.6 : 1 }]}
              accessibilityRole="button"
              accessibilityLabel={f ? `${f.title}, next after ${b.title}` : `Waiting for the book after ${b.title}`}>
              {cover ? (
                <Image source={{ uri: cover }} style={styles.cover} />
              ) : (
                <View style={[styles.cover, styles.waiting, { backgroundColor: shade(p.paper, -0.15) }]}>
                  <Icon name={f ? 'book-outline' : 'help'} size={22} color={p.paperInk} style={{ opacity: 0.4 }} />
                </View>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                {f ? (
                  <>
                    <Text style={[styles.title, { color: p.paperInk }]} numberOfLines={2}>{f.title}</Text>
                    <Text style={{ color: p.paperInk, opacity: 0.7 }} numberOfLines={1}>{f.author || 'Unknown author'}</Text>
                    <View style={[styles.upcoming, { backgroundColor: p.accent }]}>
                      <Icon name={f.released && isReleased(f.released, today) ? 'party-popper' : 'calendar-star'} size={12} color="#fff" />
                      <Text style={styles.upcomingText}>
                        {!f.released ? 'Announced · no date yet' : isReleased(f.released, today) ? `Out now · ${releaseLabel(f.released, today)}` : `Coming · ${releaseLabel(f.released, today)}`}
                      </Text>
                    </View>
                    <Text style={{ color: p.paperInk, opacity: 0.55, fontSize: 12 }} numberOfLines={1}>
                      Next after {b.title}{f.series ? ` · ${f.series}${f.position != null ? ` #${f.position}` : ''}` : ''}
                    </Text>
                  </>
                ) : (
                  <>
                    <Text style={[styles.title, { color: p.paperInk }]} numberOfLines={2}>The book after {b.title}</Text>
                    <Text style={{ color: p.paperInk, opacity: 0.7 }} numberOfLines={1}>{b.author || 'Unknown author'}</Text>
                    <Text style={{ color: p.paperInk, opacity: 0.55, fontSize: 12 }}>Not announced yet · keeping an eye out</Text>
                  </>
                )}
              </View>
            </Pressable>
            {f && mine ? (
              <Pressable onPress={() => stopWatching(b)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${f.title} is in your library. Stop watching`}>
                <Text style={{ color: p.accent, fontWeight: '700', fontSize: 12, width: 56, textAlign: 'center' }}>In library{'\n'}✓ Done</Text>
              </Pressable>
            ) : f ? (
              <Button label="TBR" icon="plus" kind="secondary" busy={adding === `sequel:${b.id}`} onPress={() => addSequel(b)} />
            ) : (
              <Pressable onPress={() => stopWatching(b)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Stop watching for the book after ${b.title}`}>
                <Icon name="bell-off-outline" size={22} color={p.paperInk} style={{ opacity: 0.5 }} />
              </Pressable>
            )}
          </View>
        );
      })}
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

const styles = StyleSheet.create({
  result: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1 },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  cover: { width: 48, height: 72, borderRadius: 3 },
  title: { fontFamily: serif, fontSize: 16, fontWeight: '600' },
  upcoming: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1, marginVertical: 1 },
  upcomingText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  waiting: { alignItems: 'center', justifyContent: 'center' },
});
