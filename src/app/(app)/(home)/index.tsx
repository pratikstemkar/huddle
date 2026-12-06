import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';

import { IdeasRow } from '@/components/explore/ideas-row';
import { Pip } from '@/components/pip/pip';
import { HOME_STEPS } from '@/components/tour/steps';
import { useAutoTour, useTourTarget } from '@/components/tour/tour';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListGroup } from '@/components/ui/list';
import { Icon } from '@/components/ui/icon';
import { Screen } from '@/components/ui/screen';
import { Text, type Tone } from '@/components/ui/text';
import { useToast } from '@/components/ui/toast';
import { nudgeSentText, nudgeTrip, useActivity } from '@/lib/activity';
import { displayName, useAuth } from '@/lib/auth';
import { formatRange, formatTripDates, fromDay, today as todayDay, type Day } from '@/lib/dates';
import { useMyProfile } from '@/lib/profile';
import { countdown, homeChip, sortTrips, tripDates, type ChipTone, type Countdown } from '@/lib/trip-status';
import {
  leadingPlaceName,
  useTrips,
  type Trip,
  type TripCover,
  type TripSummary,
} from '@/lib/trips';
import { MIN_TOUCH, palette, radius, space, toTripColor, tripColors, tripTints } from '@/theme/tokens';
import { useReducedMotion, useTheme } from '@/theme/use-theme';

const CHIP_TONES: Record<ChipTone, Tone> = { action: 'owe', open: 'iris', done: 'muted' };
// Only the first few cards cascade in; a long list never makes the last card wait.
const STAGGER_COUNT = 4;
const STAGGER_MS = 40;
// Trip tints are light in both schemes, so what sits on them is always ink.
const ON_TINT = palette.light.text;

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

type Hero =
  | { kind: 'nudge'; trip: Trip; text: string }
  | { kind: 'vote'; trip: Trip }
  | { kind: 'soon'; trip: Trip; text: string }
  | { kind: 'empty' }
  | { kind: 'idle' };

/** What Pip says at the top of Home: the first rule that matches any trip wins. */
function homeHero(trips: Trip[], summaries: Map<string, TripSummary>, today: Day): Hero {
  if (trips.length === 0) return { kind: 'empty' };
  for (const trip of trips) {
    const s = summaries.get(trip.id);
    if (trip.status !== 'planning' || !s || s.members < 2 || (trip.fixed_start && trip.fixed_end)) continue;
    const k = s.members - s.marked;
    if (k <= 0) continue;
    return { kind: 'nudge', trip, text: `${k} of ${s.members} still need to mark their days for ${trip.name}.` };
  }
  for (const trip of trips) {
    const s = summaries.get(trip.id);
    if (trip.status === 'planning' && s && s.places > 0 && !s.i_voted) return { kind: 'vote', trip };
  }
  for (const trip of trips) {
    const cd = countdown(tripDates(trip), today);
    if (cd?.kind === 'upcoming') return { kind: 'soon', trip, text: `${trip.name} is ${days(cd.days)} away. Start packing.` };
  }
  return { kind: 'idle' };
}

const openTrip = (id: string) => router.push({ pathname: '/trip/[id]', params: { id } });

