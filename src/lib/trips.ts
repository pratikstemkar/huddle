import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

import type { TripColor } from '@/theme/tokens';
import { bestRanges, type BestRange } from './availability';
import { today } from './dates';
import { DESTINATION_COLUMNS, forgetSignedLinks, rankDestinations, withPhotos, type Destination, type DestinationRow } from './destinations';
import { deleteLocalTrip, removeTripPhotos, signPhotos } from './place-photo';
import { getQueryData, invalidate, setQueryData, TRIPS_KEY, useSharedQuery } from './query-cache';
import { supabase } from './supabase';

export type Trip = {
  id: string;
  name: string;
  color: TripColor;
  status: 'planning' | 'locked';
  invite_code: string;
  created_at: string;
  locked_start: string | null;
  locked_end: string | null;
  /** Dates the organiser set up front instead of a vote; both or neither. Locking keeps them as a default. */
  fixed_start: string | null;
  fixed_end: string | null;
};

/** The numbers behind a home card's chip and Pip line, from `trip_summaries()`. Never names. */
export type TripSummary = {
  trip_id: string;
  members: number;
  /** How many members have marked at least one free day. */
  marked: number;
  i_marked: boolean;
  /** How many members have voted for at least one place. */
  voters: number;
  i_voted: boolean;
  places: number;
};

const TRIP_COLUMNS = 'id, name, color, status, invite_code, created_at, locked_start, locked_end, fixed_start, fixed_end';

/** The trip's cover picture on the home screen: the locked place's photo, else the most-voted place's. */
export type TripCover = { tripId: string; path: string | null; url: string };

type CoverRow = { trip_id: string; image_path: string | null; image_url: string | null };

// NOTE: direct Supabase calls for now. The offline-first local store replaces these in a later step.

/** Creates a trip (I become its organiser). `fixed` sets the dates up front instead of a vote. */
export async function createTrip(
  name: string,
  color: TripColor,
  fixed?: { start: string; end: string } | null,
  groupId?: string | null,
) {
  const row: { name: string; color: TripColor; fixed_start?: string; fixed_end?: string; group_id?: string } = fixed
    ? { name, color, fixed_start: fixed.start, fixed_end: fixed.end }
    : { name, color };
  if (groupId) row.group_id = groupId;
  const { data, error } = await supabase.from('trips').insert(row).select().single();
  if (error) throw error;
  invalidate(TRIPS_KEY, { refetch: false });
  return data as Trip;
}

/** Joins a trip with its invite code and returns the trip id. Throws an Error with a user-friendly message. */
export async function joinTrip(code: string): Promise<string> {
  const { data, error } = await supabase.rpc('join_trip', { code });
  if (error) {
    if (/does not match/i.test(error.message)) throw new Error("That code doesn't match a trip. Check it and try again.");
    throw new Error("Couldn't join the trip. Check your connection and try again.");
  }
  invalidate(TRIPS_KEY, { refetch: false });
  return data as string;
}

/** Where the hosted web app lives. Keep in step with `HOSTED_APP_URL` in app.config.ts. */
export const HOSTED_APP_URL = 'https://huddletrips.vercel.app';

/**
 * An https link a friend can open with or without the app: the hosted web page, or the app via
 * universal / app links. Falls back to a `huddle://` link only in native dev builds with no APP_URL.
 */
export function inviteLink(code: string) {
  return appLink(`invite/${encodeURIComponent(code)}`);
}

/**
 * An https link to a path in the app: the page's own origin on web, else `EXPO_PUBLIC_APP_URL`, else
 * the hosted app in release builds. Only a native dev build with no APP_URL gets a `huddle://` link.
 */
export function appLink(path: string) {
  const origin = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location?.origin : undefined;
  if (origin) return `${origin}/${path}`;
  const appUrl = (process.env.EXPO_PUBLIC_APP_URL || (__DEV__ ? '' : HOSTED_APP_URL)).replace(/\/+$/, '');
  if (appUrl) return `${appUrl}/${path}`;
  return Linking.createURL(path);
}

export type InvitePreview = { name: string; color: TripColor; members: number };

/** What a signed-out visitor may see about the trip behind an invite code; null if the code matches nothing. */
export async function invitePreview(code: string): Promise<InvitePreview | null> {
  const { data, error } = await supabase.rpc('invite_preview', { code });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as InvitePreview | undefined;
  return row ?? null;
}

/**
 * The invite code in whatever was pasted: the code from an invite link (`…/invite/<code>`, including
 * `huddle://invite/<code>`), otherwise the trimmed text.
 */
