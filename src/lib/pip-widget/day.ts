import type { Day } from '@/lib/dates';
import { countdown, sortTrips, tripDates } from '@/lib/trip-status';
import type { Trip, TripSummary } from '@/lib/trips';

/**
 * What Pip does on the home-screen widget, half an hour at a time. Pure: the app builds a day of frames
 * from the trips it has loaded (iOS schedules them, Android shows the current one), so the widget keeps
 * changing while Huddle is closed.
 */

export const PIP_SCENES = [
  'stretch',
  'coffee',
  'map',
  'suitcase',
  'snowman',
  'slide',
  'camera',
  'reading',
  'sunset',
  'stars',
  'sleep',
  'wave',
  'calendar',
  'packing',
  'tomorrow',
  'beach',
  'happy',
  'hello',
] as const;
export type PipScene = (typeof PIP_SCENES)[number];

/** The trip Pip counts down to: locked dates, else the organiser's fixed ones. */
export type WidgetTrip = { id: string; name: string; start: Day; end: Day };
/** Something Pip asks me to do, and where tapping takes me. */
export type WidgetAsk = { text: string; path: string };
export type PipWidgetState = { signedIn: boolean; trip: WidgetTrip | null; ask: WidgetAsk | null };

/** One moment on the widget: Pip's scene, a big title when counting down, his line, where a tap goes. */
export type PipFrame = { scene: PipScene; title: string | null; line: string; path: string; slot: TimeSlot };
export type TimeSlot = 'night' | 'morning' | 'day' | 'evening';

export const SIGNED_OUT: PipWidgetState = { signedIn: false, trip: null, ask: null };

/** Pip asks for something only in these hours (local), so it's once or twice a day, never a nag. */
export const ASK_HOURS: readonly number[] = [12, 19];
export const FRAME_MINUTES = 30;

const HANGOUT: Record<Exclude<TimeSlot, 'night'>, readonly PipScene[]> = {
  morning: ['stretch', 'coffee'],
  day: ['map', 'suitcase', 'snowman', 'slide', 'camera', 'reading'],
  evening: ['sunset', 'camera', 'reading', 'stars'],
};

const CHATTER: Partial<Record<PipScene, string>> = {
  stretch: 'Morning! Big stretch.',
  coffee: 'Coffee first. Plans later.',
  map: 'Where should we go next?',
  suitcase: "Bag's packed. Just in case.",
  snowman: 'Made a new friend!',
  slide: 'Wheee!',
  camera: 'Say cheese!',
  reading: 'Reading about faraway beaches.',
  sunset: 'Look at that sky.',
  stars: 'Wishing on a star for a trip.',
  sleep: 'z z z',
};

