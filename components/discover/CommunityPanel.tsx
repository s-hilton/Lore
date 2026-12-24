// What readers and catalogues say a book is like: community rating and spice, tropes, moods, content
// warnings and the rest, always saying how sure anyone is; and a button to add what you think.
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { TraitFolds, type Mark } from '@/components/discover/TraitChips';
import { Sheet } from '@/components/Sheet';
import { Body, Button, ErrorText, Flames, Icon, Section, Stars, usePalette, type IconName } from '@/components/ui';
import { STANDING_LABEL, type BookFacts, type CatalogBook, type Fact, type Standing } from '@/lib/bookFacts';
import { myReport, NO_REPORT, shareReport, type Report } from '@/lib/catalog';
import { shade } from '@/lib/design';
import { catalogKey, KINDS, kindOf, labelOf, traitById } from '@/lib/traits';

const STANDING_ICON: Record<Standing, IconName> = { confirmed: 'check-decagram', reported: 'account-outline', listed: 'book-outline', disputed: 'help-circle-outline' };
const readers = (n: number) => `${n} ${n === 1 ? 'reader' : 'readers'}`;

type Props = {
  title: string;
  author: string;
  facts: BookFacts;
  catalog: CatalogBook | null;
  /** Your own rating and spice for it, offered (never sent by itself) when you share your view. */
  yours?: { rating: number | null; spice: number | null };
};

export function CommunityPanel({ title, author, facts, catalog, yours }: Props) {
  const p = usePalette();
  const [sharing, setSharing] = useState(false);
  const known = [...facts.facts.values()].filter((f) => traitById(f.id));
  const groups = KINDS.map((k) => ({ ...k, facts: known.filter((f) => kindOf(f.id) === k.kind).sort(bySureness) })).filter((g) => g.facts.length);
  const missing = KINDS.filter((k) => k.kind !== 'warning' && k.kind !== 'subgenre' && !groups.some((g) => g.kind === k.kind)).map((k) => k.title.toLowerCase());
  const standings = (['confirmed', 'reported', 'listed', 'disputed'] as const).filter((s) => known.some((f) => f.standing === s));
  const canShare = !!catalogKey(title, author);

  return (
    <Section title="What readers say">
      <View style={{ gap: 6 }}>
        {catalog?.rating_avg != null ? (
          <View style={styles.row} accessible accessibilityLabel={`Community rating ${Number(catalog.rating_avg).toFixed(1)} of 5 from ${readers(catalog.rating_count)}`}>
            <Stars value={Math.round(Number(catalog.rating_avg) * 2) / 2} size={18} />
            <Text style={{ color: p.paperInk, fontSize: 13 }}>{Number(catalog.rating_avg).toFixed(1)} from {readers(catalog.rating_count)}</Text>
          </View>
        ) : (
          <Body muted style={{ fontSize: 13 }}>No community rating yet.</Body>
        )}
        {catalog?.spice_avg != null && (
          <View style={styles.row} accessible accessibilityLabel={`Community spice ${Number(catalog.spice_avg).toFixed(1)} of 5 from ${readers(catalog.spice_count)}`}>
            <Flames value={Math.round(Number(catalog.spice_avg))} size={18} />
            <Text style={{ color: p.paperInk, fontSize: 13 }}>{Number(catalog.spice_avg).toFixed(1)} from {readers(catalog.spice_count)}</Text>
          </View>
        )}
      </View>

      {groups.map((g) => (
        <View key={g.kind} style={{ marginTop: 12 }}>
          <Text style={[styles.kind, { color: p.paperInk }]}>{g.title}</Text>
          <View style={styles.chips}>
            {g.facts.map((f) => (
              <FactChip key={f.id} fact={f} />
            ))}
          </View>
        </View>
      ))}
      {!groups.some((g) => g.kind === 'warning') && (
        <View style={{ marginTop: 12 }}>
          <Text style={[styles.kind, { color: p.paperInk }]}>Content warnings</Text>
          <Body muted style={{ fontSize: 13 }}>None reported yet. That doesn’t mean there are none.</Body>
        </View>
      )}
      {missing.length > 0 && <Body muted style={{ fontSize: 13, marginTop: 10 }}>Not known yet: {missing.join(', ')}.</Body>}

      {standings.length > 0 && (
        <View style={{ marginTop: 12, gap: 3 }}>
          {standings.map((s) => (
            <View key={s} style={styles.row}>
              <Icon name={STANDING_ICON[s]} size={14} color={p.paperInk} style={{ opacity: 0.7 }} />
              <Text style={{ color: p.paperInk, opacity: 0.7, fontSize: 12 }}>{STANDING_LABEL[s]}</Text>
            </View>
          ))}
        </View>
      )}

      {canShare && <Button label="Read it? Add what you know" icon="feather" kind="secondary" onPress={() => setSharing(true)} style={{ marginTop: 14 }} />}
      {sharing && <ShareSheet title={title} author={author} facts={facts} yours={yours} onClose={() => setSharing(false)} />}
    </Section>
  );
}

