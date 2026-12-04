import { useEffect, useState } from 'react';

import { useAvailability } from '@/lib/availability';
import { useDestinations } from '@/lib/destinations';
import { usePlan } from '@/lib/itinerary';
import { useSplit } from '@/lib/split';
import { useAlbum } from '@/lib/trip-photos';
import { useTripStats } from '@/lib/trip-stats';

type Props = { tripId: string; me: string | undefined };

/**
 * Loads the data behind the trip's other tabs (Vote, Plan, Split, Photos) in the background, so the first tap on
 * a tab finds it ready instead of a spinner. Each piece fetches only if it isn't fresh (30s), and data saved from
 * last launch shows meanwhile. Runs once per trip opened, then unmounts: it holds no subscriptions, so later
 * changes only refetch what a screen is actually showing.
 */
export function PrefetchTripTabs({ tripId, me }: Props) {
  const [done, setDone] = useState(false);
  return done ? null : <Warm tripId={tripId} me={me} onDone={() => setDone(true)} />;
}

function Warm({ tripId, me, onDone }: Props & { onDone: () => void }) {
  const split = useSplit(tripId, me).revalidate;
  const plan = usePlan(tripId).revalidate;
  const album = useAlbum(tripId).revalidate;
  const stats = useTripStats(tripId).revalidate;
  const places = useDestinations(tripId, me).revalidate;
  const days = useAvailability(tripId, me).revalidate;

  useEffect(() => {
    for (const revalidate of [split, plan, album, stats, places, days]) revalidate();
    onDone();
    // Once, on mount: the fetches carry on and land in the shared cache after this unmounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