export const PET_LINE = 'Hehe, that tickles!';

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** A Date's local calendar day (the widget follows the phone's clock). */
export function localDay(d: Date): Day {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function timeSlot(hour: number): TimeSlot {
  if (hour < 6 || hour >= 23) return 'night';
  if (hour < 10) return 'morning';
  if (hour < 18) return 'day';
  return 'evening';
}

/** Which hangout scene: steps through the slot's list every half hour, starting somewhere new each day. */
function hangoutScene(d: Date): PipScene {
  const slot = timeSlot(d.getHours());
  if (slot === 'night') return 'sleep';
  const list = HANGOUT[slot];
  const dayNumber = Math.floor(Date.parse(`${localDay(d)}T00:00:00Z`) / 86_400_000);
  const step = d.getHours() * 2 + (d.getMinutes() >= 30 ? 1 : 0);
  return list[(dayNumber * 5 + step) % list.length];
}

/**
 * From the home screen's data: the trip to count down to (on now, else the soonest upcoming) and the most
 * useful thing to ask, first match wins:
 * 1. A trip still voting where I haven't marked my days (and the dates aren't fixed).
 * 2. A trip with places where I haven't voted.
 * 3. A trip where others still need to mark their days: nudge them from Home.
 * 4. No trips at all: start one.
 */
export function pipWidgetState(trips: readonly Trip[], summaries: Map<string, TripSummary>, today: Day): PipWidgetState {
  let trip: WidgetTrip | null = null;
  for (const t of sortTrips(trips, today)) {
    const dates = tripDates(t);
    const cd = countdown(dates, today);
    if (dates && (cd?.kind === 'upcoming' || cd?.kind === 'during')) {
      trip = { id: t.id, name: t.name, start: dates.start, end: dates.end };
      break;
    }
  }

  const planning = trips.filter((t) => t.status === 'planning');
  const fixed = (t: Trip) => !!(t.fixed_start && t.fixed_end);
  let ask: WidgetAsk | null = null;
  const unmarked = planning.find((t) => !fixed(t) && summaries.get(t.id)?.i_marked === false);
  const unvoted = planning.find((t) => {
    const s = summaries.get(t.id);
    return !!s && s.places > 0 && !s.i_voted;
  });
  const waiting = planning.find((t) => {
    const s = summaries.get(t.id);
    return !fixed(t) && !!s && s.members >= 2 && s.members > s.marked;
  });
  if (unmarked) ask = { text: `When are you free for ${unmarked.name}? Mark your days!`, path: `/trip/${unmarked.id}/vote?seg=dates` };
  else if (unvoted) ask = { text: `Got a favourite place for ${unvoted.name}? Go vote!`, path: `/trip/${unvoted.id}/vote?seg=places` };
  else if (waiting) {
    const s = summaries.get(waiting.id)!;
    ask = { text: `${s.members - s.marked} of ${s.members} still need to mark days for ${waiting.name}. Nudge them?`, path: '/' };
  } else if (trips.length === 0) ask = { text: "Let's plan something with your people!", path: '/new-trip' };

  return { signedIn: true, trip, ask };
}

/** What the widget shows at a given moment. */
export function pipFrameAt(state: PipWidgetState, at: Date): PipFrame {
  const slot = timeSlot(at.getHours());
  if (!state.signedIn) return { scene: 'hello', title: null, line: 'Open Huddle and say hi!', path: '/', slot };
  if (state.ask && ASK_HOURS.includes(at.getHours())) return { scene: 'wave', title: null, line: state.ask.text, path: state.ask.path, slot };

  const hangout = hangoutScene(at);
  const trip = state.trip;
  const cd = trip ? countdown({ start: trip.start, end: trip.end }, localDay(at)) : null;
  if (trip && cd?.kind === 'during') {
    const scene = slot === 'night' ? 'sleep' : 'beach';
    return { scene, title: `Day ${cd.day} of ${cd.of}`, line: `${trip.name} is happening!`, path: `/trip/${trip.id}`, slot };
  }
  if (trip && cd?.kind === 'upcoming') {
    const path = `/trip/${trip.id}`;
    if (cd.days === 0) return { scene: 'tomorrow', title: 'Today!', line: `${trip.name} starts today!`, path, slot };
    if (cd.days === 1) return { scene: 'tomorrow', title: 'Tomorrow!', line: `${trip.name} starts tomorrow!`, path, slot };
    // Asleep at night; otherwise the calendar on the hour, or packing in the last few days, between hangouts.
    const scene = slot === 'night' ? 'sleep' : at.getMinutes() < 30 && at.getHours() % 2 === 0 ? (cd.days <= 3 ? 'packing' : 'calendar') : hangout;
    return { scene, title: days(cd.days), line: `to ${trip.name}!${cd.days <= 3 ? ' Packing time.' : ''}`, path, slot };
  }
  return { scene: hangout, title: null, line: CHATTER[hangout] ?? '', path: '/', slot };
}

/** The frame boundary at or before `at` (on the hour or half past). */
export function frameStart(at: Date): Date {
  const d = new Date(at);
  d.setMinutes(d.getMinutes() < FRAME_MINUTES ? 0 : FRAME_MINUTES, 0, 0);
  return d;
}

/** Frames from now for the next `hours`: the first starts now, the rest on each half hour. */
export function pipTimeline(state: PipWidgetState, from: Date, hours = 24): { date: Date; frame: PipFrame }[] {
  const start = frameStart(from);
  const count = (hours * 60) / FRAME_MINUTES;
  return Array.from({ length: count }, (_, i) => {
    const date = i === 0 ? new Date(from) : new Date(start.getTime() + i * FRAME_MINUTES * 60_000);
    return { date, frame: pipFrameAt(state, date) };
  });
}