function HeroCard({ hero }: { hero: Hero }) {
  const { colors } = useTheme();
  const toast = useToast();
  const [nudging, setNudging] = useState(false);
  // Trips nudged from this screen: the server allows one nudge a day, so the button says so instead of offering another.
  const [nudged, setNudged] = useState<ReadonlySet<string>>(new Set());
  const [leading, setLeading] = useState<{ tripId: string; name: string | null } | null>(null);

  const voteTripId = hero.kind === 'vote' ? hero.trip.id : null;
  const leader = leading && leading.tripId === voteTripId ? leading.name : null;
  useEffect(() => {
    if (!voteTripId) return;
    let live = true;
    leadingPlaceName(voteTripId)
      .then((name) => {
        if (live) setLeading({ tripId: voteTripId, name });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [voteTripId]);

  // The server picks who still needs to mark their days, so nobody here learns who that is.
  const nudge = async (trip: Trip) => {
    setNudging(true);
    try {
      toast.show(nudgeSentText(await nudgeTrip(trip.id, 'days')));
      setNudged((prev) => new Set(prev).add(trip.id));
    } catch (e) {
      toast.show((e as Error).message);
    } finally {
      setNudging(false);
    }
  };

  let text: string;
  let actions: ReactNode;
  switch (hero.kind) {
    case 'nudge':
      text = hero.text;
      actions = (
        <Button
          label={nudged.has(hero.trip.id) ? 'Nudged today' : 'Nudge them'}
          variant="ink" size="sm"
          loading={nudging}
          disabled={nudged.has(hero.trip.id)}
          accessibilityHint="Sends a reminder to the people who haven't marked their days"
          onPress={() => nudge(hero.trip)}
        />
      );
      break;
    case 'vote':
      text = `Got a favourite for ${hero.trip.name}? ${leader ? `${leader} is ahead.` : 'Voting is open.'}`;
      actions = (
        <Button
          label="Vote"
          variant="ink" size="sm"
          accessibilityHint={`Opens the vote for ${hero.trip.name}`}
          onPress={() => router.push({ pathname: '/trip/[id]/vote', params: { id: hero.trip.id, seg: 'places' } })}
        />
      );
      break;
    case 'soon':
      text = hero.text;
      actions = <Button label="Open" variant="ink" size="sm" accessibilityHint={`Opens ${hero.trip.name}`} onPress={() => openTrip(hero.trip.id)} />;
      break;
    case 'empty':
      text = "No trips yet. Start one and I'll round up the gang.";
      actions = (
        <View style={styles.heroButtons}>
          <Button label="Start a trip" variant="ink" size="sm" onPress={() => router.push('/new-trip')} />
          <Button label="Join with a code" variant="secondary" size="sm" onPress={() => router.push('/join')} />
        </View>
      );
      break;
    case 'idle':
      text = "Got another trip in mind? I'll round up the gang.";
      actions = <Button label="Start a trip" variant="ink" size="sm" onPress={() => router.push('/new-trip')} />;
      break;
  }

  const stacked = hero.kind === 'empty';
  return (
    <View style={styles.pipLine}>
      <View style={styles.pipRow}>
        <Pip mood={stacked ? 'snooze' : 'idle'} size={48} scarf={colors.iris} tail={colors.beak} wavePose={!stacked} />
        <Text accessibilityLiveRegion="polite" variant="label" tone="secondary" style={styles.pipText}>
          {text}
        </Text>
        {stacked ? null : actions}
      </View>
      {stacked ? actions : null}
    </View>
  );
}

function countdownParts(cd: Countdown) {
  if (cd?.kind === 'upcoming') return { n: String(cd.days), unit: cd.days === 1 ? 'day' : 'days' };
  if (cd?.kind === 'during') return { n: 'Now', unit: 'on trip' };
  return null;
}

/** A small square at the start of a trip row: the countdown, the cover photo, or the trip's tint. */
function TripTile({ trip, cover, today }: { trip: Trip; cover?: TripCover; today: Day }) {
  const { colors } = useTheme();
  const cd = countdown(tripDates(trip), today);
  const parts = countdownParts(cd);
  if (parts) {
    return (
      <View style={[styles.tile, { backgroundColor: colors.tint.trip }]}>
        <Text variant="numberXs">{parts.n}</Text>
        <Text variant="tab" tone="secondary">
          {parts.unit}
        </Text>
      </View>
    );
  }
  if (cover) {
    return (
      <View style={styles.tile}>
        <Image source={{ uri: cover.url, cacheKey: cover.path ?? undefined }} contentFit="cover" transition={200} style={StyleSheet.absoluteFill} />
      </View>
    );
  }
  return (
    <View style={[styles.tile, { backgroundColor: tripTints[toTripColor(trip.color)] }]}>
      <Icon name={cd?.kind === 'past' ? 'photos' : 'mountain'} size={24} color={ON_TINT} />
    </View>
  );
}

type CardData = { trip: Trip; cover?: TripCover; summary?: TripSummary; photoCount: number; today: Day };

function describeTrip({ trip, summary, photoCount, today }: CardData) {
  const dates = tripDates(trip);
  const chip = homeChip(trip, summary, photoCount, today);
  const people = summary ? (summary.members === 1 ? 'Just you' : `${summary.members} people`) : null;
  const sub = [dates ? formatRange(dates.start, dates.end) : 'Dates open', people].filter(Boolean).join(' · ');
  const label = `${trip.name}${chip ? `, ${chip.text}` : ''}${dates ? `, ${formatTripDates(dates.start, dates.end)}` : ''}`;
  return { chip, sub, label };
}

/** The big card for the trip that's on now or coming up first. */
function UpNext(data: CardData) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const { trip, cover, today } = data;
  const { chip, sub, label } = describeTrip(data);
  const parts = countdownParts(countdown(tripDates(trip), today));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the trip"
      onPress={() => openTrip(trip.id)}
      style={({ pressed }) => [
        styles.upNext,
        { backgroundColor: tripColors[toTripColor(trip.color)], transform: [{ scale: pressed && !reduced ? 0.98 : 1 }] },
      ]}>
      {cover ? (
        <Image source={{ uri: cover.url, cacheKey: cover.path ?? undefined }} contentFit="cover" transition={200} style={StyleSheet.absoluteFill} />
      ) : null}
      <LinearGradient colors={['rgba(8, 24, 32, 0)', 'rgba(8, 24, 32, 0.72)']} style={styles.scrim} pointerEvents="none" />
      <View aria-hidden style={styles.upNextTags}>
        <View style={styles.glassTag}>
          <Text variant="calloutStrong" style={styles.onPhoto}>
            {parts?.n === 'Now' ? 'On now' : 'Up next'}
          </Text>
        </View>
        {chip?.tone === 'action' ? (
          <View style={[styles.glassTag, { backgroundColor: colors.beak }]}>
            <Text variant="calloutStrong" tone="onBeak">
              {chip.text}
            </Text>
          </View>
        ) : null}
      </View>
      <View aria-hidden style={styles.upNextBody}>
        <View style={styles.upNextText}>
          <Text variant="number" numberOfLines={2} style={styles.onPhoto}>
            {trip.name}
          </Text>
          <Text variant="callout" numberOfLines={1} style={styles.onPhotoSoft}>
            {sub}
          </Text>
        </View>
        {parts ? (
          <View style={styles.upNextCount}>
            <Text variant="title" style={{ color: colors.beak }}>
              {parts.n}
            </Text>
            <Text variant="badge" style={styles.onPhotoSoft}>
              {parts.n === 'Now' ? parts.unit : `${parts.unit} to go`}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

function TripRow({ index, ...data }: CardData & { index: number }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const { trip, cover, today } = data;
  const { chip, sub, label } = describeTrip(data);
  return (
    <Animated.View
      entering={reduced || index >= STAGGER_COUNT ? undefined : FadeInDown.delay(index * STAGGER_MS).duration(260)}
      layout={reduced ? undefined : LinearTransition.springify()}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Opens the trip"
        onPress={() => openTrip(trip.id)}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }]}>
        <View aria-hidden>
          <TripTile trip={trip} cover={cover} today={today} />
        </View>
        <View style={styles.rowBody}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {trip.name}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={2}>
            {sub}
          </Text>
        </View>
        {chip ? (
          <Text variant="caption" tone={CHIP_TONES[chip.tone]} style={styles.chip} numberOfLines={2}>
            {chip.text}
          </Text>
        ) : null}
        <Icon name="chevronRight" size={16} color={colors.textMuted} strokeWidth={2.5} />
      </Pressable>
    </Animated.View>
  );
}

function todayLabel(day: Day) {
  return fromDay(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export default function Home() {
  const { session } = useAuth();
  const { colors } = useTheme();
  const { trips, covers, summaries, photoCounts, loading, error, revalidate } = useTrips(session?.user.id);
  const { profile, revalidate: revalidateProfile } = useMyProfile(session?.user.id);
  const { unread } = useActivity(session?.user.id);
  const name = profile?.display_name ?? displayName(session);
  const today = todayDay();
  const hero = useMemo(() => homeHero(trips, summaries, today), [trips, summaries, today]);
  const sorted = useMemo(() => sortTrips(trips, today), [trips, today]);
  // Trips are sorted on-now first, then soonest, so the first one with a countdown is the one coming up.
  const next = sorted.find((t) => countdownParts(countdown(tripDates(t), today)));
  const rest = next ? sorted.filter((t) => t !== next) : sorted;
  const firstLoad = loading && trips.length === 0;
  const bell = useTourTarget('home.bell');
  const me = useTourTarget('home.profile');
  useAutoTour('home', HOME_STEPS, !firstLoad);

  useFocusEffect(
    useCallback(() => {
      // Shows the cached list at once; fetches only when it's over 30s old or something changed it.
      revalidate();
      revalidateProfile();
    }, [revalidate, revalidateProfile]),
  );

  const data = (t: Trip): CardData => ({ trip: t, cover: covers.get(t.id), summary: summaries.get(t.id), photoCount: photoCounts.get(t.id) ?? 0, today });

  return (
    <Screen withNav>
      <View style={styles.page}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text variant="caption" tone="secondary" style={styles.date}>
              {todayLabel(today)}
            </Text>
            <Text variant="title">Trips</Text>
          </View>
          <Pressable
            {...bell}
            accessibilityRole="button"
            accessibilityLabel={unread > 0 ? `Activity, ${unread} unread` : 'Activity'}
            accessibilityHint="Invites, nudges and locked plans"
            onPress={() => router.push('/activity')}
            style={[styles.avatar, { backgroundColor: colors.fill }]}>
            <Icon name="bell" size={20} color={colors.text} />
            {unread > 0 ? <View style={[styles.unread, { backgroundColor: colors.danger, borderColor: colors.fill }]} /> : null}
          </Pressable>
          <Pressable
            {...me}
            accessibilityRole="button"
            accessibilityLabel="Your profile"
            accessibilityHint="Edit your name and avatar, or sign out"
            onPress={() => router.push('/profile')}
            style={styles.avatar}>
            <Avatar name={name} url={profile?.avatar_url} color={profile?.avatar_color} fallbackColor={tripTints.blush} size={MIN_TOUCH} />
          </Pressable>
        </View>

        {firstLoad ? (
          <View style={styles.loading}>
            <Pip mood="hmm" size={96} />
            <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">
              Loading your trips
            </Text>
          </View>
        ) : (
          <HeroCard hero={hero} />
        )}

        {!firstLoad && next ? <UpNext {...data(next)} /> : null}

        {!firstLoad ? (
          <View style={styles.list}>
            <Text variant="heading" style={styles.sectionTitle}>
              Your trips
            </Text>
            {error ? (
              <Text variant="caption" tone="danger" accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}
            {trips.length === 0 ? (
              <Card style={styles.empty}>
                <Text variant="cardTitle">Start your first trip</Text>
                <Text variant="callout" tone="secondary">
                  Give it a name, invite the group, and let everyone mark when they’re free. Or pick a ready-made trip below.
                </Text>
              </Card>
            ) : null}
            {rest.length > 0 ? (
              <ListGroup inset={space.s14 + TILE + space.md}>
                {rest.map((t, i) => (
                  <TripRow key={t.id} {...data(t)} index={i} />
                ))}
              </ListGroup>
            ) : null}
          </View>
        ) : null}

        {!firstLoad ? <IdeasRow /> : null}
      </View>
    </Screen>
  );
}

const TILE = 52;

const styles = StyleSheet.create({
  page: { gap: space.s20 },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s10 },
  headerText: { flex: 1, gap: space.xxs },
  date: { fontWeight: '600' },
  unread: { position: 'absolute', top: 10, right: 11, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  avatar: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  pipLine: { gap: space.s10 },
  pipRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  pipText: { flex: 1, fontWeight: '400' },
  heroButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingLeft: 48 + space.md },
  loading: { alignItems: 'center', gap: space.sm, paddingVertical: space.xxxl },
  upNext: { height: 228, borderRadius: radius.card, overflow: 'hidden', boxShadow: '0 12px 30px rgba(14, 40, 60, 0.18)' },
  scrim: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 140 },
  upNextTags: { position: 'absolute', top: space.s14, left: space.s14, right: space.s14, flexDirection: 'row', gap: space.sm },
  glassTag: { height: 28, paddingHorizontal: space.md, borderRadius: 14, justifyContent: 'center', backgroundColor: 'rgba(23, 26, 47, 0.32)' },
  upNextBody: { position: 'absolute', left: space.s18, right: space.s18, bottom: space.lg, flexDirection: 'row', alignItems: 'flex-end', gap: space.md },
  upNextText: { flex: 1, gap: space.xs },
  upNextCount: { alignItems: 'flex-end' },
  onPhoto: { color: '#FFFFFF' },
  onPhotoSoft: { color: 'rgba(255, 255, 255, 0.86)' },
  list: { gap: space.sm },
  sectionTitle: { marginHorizontal: space.xs },
  empty: { gap: space.sm },
  row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.s14, paddingVertical: space.s10 },
  rowBody: { flex: 1, minWidth: 0, gap: space.xxs },
  chip: { fontWeight: '600', maxWidth: 96, textAlign: 'right' },
  tile: { width: TILE, height: TILE, borderRadius: radius.sm, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
});
