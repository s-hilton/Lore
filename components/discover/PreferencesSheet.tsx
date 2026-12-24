// What you like and don't, told to Discover outright: a starting point for a new reader, and a nudge for
// everyone else.
import { useState } from 'react';
import { View } from 'react-native';

import { TraitFolds, type Mark } from '@/components/discover/TraitChips';
import { Sheet } from '@/components/Sheet';
import { Body, Button, Chip, ChipRow, ErrorText, Field, Section, Toggle } from '@/components/ui';
import type { DiscoverStore } from '@/lib/discoverStore';
import { authorId } from '@/lib/recommend';

const WORDS = { yes: 'you like this', no: 'you’d rather avoid this' };

export function PreferencesSheet({ visible, store, onClose }: { visible: boolean; store: DiscoverStore; onClose: () => void }) {
  return visible ? <Open store={store} onClose={onClose} /> : null;
}

function Open({ store, onClose }: { store: DiscoverStore; onClose: () => void }) {
  const [v, setV] = useState(store.preferences);
  const [author, setAuthor] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const markOf = (id: string): Mark => (v.likes.includes(id) ? 'yes' : v.avoids.includes(id) ? 'no' : null);
  const without = (l: string[], id: string) => l.filter((x) => x !== id);
  const press = (id: string) =>
    setV((x) => {
      const likes = without(x.likes, id);
      const avoids = without(x.avoids, id);
      if (id.startsWith('warning:')) return { ...x, avoids: x.avoids.includes(id) ? avoids : [...avoids, id] }; // nothing to like there
      return x.likes.includes(id) ? { ...x, likes, avoids: [...avoids, id] } : x.avoids.includes(id) ? { ...x, avoids } : { ...x, likes: [...likes, id] };
    });
  const withAuthor = (x: typeof v) => {
    const name = author.trim().slice(0, 100);
    return name && !x.authors.some((a) => authorId(a) === authorId(name)) ? { ...x, authors: [...x.authors, name].slice(0, 50) } : x;
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await store.savePreferences(withAuthor(v));
      onClose();
    } catch (e) {
      setError(`Couldn’t save: ${(e as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible
      title="What do you like to read?"
      sub="Tap once for what you like, again for what you’d rather avoid. A few is plenty: suggestions also learn from what you read and rate. Only you can see this."
      onClose={onClose}
      footer={
        <>
          <ErrorText>{error}</ErrorText>
          <Button label="Save my tastes" icon="check" busy={busy} disabled={!store.online} onPress={save} />
        </>
      }>
      <TraitFolds kinds={['genre', 'subgenre', 'trope', 'mood', 'dynamic', 'audience', 'warning']} markOf={markOf} onPress={press} words={WORDS} open={['genre', 'trope', 'mood']} />

      <Section title="Favorite authors">
        {v.authors.length > 0 && (
          <View style={{ marginBottom: 10 }}>
            <ChipRow>
              {v.authors.map((a) => (
                <Chip key={a} label={a} icon="close" selected onPress={() => setV({ ...v, authors: v.authors.filter((x) => x !== a) })} />
              ))}
            </ChipRow>
          </View>
        )}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label="Add an author" value={author} onChangeText={setAuthor} placeholder="e.g. Sarah J. Maas" onSubmitEditing={() => { setV(withAuthor(v)); setAuthor(''); }} />
          </View>
          <Button label="Add" kind="secondary" disabled={!author.trim()} onPress={() => { setV(withAuthor(v)); setAuthor(''); }} style={{ marginBottom: 12 }} />
        </View>
      </Section>

      <Section title="What to suggest">
        <Toggle label="Suggest books I’ve already finished" value={v.include_finished} onChange={(include_finished) => setV({ ...v, include_finished })} />
        <Toggle label="Suggest books I didn’t finish" value={v.include_dnf} onChange={(include_dnf) => setV({ ...v, include_dnf })} />
        {store.dismissed.length > 0 && (
          <>
            <Body muted style={{ fontSize: 13, marginTop: 8, marginBottom: 6 }}>
              You’ve hidden {store.dismissed.length} {store.dismissed.length === 1 ? 'book' : 'books'}. Tap one to bring it back.
            </Body>
            <ChipRow>
              {store.dismissed.slice(0, 30).map((d) => (
                <Chip key={d.book_key} label={d.title} icon="restore" onPress={() => store.restore([d.book_key]).catch((e) => setError((e as Error).message))} />
              ))}
            </ChipRow>
          </>
        )}
      </Section>
    </Sheet>
  );
}
