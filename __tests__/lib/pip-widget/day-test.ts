import {
  ASK_HOURS,
  frameStart,
  localDay,
  pipFrameAt,
  pipTimeline,
  pipWidgetState,
  SIGNED_OUT,
  timeSlot,
  type PipWidgetState,
} from '@/lib/pip-widget/day';
import type { Trip, TripSummary } from '@/lib/trips';

const TODAY = '2026-12-06';

function trip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 't1',
    name: 'Goa',
    color: 'iris',
    status: 'planning',
    invite_code: 'ABC123',
    created_at: '2026-11-01T00:00:00Z',
    locked_start: null,
    locked_end: null,
    fixed_start: null,
    fixed_end: null,
    ...overrides,
  };
}

function summary(overrides: Partial<TripSummary> = {}): TripSummary {
  return { trip_id: 't1', members: 4, marked: 4, i_marked: true, voters: 4, i_voted: true, places: 2, ...overrides };
}

const summaries = (...rows: TripSummary[]) => new Map(rows.map((s) => [s.trip_id, s]));
/** A local time on a given day. */
const at = (day: string, h: number, m = 0) => {
  const [y, mo, d] = day.split('-').map(Number);
  return new Date(y, mo - 1, d, h, m);
};

const quiet: PipWidgetState = { signedIn: true, trip: null, ask: null };
const goa = { id: 't1', name: 'Goa', start: '2026-12-18', end: '2026-12-21' };

describe('pipWidgetState', () => {
  it('counts down to the soonest locked or fixed trip', () => {
    const trips = [
      trip({ id: 'later', name: 'Manali', status: 'locked', locked_start: '2027-01-10', locked_end: '2027-01-12' }),
      trip({ id: 'soon', name: 'Goa', fixed_start: '2026-12-18', fixed_end: '2026-12-21' }),
      trip({ id: 'done', name: 'Pune', status: 'locked', locked_start: '2026-11-01', locked_end: '2026-11-03' }),
    ];
    expect(pipWidgetState(trips, summaries(), TODAY).trip).toEqual({ id: 'soon', name: 'Goa', start: '2026-12-18', end: '2026-12-21' });
  });

  it('asks me to mark my days first, then to vote, then to nudge the others', () => {
    const t = trip();
    expect(pipWidgetState([t], summaries(summary({ i_marked: false, i_voted: false })), TODAY).ask).toEqual({
      text: 'When are you free for Goa? Mark your days!',
      path: '/trip/t1/vote?seg=dates',
    });
    expect(pipWidgetState([t], summaries(summary({ i_voted: false })), TODAY).ask).toEqual({
      text: 'Got a favourite place for Goa? Go vote!',
      path: '/trip/t1/vote?seg=places',
    });
    expect(pipWidgetState([t], summaries(summary({ marked: 1 })), TODAY).ask?.text).toBe('3 of 4 still need to mark days for Goa. Nudge them?');
  });

  it("doesn't ask for days on a trip with fixed dates, or about locked trips", () => {
    const fixed = trip({ fixed_start: '2026-12-18', fixed_end: '2026-12-21' });
    expect(pipWidgetState([fixed], summaries(summary({ i_marked: false, marked: 1 })), TODAY).ask).toBeNull();
    const locked = trip({ status: 'locked', locked_start: '2026-12-18', locked_end: '2026-12-21' });
    expect(pipWidgetState([locked], summaries(summary({ i_marked: false, i_voted: false })), TODAY).ask).toBeNull();
  });

  it('invites me to start a trip when I have none', () => {
    expect(pipWidgetState([], summaries(), TODAY)).toEqual({ signedIn: true, trip: null, ask: { text: "Let's plan something with your people!", path: '/new-trip' } });
  });
});

