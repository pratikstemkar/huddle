import { invalidate, TRIPS_KEY } from './query-cache';

/**
 * Cache key for one piece of a trip's data (`split`, `plan`, `stats`, `album`, ...). It starts with `trip:<id>:`
 * so `invalidate('trip:<id>')` after a trip-wide change reaches it, and the `x:` segment keeps it apart from
 * `useTrip`'s own key (`trip:<id>:<userId>`), since a user id is never `x`.
 */
export const tripDataKey = (tripId: string, name: string) => `trip:${tripId}:x:${name}`;

/** Marks these pieces of a trip's data out of date; the ones a screen is showing fetch again right away. */
export function invalidateTripData(tripId: string, ...names: string[]) {
  for (const name of names) invalidate(tripDataKey(tripId, name));
}

/**
 * After I change something the trip summary counts (my votes, my free days): refetch the trip detail that
 * other tabs show, and mark the home list stale. Realtime would bring it too, but my own change must not
 * wait on (or depend on) a live connection. `useTrip`'s key is `trip:<id>:<myId>`.
 */
export function invalidateTripSummary(tripId: string, myId: string) {
  invalidate(`trip:${tripId}:${myId}`);
  invalidate(TRIPS_KEY, { refetch: false });
}
