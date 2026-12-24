// The walkthrough of your library: a guided tour that rings each real button in turn and says, in
// plain words, what it does and how to use it. It plays once, the first time you walk into a new
// library, and can be watched again from Settings, whole or one part at a time.
//
// Buttons the tour points at mark themselves with useTourTarget(id); the tour asks every view
// marked with that id where it is on screen and rings the one in view (a bookcase screen is
// mounted for each bookcase, but only one is in front of you).
import { createContext, type ComponentRef, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren, type RefObject } from 'react';
import type { View } from 'react-native';

export type TourTarget =
  | 'podium'
  | 'decorate-room'
  | 'shelf-tabs'
  | 'bookcase'
  | 'arrange'
  | 'decorate-case'
  | 'home'
  | 'stats'
  | 'discover'
  | 'add-book'
  | 'friends'
  | 'settings';

export type TourPart = 'podium' | 'bookcases' | 'stats' | 'discover' | 'settings' | 'add-book' | 'friends';

export type TourStep = {
  /** The screen to show for this step; the tour walks you there. */
  route: '/' | '/tbr' | '/stats' | '/discover' | '/customize' | '/book/new' | '/friends';
  /** The button or part of the screen to ring, if any. */
  target?: TourTarget;
  title: string;
  body: string;
};

/** The parts of the library, in the order the whole walkthrough visits them, as Settings lists them. */
export const TOUR_PARTS: { id: TourPart; label: string; icon: string }[] = [
  { id: 'podium', label: 'The podium room', icon: 'book-open-page-variant-outline' },
  { id: 'bookcases', label: 'The bookcases', icon: 'bookshelf' },
  { id: 'add-book', label: 'Adding a new book', icon: 'book-plus-outline' },
  { id: 'stats', label: 'Your stats', icon: 'chart-bar' },
  { id: 'discover', label: 'Discovering books', icon: 'star-four-points-outline' },
  { id: 'friends', label: 'Adding friends', icon: 'account-multiple-plus-outline' },
  { id: 'settings', label: 'Settings', icon: 'cog-outline' },
];

const WELCOME: TourStep = {
  route: '/',
  title: 'Welcome to your library!',
  body: 'This short tour shows you what every button does and how to use it. It takes about two minutes.\n\nTap “Next” to keep going. If you’d rather look around on your own, tap “Skip”. You can watch this again any time from Settings.',
};

const DONE: TourStep = {
  route: '/',
  title: 'You’re all set!',
  body: 'That’s everything. Have fun filling your shelves!\n\nIf you ever forget how something works, tap the gear button at the top, then “Walkthrough”, and watch the part you need.',
};

