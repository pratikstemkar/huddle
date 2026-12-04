import { act, renderHook } from '@testing-library/react-native';
import { AppState, Platform } from 'react-native';

import { useTripLive } from '@/lib/realtime';
import { setFocused } from '../../test-utils/expo-router-mock';
import { channels, supabase } from '../../test-utils/supabase-mock';

jest.mock('expo-router', () => require('../../test-utils/expo-router-mock'));

const TRIP = 't1';

function handler(ch: (typeof channels)[number], event: string, table: string) {
  const h = ch.handlers.find((x) => x.filter.event === event && x.filter.table === table);
  if (!h) throw new Error(`no ${event} handler for ${table}`);
  return h;
}

describe('useTripLive', () => {
  let appStateListener: ((s: string) => void) | undefined;
  const removeAppState = jest.fn();
  let appStateSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    appStateListener = undefined;
    removeAppState.mockReset();
    appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
      appStateListener = cb as (s: string) => void;
      return { remove: removeAppState };
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    appStateSpy.mockRestore();
  });

  async function setup() {
    const onChange = jest.fn();
    const hook = await renderHook(({ id }: { id: string | undefined }) => useTripLive(id, onChange), { initialProps: { id: TRIP } });
    return { onChange, ...hook, ch: channels[channels.length - 1] };
  }

  it('subscribes to inserts and updates filtered by trip', async () => {
    const { ch } = await setup();
    expect(ch.name).toMatch(/^trip:t1:\d+$/);
    for (const table of ['availability', 'destinations', 'votes', 'trip_members']) {
      expect(handler(ch, 'INSERT', table).filter).toEqual({ event: 'INSERT', schema: 'public', table, filter: 'trip_id=eq.t1' });
    }
    expect(handler(ch, 'UPDATE', 'trips').filter.filter).toBe('id=eq.t1');
    expect(ch.subscribe).toHaveBeenCalledTimes(1);
  });

  it('watches plan items, expenses, settlements and photos by default', async () => {
    const { ch } = await setup();
    for (const table of ['itinerary_items', 'expenses', 'settlements', 'trip_photos']) {
      expect(handler(ch, 'INSERT', table).filter).toEqual({ event: 'INSERT', schema: 'public', table, filter: 'trip_id=eq.t1' });
      expect(handler(ch, 'DELETE', table).filter).toEqual({ event: 'DELETE', schema: 'public', table });
    }
    // Edited in place: plan items, and expenses (whose shares change with them).
    for (const table of ['itinerary_items', 'expenses', 'day_counts']) {
      expect(handler(ch, 'UPDATE', table).filter.filter).toBe('trip_id=eq.t1');
    }
  });

  it('reloads on any delete from the new tables (old rows only carry their id)', async () => {
    const { ch, onChange } = await setup();
    for (const table of ['itinerary_items', 'expenses', 'settlements', 'trip_photos']) {
      handler(ch, 'DELETE', table).cb({ old: { id: 'x' } });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
    }
    expect(onChange).toHaveBeenCalledTimes(4);
  });

  it('only tells a listener about the tables it is given', async () => {
    const onChange = jest.fn();
    await renderHook(() => useTripLive(TRIP, onChange, ['expenses', 'settlements', 'trip_members']));
    const ch = channels[channels.length - 1];
    for (const [event, table, payload] of [
      ['INSERT', 'votes', {}],
      ['INSERT', 'destinations', {}],
      ['UPDATE', 'trips', {}],
      ['DELETE', 'votes', {}],
      ['DELETE', 'trips', { id: TRIP }],
    ] as const) {
      handler(ch, event, table).cb({ old: payload });
    }
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).not.toHaveBeenCalled();

    for (const table of ['expenses', 'settlements', 'trip_members']) {
      handler(ch, 'INSERT', table).cb({ old: {} });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
    }
    handler(ch, 'UPDATE', 'expenses').cb({ old: {} });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).toHaveBeenCalledTimes(4);
  });

  it('watches the trip row itself when asked', async () => {
    const onChange = jest.fn();
    await renderHook(() => useTripLive(TRIP, onChange, ['itinerary_items', 'trips']));
    const ch = channels[channels.length - 1];
    expect(handler(ch, 'UPDATE', 'trips').filter.filter).toBe('id=eq.t1');
    expect(handler(ch, 'DELETE', 'trips')).toBeTruthy();
    handler(ch, 'INSERT', 'votes').cb({ old: {} });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).not.toHaveBeenCalled();
    handler(ch, 'UPDATE', 'trips').cb({ old: {} });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("doesn't resubscribe when given an equal list of tables", async () => {
    const { rerender } = await renderHook(({ tables }: { tables: ('expenses' | 'settlements')[] }) => useTripLive(TRIP, jest.fn(), tables), {
      initialProps: { tables: ['expenses', 'settlements'] },
    });
    await rerender({ tables: ['settlements', 'expenses'] });
    expect(channels).toHaveLength(1);
    await rerender({ tables: ['expenses'] });
    expect(channels).toHaveLength(2);
    expect(supabase.removeChannel).toHaveBeenCalledWith(channels[0]);
  });

  it('names every channel it opens differently', async () => {
    const first = await setup();
    await first.unmount();
    await setup();
    expect(channels).toHaveLength(2);
    expect(channels[0].name).not.toBe(channels[1].name);
  });

  describe('sharing the channel', () => {
    it('opens one channel for every hook on the same trip', async () => {
      const a = jest.fn();
      const b = jest.fn();
      await renderHook(() => useTripLive(TRIP, a));
      await renderHook(() => useTripLive(TRIP, b, ['votes']));
      expect(channels).toHaveLength(1);
      expect(channels[0].subscribe).toHaveBeenCalledTimes(1);
      expect(appStateSpy).toHaveBeenCalledTimes(1);

      await renderHook(() => useTripLive('t2', jest.fn()));
      expect(channels).toHaveLength(2);
    });

    it('removes the channel only when the last hook unmounts', async () => {
      const first = await renderHook(() => useTripLive(TRIP, jest.fn()));
      const second = await renderHook(() => useTripLive(TRIP, jest.fn()));
      await first.unmount();
      expect(supabase.removeChannel).not.toHaveBeenCalled();
      expect(removeAppState).not.toHaveBeenCalled();
      await second.unmount();
      expect(supabase.removeChannel).toHaveBeenCalledTimes(1);
      expect(supabase.removeChannel).toHaveBeenCalledWith(channels[0]);
      expect(removeAppState).toHaveBeenCalledTimes(1);

      // A later subscriber opens a fresh channel.
      await renderHook(() => useTripLive(TRIP, jest.fn()));
      expect(channels).toHaveLength(2);
    });

    it('keeps serving the others when one hook unmounts', async () => {
      const a = jest.fn();
      const b = jest.fn();
      const first = await renderHook(() => useTripLive(TRIP, a));
      await renderHook(() => useTripLive(TRIP, b));
      await first.unmount();
      handler(channels[0], 'INSERT', 'votes').cb({ old: {} });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(a).not.toHaveBeenCalled();
      expect(b).toHaveBeenCalledTimes(1);
    });

    it('sends each event only to the hooks watching that table', async () => {
      const all = jest.fn();
      const votesOnly = jest.fn();
      const money = jest.fn();
      await renderHook(() => useTripLive(TRIP, all));
      await renderHook(() => useTripLive(TRIP, votesOnly, ['votes']));
      await renderHook(() => useTripLive(TRIP, money, ['expenses', 'settlements']));
      const ch = channels[0];

      handler(ch, 'INSERT', 'votes').cb({ old: {} });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect([all, votesOnly, money].map((f) => f.mock.calls.length)).toEqual([1, 1, 0]);

      handler(ch, 'INSERT', 'expenses').cb({ old: {} });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect([all, votesOnly, money].map((f) => f.mock.calls.length)).toEqual([2, 1, 1]);
    });

    it('debounces each hook on its own', async () => {
      const a = jest.fn();
      const b = jest.fn();
      await renderHook(() => useTripLive(TRIP, a));
      await renderHook(() => useTripLive(TRIP, b));
      const ch = channels[0];
      handler(ch, 'INSERT', 'votes').cb({ old: {} });
      handler(ch, 'INSERT', 'votes').cb({ old: {} });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);
    });

    it('tells every hook after the connection comes back or the app returns', async () => {
      const a = jest.fn();
      const b = jest.fn();
      await renderHook(() => useTripLive(TRIP, a, ['votes']));
      await renderHook(() => useTripLive(TRIP, b, ['expenses']));
      const ch = channels[0];
      ch.status!('CLOSED');
      ch.status!('SUBSCRIBED');
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      appStateListener!('active');
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect([a, b].map((f) => f.mock.calls.length)).toEqual([2, 2]);
    });
  });

  describe('while the screen is not focused', () => {
    afterEach(() => setFocused(true));

    it('waits for the screen to be shown again, then reloads once', async () => {
      const onChange = jest.fn();
      const { rerender } = await renderHook(() => useTripLive(TRIP, onChange));
      setFocused(false);
      await rerender({});
      handler(channels[0], 'INSERT', 'votes').cb({ old: {} });
      handler(channels[0], 'UPDATE', 'trips').cb({ old: {} });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(onChange).not.toHaveBeenCalled();

      setFocused(true);
      await rerender({});
      expect(onChange).toHaveBeenCalledTimes(1);
      await rerender({});
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("doesn't reload on focus when nothing changed", async () => {
      const onChange = jest.fn();
      const { rerender } = await renderHook(() => useTripLive(TRIP, onChange));
      setFocused(false);
      await rerender({});
      setFocused(true);
      await rerender({});
      expect(onChange).not.toHaveBeenCalled();
    });

    it('only holds back the hooks on the screen that is hidden', async () => {
      const hidden = jest.fn();
      const shown = jest.fn();
      setFocused(false);
      const h = await renderHook(() => useTripLive(TRIP, hidden));
      setFocused(true);
      await renderHook(() => useTripLive(TRIP, shown));
      handler(channels[0], 'INSERT', 'votes').cb({ old: {} });
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(hidden).not.toHaveBeenCalled();
      expect(shown).toHaveBeenCalledTimes(1);
      await h.rerender({});
      expect(hidden).toHaveBeenCalledTimes(1);
    });
  });

  it('debounces bursts of changes into one reload', async () => {
    const { ch, onChange } = await setup();
    handler(ch, 'INSERT', 'votes').cb({ old: {} });
    handler(ch, 'INSERT', 'availability').cb({ old: {} });
    handler(ch, 'UPDATE', 'trips').cb({ old: {} });
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(250);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('only reacts to availability and member deletes for this trip', async () => {
    const { ch, onChange } = await setup();
    handler(ch, 'DELETE', 'availability').cb({ old: { trip_id: 'other' } });
    handler(ch, 'DELETE', 'trip_members').cb({ old: { trip_id: 'other' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).not.toHaveBeenCalled();

    handler(ch, 'DELETE', 'trip_members').cb({ old: { trip_id: TRIP } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).toHaveBeenCalledTimes(1);

    // Old rows without a trip id can't be checked, so they reload to be safe.
    handler(ch, 'DELETE', 'availability').cb({ old: {} });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('only reacts to deletes of this trip', async () => {
    const { ch, onChange } = await setup();
    handler(ch, 'DELETE', 'trips').cb({ old: { id: 'other' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).not.toHaveBeenCalled();
    handler(ch, 'DELETE', 'trips').cb({ old: { id: TRIP } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('reloads on any vote or destination delete', async () => {
    const { ch, onChange } = await setup();
    handler(ch, 'DELETE', 'votes').cb({ old: { destination_id: 'x' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    handler(ch, 'DELETE', 'destinations').cb({ old: { id: 'x' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('reloads once after the connection comes back', async () => {
    const { ch, onChange } = await setup();
    ch.status!('SUBSCRIBED');
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).not.toHaveBeenCalled();

    for (const down of ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED']) {
      ch.status!(down);
      ch.status!('SUBSCRIBED');
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
    }
    expect(onChange).toHaveBeenCalledTimes(3);

    ch.status!('SUBSCRIBED');
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('reloads when the app returns to the foreground', async () => {
    const { onChange } = await setup();
    appStateListener!('background');
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).not.toHaveBeenCalled();
    appStateListener!('active');
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('uses the latest callback', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = await renderHook(({ cb }: { cb: () => void }) => useTripLive(TRIP, cb), { initialProps: { cb: first } });
    await rerender({ cb: second });
    handler(channels[0], 'INSERT', 'votes').cb({ old: {} });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('cleans up on unmount and cancels a pending reload', async () => {
    const { ch, onChange, unmount } = await setup();
    handler(ch, 'INSERT', 'votes').cb({ old: {} });
    await unmount();
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(supabase.removeChannel).toHaveBeenCalledWith(ch);
    expect(removeAppState).toHaveBeenCalled();
  });

  it('does nothing without a trip id', async () => {
    await renderHook(() => useTripLive(undefined, jest.fn()));
    expect(channels).toHaveLength(0);
  });

  it("doesn't listen to app state on web", async () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    try {
      await setup();
      expect(appStateSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    }
  });
});