const ORDER: Standing[] = ['confirmed', 'reported', 'listed', 'disputed'];
const bySureness = (a: Fact, b: Fact) => ORDER.indexOf(a.standing) - ORDER.indexOf(b.standing) || b.yes - a.yes || labelOf(a.id).localeCompare(labelOf(b.id));

/** One thing said about a book: an icon for how sure it is, and how many readers said so. */
function FactChip({ fact }: { fact: Fact }) {
  const p = usePalette();
  const sure = fact.standing === 'confirmed';
  const says = fact.standing === 'disputed' ? `, ${fact.yes} for and ${fact.no} against` : fact.yes ? `, ${readers(fact.yes)}` : '';
  return (
    <View
      accessible
      accessibilityLabel={`${labelOf(fact.id)}: ${STANDING_LABEL[fact.standing]}${says}`}
      style={[styles.chip, { borderColor: sure ? p.accent : shade(p.paper, -0.2), borderStyle: sure ? 'solid' : 'dashed', opacity: fact.standing === 'disputed' ? 0.6 : 1 }]}>
      <Icon name={STANDING_ICON[fact.standing]} size={13} color={sure ? p.accent : p.paperInk} />
      <Text style={{ color: p.paperInk, fontSize: 13 }}>
        {labelOf(fact.id)}
        {fact.yes > 0 ? ` · ${fact.yes}` : ''}
      </Text>
    </View>
  );
}

const WORDS = { yes: 'it has this', no: 'it doesn’t have this' };

/** Your say on a book, added to everyone's. */
function ShareSheet({ title, author, facts, yours, onClose }: Omit<Props, 'catalog'> & { onClose: () => void }) {
  const [report, setReport] = useState<Report | null>(null);
  const [had, setHad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const key = catalogKey(title, author)!;

  useEffect(() => {
    let live = true;
    myReport(key)
      .catch(() => null)
      .then((r) => {
        if (!live) return;
        // Without what you shared before, saving would wipe it: so it has to load first.
        if (!r) return setError('What you shared before couldn’t be loaded. Check your connection and try again.');
        const before = r.rating != null || r.spice != null || r.yes.length + r.no.length > 0;
        setError(null);
        setHad(before);
        setReport(before ? r : { ...NO_REPORT, rating: yours?.rating ?? null, spice: yours?.spice ?? null });
      });
    return () => {
      live = false;
    };
    // Your rating is only the starting point: it changing doesn't start this over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tries]);

  const share = async (r: Report) => {
    setBusy(true);
    setError(null);
    try {
      await shareReport({ title, author }, r);
      onClose();
    } catch (e) {
      setError(`Couldn’t share: ${(e as Error).message}`);
      setBusy(false);
    }
  };
  const markOf = (id: string): Mark => (report?.yes.includes(id) ? 'yes' : report?.no.includes(id) ? 'no' : null);
  const press = (id: string) =>
    setReport((r) => {
      if (!r) return r;
      const yes = r.yes.filter((x) => x !== id);
      const no = r.no.filter((x) => x !== id);
      return r.yes.includes(id) ? { ...r, yes, no: [...no, id] } : r.no.includes(id) ? { ...r, yes, no } : { ...r, yes: [...yes, id], no };
    });
  const empty = !report || (report.rating == null && report.spice == null && !report.yes.length && !report.no.length);
  const suggested = [...new Set([...facts.facts.keys()].filter((id) => traitById(id)).map((id) => traitById(id)!.kind))];

  return (
    <Sheet
      visible
      title={`About ${title}`}
      sub="All optional. Added to every reader’s totals without your name. Your own tags, notes and ratings stay private."
      onClose={onClose}
      footer={
        <>
          <ErrorText>{error}</ErrorText>
          {!report && error ? (
            <Button label="Try again" icon="refresh" onPress={() => { setError(null); setTries((n) => n + 1); }} />
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {had && <Button label="Take mine back" kind="secondary" disabled={busy} onPress={() => share(NO_REPORT)} />}
              <Button label={had ? 'Update' : 'Share with readers'} icon="feather" busy={busy} disabled={empty} onPress={() => report && share(report)} style={{ flex: 1 }} />
            </View>
          )}
        </>
      }>
      {!report ? (
        !error && <ActivityIndicator style={{ margin: 20 }} />
      ) : (
        <>
          <Section title="Rating">
            <Stars value={report.rating} onChange={(rating) => setReport({ ...report, rating })} size={30} />
          </Section>
          <Section title="Spice">
            <Flames value={report.spice} onChange={(spice) => setReport({ ...report, spice })} size={28} />
          </Section>
          <Body muted style={{ fontSize: 13, marginTop: 18, marginBottom: 8 }}>Tap once if the book has it, again if it doesn’t (to correct something listed by mistake).</Body>
          <TraitFolds kinds={KINDS.map((k) => k.kind)} markOf={markOf} onPress={press} words={WORDS} open={['trope', 'mood', ...suggested.filter((k) => k === 'warning')]} />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kind: { fontWeight: '700', fontSize: 13, opacity: 0.8, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 4 },
});