export const TOUR: Record<TourPart, TourStep[]> = {
  podium: [
    {
      route: '/',
      target: 'podium',
      title: 'This is your podium',
      body: 'The book you’re reading right now rests here, open on the stand.\n\nThere are two ways to put a book here:\n\n• When you add a new book, tap “Reading” where it asks which bookcase it goes on. It goes straight onto the podium.\n• Or open a book from one of your bookcases and tap “Start reading”.',
    },
    {
      route: '/',
      target: 'podium',
      title: 'Keep track of your progress',
      body: 'Tap the open book on the podium to write down how far you’ve got. Pick whichever way is easiest:\n\n• “Page number”: the page you’re on\n• “Percentage”: how much you’ve read\n• “Time”: how much time is left, or how long you’ve read so far (great for audiobooks)\n\nThen tap “Save progress”.',
    },
    {
      route: '/',
      target: 'podium',
      title: 'Finished a book?',
      body: 'Tap the open book on the podium, then tap “Finished!”. The book moves to your Read bookcase by itself, and you can rate it, give it a spice level and add tags straight away.\n\nReading more than one book? The others float above the podium. Tap one to swap it in.',
    },
    {
      route: '/',
      target: 'decorate-room',
      title: 'Decorate your room',
      body: 'Tap “Decorate” to add paintings, plants, furniture, pets and more.\n\nPress on something and drag it with your finger to move it. Tap “Done” when you’re happy.',
    },
    {
      route: '/',
      title: 'Look around',
      body: 'Your room is wider than your screen. Swipe left or right with one finger to look around it, or tap the little arrows at the sides.',
    },
  ],
  bookcases: [
    {
      route: '/',
      target: 'shelf-tabs',
      title: 'Your bookcases',
      body: 'The words along the bottom are your bookcases. Tap one to walk over to it.\n\n• Read: books you’ve finished\n• TBR (“To Be Read”): books you want to read\n• DNF (“Did Not Finish”): books you stopped reading',
    },
    {
      route: '/tbr',
      target: 'bookcase',
      title: 'Your shelves',
      body: 'Every book you add sits on these shelves.\n\nTap any book to open it. There you can start reading it, move it to another bookcase, change its details or delete it.\n\nSwipe up and down to see more shelves. Pinch with two fingers to make the books bigger or smaller.',
    },
    {
      route: '/tbr',
      target: 'arrange',
      title: 'Put your books in order',
      body: 'Tap this button to sort your books by title, by author, or by the day you added them.\n\nChoose “Free move” to drag books to any shelf you like.',
    },
    {
      route: '/tbr',
      target: 'decorate-case',
      title: 'Decorate the shelves',
      body: 'Tap this button to put little things on your shelves, like candles, plants and trinkets. Tap it again when you’re done.',
    },
    {
      route: '/tbr',
      target: 'home',
      title: 'Back to the podium',
      body: 'Tap the podium shape in the top-left corner to walk back to your podium.\n\nWant a bookcase of your own, like “Favourites”? You can make up to three in Settings, under “Your own bookcases”.',
    },
  ],
  'add-book': [
    {
      route: '/',
      target: 'add-book',
      title: 'Add a book',
      body: 'Tap the book with the plus sign to add a book to your library.',
    },
    {
      route: '/book/new',
      title: 'Find your book',
      body: 'Type the book’s title or author into the box and tap your book in the list. Its cover and page count come with it.\n\nCheck the details, choose which bookcase it goes on, and tap “Add to library”. Reading it right now? Choose “Reading” and it goes straight onto your podium.\n\nCan’t find it? Tap “Add it by hand” and type in what you know. Only the title is needed.',
    },
  ],
  stats: [
    {
      route: '/',
      target: 'stats',
      title: 'Your reading stats',
      body: 'The number on the dagger is how many books you’ve finished this year.\n\nTap the dagger to see your stats.',
    },
    {
      route: '/stats',
      title: 'Stats & Tracking',
      body: 'Here you can see how many books you finished each year and how many you own.\n\nTap “In Depth” at the bottom for more charts about what you read.\n\nTo leave, tap the back arrow in the top-left corner.',
    },
  ],
  discover: [
    {
      route: '/',
      target: 'discover',
      title: 'Discover new books',
      body: 'Tap the star at the top to look for new books to read.',
    },
    {
      route: '/discover',
      title: 'Finding something to read',
      body: 'These shelves are picked for you from what you read and rate. Tap “My tastes” to say what you like, or type something into the search box to look for it.\n\nTap a book to read what it’s about, save it to a bookcase, or say you’re not interested.',
    },
  ],
  friends: [
    {
      route: '/',
      target: 'friends',
      title: 'Friends',
      body: 'Tap the people button to add friends.\n\nWhen someone asks to be your friend, a little red number appears on this button and a letter slides into your room.',
    },
    {
      route: '/friends',
      title: 'Visit each other’s libraries',
      body: 'Type a friend’s library name or @username and tap “Add friend”.\n\nOnce they say yes, you can visit each other’s libraries and look around. Nobody can change anything in your library but you.',
    },
  ],
  settings: [
    {
      route: '/',
      target: 'settings',
      title: 'Settings',
      body: 'Tap the gear button to open Settings.',
    },
    {
      route: '/customize',
      title: 'Make it yours',
      body: 'In Settings you can rename your library and change its colours, wood, door, podium, dagger and room.\n\nYou can also make your own bookcases, bring in books from another app with “Import books”, and sign out.\n\nAnd you can watch this walkthrough again here, under “Walkthrough”.',
    },
  ],
};

