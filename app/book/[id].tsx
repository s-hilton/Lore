import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { BookForm, formFromBook, formToColumns, ReleaseDateField, type BookFormValues } from '@/components/BookForm';
import { BookCommunity } from '@/components/discover/BookCommunity';
import { CoverPicker } from '@/components/CoverPicker';
import { SequelWatch } from '@/components/SequelWatch';
import { Synopsis } from '@/components/Synopsis';
import { BookCover } from '@/components/library/BookOnPodium';
import { Body, Button, ErrorText, Flames, Heading, Stars, Page, Section, usePalette } from '@/components/ui';
import { confirm } from '@/lib/confirm';
import { today, useLibrary } from '@/lib/library';
import { customShelves, daysLabel, hasProgress, progressLabel, readDays, shelfLabel } from '@/lib/queries';
import { isReleaseDate, isReleased, releaseLabel, releasePatch, useToday } from '@/lib/releases';
import { READARK_URL } from '@/lib/spice';

export default function BookScreen() {
  // `from=shelf`: opened by tapping its cover on a bookshelf, which also shows its synopsis.
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const lib = useLibrary();
  const palette = usePalette();
  const book = lib.books.find((b) => b.id === id);
  const [value, setValue] = useState<BookFormValues>(formFromBook(book));
  const [editing, setEditing] = useState(false);
  /** The cover when you started editing. */
  const [startCover, setStartCover] = useState<string | null>(book?.cover_url ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typedRelease, setTypedRelease] = useState('');
  const nowDate = useToday();

  if (!book) {
    return (
      <Page>
        <Heading>Book not found</Heading>
        <Body muted>It may have been deleted.</Body>
      </Page>
    );
  }

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run('save', async () => {
      const cols = formToColumns(value);
      const { status, release_date, cover_url, series, series_position, ...rest } = cols;
      // A spice level you change is yours now, not Readark's or an estimate.
      const patch = rest.spice === book.spice ? rest : { ...rest, spice_source: null };
      // So is a release date; clearing it lets the lookup look again.
      const release = release_date === book.release_date ? {} : release_date ? releasePatch(release_date, true) : { ...releasePatch(null, false), release_checked_at: null };
      // Only a cover you changed: the cover finder may have found one while you were editing.
      // Removing it means you'd rather have the drawn cover, so the finder leaves it alone for a while.
      const unchanged = cover_url === startCover || cover_url === book.cover_url;
      const cover = unchanged ? {} : cover_url ? { cover_url } : { cover_url: null, cover_checked_at: new Date().toISOString() };
      // A series you changed (or cleared) is yours: the series finder leaves it alone from now on.
      const seriesChanged = series !== book.series || series_position !== book.series_position;
      const seriesCols = seriesChanged ? { series, series_position, series_checked_at: new Date().toISOString() } : {};
      await lib.updateBook(book.id, { ...patch, ...release, ...cover, ...seriesCols });
      await lib.setBookTags(book.id, value.tagIds);
      if (status !== book.status) {
        if (status === 'reading') await lib.startReading(book.id, cols.started_on !== book.started_on ? cols.started_on : null);
        else await lib.setStatus(book.id, status, cols.finished_on);
      }
      setEditing(false);
    });

  const reading = book.status === 'reading';
  const onPodium = lib.currentBook?.id === book.id;
  const tagNames = book.tagIds.map((t) => lib.tags.find((x) => x.id === t)?.name).filter(Boolean);
  const statusName = shelfLabel(book.status, lib.library);

  return (
    <Page>
      <Stack.Screen options={{ title: book.title }} />
      {editing ? (
        <>
          <Heading>Edit book</Heading>
          <BookForm value={value} onChange={setValue} shared={!book.source_key || book.source_key.startsWith('lore:')} />
          <ErrorText>{error}</ErrorText>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            <Button label="Save" icon="content-save" onPress={save} busy={busy === 'save'} style={{ flex: 1 }} />
            <Button label="Cancel" kind="secondary" onPress={() => setEditing(false)} style={{ flex: 1 }} />
          </View>
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 16 }}>
            <BookCover book={book} width={110} palette={palette} />
            <View style={{ flex: 1, gap: 6 }}>
              <Heading sub={(book.author || 'Unknown author') + (book.edition ? ` · ${book.edition}` : '')}>{book.title}</Heading>
              <Body>
                {onPodium ? 'Open on the podium' : reading ? 'Currently reading (floating above the podium)' : `Shelved in ${statusName}`}
                {reading && book.started_on ? ` · started ${book.started_on}` : ''}
                {book.status === 'read' && book.finished_on ? ` · finished ${book.finished_on}` : ''}
                {book.status === 'read' && readDays(book) != null ? ` · read in ${daysLabel(readDays(book)!)}` : ''}
              </Body>
              {!!book.release_date && (
                <Body style={isReleased(book.release_date, nowDate) ? { opacity: 0.7, fontSize: 14 } : { color: palette.accent, fontWeight: '700' }}>
                  {isReleased(book.release_date, nowDate) ? releaseLabel(book.release_date, nowDate) : `Not out yet · ${releaseLabel(book.release_date, nowDate)}`}
                </Body>
              )}
              {!book.release_date && !book.release_checked_at && <Body muted style={{ fontSize: 13 }}>Looking up release date…</Body>}
              {book.rating != null && <Stars value={book.rating} />}
              <Flames value={book.spice} />
              {book.spice != null && book.spice_source === 'readark' && (
                <Body muted style={{ fontSize: 13 }}>
                  Spice from{' '}
                  <Text style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(READARK_URL)} accessibilityRole="link">
                    Readark
                  </Text>
                </Body>
              )}
              {book.spice != null && book.spice_source === 'ai' && <Body muted style={{ fontSize: 13 }}>Estimated spice (from reviews online)</Body>}
              {book.spice == null && !book.spice_checked_at && <Body muted style={{ fontSize: 13 }}>Looking up spice…</Body>}
              {!!book.genre && <Body muted>{book.genre}</Body>}
              <Body muted>{book.owned ? 'You own a physical copy' : 'Not owned'}{book.total_pages ? ` · ${book.total_pages} pages` : ''}</Body>
              {book.signed && <Body muted>Signed{book.signed_where ? ` · ${book.signed_where}` : ''}</Body>}
              {book.multiple_copies && <Body muted>{book.copy_count ? `You have ${book.copy_count} copies` : 'You have more than one copy'}</Body>}
              {book.multiple_copies &&
                book.copy_links.map((url) => (
                  <Body muted key={url} style={{ fontSize: 13 }}>
                    <Text style={{ textDecorationLine: 'underline' }} numberOfLines={1} onPress={() => /^https?:\/\//i.test(url) && Linking.openURL(url)} accessibilityRole="link">
                      {url.replace(/^https?:\/\/(www\.)?/i, '')}
                    </Text>
                  </Body>
                ))}
              {reading && hasProgress(book) && <Body muted>Progress: {progressLabel(book)}</Body>}
            </View>
          </View>
          {tagNames.length > 0 && <Body muted style={{ marginTop: 12 }}>Tags: {tagNames.join(', ')}</Body>}

          {from === 'shelf' && <Synopsis book={book} />}

          <BookCommunity book={book} />

          {/* The cover finder found nothing: add one yourself, from Google Images or your photos. */}
          {!book.cover_url && !!book.cover_checked_at && (
            <CoverPicker
              title={book.title}
              author={book.author}
              value={null}
              onChange={(url) => url && run('cover', () => lib.updateBook(book.id, { cover_url: url }))}
              shared={!book.source_key || book.source_key.startsWith('lore:')}
            />
          )}

          {/* The lookup found no release date: add it yourself. */}
          {!book.release_date && !!book.release_checked_at && (
            <Section title="Release date">
              <Body muted style={{ fontSize: 13, marginBottom: 8 }}>
                We couldn’t find when this book was (or will be) released. If you know, add it here. A book that isn’t out yet will glow on its shelf the day it comes out.
              </Body>
              <ReleaseDateField value={typedRelease} onChange={setTypedRelease} />
              <Button
                label="Save release date"
                icon="calendar-check"
                kind="secondary"
                busy={busy === 'release'}
                disabled={!isReleaseDate(typedRelease.trim())}
                onPress={() => run('release', async () => { await lib.updateBook(book.id, releasePatch(typedRelease.trim(), true)); setTypedRelease(''); })}
              />
            </Section>
          )}
          <ErrorText>{error}</ErrorText>

          {book.status === 'read' && <SequelWatch book={book} />}

          <Section title="Actions">
            <View style={{ gap: 10 }}>
              {reading ? (
                <>
                  <Button label="Log progress" icon="bookmark-outline" onPress={() => router.push({ pathname: '/progress', params: { id: book.id } })} />
                  {!onPodium && (
                    <Button label="Put it on the podium" icon="book-open-page-variant" kind="secondary" busy={busy === 'settle'} onPress={() => run('settle', async () => { await lib.settleBook(book.id); router.navigate('/'); })} />
                  )}
                </>
              ) : (
                <Button label="Start reading" icon="book-open-page-variant" busy={busy === 'start'} onPress={() => run('start', async () => { await lib.startReading(book.id); router.navigate('/'); })} />
              )}
              {book.status !== 'read' && (
                <Button label="Mark finished" icon="check-decagram" kind="secondary" busy={busy === 'read'} onPress={() => run('read', async () => { await lib.setStatus(book.id, 'read', today()); router.push({ pathname: '/finished', params: { id: book.id } }); })} />
              )}
              {book.status !== 'dnf' && (
                <Button label="Did not finish" icon="close-octagon-outline" kind="secondary" busy={busy === 'dnf'} onPress={() => run('dnf', () => lib.setStatus(book.id, 'dnf'))} />
              )}
              {book.status !== 'tbr' && (
                <Button label="Move to TBR" icon="bookmark-plus-outline" kind="secondary" busy={busy === 'tbr'} onPress={() => run('tbr', () => lib.setStatus(book.id, 'tbr'))} />
              )}
              {customShelves(lib.library)
                .filter((c) => c.shelf !== book.status)
                .map((c) => (
                  <Button key={c.shelf} label={`Move to ${c.name}`} icon="bookshelf" kind="secondary" busy={busy === c.shelf} onPress={() => run(c.shelf, () => lib.setStatus(book.id, c.shelf))} />
                ))}
              <Button label="Edit details" icon="pencil" kind="secondary" onPress={() => { setValue(formFromBook(book)); setStartCover(book.cover_url); setEditing(true); }} />
              <Button
                label="Delete book"
                icon="trash-can-outline"
                kind="ghost"
                onPress={async () => {
                  if (await confirm('Delete this book?', `“${book.title}” will be removed from your library.`, 'Delete')) {
                    await run('delete', () => lib.deleteBook(book.id));
                    router.back();
                  }
                }}
              />
            </View>
          </Section>
        </>
      )}
    </Page>
  );
}
