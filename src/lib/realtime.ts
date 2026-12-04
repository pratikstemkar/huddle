import { useIsFocused } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { supabase } from './supabase';

const DEBOUNCE_MS = 250;
let instances = 0;

export type LiveTable =
  | 'availability'
  | 'day_counts'
  | 'destinations'
  | 'votes'
  | 'trip_members'
  | 'trips'
  | 'itinerary_items'
  | 'expenses'
  | 'settlements'
  | 'trip_photos'
  | 'trip_invites';

/** Everything a trip has; the default when a screen doesn't say what it shows. */
export const ALL_LIVE_TABLES: LiveTable[] = [
  'availability',
  'day_counts',
  'destinations',
  'votes',
  'trip_members',
  'trips',
  'itinerary_items',
  'expenses',
  'settlements',
  'trip_photos',
];

/** Tables whose deleted rows keep their trip_id (it's part of the primary key), so deletes can be checked. */
const DELETE_HAS_TRIP: LiveTable[] = ['availability', 'day_counts', 'trip_members'];
/** Tables whose deleted rows carry only their id: any delete reloads (cheap, debounced). */
const DELETE_ANY: LiveTable[] = ['votes', 'destinations', 'itinerary_items', 'expenses', 'settlements', 'trip_photos', 'trip_invites'];

type Listener = { tables: Set<LiveTable>; fire: () => void };
type Shared = {
  channel: ReturnType<typeof supabase.channel>;
  listeners: Set<Listener>;
  appState: { remove: () => void } | null;
};

/** One realtime channel per trip, shared by every `useTripLive` caller (screens stay mounted once visited). */
const shared = new Map<string, Shared>();

function openShared(tripId: string): Shared {
  const listeners = new Set<Listener>();
  const hear = (table: LiveTable) => {
    for (const l of listeners) if (l.tables.has(table)) l.fire();
  };
  const hearAll = () => {
    for (const l of listeners) l.fire();
  };

  const byTrip = `trip_id=eq.${tripId}`;
  // supabase-js hands back the same, already-subscribed channel for a repeated name,
  // so every channel we open gets its own name.
  const channel = supabase.channel(`trip:${tripId}:${++instances}`);
  for (const table of ['availability', 'day_counts', 'destinations', 'votes', 'trip_members', 'itinerary_items', 'expenses', 'settlements', 'trip_photos', 'trip_invites'] as const) {
    channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter: byTrip }, () => hear(table));
  }
  channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'trips', filter: `id=eq.${tripId}` }, () => hear('trips'));
  // Day counts change in place as people mark days; this is the only signal when the trip hides who marked what.
  // Plan items, expenses (and with them their shares) are edited in place too.
  for (const table of ['day_counts', 'itinerary_items', 'expenses'] as const) {
    channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter: byTrip }, () => hear(table));
  }
  // Deletes can't be filtered (the table keeps only primary keys for old rows, by design), so check here.
  for (const table of DELETE_HAS_TRIP) {
    channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, (p) => {
      const old = p.old as { trip_id?: string };
      if (!old.trip_id || old.trip_id === tripId) hear(table);
    });
  }
  // A deleted trip only carries its id, so match on that.
  channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'trips' }, (p) => {
    if ((p.old as { id?: string }).id === tripId) hear('trips');
  });
  for (const table of DELETE_ANY) {
    channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, () => hear(table));
  }

  let wasDown = false;
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      if (wasDown) hearAll();
      wasDown = false;
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      wasDown = true;
    }
  });

  const appState = Platform.OS === 'web' ? null : AppState.addEventListener('change', (s) => s === 'active' && hearAll());
  return { channel, listeners, appState };
}

function subscribe(tripId: string, listener: Listener) {
  let entry = shared.get(tripId);
  if (!entry) {
    entry = openShared(tripId);
    shared.set(tripId, entry);
  }
  entry.listeners.add(listener);
  const mine = entry;
  return () => {
    mine.listeners.delete(listener);
    if (mine.listeners.size) return;
    mine.appState?.remove();
    supabase.removeChannel(mine.channel);
    if (shared.get(tripId) === mine) shared.delete(tripId);
  };
}

/** Whether the screen this hook runs in is the one being shown. Outside a navigator there's no such thing: always true. */
function useScreenFocused() {
  try {
    return useIsFocused();
  } catch {
    return true;
  }
}

/**
 * Calls `onChange` shortly after anyone changes this trip's data in `tables` (default: all of it).
 * Events are only a "something changed" signal; the caller reloads its data, so ranking stays in one place.
 * Also reloads once after a dropped connection comes back, and when the app returns to the foreground.
 * Every caller for a trip shares one channel. While this screen isn't the focused one, a change is
 * remembered and `onChange` runs once when the screen is shown again.
 */
export function useTripLive(tripId: string | undefined, onChange: () => void, tables: LiveTable[] = ALL_LIVE_TABLES) {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  const focused = useScreenFocused();
  const isFocused = useRef(focused);
  const pending = useRef(false);
  useEffect(() => {
    isFocused.current = focused;
    if (focused && pending.current) {
      pending.current = false;
      latest.current();
    }
  }, [focused]);
  // Callers usually pass a new array each render; only its contents matter.
  const key = [...new Set(tables)].sort().join(',');

  useEffect(() => {
    if (!tripId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener: Listener = {
      tables: new Set(key.split(',') as LiveTable[]),
      fire: () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (isFocused.current) latest.current();
          else pending.current = true;
        }, DEBOUNCE_MS);
      },
    };
    const release = subscribe(tripId, listener);
    return () => {
      clearTimeout(timer);
      release();
    };
  }, [tripId, key]);
}