/** The steps of the whole walkthrough, or of one part. */
export function tourSteps(part: TourPart | 'all'): TourStep[] {
  if (part !== 'all') return TOUR[part];
  return [WELCOME, ...TOUR_PARTS.flatMap((p) => TOUR[p.id]), DONE];
}

export type Rect = { x: number; y: number; width: number; height: number };
type Measure = () => Promise<Rect | null>;

type Running = { part: TourPart | 'all'; steps: TourStep[]; index: number; returnTo?: TourStep['route'] };

type TourState = {
  running: Running | null;
  /** Plays the whole walkthrough, or one part. When it ends, you're taken to `returnTo` (or the podium). */
  start: (part: TourPart | 'all', returnTo?: TourStep['route']) => void;
  go: (index: number) => void;
  stop: () => void;
  /** Where on screen a target is: the one in view, if several are mounted. */
  locate: (target: TourTarget, window: { width: number; height: number }) => Promise<Rect | null>;
  register: (target: TourTarget, measure: Measure) => () => void;
};

const Ctx = createContext<TourState | null>(null);

export function TourProvider({ children, onFinished }: PropsWithChildren<{ onFinished?: (part: TourPart | 'all') => void }>) {
  const [running, setRunning] = useState<Running | null>(null);
  const targets = useRef(new Map<TourTarget, Set<Measure>>());
  // The latest onFinished, kept up to date after each render (not during it).
  const finished = useRef(onFinished);
  useEffect(() => {
    finished.current = onFinished;
  }, [onFinished]);

  const register = useCallback((target: TourTarget, measure: Measure) => {
    const set = targets.current.get(target) ?? new Set();
    set.add(measure);
    targets.current.set(target, set);
    return () => {
      set.delete(measure);
    };
  }, []);

  const locate = useCallback(async (target: TourTarget, win: { width: number; height: number }) => {
    const rects = await Promise.all([...(targets.current.get(target) ?? [])].map((m) => m()));
    // The one most in view (screens kept behind the current one measure off to the side, or not at all).
    let best: Rect | null = null;
    let bestArea = 0;
    for (const r of rects) {
      if (!r) continue;
      const w = Math.min(r.x + r.width, win.width) - Math.max(r.x, 0);
      const h = Math.min(r.y + r.height, win.height) - Math.max(r.y, 0);
      const area = w > 0 && h > 0 ? w * h : 0;
      if (area > bestArea) {
        best = r;
        bestArea = area;
      }
    }
    return best;
  }, []);

  const start = useCallback((part: TourPart | 'all', returnTo?: TourStep['route']) => setRunning({ part, steps: tourSteps(part), index: 0, returnTo }), []);
  const go = useCallback((index: number) => setRunning((r) => (r ? { ...r, index: Math.max(0, Math.min(index, r.steps.length - 1)) } : r)), []);
  const stop = useCallback(() => {
    setRunning(null);
    if (running) finished.current?.(running.part);
  }, [running]);

  const value = useMemo<TourState>(() => ({ running, start, go, stop, locate, register }), [running, start, go, stop, locate, register]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTour() {
  const t = useContext(Ctx);
  if (!t) throw new Error('useTour must be used inside TourProvider');
  return t;
}

/**
 * Marks a view as something the walkthrough can point at: pass the returned ref to the view (a
 * Pressable or View). Pass `enabled: false` where it isn't yours to explain (a friend's library).
 */
export function useTourTarget(target: TourTarget, enabled = true): RefObject<ComponentRef<typeof View> | null> {
  const ref = useRef<ComponentRef<typeof View> | null>(null);
  const tour = useContext(Ctx);
  const register = tour?.register;
  useEffect(() => {
    if (!enabled || !register) return;
    return register(
      target,
      () =>
        new Promise((resolve) => {
          const node = ref.current;
          if (!node) return resolve(null);
          node.measureInWindow((x, y, width, height) => resolve(width > 0 && height > 0 ? { x, y, width, height } : null));
        })
    );
  }, [target, enabled, register]);
  return ref;
}