export function parseInviteCode(input: string): string {
  const trimmed = input.trim();
  const m = trimmed.match(/invite\/([^/?#\s]+)/i);
  if (!m) return trimmed;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

export function inviteMessage(tripName: string, code: string) {
  return `Join "${tripName}" on Huddle! Use code ${code}, or open ${inviteLink(code)}`;
}

/** The text shared for a locked trip: name, dates and place. */
export function planMessage(tripName: string, dates: string, place: string) {
  return `${tripName} is locked in on Huddle! ${dates} · ${place}`;
}

/** Signs uploaded cover photos; covers whose photo can't be signed (and have no web link) are left out. */
export async function resolveCovers(rows: CoverRow[]): Promise<Map<string, TripCover>> {
  const signed = await signPhotos(rows.map((r) => r.image_path));
  const covers = new Map<string, TripCover>();
  for (const r of rows) {
    const url = (r.image_path && signed.get(r.image_path)) || r.image_url;
    if (url) covers.set(r.trip_id, { tripId: r.trip_id, path: r.image_path, url });
  }
  return covers;
}

type TripsData = {
  trips: Trip[];
  covers: Map<string, TripCover>;
  summaries: Map<string, TripSummary>;
  photoCounts: Map<string, number>;
};

const NO_TRIPS: TripsData = { trips: [], covers: new Map(), summaries: new Map(), photoCounts: new Map() };

/**
 * What gets saved between launches. Signed cover links expire, but they're kept: the home card asks the image cache
 * by `path`, so a cover shown before comes straight from disk, and the next fetch brings fresh links.
 */
function serializeTrips(d: TripsData) {
  return {
    trips: d.trips,
    covers: [...d.covers.values()],
    summaries: [...d.summaries.values()],
    photoCounts: [...d.photoCounts],
  };
}

function deserializeTrips(raw: unknown): TripsData {
  const d = raw as { trips: Trip[]; covers: TripCover[]; summaries: TripSummary[]; photoCounts: [string, number][] };
  return {
    trips: d.trips ?? [],
    covers: new Map((d.covers ?? []).map((c) => [c.tripId, c])),
    summaries: new Map((d.summaries ?? []).map((r) => [r.trip_id, r])),
    photoCounts: new Map(d.photoCounts ?? []),
  };
}

async function fetchTrips(key: string): Promise<TripsData> {
  const prev = getQueryData<TripsData>(key) ?? NO_TRIPS;
  const [{ data, error }, coverRes, summaryRes, statsRes] = await Promise.all([
    supabase.from('trips').select(TRIP_COLUMNS).order('created_at', { ascending: false }),
    supabase.from('trip_covers').select('trip_id, image_path, image_url'),
    supabase.rpc('trip_summaries'),
    supabase.from('trip_stats').select('trip_id, photo_count'),
  ]);
  if (error || !data) throw error ?? new Error('No trips');
  // Summaries and photo counts only feed chips and Pip's line; on failure the cards keep the last ones.
  const summaries =
    !summaryRes.error && summaryRes.data
      ? new Map((summaryRes.data as TripSummary[]).map((r) => [r.trip_id, r] as const))
      : prev.summaries;
  const photoCounts =
    !statsRes.error && statsRes.data
      ? new Map((statsRes.data as { trip_id: string; photo_count: number }[]).map((r) => [r.trip_id, Number(r.photo_count)] as const))
      : prev.photoCounts;
  // Covers are decoration: if they fail to load, the cards keep their trip colour (or their last cover).
  if (coverRes.error) return { trips: data as Trip[], covers: prev.covers, summaries, photoCounts };
  // Show the list now; signing the cover photos takes another round trip.
  const rows = (coverRes.data ?? []) as CoverRow[];
  setQueryData<TripsData>(key, { trips: data as Trip[], covers: prev.covers, summaries, photoCounts });
  let covers = prev.covers;
  try {
    covers = await resolveCovers(rows);
  } catch {
    // Keep the last covers.
  }
  return { trips: data as Trip[], covers, summaries, photoCounts };
}

/**
 * My trips and what the home cards show. Shared and cached per user: nothing loads until a caller runs
 * `revalidate()` (on focus; fetches only when the list is over 30s old) or `refresh()` (always fetches).
 */
export function useTrips(userId?: string) {
  const key = `${TRIPS_KEY}${userId ?? ''}`;
  const { data, loading, error, refresh, revalidate } = useSharedQuery<TripsData>(key, () => fetchTrips(key), {
    persist: !!userId,
    serialize: serializeTrips,
    deserialize: deserializeTrips,
  });
  const { trips, covers, summaries, photoCounts } = data ?? NO_TRIPS;
  return {
    trips,
    covers,
    summaries,
    photoCounts,
    loading,
    /** False until the list has loaded once (from storage or the server): an empty list then means no trips. */
    loaded: data !== undefined,
    error: error ? "Couldn't load your trips. Check your connection and try again." : null,
    refresh,
    revalidate,
  };
}

export type TripMember = {
  user_id: string;
  role: 'organiser' | 'member';
  display_name: string;
  avatar_url: string | null;
  avatar_color: TripColor | null;
  joined_at: string;
};

export type TripDetail = Trip & {
  /** Null once the creator deletes their account. */
  created_by: string | null;
  locked_destination_id: string | null;
  /** Whether members can see who marked each day. Off means counts only. */
  show_who_marked: boolean;
  /** ISO 4217 code for the trip's money, e.g. 'INR'. */
  currency: string;
  members: TripMember[];
  /** Ranked: most votes first. */
  destinations: Destination[];
  /** How many members have marked at least one free day. */
  availabilityCount: number;
  /** The days that suit the most people, best first. */
  bestDays: BestRange[];
  /** Whether I've marked at least one free day (false when no `myId` was given). */
  iMarked: boolean;
};

type MemberRow = {
  user_id: string;
  role: TripMember['role'];
  joined_at: string;
  profiles: { display_name: string; avatar_url: string | null; avatar_color: TripColor | null } | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Cache key prefix for one trip's detail (all viewers); `invalidate` it after changing the trip. */
export const tripKey = (id: string) => `trip:${id}`;

/** Uploaded place photos are shown through signed links that expire, so a saved copy falls back to the web link. */
function deserializeTrip(raw: unknown): TripDetail | null {
  const t = raw as TripDetail | null;
  if (!t) return null;
  return { ...t, destinations: forgetSignedLinks(t.destinations) };
}

async function fetchTrip(id: string, myId: string | undefined): Promise<TripDetail | null> {
  const [tripRes, membersRes, destRes, votesRes, countsRes, markedRes, mineRes] = await Promise.all([
    supabase
      .from('trips')
      .select(`${TRIP_COLUMNS}, created_by, locked_destination_id, show_who_marked, currency`)
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('trip_members')
      .select('user_id, role, joined_at, profiles(display_name, avatar_url, avatar_color)')
      .eq('trip_id', id)
      .order('joined_at'),
    supabase.from('destinations').select(DESTINATION_COLUMNS).eq('trip_id', id),
    supabase.from('votes').select('destination_id, user_id').eq('trip_id', id),
    // Counts and a headcount rather than rows, so this works when the trip hides who marked what.
    supabase.from('day_counts').select('day, free').eq('trip_id', id),
    supabase.rpc('marked_member_count', { t: id }),
    // Only my own rows: whether I've marked anything, which is visible whatever the trip's setting.
    myId
      ? supabase.from('availability').select('day').eq('trip_id', id).eq('user_id', myId).limit(1)
      : Promise.resolve({ data: [] as { day: string }[], error: null }),
  ]);

  const failed = tripRes.error ?? membersRes.error ?? destRes.error ?? votesRes.error ?? countsRes.error ?? markedRes.error ?? mineRes.error;
  if (failed) throw failed;
  // Missing trip, or RLS hid it because you're not a member.
  if (!tripRes.data) return null;

  const counts = new Map<string, number>();
  for (const c of countsRes.data ?? []) counts.set(c.day, c.free);
  const members = ((membersRes.data ?? []) as unknown as MemberRow[]).map((m) => ({
    user_id: m.user_id,
    role: m.role,
    joined_at: m.joined_at,
    display_name: m.profiles?.display_name ?? 'Traveller',
    avatar_url: m.profiles?.avatar_url ?? null,
    avatar_color: m.profiles?.avatar_color ?? null,
  }));
  members.sort((a, b) => Number(b.role === 'organiser') - Number(a.role === 'organiser'));
  const places = await withPhotos((destRes.data ?? []) as DestinationRow[]);
  return {
    ...(tripRes.data as Omit<TripDetail, 'members' | 'destinations' | 'availabilityCount' | 'bestDays' | 'iMarked'>),
    members,
    destinations: rankDestinations(places, votesRes.data ?? [], myId),
    availabilityCount: Number(markedRes.data ?? 0),
    bestDays: bestRanges(counts, today()),
    iMarked: (mineRes.data?.length ?? 0) > 0,
  };
}

/**
 * One trip with its members, ranked places and best days. Shared and cached, so every screen of the trip
 * reads the same copy and shows it instantly on revisit. Nothing loads until a caller runs `revalidate()`
 * (on focus; fetches only when it's over 30s old) or `refresh()` (always fetches, e.g. after a change).
 */
export function useTrip(id: string | undefined, myId?: string) {
  // A malformed id can't match any trip; skip the query so Postgres doesn't report it as an error.
  const valid = !!id && UUID.test(id);
  const { data, loading, error, refresh, revalidate } = useSharedQuery<TripDetail | null>(
    valid ? `${tripKey(id)}:${myId ?? ''}` : null,
    () => fetchTrip(id!, myId),
    { persist: !!myId, deserialize: deserializeTrip },
  );
  return {
    trip: data ?? null,
    loading,
    error: error ? "Couldn't load this trip. Check your connection and try again." : null,
    refresh,
    revalidate,
  };
}

/** After changing a trip: its cached detail refetches now, and the home list when you're next there. */
function invalidateTrip(id: string) {
  invalidate(tripKey(id));
  invalidate(TRIPS_KEY, { refetch: false });
}

/** Shows or hides who marked each day for everyone in the trip (organisers only; RLS enforces it). */
export async function setShowWhoMarked(id: string, show: boolean) {
  const { data, error } = await supabase.from('trips').update({ show_who_marked: show }).eq('id', id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Not changed');
  invalidateTrip(id);
}

export type TripPatch = Partial<{ name: string; color: TripColor; fixed_start: string | null; fixed_end: string | null }>;

/**
 * Changes a trip's name, colour or fixed dates (organisers only; RLS enforces it). Pass both fixed dates,
 * or both as null to go back to letting the group vote.
 */
export async function updateTrip(id: string, patch: TripPatch) {
  const { error } = await supabase.from('trips').update(patch).eq('id', id);
  if (error) throw error;
  invalidateTrip(id);
}

export async function renameTrip(id: string, name: string) {
  await updateTrip(id, { name });
}

/**
 * Deletes the trip for everyone (days, places and votes cascade). Organisers only; RLS enforces it.
 * Its photos go first, since storage only lets an organiser of an existing trip remove them.
 */
export async function deleteTrip(id: string) {
  await removeTripPhotos(id);
  const { data, error } = await supabase.from('trips').delete().eq('id', id).select('id');
  if (error) throw error;
  // RLS hides rows you can't delete instead of erroring, so an empty result means nothing happened.
  if (!data?.length) throw new Error('Not deleted');
  deleteLocalTrip(id);
  invalidate(TRIPS_KEY, { refetch: false });
}

/** Leaves a trip. The database also clears your free days and votes, and refuses if you're the last organiser. */
export async function leaveTrip(tripId: string, userId: string) {
  const { data, error } = await supabase.from('trip_members').delete().eq('trip_id', tripId).eq('user_id', userId).select('user_id');
  if (error) throw error;
  if (!data?.length) throw new Error('Not a member');
  deleteLocalTrip(tripId);
  invalidate(TRIPS_KEY, { refetch: false });
}

/** Locks the trip to these dates and this destination (organiser only; the database checks everything). */
export async function lockTrip(tripId: string, start: string, end: string, destinationId: string) {
  const { error } = await supabase.rpc('lock_trip', { t: tripId, start_day: start, end_day: end, destination: destinationId });
  if (error) throw error;
  invalidateTrip(tripId);
}

/** Puts a locked trip back into planning; days, places and votes stay (organiser only). */
export async function unlockTrip(tripId: string) {
  const { error } = await supabase.rpc('unlock_trip', { t: tripId });
  if (error) throw error;
  invalidateTrip(tripId);
}

/** Removes a member from the trip (organisers only, and never another organiser; RLS enforces it). */
export async function removeMember(tripId: string, userId: string) {
  const { data, error } = await supabase.from('trip_members').delete().eq('trip_id', tripId).eq('user_id', userId).select('user_id');
  if (error) throw error;
  if (!data?.length) throw new Error('Not removed');
  invalidateTrip(tripId);
}

/** The name of the place with the most votes (earliest suggested wins a tie), or null when nobody has voted. */
export async function leadingPlaceName(tripId: string): Promise<string | null> {
  const [destRes, votesRes] = await Promise.all([
    supabase.from('destinations').select('id, title, created_at').eq('trip_id', tripId),
    supabase.from('votes').select('destination_id, user_id').eq('trip_id', tripId),
  ]);
  if (destRes.error || votesRes.error || !destRes.data?.length) return null;
  // Ranking only reads id and created_at, so the slim rows rank the same as full ones.
  const rows = destRes.data as unknown as DestinationRow[];
  const [top] = rankDestinations(rows, (votesRes.data ?? []) as { destination_id: string; user_id: string }[], undefined);
  return top && top.voteCount > 0 ? top.title : null;
}
