-- The shared catalogue's rules, run by tests/db.sh on a throwaway database.
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.be(who uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', who::text, false) $$;

-- Keys: the same examples as tests/traits.test.js.
select pg_temp.ok(public.catalog_key(t, a) is not distinct from k, format('key of %s by %s is %s', t, a, public.catalog_key(t, a))) from (values
  ('Chosen: A Novel (Misfits Book 2)', 'K.C. Kean', 'chosen|kean'),
  ('Chosen', 'Kean, K. C.', 'chosen|kean'),
  ('Heartstopper: Volume 2', 'Alice Oseman', 'heartstoppervolume2|oseman'),
  ('Heartstopper: Vol. 2', 'Alice Oseman', 'heartstoppervolume2|oseman'),
  ('Heartstopper: Volume 1', 'Alice Oseman', 'heartstoppervolume1|oseman'),
  ('Whispers of Power: Diremount University Book 1', 'Eva Chase', 'whispersofpower|chase'),
  ('Cien años de soledad', 'Gabriel García Márquez', 'cienanosdesoledad|marquez'),
  ('Pride & Prejudice', 'Jane Austen', 'prideandprejudice|austen'),
  ('Pride and Prejudice', 'Jane Austen, Someone Else', 'prideandprejudice|austen'),
  ('Good Omens', 'Terry Pratchett & Neil Gaiman', 'goodomens|pratchett'),
  ('Spider-Man - Blue', 'Kurt Vonnegut Jr.', 'spiderman|vonnegut'),
  ('Cat''s Cradle', 'Kurt Vonnegut Jr.', 'catscradle|vonnegut'),
  ('  1984  ', 'George   Orwell', '1984|orwell'),
  ('Dune – Part Two', 'Frank Herbert', 'duneparttwo|herbert'),
  ('Преступление и наказание', 'Фёдор Достоевский', null),
  ('Untitled', '', null),
  ('', 'Nobody', null),
  ('(Untitled)', 'Nobody', null)
) as x(t, a, k);

insert into auth.users (id) select ('00000000-0000-0000-0000-00000000000' || i)::uuid from generate_series(1, 6) i;

-- Signed-in readers can't reach the tables or the internal functions.
set role authenticated;
select pg_temp.be('00000000-0000-0000-0000-000000000001');
select pg_temp.ok((select count(*) from public.catalog_books) = 0, 'catalogue is hidden');
do $$ begin perform public.upsert_catalog_book('{}'); raise exception 'FAILED: upsert is callable'; exception when insufficient_privilege then null; end $$;
do $$ begin insert into public.book_trait_votes (book_key, trait, agrees) values ('x|y', 'mood:dark', true); raise exception 'FAILED: votes can be written directly'; exception when insufficient_privilege then null; end $$;
do $$ begin insert into public.catalog_searches (query, keys) values ('x', '{}'); raise exception 'FAILED: searches can be written directly'; exception when insufficient_privilege then null; end $$;

-- Learning fills in what's missing, keeps what's there, and ignores what it shouldn't trust.
select public.learn_catalog('[
  {"title":"Fourth Wing","author":"Rebecca Yarros","source_key":"/works/OL1W","subjects":["Fantasy"],"traits":["genre:fantasy","warning:suicide","nonsense:x"],"total_pages":"528","popularity":900},
  {"title":"Iron Flame: A Novel","author":"Rebecca Yarros","source_key":"javascript:alert(1)","cover_url":"https://evil.example/x.jpg","traits":["genre:fantasy","trope:slow-burn"],"total_pages":-4},
  {"title":"Fourth Wing (The Empyrean Book 1)","author":"Yarros, Rebecca","total_pages":1,"description":"Dragons.","spice":3,"spice_from":"readark"},
  {"title":"","author":""}]'::jsonb, 'Dragons ', true);
select pg_temp.ok(jsonb_array_length(public.cached_search('dragons')) = 2, 'search remembered, one entry per book');
select pg_temp.ok(public.cached_search('dragons')->0->>'title' = 'Fourth Wing', 'in order');
select pg_temp.ok(public.cached_search('nothing like it') is null, 'unknown search is null');
select pg_temp.ok((public.catalog_lookup('{fourthwing|yarros}')->0) @> '{"total_pages":528,"description":"Dragons.","source_spice":3}', 'filled in, not overwritten');
select pg_temp.ok((public.catalog_lookup('{ironflame|yarros}')->0) @> '{"cover_url":null,"source_key":null,"total_pages":null}', 'untrusted values dropped');

-- Filters.
select pg_temp.ok(jsonb_array_length(public.browse_catalog('{genre:fantasy}')) = 2, 'include');
select pg_temp.ok(jsonb_array_length(public.browse_catalog('{genre:fantasy,trope:slow-burn}')) = 1, 'kinds must all match');
select pg_temp.ok(jsonb_array_length(public.browse_catalog('{genre:fantasy}', '{warning:suicide}')) = 1, 'exclude');
select pg_temp.ok(jsonb_array_length(public.browse_catalog('{trope:slow-burn,trope:found-family}')) = 0, 'all within a kind');
select pg_temp.ok(jsonb_array_length(public.browse_catalog('{trope:slow-burn,trope:found-family}', '{}', true)) = 1, 'any within a kind');
select pg_temp.ok(jsonb_array_length(public.browse_catalog('{length:long,spice:3}')) = 1, 'length and spice');
select pg_temp.ok(jsonb_array_length(public.browse_catalog('{length:long}', '{}', false, true)) = 2, 'unknown let through when asked');
select pg_temp.ok(jsonb_array_length(public.catalog_candidates('{trope:slow-burn,mood:dark}')) = 1, 'candidates share any trait');

-- Reports: one say each, replaced not added to; a warning someone raised still excludes when disputed.
select public.share_book_report('{"title":"Fourth Wing","author":"Rebecca Yarros"}', 4.5, 4, '{trope:slow-burn,mood:tense}', '{warning:suicide}');
select public.share_book_report('{"title":"Fourth Wing","author":"Rebecca Yarros"}', 4, 4, '{trope:slow-burn}', '{warning:suicide}');
select pg_temp.be('00000000-0000-0000-0000-000000000002');
select public.share_book_report('{"title":"Fourth Wing","author":"Rebecca Yarros"}', 5, 2, '{trope:slow-burn}', '{}');
select pg_temp.ok((public.catalog_lookup('{fourthwing|yarros}')->0) @> '{"rating_avg":4.50,"rating_count":2,"spice_avg":3.00,"spice_count":2}', 'averages');
select pg_temp.ok((public.catalog_lookup('{fourthwing|yarros}')->0->'traits') @> '[["trope:slow-burn",false,2,0],["warning:suicide",true,0,1]]', 'counts');
select pg_temp.ok(not (public.catalog_lookup('{fourthwing|yarros}')->0->'traits') @> '[["mood:tense"]]', 'withdrawn trait gone');
select pg_temp.ok(jsonb_array_length(public.browse_catalog('{warning:suicide}')) = 0, 'outvoted trait not matched');
select pg_temp.ok(jsonb_array_length(public.browse_catalog('{genre:fantasy}', '{warning:suicide}')) = 1, 'raised warning still excludes');
select pg_temp.ok((select count(*) from public.book_reports) = 1, 'only your own report is visible');
do $$ begin perform public.share_book_report('{"title":"X","author":""}', null, 1, '{}', '{}'); raise exception 'FAILED: keyless book accepted'; exception when raise_exception then if sqlerrm like 'FAILED%' then raise; end if; end $$;
do $$ begin perform public.share_book_report('{"title":"X","author":"Y"}', 9, 1, '{}', '{}'); raise exception 'FAILED: rating of 9 accepted'; exception when others then if sqlerrm like 'FAILED%' then raise; end if; end $$;

-- Deleting an account takes its reports out of the totals.
select public.delete_my_account();
select pg_temp.be('00000000-0000-0000-0000-000000000001');
select pg_temp.ok((public.catalog_lookup('{fourthwing|yarros}')->0) @> '{"rating_avg":4.00,"rating_count":1}', 'totals follow a deleted account');
select public.share_book_report('{"title":"Fourth Wing","author":"Rebecca Yarros"}', null, null, '{}', '{}');
select pg_temp.ok((public.catalog_lookup('{fourthwing|yarros}')->0) @> '{"rating_avg":null,"rating_count":0}', 'a report can be taken back');

-- Preferences, filters and dismissals are private.
insert into public.saved_filters (name, filter) values ('Cozy', '{}');
insert into public.discover_preferences (likes) values ('{mood:cozy}');
insert into public.dismissed_books (book_key, title, reason) values ('a|b', 'A', 'hidden');
select pg_temp.be('00000000-0000-0000-0000-000000000003');
select pg_temp.ok((select count(*) from public.saved_filters) + (select count(*) from public.discover_preferences) + (select count(*) from public.dismissed_books) = 0, 'others see none of it');

-- Readers like you: 1, 3 and 4 agree on three books; 5 disagrees with them.
reset role;
insert into public.books (user_id, title, author, status, rating)
  select ('00000000-0000-0000-0000-00000000000' || u)::uuid, t, 'Ann Author', 'read', case when u = 5 then 1 else 5 end
  from unnest(array[1, 3, 4, 5]) u, unnest(array['One', 'Two', 'Three']) t;
insert into public.books (user_id, title, author, status, rating) values
  ('00000000-0000-0000-0000-000000000003', 'Both Loved', 'Bea', 'read', 5), ('00000000-0000-0000-0000-000000000004', 'Both Loved: A Novel', 'Bea', 'read', 4.5),
  ('00000000-0000-0000-0000-000000000003', 'Only Three', 'Bea', 'read', 5), ('00000000-0000-0000-0000-000000000004', 'Only Four', 'Bea', 'read', 5),
  ('00000000-0000-0000-0000-000000000005', 'Unlike You', 'Bea', 'read', 5), ('00000000-0000-0000-0000-000000000003', 'Unlike You', 'Bea', 'read', 5);
insert into public.friendships (requester, addressee, status) values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000004', 'accepted');
set role authenticated;
select pg_temp.be('00000000-0000-0000-0000-000000000001');
select pg_temp.ok(array(select title from public.readers_like_you() order by title) = '{Both Loved,Only Four}', 'two readers, or a friend; never one stranger');
select pg_temp.ok((select count(*) from public.readers_like_you(true)) = 5, 'finished books when asked');
select pg_temp.be('00000000-0000-0000-0000-000000000006');
select pg_temp.ok((select count(*) from public.readers_like_you()) = 0, 'nothing for a new reader');

set role anon;
do $$ begin perform public.browse_catalog('{}'); raise exception 'FAILED: anon can browse'; exception when insufficient_privilege then null; end $$;
