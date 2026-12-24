// The words Discover uses to say what a book is like: genres and subgenres, tropes, moods, relationship
// dynamics, audience, whether a series is finished, and content warnings. One fixed list, shared by
// everyone, so readers' reports add up without anyone tidying them (your own tags stay your own: they
// are never turned into any of these for other readers).
//
// Pure: no network. The database keeps the same list of ids (catalog_vocabulary, in
// supabase/migrations/20270102000000_discover_catalog.sql); tests/traits.test.js checks the two agree, so
// a new trait here needs a migration that adds it there.

export type TraitKind = 'genre' | 'subgenre' | 'trope' | 'mood' | 'dynamic' | 'audience' | 'series' | 'warning';

export type Trait = {
  /** "trope:enemies-to-lovers" */
  id: string;
  kind: TraitKind;
  label: string;
  /** Finds it among a catalogue's subjects (each one lower case, on its own). */
  test: RegExp | null;
  /** Clear enough to be trusted in a blurb too ("an enemies-to-lovers romance"). */
  blurb: boolean;
  /** How Open Library files it, for searching by it; the label if not given. */
  subjects: string[];
  /** Readark's slug for it, as a trope or a subgenre (https://readark.app/developers/). */
  readark?: { by: 'trope' | 'subgenre'; slug: string };
};

export const KINDS: { kind: TraitKind; title: string; hint: string }[] = [
  { kind: 'genre', title: 'Genres', hint: 'Genre' },
  { kind: 'subgenre', title: 'Subgenres', hint: 'Subgenre' },
  { kind: 'trope', title: 'Tropes', hint: 'Trope' },
  { kind: 'mood', title: 'Moods', hint: 'Mood' },
  { kind: 'dynamic', title: 'Relationship dynamics', hint: 'Relationship' },
  { kind: 'audience', title: 'Target audience', hint: 'Audience' },
  { kind: 'series', title: 'Series', hint: 'Series' },
  { kind: 'warning', title: 'Content warnings', hint: 'Content warning' },
];

type Options = { blurb?: boolean; subjects?: string[]; trope?: string; subgenre?: string };

const list: Trait[] = [];
const slug = (label: string) => label.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const add = (kind: TraitKind, label: string, test: RegExp | null = null, o: Options = {}) =>
  list.push({
    id: `${kind}:${slug(label)}`,
    kind,
    label,
    test,
    blurb: !!o.blurb,
    subjects: o.subjects ?? [label.toLowerCase().replace(/[/&]/g, ' ')],
    ...(o.trope ? { readark: { by: 'trope' as const, slug: o.trope } } : o.subgenre ? { readark: { by: 'subgenre' as const, slug: o.subgenre } } : {}),
  });

// Genres: the same names books in your library use (GENRES in lib/discover.ts).
add('genre', 'Romance', /\bromance\b|love stories/);
add('genre', 'Fantasy', /\bfantasy\b/);
add('genre', 'Romantasy', /\bromantasy\b|romantic fantasy|fantasy romance/, { subjects: ['romantasy', 'romantic fantasy', 'fantasy romance'], subgenre: 'dark-romantasy' });
add('genre', 'Contemporary', /\bcontemporary\b/);
add('genre', 'Historical fiction', /historical (fiction|romance)/);
add('genre', 'Paranormal', /\bparanormal\b|vampires?|werewol(f|ves)|shifters?/, { subgenre: 'dark-paranormal' });
add('genre', 'Thriller', /\bthrillers?\b|suspense/);
add('genre', 'Mystery', /\bmyster(y|ies)\b|detective/);
add('genre', 'Horror', /\bhorror\b/);
add('genre', 'Science fiction', /science fiction|\bsci-?fi\b|dystopia/);
add('genre', 'Young adult', /young adult|juvenile fiction|\bya\b/);
add('genre', 'Literary fiction', /literary fiction/);

