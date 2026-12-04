import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect } from 'react';

import { TripIdProvider } from '@/components/nav/trip-id';
import { PrefetchTripTabs } from '@/components/trip/prefetch-tabs';
import { useTour } from '@/components/tour/tour';
import { useAskForPush } from '@/components/use-ask-for-push';
import { useAuth } from '@/lib/auth';
import { invalidate, TRIPS_KEY } from '@/lib/query-cache';
import { useTripLive } from '@/lib/realtime';
import { useTrip } from '@/lib/trips';
import { useTheme } from '@/theme/use-theme';

const SHEETS: { name: string; detents: number[] }[] = [
  { name: 'suggest', detents: [0.9, 1] },
  { name: 'settings', detents: [0.75, 1] },
  { name: 'lock', detents: [0.9, 1] },
  { name: 'invite', detents: [0.9, 1] },
  { name: 'invite-people', detents: [0.9, 1] },
  { name: 'plan-item', detents: [0.75, 1] },
  { name: 'expense', detents: [0.9, 1] },
  { name: 'settle', detents: [0.75, 1] },
];

const FULL_SCREEN: { name: string; presentation: 'fullScreenModal' | 'card' }[] = [
  { name: 'locked', presentation: 'fullScreenModal' },
  { name: 'photo/[photoId]', presentation: 'fullScreenModal' },
];

export const unstable_settings = { anchor: '(tabs)' };

export default function TripLayout() {
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  // Opening a trip (usually right after starting or joining one) is when a ping starts to be useful.
  // The first time, the trip tour goes first so the ask doesn't land on top of it.
  const tour = useTour();
  useAskForPush(tour.seen?.trip === true && !tour.active);

  // The trip's own data (members, places, votes, days) is loaded and kept live once, here. Every screen and
  // panel of the trip reads the same cached copy through `useTrip` and only revalidates it when focused.
  const { session } = useAuth();
  const me = session?.user.id;
  const { trip, refresh, revalidate } = useTrip(id, me);
  useFocusEffect(
    useCallback(() => {
      revalidate();
    }, [revalidate]),
  );
  // The home cards (chips, member counts) summarise this trip, so they're out of date after anything here.
  // They reload when home is next focused, and not before.
  const reload = useCallback(() => {
    refresh();
    invalidate(TRIPS_KEY, { refetch: false });
  }, [refresh]);
  useTripLive(id, reload, ['trips', 'trip_members', 'destinations', 'votes', 'day_counts', 'availability']);
  useEffect(() => () => invalidate(TRIPS_KEY, { refetch: false }), []);

  return (
    <TripIdProvider id={id}>
      {/* Only once the trip is known to be visible to me, and keyed so opening another trip warms that one too. */}
      {trip ? <PrefetchTripTabs key={trip.id} tripId={trip.id} me={me} /> : null}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="days" />
        <Stack.Screen name="places" />
        {SHEETS.map((s) => (
          <Stack.Screen
            key={s.name}
            name={s.name}
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: s.detents,
              sheetCornerRadius: 28,
              sheetGrabberVisible: true,
              contentStyle: { backgroundColor: colors.bg },
            }}
          />
        ))}
        {FULL_SCREEN.map((s) => (
          <Stack.Screen key={s.name} name={s.name} options={{ presentation: s.presentation, contentStyle: { backgroundColor: colors.bg } }} />
        ))}
      </Stack>
    </TripIdProvider>
  );
}
