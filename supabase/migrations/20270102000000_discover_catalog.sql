-- Discover: one shared catalogue of books, what readers say they're like, and each reader's own
-- preferences, saved filters and "not interested" list.
--
-- 1. catalog_books: every book Discover has come across, once each (catalog_key), as the free catalogues
--    list it (Open Library, Google Books, Readark). Asked first, so the catalogues are asked less.
-- 2. catalog_traits: what each book is like (genres, tropes, moods, content warnings...): whether a
--    catalogue says so, and how many readers agree or disagree.
-- 3. book_reports, book_trait_votes: what each reader chose to share about a book. Only the totals are
--    ever shown to anyone else, never who said what. Personal tags, ratings and spice in a reader's own
--    library are separate, and are never copied here.
-- 4. catalog_searches: which books answered a search, so the same search needn't be asked again.
-- 5. discover_preferences, saved_filters, dismissed_books: each reader's own, locked to them.
--
-- Readers never write to the catalogue directly: only through learn_catalog() (what a catalogue said,
-- which only fills in what's missing) and share_book_report() (what they think, one say each). Nothing
-- needs tidying by hand: traits come from a fixed list, totals keep themselves, and entries nobody has
-- looked up for a year clear themselves out.

-- One key per book, whatever its subtitle, series note or how its author is written. The app works out
-- the same key (catalogKey() in lib/traits.ts); tests/catalog.sql checks examples of both.
create function public.catalog_key(title text, author text) returns text
language plpgsql immutable parallel safe set search_path = '' as $$
declare
  whole text := btrim(regexp_replace(regexp_replace(coalesce(title, ''), '\s*[(\[][^()\[\]]*[)\]]\s*$', ''), '\s+', ' ', 'g'));
  parts text[] := regexp_split_to_array(whole, '\s*[:–—]\s+|\s+-\s+');
  volume text[] := regexp_match(array_to_string(parts[2:], ' '), '^(book|volume|vol\.?|part)\s+([a-z0-9]+)$', 'i');
  t text;
  surname text;
begin
  t := parts[1];
  if volume is not null then
    t := t || ' ' || case when lower(volume[1]) in ('vol', 'vol.') then 'volume' else lower(volume[1]) end || ' ' || volume[2];
  end if;
  t := regexp_replace(replace(lower(regexp_replace(normalize(t, NFKD), U&'[\0300-\036F]', '', 'g')), '&', ' and '), '[^a-z0-9]+', '', 'g');
  surname := (regexp_split_to_array(coalesce(author, ''), ',|;|\s+&\s+|\s+and\s+', 'i'))[1];
  surname := btrim(regexp_replace(replace(lower(regexp_replace(normalize(surname, NFKD), U&'[\0300-\036F]', '', 'g')), '&', ' and '), '[^a-z0-9]+', ' ', 'g'));
  select w into surname
    from unnest(string_to_array(surname, ' ')) with ordinality as x(w, i)
    where w <> '' and w not in ('jr', 'sr', 'ii', 'iii', 'iv', 'phd', 'md')
    order by i desc limit 1;
  if t = '' or surname is null then return null; end if;
  return t || '|' || surname;
end;
$$;

-- The fixed list of traits (the same as lib/traits.ts, checked by tests/traits.test.js).
create table public.catalog_vocabulary (id text primary key check (id ~ '^[a-z]+:[a-z0-9-]+$'));
insert into public.catalog_vocabulary (id) values
  ('genre:romance'), ('genre:fantasy'), ('genre:romantasy'), ('genre:contemporary'), ('genre:historical-fiction'),
  ('genre:paranormal'), ('genre:thriller'), ('genre:mystery'), ('genre:horror'), ('genre:science-fiction'), ('genre:young-adult'),
  ('genre:literary-fiction'), ('subgenre:dark-romance'), ('subgenre:contemporary-romance'), ('subgenre:paranormal-romance'),
  ('subgenre:historical-romance'), ('subgenre:romantic-suspense'), ('subgenre:romantic-comedy'), ('subgenre:sports-romance'),
  ('subgenre:mafia-romance'), ('subgenre:motorcycle-club'), ('subgenre:sci-fi-romance'), ('subgenre:monster-romance'),
  ('subgenre:omegaverse'), ('subgenre:bully-romance'), ('subgenre:small-town'), ('subgenre:western'), ('subgenre:epic-fantasy'),
  ('subgenre:urban-fantasy'), ('subgenre:dark-fantasy'), ('subgenre:cozy-fantasy'), ('subgenre:fae'), ('subgenre:vampires'),
  ('subgenre:shifters'), ('subgenre:witches'), ('subgenre:dragons'), ('subgenre:myth-retelling'), ('subgenre:fairy-tale-retelling'),
  ('subgenre:magical-realism'), ('subgenre:dark-academia'), ('subgenre:magic-academy'), ('subgenre:gothic'), ('subgenre:dystopian'),
  ('subgenre:post-apocalyptic'), ('subgenre:space-opera'), ('subgenre:time-travel'), ('subgenre:cozy-mystery'),
  ('subgenre:psychological-thriller'), ('subgenre:crime'), ('subgenre:war-fiction'), ('trope:enemies-to-lovers'),
  ('trope:friends-to-lovers'), ('trope:fake-dating'), ('trope:forced-proximity'), ('trope:grumpy-sunshine'), ('trope:slow-burn'),
  ('trope:second-chance'), ('trope:found-family'), ('trope:hurt-comfort'), ('trope:fated-mates'), ('trope:morally-grey'),
  ('trope:forbidden-love'), ('trope:marriage-of-convenience'), ('trope:only-one-bed'), ('trope:arranged-marriage'),
  ('trope:love-triangle'), ('trope:insta-love'), ('trope:touch-her-and-die'), ('trope:possessive-love-interest'),
  ('trope:protector'), ('trope:captive-and-captor'), ('trope:stalker'), ('trope:revenge'), ('trope:redemption-arc'),
  ('trope:secret-baby'), ('trope:single-parent'), ('trope:secret-identity'), ('trope:hidden-royalty'), ('trope:chosen-one'),
  ('trope:quest'), ('trope:deadly-trials'), ('trope:heist'), ('trope:amnesia'), ('mood:dark'), ('mood:cozy'), ('mood:funny'),
  ('mood:emotional'), ('mood:heartbreaking'), ('mood:hopeful'), ('mood:swoony'), ('mood:tense'), ('mood:adventurous'),
  ('mood:mysterious'), ('mood:atmospheric'), ('mood:whimsical'), ('mood:inspiring'), ('mood:reflective'), ('mood:creepy'),
  ('mood:fast-paced'), ('mood:slow-paced'), ('dynamic:m-f'), ('dynamic:m-m'), ('dynamic:f-f'), ('dynamic:queer'),
  ('dynamic:trans-or-nonbinary'), ('dynamic:why-choose'), ('dynamic:age-gap'), ('dynamic:boss-and-employee'),
  ('dynamic:teacher-and-student'), ('dynamic:siblings-best-friend'), ('dynamic:rivals'), ('dynamic:exes'), ('dynamic:roommates'),
  ('dynamic:human-and-nonhuman'), ('dynamic:married-couple'), ('audience:children'), ('audience:middle-grade'), ('audience:teens'),
  ('audience:new-adult'), ('audience:adults'), ('series:standalone'), ('series:series-finished'), ('series:series-ongoing'),
  ('warning:sexual-assault'), ('warning:dubious-consent'), ('warning:domestic-or-emotional-abuse'), ('warning:child-abuse'),
  ('warning:graphic-violence'), ('warning:torture'), ('warning:kidnapping'), ('warning:self-harm'), ('warning:suicide'),
  ('warning:death-of-a-loved-one'), ('warning:animal-death'), ('warning:pregnancy-loss'), ('warning:eating-disorder'),
  ('warning:drugs-and-addiction'), ('warning:mental-illness'), ('warning:bullying'), ('warning:racism'),
  ('warning:homophobia-or-transphobia'), ('warning:cheating'), ('warning:slavery-or-trafficking');

create table public.catalog_books (
  key text primary key,
  title text not null check (char_length(title) between 1 and 300),
  author text not null check (char_length(author) between 1 and 300),
  /** Where it was found: '/works/OL1W', 'google:…', 'readark:…', 'lore:…'; null when only readers have told us of it. */
  source_key text,
  cover_url text,
  total_pages int check (total_pages between 1 and 20000),
  release_date text check (release_date ~ '^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$'),
  description text check (char_length(description) <= 2000),
  /** The catalogues' own headings, as they list them. */
  subjects text[] not null default '{}',
  series text check (char_length(series) <= 200),
  series_position numeric(6, 2),
  /** How many people keep it on a shelf at Open Library: which books are widely read. */
  popularity int not null default 0,
  /** Spice from Readark or an estimate; readers' own reports are counted separately and come first. */
  source_spice smallint check (source_spice between 0 and 5),
  source_spice_from text check (source_spice_from in ('readark', 'ai')),
  readark_id int,
  -- Kept up to date by recount_catalog_book().
  rating_avg numeric(3, 2),
  rating_count int not null default 0,
  spice_avg numeric(3, 2),
  spice_count int not null default 0,
  /** Everything it can be found by: traits, 'spice:3', 'length:long'. */
  facts text[] not null default '{}',
  /** Content warnings anyone at all has raised, even if others disagree: used when leaving books out. */
  raised text[] not null default '{}',
  /** When a catalogue was last asked for its details. */
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index catalog_books_facts_idx on public.catalog_books using gin (facts);
create index catalog_books_popularity_idx on public.catalog_books (popularity desc);
create index catalog_books_updated_idx on public.catalog_books (updated_at);

create table public.catalog_traits (
  book_key text not null references public.catalog_books (key) on delete cascade,
  trait text not null references public.catalog_vocabulary (id) on delete cascade,
  /** A catalogue says so. */
  catalogue boolean not null default false,
  yes int not null default 0,
  no int not null default 0,
  primary key (book_key, trait)
);
create index catalog_traits_trait_idx on public.catalog_traits (trait);

create table public.book_reports (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_key text not null references public.catalog_books (key) on delete cascade,
  rating numeric(2, 1) check (rating between 0.5 and 5 and rating * 2 = trunc(rating * 2)),
  spice smallint check (spice between 0 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, book_key)
);
create index book_reports_book_idx on public.book_reports (book_key);

create table public.book_trait_votes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_key text not null references public.catalog_books (key) on delete cascade,
  trait text not null references public.catalog_vocabulary (id) on delete cascade,
  /** true: the book has this; false: a catalogue or another reader is wrong about it. */
  agrees boolean not null,
  created_at timestamptz not null default now(),
  primary key (user_id, book_key, trait)
);
create index book_trait_votes_book_idx on public.book_trait_votes (book_key, trait);
create index book_trait_votes_trait_idx on public.book_trait_votes (trait);

create table public.catalog_searches (
  query text primary key check (char_length(query) between 1 and 400),
  keys text[] not null,
  /** Every catalogue answered; if not, it's asked again sooner. */
  complete boolean not null default true,
  fetched_at timestamptz not null default now()
);

create table public.discover_preferences (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  likes text[] not null default '{}' check (cardinality(likes) <= 100),
  avoids text[] not null default '{}' check (cardinality(avoids) <= 100),
  authors text[] not null default '{}' check (cardinality(authors) <= 50),
  include_finished boolean not null default false,
  include_dnf boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.saved_filters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  filter jsonb not null check (jsonb_typeof(filter) = 'object' and pg_column_size(filter) < 8000),
  created_at timestamptz not null default now()
);
create unique index saved_filters_name_idx on public.saved_filters (user_id, lower(btrim(name)));

create table public.dismissed_books (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book_key text not null check (char_length(book_key) between 1 and 400),
  title text not null check (char_length(title) between 1 and 300),
  author text not null default '' check (char_length(author) <= 300),
  /** 'hidden': just not now. 'not_interested': and suggest fewer like it. */
  reason text not null check (reason in ('hidden', 'not_interested')),
  /** What it was like, so suggestions learn from it. */
  traits text[] not null default '{}' check (cardinality(traits) <= 100),
  created_at timestamptz not null default now(),
  primary key (user_id, book_key)
);

-- Who can see what -------------------------------------------------------------------------------

alter table public.catalog_vocabulary enable row level security;
alter table public.catalog_books enable row level security;
alter table public.catalog_traits enable row level security;
alter table public.catalog_searches enable row level security;
-- No policies on those four: only the functions below (which run as their owner) can read or write them.

alter table public.book_reports enable row level security;
alter table public.book_trait_votes enable row level security;
alter table public.discover_preferences enable row level security;
alter table public.saved_filters enable row level security;
alter table public.dismissed_books enable row level security;

-- Your own reports: yours to see; changed through share_book_report().
create policy "Own book reports: see" on public.book_reports for select to authenticated using (user_id = (select auth.uid()));
create policy "Own trait votes: see" on public.book_trait_votes for select to authenticated using (user_id = (select auth.uid()));
create policy "Own discover preferences" on public.discover_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own saved filters" on public.saved_filters for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own dismissed books" on public.dismissed_books for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Totals -----------------------------------------------------------------------------------------

-- Adds up what readers have said about one book, and works out what it can be found by.
-- The book's row is locked first, so two readers sharing at once are both counted.
create function public.recount_catalog_book(k text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.catalog_books where key = k for update;
  if not found then return; end if; -- the book itself is being removed

  insert into public.catalog_traits as c (book_key, trait, yes, no)
    select k, v.trait, count(*) filter (where v.agrees), count(*) filter (where not v.agrees)
    from public.book_trait_votes v where v.book_key = k group by v.trait
    on conflict (book_key, trait) do update set yes = excluded.yes, no = excluded.no
      where (c.yes, c.no) is distinct from (excluded.yes, excluded.no);
  update public.catalog_traits c set yes = 0, no = 0
    where c.book_key = k and c.yes + c.no > 0
      and not exists (select 1 from public.book_trait_votes v where v.book_key = k and v.trait = c.trait);
  delete from public.catalog_traits c where c.book_key = k and not c.catalogue and c.yes + c.no = 0;

  update public.catalog_books b set
    rating_avg = r.rating_avg, rating_count = r.rating_count, spice_avg = r.spice_avg, spice_count = r.spice_count,
    facts = array(
      -- More readers for than against; or a catalogue says so and readers don't outvote it.
      select c.trait from public.catalog_traits c
        where c.book_key = k and (c.yes > c.no or (c.catalogue and c.yes = c.no)) order by 1
    ) || coalesce('spice:' || coalesce(round(r.spice_avg)::int, b.source_spice::int), 'spice:unrated')
      || case when b.total_pages is null then '{}'::text[] when b.total_pages < 300 then '{length:short}' when b.total_pages < 500 then '{length:medium}' else '{length:long}' end,
    raised = array(select c.trait from public.catalog_traits c where c.book_key = k and c.trait like 'warning:%' and (c.catalogue or c.yes > 0) order by 1)
  from (
    select round(avg(rating), 2) as rating_avg, count(rating)::int as rating_count, round(avg(spice), 2) as spice_avg, count(spice)::int as spice_count
    from public.book_reports where book_key = k
  ) r
  where b.key = k;
end;
$$;

-- When an account is deleted its reports go with it, and the totals follow.
create function public.recount_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k text;
begin
  for k in select distinct book_key from gone order by 1 loop
    perform public.recount_catalog_book(k);
  end loop;
  return null;
end;
$$;
create trigger book_reports_recount after delete on public.book_reports
  referencing old table as gone for each statement execute function public.recount_after_delete();
create trigger book_trait_votes_recount after delete on public.book_trait_votes
  referencing old table as gone for each statement execute function public.recount_after_delete();

-- Reading ----------------------------------------------------------------------------------------

-- One book as the app reads it. Traits are [id, a catalogue says so, readers for, readers against].
create function public.catalog_json(b public.catalog_books) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(b) - 'facts' - 'raised' - 'created_at' - 'updated_at' || jsonb_build_object(
    'traits', coalesce((select jsonb_agg(jsonb_build_array(c.trait, c.catalogue, c.yes, c.no) order by c.trait)
                        from public.catalog_traits c where c.book_key = b.key), '[]'::jsonb))
$$;

-- What's known about these books (by catalog_key), in no particular order. Unknown ones are left out.
create function public.catalog_lookup(p_keys text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.catalog_json(b)), '[]'::jsonb)
  from public.catalog_books b
  where auth.uid() is not null and cardinality(p_keys) <= 1000 and b.key = any (p_keys)
$$;

-- Books matching a filter, most read first. Different kinds must all match ("Fantasy" and "Slow burn");
-- within one kind, all of them or any (p_any). Spice, length, audience and series are always any, as a
-- book has only one. p_unknown also lets through books nothing is known about for a kind.
create function public.browse_catalog(p_include text[], p_exclude text[] default '{}', p_any boolean default false, p_unknown boolean default false, p_limit int default 60)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with wanted as (
    select split_part(i, ':', 1) as kind, array_agg(i) as ids from unnest(p_include) as i group by 1
  ), found as (
    select b from public.catalog_books b
    where auth.uid() is not null and cardinality(p_include) <= 100 and cardinality(p_exclude) <= 100
      and not b.facts && p_exclude and not b.raised && p_exclude
      and not exists (
        select 1 from wanted w
        where not case when p_any or w.kind in ('spice', 'length', 'audience', 'series') then b.facts && w.ids else b.facts @> w.ids end
          and not (p_unknown and not exists (
            select 1 from unnest(b.facts) f where split_part(f, ':', 1) = w.kind and f <> 'spice:unrated'))
      )
    order by b.rating_count * coalesce(b.rating_avg, 0) desc, b.popularity desc, b.key
    limit least(greatest(p_limit, 1), 200)
  )
  select coalesce(jsonb_agg(public.catalog_json(found.b)), '[]'::jsonb) from found
$$;

-- Books sharing the most of these traits, or by these authors: the pool recommendations are chosen from.
create function public.catalog_candidates(p_traits text[], p_exclude text[] default '{}', p_limit int default 150)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with found as (
    select b from public.catalog_books b
    where auth.uid() is not null and cardinality(p_traits) <= 100 and cardinality(p_exclude) <= 100
      and b.facts && p_traits and not b.facts && p_exclude and not b.raised && p_exclude
    order by (select count(*) from unnest(b.facts) f where f = any (p_traits)) desc,
      b.rating_count * coalesce(b.rating_avg, 0) desc, b.popularity desc, b.key
    limit least(greatest(p_limit, 1), 200)
  )
  select coalesce(jsonb_agg(public.catalog_json(found.b)), '[]'::jsonb) from found
$$;

-- A search's remembered answer, in order; null when it hasn't been asked lately.
create function public.cached_search(p_query text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (
    select coalesce(jsonb_agg(public.catalog_json(b) order by k.i), '[]'::jsonb)
    from unnest(s.keys) with ordinality as k(key, i) join public.catalog_books b on b.key = k.key
  )
  from public.catalog_searches s
  where auth.uid() is not null and s.query = lower(btrim(p_query))
    and s.fetched_at > now() - case when s.complete then interval '14 days' else interval '2 days' end
$$;

-- Learning ---------------------------------------------------------------------------------------

-- Adds a book, or fills in what's missing. Internal: the two functions below call it.
create function public.upsert_catalog_book(b jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  k text := public.catalog_key(b->>'title', b->>'author');
  cover text := case when public.shareable_cover(b->>'cover_url') or b->>'cover_url' ~ '^https://readark\.app/wp-content/uploads/[A-Za-z0-9._/-]+$' then b->>'cover_url' end;
  source text := case when b->>'source_key' ~ '^(/works/OL\d{1,12}W|google:[A-Za-z0-9_-]{1,40}|readark:\d{1,9}|hardcover:\d{1,12})$' then b->>'source_key' end;
  pages int := case when b->>'total_pages' ~ '^\d{1,5}$' and (b->>'total_pages')::int between 1 and 20000 then (b->>'total_pages')::int end;
  released text := case when b->>'release_date' ~ '^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$' then b->>'release_date' end;
  spice int := case when b->>'spice' ~ '^[0-5]$' and b->>'spice_from' in ('readark', 'ai') then (b->>'spice')::int end;
  heads text[] := case when jsonb_typeof(b->'subjects') = 'array' then
    array(select left(btrim(s), 80) from jsonb_array_elements_text(b->'subjects') with ordinality as x(s, i) where btrim(s) <> '' order by i limit 40) else '{}' end;
  serial text := nullif(left(btrim(b->>'series'), 200), '');
  place numeric := case when b->>'series_position' ~ '^\d{1,4}(\.\d{1,2})?$' then (b->>'series_position')::numeric end;
  popular int := case when b->>'popularity' ~ '^\d{1,8}$' then (b->>'popularity')::int else 0 end;
  readark int := case when b->>'readark_id' ~ '^\d{1,9}$' then (b->>'readark_id')::int end;
  blurb text := nullif(left(btrim(b->>'description'), 2000), '');
begin
  if k is null or char_length(k) > 380 then return null; end if;
  insert into public.catalog_books as c
    (key, title, author, source_key, cover_url, total_pages, release_date, description, subjects, series, series_position, popularity, source_spice, source_spice_from, readark_id, checked_at)
  values (k, left(btrim(b->>'title'), 300), left(btrim(b->>'author'), 300), source, cover, pages, released, blurb, heads, serial, place, popular,
    spice, case when spice is not null then b->>'spice_from' end, readark, case when source is not null then now() end)
  on conflict (key) do update set
    source_key = coalesce(c.source_key, excluded.source_key),
    cover_url = coalesce(c.cover_url, excluded.cover_url),
    total_pages = coalesce(c.total_pages, excluded.total_pages),
    release_date = coalesce(c.release_date, excluded.release_date),
    description = coalesce(c.description, excluded.description),
    subjects = case when cardinality(c.subjects) = 0 then excluded.subjects else c.subjects end,
    series = coalesce(c.series, excluded.series),
    series_position = case when c.series is null then excluded.series_position else c.series_position end,
    popularity = greatest(c.popularity, excluded.popularity),
    -- Readark's rating replaces an estimate.
    source_spice = case when c.source_spice is null or (c.source_spice_from = 'ai' and excluded.source_spice_from = 'readark') then excluded.source_spice else c.source_spice end,
    source_spice_from = case when c.source_spice is null or (c.source_spice_from = 'ai' and excluded.source_spice_from = 'readark') then excluded.source_spice_from else c.source_spice_from end,
    readark_id = coalesce(c.readark_id, excluded.readark_id),
    checked_at = coalesce(excluded.checked_at, c.checked_at),
    updated_at = now();
  return k;
end;
$$;

-- What the free catalogues said about up to 100 books, and the search they answered, if any.
create function public.learn_catalog(p_books jsonb, p_query text default null, p_complete boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare
  b jsonb;
  k text;
  learned text[] := '{}';
  q text := lower(btrim(p_query));
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if jsonb_typeof(p_books) <> 'array' or jsonb_array_length(p_books) > 100 then raise exception 'Send up to 100 books'; end if;
  -- In key order, so two readers teaching the same books at once wait for each other rather than lock up.
  for b, k in
    select v, public.catalog_key(v->>'title', v->>'author') from jsonb_array_elements(p_books) as v order by 2
  loop
    continue when k is null;
    k := public.upsert_catalog_book(b);
    continue when k is null;
    if jsonb_typeof(b->'traits') = 'array' then
      insert into public.catalog_traits as c (book_key, trait, catalogue)
        select distinct k, v.id, true from jsonb_array_elements_text(b->'traits') t join public.catalog_vocabulary v on v.id = t
        on conflict (book_key, trait) do update set catalogue = true where not c.catalogue;
    end if;
    perform public.recount_catalog_book(k);
  end loop;

  if q <> '' and char_length(q) <= 400 then
    select coalesce(array_agg(x.key order by x.i), '{}') into learned from (
      select public.catalog_key(v->>'title', v->>'author') as key, min(i) as i
      from jsonb_array_elements(p_books) with ordinality as e(v, i) group by 1
    ) x where x.key is not null;
    insert into public.catalog_searches (query, keys, complete) values (q, learned, p_complete)
      on conflict (query) do update set keys = excluded.keys, complete = excluded.complete, fetched_at = now();
  end if;

  -- Now and then, clear out what's gone stale: old searches, and books nobody has looked up or
  -- reported on for a year.
  if random() < 0.02 then
    delete from public.catalog_searches where fetched_at < now() - interval '30 days';
    delete from public.catalog_books where key in (
      select c.key from public.catalog_books c
      where c.updated_at < now() - interval '1 year'
        and not exists (select 1 from public.book_reports r where r.book_key = c.key)
        and not exists (select 1 from public.book_trait_votes v where v.book_key = c.key)
      order by c.updated_at limit 500 for update skip locked);
  end if;
end;
$$;

-- What you think of a book, shared with every reader as part of its totals. Replaces whatever you
-- shared about it before; sharing nothing takes your report back. Returns the book with its new totals.
create function public.share_book_report(p_book jsonb, p_rating numeric, p_spice int, p_yes text[], p_no text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  k text;
  row public.catalog_books;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if cardinality(p_yes) > 100 or cardinality(p_no) > 100 then raise exception 'That’s too many to share at once.'; end if;
  k := public.upsert_catalog_book(p_book);
  if k is null then raise exception 'This book needs a title and an author before you can share details about it.'; end if;

  delete from public.book_trait_votes where user_id = me and book_key = k;
  insert into public.book_trait_votes (user_id, book_key, trait, agrees)
    select me, k, v.id, not v.id = any (coalesce(p_no, '{}'))
    from public.catalog_vocabulary v where v.id = any (coalesce(p_yes, '{}') || coalesce(p_no, '{}'));
  if p_rating is null and p_spice is null then
    delete from public.book_reports where user_id = me and book_key = k;
  else
    insert into public.book_reports (user_id, book_key, rating, spice) values (me, k, p_rating, p_spice)
      on conflict (user_id, book_key) do update set rating = excluded.rating, spice = excluded.spice, updated_at = now();
  end if;
  perform public.recount_catalog_book(k);
  select * into row from public.catalog_books where key = k;
  return public.catalog_json(row);
end;
$$;

-- Readers like you -------------------------------------------------------------------------------

-- Books rated 4 stars or more by readers whose ratings agree with yours, best first. Libraries are
-- private, so a book only comes up when at least two such readers loved it, or one who is your friend
-- (whose library you can already see). It never says who.
create function public.readers_like_you(p_include_finished boolean default false, p_limit int default 40)
returns table (key text, title text, author text, cover_url text, total_pages int, release_date text, readers int, score numeric)
language sql stable security definer set search_path = '' as $$
  with finished as materialized (
    select b.user_id, public.catalog_key(b.title, b.author) as k,
      max(case when b.status = 'dnf' then least(coalesce(b.rating, 2), 2) else coalesce(b.rating, 3.5) end) as r
    from public.books b where b.status in ('read', 'dnf') group by 1, 2
  ), mine as (
    select f.k, f.r from finished f where f.user_id = auth.uid() and f.k is not null
  ), sizes as (
    select f.user_id, count(*) as n from finished f group by 1
  ), alike as (
    -- Two readers a star apart half agree; two or more apart disagree. At least three books in common.
    select t.user_id, sum(1 - abs(t.r - m.r) / 2.0) / sqrt(max(s.n) * (select count(*) from mine)) as sim
    from finished t join mine m on m.k = t.k join sizes s on s.user_id = t.user_id
    where t.user_id <> auth.uid()
    group by 1 having count(*) >= 3 and sum(1 - abs(t.r - m.r) / 2.0) > 0
  ), loved as (
    select b.*, public.catalog_key(b.title, b.author) as k, a.sim
    from public.books b join alike a on a.user_id = b.user_id where b.status = 'read' and b.rating >= 4
  )
  select l.k, min(l.title), min(l.author), max(l.cover_url) filter (where public.shareable_cover(l.cover_url)),
    max(l.total_pages), max(l.release_date), count(distinct l.user_id)::int, round(sum(l.sim * (l.rating - 3))::numeric, 4)
  from loved l
  where l.k is not null
    and not exists (
      select 1 from public.books b where b.user_id = auth.uid() and public.catalog_key(b.title, b.author) = l.k
        and not (p_include_finished and b.status in ('read', 'dnf')))
  group by l.k
  having count(distinct l.user_id) >= 2 or bool_or(l.user_id in (select public.my_friend_ids()))
  order by 8 desc, 1
  limit least(greatest(p_limit, 1), 100)
$$;

-- Who can call what ------------------------------------------------------------------------------

revoke all on function public.catalog_key(text, text) from public, anon;
grant execute on function public.catalog_key(text, text) to authenticated;
revoke all on function public.recount_catalog_book(text) from public, anon, authenticated;
revoke all on function public.recount_after_delete() from public, anon, authenticated;
revoke all on function public.catalog_json(public.catalog_books) from public, anon, authenticated;
revoke all on function public.upsert_catalog_book(jsonb) from public, anon, authenticated;
revoke all on function public.catalog_lookup(text[]) from public, anon;
grant execute on function public.catalog_lookup(text[]) to authenticated;
revoke all on function public.browse_catalog(text[], text[], boolean, boolean, int) from public, anon;
grant execute on function public.browse_catalog(text[], text[], boolean, boolean, int) to authenticated;
revoke all on function public.catalog_candidates(text[], text[], int) from public, anon;
grant execute on function public.catalog_candidates(text[], text[], int) to authenticated;
revoke all on function public.cached_search(text) from public, anon;
grant execute on function public.cached_search(text) to authenticated;
revoke all on function public.learn_catalog(jsonb, text, boolean) from public, anon;
grant execute on function public.learn_catalog(jsonb, text, boolean) to authenticated;
revoke all on function public.share_book_report(jsonb, numeric, int, text[], text[]) from public, anon;
grant execute on function public.share_book_report(jsonb, numeric, int, text[], text[]) to authenticated;
revoke all on function public.readers_like_you(boolean, int) from public, anon;
grant execute on function public.readers_like_you(boolean, int) to authenticated;