add('subgenre', 'Dark romance', /dark romance/, { blurb: true });
add('subgenre', 'Contemporary romance', /contemporary romance/, { blurb: true });
add('subgenre', 'Paranormal romance', /paranormal romance|dark paranormal/, { blurb: true });
add('subgenre', 'Historical romance', /historical romance|regency romance/, { blurb: true });
add('subgenre', 'Romantic suspense', /romantic suspense/, { blurb: true });
add('subgenre', 'Romantic comedy', /romantic comed(y|ies)|\brom-?coms?\b/, { blurb: true, subjects: ['romantic comedy', 'romcom'] });
add('subgenre', 'Sports romance', /sports? romance|hockey romance|football romance/, { blurb: true });
add('subgenre', 'Mafia romance', /\bmafia\b|mob romance/, { blurb: true, subjects: ['mafia', 'mafia romance'], subgenre: 'mafia-mob-romance' });
add('subgenre', 'Motorcycle club', /motorcycle (club|gang)|\bmc \(motorcycle/, { blurb: true, subgenre: 'mc-romance' });
add('subgenre', 'Sci-fi romance', /(sci-?fi|science fiction|alien)( dark)? romance|sci-?fi \/ alien/, { blurb: true, subgenre: 'sci-fi-alien-romance' });
add('subgenre', 'Monster romance', /monster romance/, { blurb: true });
add('subgenre', 'Omegaverse', /omegaverse|\ba\/b\/o\b/, { blurb: true });
add('subgenre', 'Bully romance', /bully romance|^bully$/, { blurb: true, subgenre: 'bully-romance' });
add('subgenre', 'Small town', /small[- ]town/, { blurb: true, subjects: ['small town', 'small town romance'] });
add('subgenre', 'Western', /\bwesterns?\b|\bcowboys?\b/, { subjects: ['western', 'cowboys'] });
add('subgenre', 'Epic fantasy', /epic fantasy|high fantasy/, { blurb: true, subjects: ['epic fantasy', 'high fantasy'] });
add('subgenre', 'Urban fantasy', /urban fantasy/, { blurb: true });
add('subgenre', 'Dark fantasy', /dark (fantasy|romantasy)/, { blurb: true });
add('subgenre', 'Cozy fantasy', /co[sz]y fantasy/, { blurb: true });
add('subgenre', 'Fae', /\bfae\b|\bfa(ir|er)ies\b/, { subjects: ['fae', 'fairies'] });
add('subgenre', 'Vampires', /\bvampires?\b/);
add('subgenre', 'Shifters', /shifters?\b|werewol(f|ves)/, { subjects: ['shifters', 'werewolves'] });
add('subgenre', 'Witches', /\bwitch(es|craft)?\b/);
add('subgenre', 'Dragons', /\bdragons?\b/);
add('subgenre', 'Myth retelling', /myth(ology)? retelling|\bmythology\b|greek myth/, { subjects: ['mythology', 'greek mythology'] });
add('subgenre', 'Fairy tale retelling', /fairy ?tale retelling|fairy tales/, { subjects: ['fairy tales', 'fairy tale retelling'] });
add('subgenre', 'Magical realism', /magic(al)? realism/, { blurb: true, subjects: ['magical realism', 'magic realism'] });
add('subgenre', 'Dark academia', /dark academia/, { blurb: true, subgenre: 'dark-academia' });
add('subgenre', 'Magic academy', /magic(al)? academy|academy romance|boarding schools?/, { subjects: ['magic academy', 'boarding schools'] });
add('subgenre', 'Gothic', /\bgothic\b/);
add('subgenre', 'Dystopian', /dystopian?s?\b/, { subjects: ['dystopian', 'dystopias'] });
add('subgenre', 'Post-apocalyptic', /post-?apocalyptic/, { blurb: true });
add('subgenre', 'Space opera', /space opera/, { blurb: true });
add('subgenre', 'Time travel', /time travel/, { blurb: true });
add('subgenre', 'Cozy mystery', /co[sz]y myster(y|ies)/, { blurb: true, subjects: ['cozy mystery'] });
add('subgenre', 'Psychological thriller', /psychological thriller/, { blurb: true });
add('subgenre', 'Crime', /\bcrime\b|police procedural/, { subjects: ['crime'] });
add('subgenre', 'War fiction', /war (stories|fiction)|world war/, { subjects: ['war stories', 'world war'] });

add('trope', 'Enemies to lovers', /enem(y|ies)[- ]to[- ]lovers/, { blurb: true, trope: 'enemies-to-lovers' });
add('trope', 'Friends to lovers', /friends[- ]to[- ]lovers/, { blurb: true });
add('trope', 'Fake dating', /fake[- ](dating|relationship|boyfriend|girlfriend|engagement)/, { blurb: true, subjects: ['fake dating', 'fake relationship'], trope: 'fake-relationship' });
add('trope', 'Forced proximity', /forced proximity/, { blurb: true, trope: 'forced-proximity' });
add('trope', 'Grumpy sunshine', /grumpy/, { subjects: ['grumpy sunshine'], trope: 'grumpy-sunshine' });
add('trope', 'Slow burn', /slow[- ]burn/, { blurb: true, trope: 'slow-burn' });
add('trope', 'Second chance', /second[- ]chance/, { subjects: ['second chance', 'second chance romance'], trope: 'second-chance' });
add('trope', 'Found family', /(found|chosen) family/, { blurb: true, subjects: ['found family', 'chosen family'], trope: 'found-family' });
add('trope', 'Hurt/comfort', /hurt.?comfort/, { blurb: true });
add('trope', 'Fated mates', /fated mates?|\bmates\b|soul-?mates?/, { subjects: ['fated mates', 'soulmates'] });
add('trope', 'Morally grey', /morally gr[ae]y|anti-?hero|\bvillain/, { subjects: ['morally grey', 'antiheroes', 'villains'], trope: 'morally-grey-mc' });
add('trope', 'Forbidden love', /forbidden (love|romance)/, { blurb: true, subjects: ['forbidden love', 'forbidden romance'], trope: 'forbidden-romance' });
add('trope', 'Marriage of convenience', /marriage of convenience/, { blurb: true, trope: 'marriage-of-convenience' });
add('trope', 'Only one bed', /only one bed/, { blurb: true, trope: 'only-one-bed' });
add('trope', 'Arranged marriage', /(arranged|forced)( \/ arranged)? marriage/, { blurb: true, subjects: ['arranged marriage', 'forced marriage'], subgenre: 'forced-arranged-marriage' });
add('trope', 'Love triangle', /love triangles?|triangles \(?interpersonal/, { blurb: true, subjects: ['love triangle', 'triangles interpersonal relations'] });
add('trope', 'Insta-love', /insta-?love/, { blurb: true, subjects: ['instalove', 'insta-love'], trope: 'instalove' });
add('trope', 'Touch her and die', /touch her and/, { blurb: true, trope: 'touch-her-and-you-die' });
add('trope', 'Possessive love interest', /possessive/, { trope: 'possessive-obsessive-mc' });
add('trope', 'Protector', /dark protector|bodyguards?/, { subjects: ['bodyguards'], trope: 'dark-protector' });
add('trope', 'Captive and captor', /captive( \/|s? and) (captor|kidnapping)|captor/, { subjects: ['captor'], trope: 'captive-captor' });
add('trope', 'Stalker', /\bstalkers?\b/, { subjects: ['stalker', 'stalkers'], trope: 'stalker' });
add('trope', 'Revenge', /\brevenge\b/, { trope: 'revenge' });
add('trope', 'Redemption arc', /redemption/, { subjects: ['redemption'], trope: 'redemption-arc' });
add('trope', 'Secret baby', /secret baby/, { blurb: true, trope: 'secret-baby' });
add('trope', 'Single parent', /single (parents?|dad|father|mother|mom)/, { subjects: ['single parents', 'single fathers', 'single dad'] });
add('trope', 'Secret identity', /secret identit(y|ies)|false personation/, { subjects: ['secret identity', 'false personation'] });
add('trope', 'Hidden royalty', /(hidden|lost|secret) (royalty|prince|princess|heir)/, { subjects: ['hidden royalty', 'lost heir', 'lost princess'] });
add('trope', 'Chosen one', /(the )?chosen one\b/, { subjects: ['chosen one'] });
add('trope', 'Quest', /\bquests?\b/, { subjects: ['quests', 'quests expeditions'] });
add('trope', 'Deadly trials', /(deadly|magical?) (trials?|games?|competition)/, { subjects: ['deadly games', 'magical competition'] });
add('trope', 'Heist', /\bheists?\b/, { blurb: true });
add('trope', 'Amnesia', /\bamnesia\b/);

add('mood', 'Dark', /^dark( |$)|\bdark (romance|fantasy|romantasy|academia)\b/, { subjects: ['dark'] });
add('mood', 'Cozy', /\bco[sz]y\b/);
add('mood', 'Funny', /\bhumou?r(ous)?\b|\bfunny\b|comed(y|ies)/, { subjects: ['humor', 'humorous', 'funny'] });
add('mood', 'Emotional', /\bemotional\b/);
add('mood', 'Heartbreaking', /heart-?breaking|tear-?jerker|\bgrief\b/, { subjects: ['heartbreaking', 'grief'] });
add('mood', 'Hopeful', /\bhope(ful)?\b|uplifting/, { subjects: ['hope', 'hopeful'] });
add('mood', 'Swoony', /swoon/, { subjects: ['swoony'] });
add('mood', 'Tense', /\btense\b|suspense/, { subjects: ['suspense'] });
add('mood', 'Adventurous', /\badventur(e|es|ous)\b/, { subjects: ['adventure'] });
add('mood', 'Mysterious', /\bmysterious\b/, { subjects: ['mysterious'] });
add('mood', 'Atmospheric', /atmospheric/);
add('mood', 'Whimsical', /whimsical/);
add('mood', 'Inspiring', /inspir(ing|ational)/, { subjects: ['inspirational'] });
add('mood', 'Reflective', /reflective/);
add('mood', 'Creepy', /\bcreepy\b|ghost stories/, { subjects: ['creepy', 'ghost stories'] });
add('mood', 'Fast-paced', /fast[- ]paced/);
add('mood', 'Slow-paced', /slow[- ]paced/);

add('dynamic', 'M/F', /^m\/?f$|\bm\/f\b/, { subjects: ['m/f'] });
add('dynamic', 'M/M', /\bm\/m\b|\bmm romance\b|\bgay (men|romance|love)\b|achillean/, { subjects: ['gay men', 'gay romance', 'm/m romance'] });
add('dynamic', 'F/F', /\bf\/f\b|\bff romance\b|lesbians?|sapphic/, { subjects: ['lesbians', 'lesbian romance', 'sapphic'] });
add('dynamic', 'Queer', /\bqueer\b|\blgbt/, { subjects: ['queer', 'lgbtq', 'lgbt'] });
add('dynamic', 'Trans or nonbinary', /transgender|non-?binary/, { subjects: ['transgender people', 'nonbinary'] });
add('dynamic', 'Why choose', /why choose|reverse harem|polyamor(y|ous)/, { blurb: true, subjects: ['reverse harem', 'polyamory', 'why choose'], subgenre: 'why-choose-reverse-harem' });
add('dynamic', 'Age gap', /age[- ](gap|difference)/, { blurb: true, trope: 'age-gap' });
add('dynamic', 'Boss and employee', /boss ?\/ ?employee|office romance|workplace romance/, { blurb: true, subjects: ['office romance', 'workplace romance'], trope: 'boss-employee' });
add('dynamic', 'Teacher and student', /(teacher|professor)[- /]+student/, { subjects: ['teacher-student relationships'] });
add('dynamic', 'Sibling’s best friend', /(brother|sister|sibling)['’]?s['’]? best friend|best friend['’]?s (brother|sister|sibling)/, { blurb: true, subjects: ["brother's best friend", "best friend's brother"], trope: 'brothers-best-friend' });
add('dynamic', 'Rivals', /\brivals?(ry)?\b/, { subjects: ['rivals', 'rivalry'] });
add('dynamic', 'Exes', /\bexes\b|ex-(husband|wife|boyfriend|girlfriend)/, { subjects: ['exes'] });
add('dynamic', 'Roommates', /room-?mates?/, { subjects: ['roommates'] });
add('dynamic', 'Human and nonhuman', /human[- /]+(alien|nonhuman|monster|vampire) relation|human-alien/, { subjects: ['human-alien encounters'] });
add('dynamic', 'Married couple', /married (people|couples?)/, { subjects: ['married people'] });

add('audience', 'Children', /children['’]s (fiction|stories|literature)|picture books/, { subjects: ["children's fiction", "children's stories"] });
add('audience', 'Middle grade', /middle[- ]grade/, { subjects: ['middle grade'] });
add('audience', 'Teens', /young adult|\bya\b/, { subjects: ['young adult', 'young adult fiction'] });
add('audience', 'New adult', /new adult/, { blurb: true });
add('audience', 'Adults', /adult (fiction|romance)$|^adult$|erotic/, { subjects: ['adult', 'erotic fiction'] });

add('series', 'Standalone', /^stand-?alone$|standalone-in-series/, { trope: 'standalone-in-series' });
add('series', 'Series finished');
add('series', 'Series ongoing');

add('warning', 'Sexual assault', /sexual assault|\brape\b|non-?con\b/, { subjects: ['rape', 'sexual assault'] });
add('warning', 'Dubious consent', /dubious consent|dub-?con\b/);
add('warning', 'Domestic or emotional abuse', /(domestic|emotional|spousal) (abuse|violence)|gaslighting|family violence|abused (women|wives)/, { subjects: ['family violence', 'emotional abuse'] });
add('warning', 'Child abuse', /child(ren)? (sexual )?abuse/);
add('warning', 'Graphic violence', /graphic violence|\bgore\b|knife play/, { subjects: ['graphic violence', 'gore'] });
add('warning', 'Torture', /\btorture\b/);
add('warning', 'Kidnapping', /kidnapp?ing|abduction/);
add('warning', 'Self-harm', /self[- ]harm|cutting \(self/, { subjects: ['self-harm'] });
add('warning', 'Suicide', /\bsuicide\b/);
add('warning', 'Death of a loved one', /death of (a )?(parent|child|spouse|loved)|\bbereavement\b/, { subjects: ['bereavement'] });
add('warning', 'Animal death', /animal (death|cruelty)/, { subjects: ['animal cruelty'] });
add('warning', 'Pregnancy loss', /miscarriage|pregnancy loss|stillbirth/, { subjects: ['miscarriage'] });
add('warning', 'Eating disorder', /eating disorders?|anorexia|bulimia/, { subjects: ['eating disorders'] });
add('warning', 'Drugs and addiction', /drug (abuse|use|addiction)|\baddiction\b|alcoholi(sm|cs)|substance abuse/, { subjects: ['drug abuse', 'alcoholism'] });
add('warning', 'Mental illness', /mental(ly)? ill(ness)?/, { subjects: ['mental illness'] });
add('warning', 'Bullying', /\bbully(ing)?\b/, { subjects: ['bullying'] });
add('warning', 'Racism', /\bracism\b/);
add('warning', 'Homophobia or transphobia', /homophobia|transphobia/, { subjects: ['homophobia'] });
add('warning', 'Cheating', /\binfidelity\b|adultery|\bcheating\b/, { subjects: ['adultery', 'infidelity'] });
add('warning', 'Slavery or trafficking', /\bslavery\b|human trafficking/, { subjects: ['slavery', 'human trafficking'] });

export const TRAITS: readonly Trait[] = list;
const byId = new Map(list.map((t) => [t.id, t]));
export const traitById = (id: string) => byId.get(id);
export const traitsOfKind = (kind: TraitKind) => list.filter((t) => t.kind === kind);

/** The trait with this name, whatever its capitals: how a personal tag called "slow burn" is understood. */
const byLabel = new Map(list.map((t) => [t.label.toLowerCase(), t]));

/** What these subjects (or tropes, or your own tag names) say a book is like, as trait ids. */
export function traitsFromSubjects(subjects: string[]): string[] {
  const words = subjects.map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!words.length) return [];
  const named = new Set(words.map((w) => byLabel.get(w)?.id));
  return list.filter((t) => named.has(t.id) || (t.test && words.some((w) => t.test!.test(w)))).map((t) => t.id);
}

/** What a blurb says outright ("a slow-burn, enemies-to-lovers romance"). Only unmistakable phrases count. */
export function traitsFromBlurb(text: string | null | undefined): string[] {
  if (!text) return [];
  const t = text.toLowerCase();
  return list.filter((x) => x.blurb && x.test!.test(t)).map((x) => x.id);
}

// ---- The other things you can filter by, as ids too, so one filter covers everything ----

export const SPICE_IDS = ['spice:0', 'spice:1', 'spice:2', 'spice:3', 'spice:4', 'spice:5', 'spice:unrated'] as const;
export const LENGTH_IDS = ['length:short', 'length:medium', 'length:long'] as const;
/** The same lengths as In Depth stats (LENGTHS in lib/queries.ts). */
export const lengthId = (pages: number | null | undefined) => (!pages ? null : pages < 300 ? 'length:short' : pages < 500 ? 'length:medium' : 'length:long');

const OTHER_LABELS: Record<string, string> = {
  'spice:0': 'No spice',
  'spice:1': 'Spice 1',
  'spice:2': 'Spice 2',
  'spice:3': 'Spice 3',
  'spice:4': 'Spice 4',
  'spice:5': 'Spice 5',
  'spice:unrated': 'Spice not rated',
  'length:short': 'Under 300 pages',
  'length:medium': '300–499 pages',
  'length:long': '500+ pages',
};

/** The part of an id before the colon: "trope", "spice", "tag"… */
export const kindOf = (id: string) => id.slice(0, id.indexOf(':'));

/** Any id in words: a trait, a spice level, a length, or a catalogue's own subject ("tag:Pirates"). */
export const labelOf = (id: string) => byId.get(id)?.label ?? OTHER_LABELS[id] ?? id.slice(id.indexOf(':') + 1);

// ---- One key per book ----

const plain = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const VOLUME = /^(book|volume|vol\.?|part)\s+([a-z0-9]+)$/i;

/**
 * One key for a book whatever its subtitle, series note, edition or how its author is written:
 * "Chosen: A Novel (Misfits Book 2)" by "K.C. Kean" → "chosen|kean". Null when there's too little to go
 * on (no title or author in the Latin alphabet). The database works out the same key (catalog_key()).
 */
export function catalogKey(title: string, author: string | null | undefined): string | null {
  const whole = title.replace(/\s*[([][^()[\]]*[)\]]\s*$/, '').replace(/\s+/g, ' ').trim();
  const [first, ...rest] = whole.split(/\s*[:–—]\s+|\s+-\s+/);
  // "Heartstopper: Volume 2" is its own book; "Whispers of Power: Diremount University Book 1" is just Whispers of Power.
  const volume = rest.length ? VOLUME.exec(rest.join(' ')) : null;
  const t = plain(first + (volume ? ` ${volume[1].replace('.', '').toLowerCase().replace(/^vol$/, 'volume')} ${volume[2]}` : '')).replace(/ /g, '');
  const one = (author ?? '').split(/,|;|\s+&\s+|\s+and\s+/i)[0] ?? '';
  const words = plain(one).split(' ').filter((w) => !/^(jr|sr|ii|iii|iv|phd|md)$/.test(w));
  const surname = words[words.length - 1] ?? '';
  return t && surname ? `${t}|${surname}` : null;
}