describe('pipFrameAt', () => {
  it('hangs out by time of day: asleep at night, a morning scene, a day scene, an evening scene', () => {
    expect(pipFrameAt(quiet, at(TODAY, 2)).scene).toBe('sleep');
    expect(['stretch', 'coffee']).toContain(pipFrameAt(quiet, at(TODAY, 7)).scene);
    expect(['map', 'suitcase', 'snowman', 'slide', 'camera', 'reading']).toContain(pipFrameAt(quiet, at(TODAY, 14)).scene);
    expect(['sunset', 'camera', 'reading', 'stars']).toContain(pipFrameAt(quiet, at(TODAY, 20)).scene);
    expect(pipFrameAt(quiet, at(TODAY, 14))).toMatchObject({ title: null, path: '/', slot: 'day' });
    expect(pipFrameAt(quiet, at(TODAY, 14)).line).not.toBe('');
  });

  it('never shows the same day scene two half hours running', () => {
    for (let h = 10; h < 18; h++) {
      expect(pipFrameAt(quiet, at(TODAY, h, 0)).scene).not.toBe(pipFrameAt(quiet, at(TODAY, h, 30)).scene);
    }
  });

  it('asks only in the ask hours, so at most twice a day', () => {
    const state: PipWidgetState = { ...quiet, ask: { text: 'Go vote!', path: '/trip/t1/vote?seg=places' } };
    const asks = pipTimeline(state, at(TODAY, 0), 24).filter((e) => e.frame.scene === 'wave');
    expect(new Set(asks.map((e) => e.date.getHours()))).toEqual(new Set(ASK_HOURS));
    expect(pipFrameAt(state, at(TODAY, 12, 15))).toMatchObject({ scene: 'wave', line: 'Go vote!', path: '/trip/t1/vote?seg=places' });
    expect(pipFrameAt(state, at(TODAY, 15)).scene).not.toBe('wave');
  });

  it('counts down to a set trip, with the calendar on even hours', () => {
    const state: PipWidgetState = { ...quiet, trip: goa };
    expect(pipFrameAt(state, at(TODAY, 14, 0))).toEqual({ scene: 'calendar', title: '12 days', line: 'to Goa!', path: '/trip/t1', slot: 'day' });
    expect(pipFrameAt(state, at(TODAY, 15, 0))).toMatchObject({ title: '12 days', line: 'to Goa!' });
    expect(pipFrameAt(state, at(TODAY, 15, 0)).scene).not.toBe('calendar');
    expect(pipFrameAt(state, at(TODAY, 2)).scene).toBe('sleep');
  });

  it('gets excited as the trip gets close, and knows when it is on', () => {
    const state: PipWidgetState = { ...quiet, trip: goa };
    expect(pipFrameAt(state, at('2026-12-15', 10))).toMatchObject({ scene: 'packing', title: '3 days', line: 'to Goa! Packing time.' });
    expect(pipFrameAt(state, at('2026-12-17', 10))).toMatchObject({ scene: 'tomorrow', title: 'Tomorrow!' });
    expect(pipFrameAt(state, at('2026-12-18', 8))).toMatchObject({ scene: 'beach', title: 'Day 1 of 4', line: 'Goa is happening!' });
    expect(pipFrameAt(state, at('2026-12-22', 10)).title).toBeNull();
  });

  it('says hi when signed out', () => {
    expect(pipFrameAt(SIGNED_OUT, at(TODAY, 12))).toMatchObject({ scene: 'hello', path: '/' });
  });
});

describe('pipTimeline', () => {
  it('covers a day in half hours, starting now', () => {
    const now = at(TODAY, 9, 47);
    const entries = pipTimeline(quiet, now, 24);
    expect(entries).toHaveLength(48);
    expect(entries[0].date).toEqual(now);
    expect(entries[1].date).toEqual(at(TODAY, 10, 0));
    expect(entries[47].date).toEqual(at('2026-12-07', 9, 0));
  });

  it('rolls the countdown over at midnight', () => {
    const entries = pipTimeline({ ...quiet, trip: goa }, at(TODAY, 23, 10), 2);
    expect(entries[0].frame.title).toBe('12 days');
    expect(entries.find((e) => e.date.getDate() === 7)?.frame.title).toBe('11 days');
  });
});

describe('helpers', () => {
  it('maps hours to time slots and frames to half hours', () => {
    expect([0, 6, 10, 18, 23].map(timeSlot)).toEqual(['night', 'morning', 'day', 'evening', 'night']);
    expect(frameStart(at(TODAY, 9, 47))).toEqual(at(TODAY, 9, 30));
    expect(localDay(at(TODAY, 23, 59))).toBe(TODAY);
  });
});
