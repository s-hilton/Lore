# Lore

One React Native codebase for **iOS, Android, web, and desktop** (Windows/macOS/Linux),
backed by **Supabase**.

| Platform | How it runs |
| --- | --- |
| iOS / Android | Expo (React Native) — Expo Go for development, EAS Build for store builds |
| Web | `react-native-web`, exported as a single-page app (`dist/`) |
| Desktop | Electron shell (`desktop/`) that loads the web export |

## Setup

```bash
npm install
cp .env.example .env   # then paste your publishable key into .env
```

## Run

```bash
npm start              # dev server; press i (iOS), a (Android), w (web), or scan the QR with Expo Go
npm run web            # browser only
```

Desktop:

```bash
cd desktop && npm install && cd ..
npm run desktop        # builds the web export and opens it in Electron
npm run desktop:dev    # live reload: run `npm run web` in another terminal first
npm run desktop:dist   # installers (.dmg / .exe / .AppImage) in desktop/dist
```

Store builds for iOS/Android: `npx eas-cli@latest build --platform all` (no Mac needed for iOS).

## Website (GitHub Pages)

Every push to `main` builds the web app and publishes it to `https://<user>.github.io/LiaLibrary/`
(`.github/workflows/deploy-pages.yml`). One-time setup in the GitHub repo:

1. **Settings → Pages → Build and deployment → Source:** "GitHub Actions".
2. **Settings → Secrets and variables → Actions → New repository secret:** add
   `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (same values as your `.env`).
3. In Supabase, **Authentication → URL Configuration → Site URL:** set it to your Pages address so
   confirmation emails link back to the site.

To redeploy without a code change: **Actions → Deploy to GitHub Pages → Run workflow**.

## Features

- **Account & setup:** create an account, name your library (a username is generated from the name),
  then pick a vibe, wood, colour palette and bookcase style.
- **The room:** on launch a door swings open onto your library. The podium holds the book you're reading:
  closed until you log progress, then open at your page or percentage. Tap it to update.
- **Bookcases:** Read, TBR and DNF, plus one optional bookcase you name yourself, each in the bottom nav.
  Tap a spine for details; start, finish or DNF a book to move it.
- **Customize anything:** vibe, wood, palette, bookcase style, door, podium and spines for the whole room,
  or a different style, wood and colour per bookcase. Decorate shelves with candles, plants, bookends and
  more (add, move, remove).
- **Books:** title, author, status, spice (flames), your own tags, finish date, owned or not.
  Filter by author, status, spice and several tags at once.
- **Authors I've Read:** filter by tags (e.g. enemies to lovers + hurt/comfort shows authors with a finished
  book carrying both), pick one or more authors, and share or copy a list of what you've read by them.
- **Stats & Tracking (the knife):** books finished this year and by year, and owned vs not owned.
- **Discover (the star):** shelves of books picked for you from what you read, rate and like, each with
  its reason, and only free sources (Open Library, Google Books, Readark). Browse or filter by genre,
  trope, mood, relationship dynamic, spice, length, audience, series and content warnings, including
  some and leaving out others, and save filters to use again. Readers can share what a book is like;
  totals show how sure they are, never who said what. Your own tags stay private. A blind date with a book
  is wrapped up with only clues on it until you unwrap it: ten more tries a day, then round the day's books.

## Project layout

```
app/                    Expo Router screens (every file is a route)
  _layout.tsx           sign-in -> setup -> library, plus the door animation
  (library)/            the room (index) and the bookcase tabs, with the custom bottom nav
  book/, progress.tsx   book details, add book, log progress
  stats, collection, authors, author, discover, customize/
components/library/     room pieces: door, podium, bookcase, spines, knickknacks, nav bars
components/discover/    Discover's shelves, filters, tastes and what readers say
lib/                    Supabase client, data provider, design catalog, filters and stats
supabase/migrations/    database schema (tables, row-level security, username generation)
desktop/          Electron wrapper
```

## Supabase notes

- Only the **publishable** key belongs in the app. Never ship the secret / service_role key.
- Every table has Row Level Security: each account can only see and change its own library.
- Schema changes live in `supabase/migrations/` and are applied to the project after the PR merges.
- New Supabase projects require email confirmation on sign-up. For a personal app you can turn this off
  under Authentication → Sign In / Providers → Email → "Confirm email".
