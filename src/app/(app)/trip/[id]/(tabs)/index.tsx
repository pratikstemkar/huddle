import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useRegisterPipAction } from '@/components/nav/pip-action';
import { tripSteps } from '@/components/tour/steps';
import { useAutoTour, useTourTarget } from '@/components/tour/tour';
import { Pip } from '@/components/pip/pip';
import { countdownHeadline, peopleText } from '@/components/trip/countdown-text';
import { LockedSummary } from '@/components/trip/locked-summary';
import { forgetLockedSeen, hasSeenLocked, markLockedSeen } from '@/components/trip/locked-seen';
import { useShareOrCopy } from '@/components/trip/share';
import { AvatarStack } from '@/components/ui/avatar-stack';
import { Button } from '@/components/ui/button';
import { Icon, type IconName } from '@/components/ui/icon';
import { IconButton } from '@/components/ui/icon-button';
import { ICON_ROW_INSET, ListGroup, ListRow } from '@/components/ui/list';
import { Screen } from '@/components/ui/screen';
import { Text, type Tone } from '@/components/ui/text';
import { useToast } from '@/components/ui/toast';
import { nudgeSentText, nudgeTrip } from '@/lib/activity';
import { useAuth } from '@/lib/auth';
import { formatRange, formatTripDates, today } from '@/lib/dates';
import { useTripLive } from '@/lib/realtime';
import { useSplit } from '@/lib/split';
import { countdown, pipNext, tripDates, votedCount, type PipAction } from '@/lib/trip-status';
import { photosCardText, planCardText, splitCardText, useTripStats } from '@/lib/trip-stats';
import { planMessage, useTrip, type TripDetail } from '@/lib/trips';
import { PlacePhoto } from '@/components/place-photo';
import { areaColors, MIN_TOUCH, space, toTripColor, tripColors, type TintArea } from '@/theme/tokens';
import { useReducedMotion, useTheme } from '@/theme/use-theme';
import { useTripId } from '@/components/nav/trip-id';

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

type Tab = 'vote' | 'plan' | 'split' | 'photos';

function openTab(id: string, tab: Tab, seg?: 'places' | 'dates') {
  router.push({ pathname: `/trip/[id]/${tab}`, params: seg ? { id, seg } : { id } } as never);
}

function openSheet(id: string, sheet: 'invite' | 'lock' | 'suggest' | 'settings') {
  router.push({ pathname: `/trip/[id]/${sheet}`, params: { id } } as never);
}

const GLASS = 'rgba(255, 255, 255, 0.28)';
const glassBlur = Platform.OS === 'web' ? ({ backdropFilter: 'blur(16px)' } as object) : null;

/** What the hero says under the trip name, and whether tapping it should open the dates calendar. */
function heroLines(trip: TripDetail) {
  const dates = tripDates(trip);
  const n = trip.members.length;
  if (dates) {
    return {
      title: countdownHeadline(countdown(dates, today())) ?? formatRange(dates.start, dates.end),
      sub: `${formatRange(dates.start, dates.end)} · ${peopleText(n)}`,
      open: false,
    };
  }
  if (trip.bestDays.length > 0) {
    const best = trip.bestDays[0];
    return { title: formatRange(best.start, best.end), sub: `Best days so far · ${trip.availabilityCount} of ${n} marked`, open: true };
  }
  return {
    title: 'When can you go?',
    sub: trip.availabilityCount === 0 ? 'Nobody has marked their days yet' : `${trip.availabilityCount} of ${n} have marked their free days`,
    open: true,
  };
}

/** The full-bleed header: the place photo (or the trip colour), back, the huddle's faces and invite, then the name. */
function Hero({ trip }: { trip: TripDetail }) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const invite = useTourTarget('trip.invite');
  const key = toTripColor(trip.color);
  const n = trip.members.length;
  const { title, sub, open } = heroLines(trip);
  const cover = trip.destinations.find((d) => d.id === trip.locked_destination_id) ?? trip.destinations.find((d) => d.photoUrl);
  const label = `${trip.name}. ${title}. ${sub}`;

  const text = (
    <View style={styles.heroText}>
      <Text variant="calloutStrong" numberOfLines={1} style={styles.onPhotoSoft}>
        {title}
      </Text>
      <Text variant="title" numberOfLines={2} style={styles.onPhoto}>
        {trip.name}
      </Text>
      <Text variant="callout" numberOfLines={2} style={styles.onPhotoSoft}>
        {sub}
      </Text>
    </View>
  );

  return (
    <Animated.View
      entering={reduced ? undefined : FadeInDown.springify().damping(16)}
      style={[styles.hero, { paddingTop: insets.top + space.sm, backgroundColor: tripColors[key] }]}>
      {cover?.photoUrl ? <PlacePhoto place={cover} style={StyleSheet.absoluteFill} accessible={false} /> : null}
      {!cover?.photoUrl ? <Pip size={120} shades wavePose scarf={tripColors.beak} style={styles.heroPip} /> : null}
      <LinearGradient colors={['rgba(20, 14, 10, 0.35)', 'rgba(20, 14, 10, 0)']} style={styles.scrimTop} pointerEvents="none" />
      <LinearGradient colors={['rgba(20, 14, 10, 0)', 'rgba(20, 14, 10, 0.72)']} style={styles.scrimBottom} pointerEvents="none" />
      <View style={styles.heroBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to your trips" onPress={goBack} hitSlop={4} style={[styles.glass, glassBlur]}>
          <Icon name="back" size={22} color="#FFFFFF" />
        </Pressable>
        <View {...invite} style={styles.heroBarRight}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${n} ${n === 1 ? 'person' : 'people'} in the huddle`}
            accessibilityHint="Opens the invite code and who's joined"
            onPress={() => openSheet(trip.id, 'invite')}
            hitSlop={6}
            style={[styles.faces, glassBlur]}>
            <AvatarStack
              people={trip.members.map((m) => ({ name: m.display_name, url: m.avatar_url, color: m.avatar_color }))}
              ring="rgba(0, 0, 0, 0.15)"
              max={4}
            />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Invite people" onPress={() => openSheet(trip.id, 'invite')} hitSlop={4} style={[styles.glass, glassBlur]}>
            <Icon name="plus" size={20} color="#FFFFFF" strokeWidth={2.4} />
          </Pressable>
        </View>
      </View>
      {open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint="Opens the calendar to mark and compare free days"
          onPress={() => openTab(trip.id, 'vote', 'dates')}
          style={({ pressed }) => [styles.heroBottom, pressed && { opacity: 0.85 }]}>
          {text}
          <Icon name="chevronRight" size={20} color="#FFFFFF" />
        </Pressable>
      ) : (
        <View style={styles.heroBottom} accessible accessibilityLabel={label}>
          {text}
        </View>
      )}
    </Animated.View>
  );
}

/** Three steps a trip goes through: dates, place, lock. Worked out from the trip, nothing stored. */
function Progress({ trip }: { trip: TripDetail }) {
  const { colors } = useTheme();
  const locked = trip.status === 'locked';
  const steps = [
    { done: locked || !!tripDates(trip), doneText: 'Dates set', todo: 'Pick dates' },
    { done: locked, doneText: 'Place picked', todo: 'Pick the place' },
    { done: locked, doneText: 'Locked in', todo: 'Lock it in' },
  ];
  const current = steps.findIndex((st) => !st.done);
  const color = (i: number) => (steps[i].done ? colors.positive : i === current ? colors.iris : colors.track);
  const tone = (i: number): Tone => (steps[i].done ? 'positive' : i === current ? 'iris' : 'secondary');
  const words = steps.map((st, i) => (st.done ? st.doneText : i === current ? `${st.todo} next` : st.todo));
  return (
    <View accessible accessibilityLabel={`Trip progress: ${words.join(', ')}`} style={styles.progress}>
      <View style={styles.progressRow}>
        {steps.map((st, i) => (
          <View key={st.todo} style={[styles.progressBar, { backgroundColor: color(i) }]} />
        ))}
      </View>
      <View style={styles.progressRow}>
        {steps.map((st, i) => (
          <Text key={st.todo} variant="caption" tone={tone(i)} style={styles.progressLabel}>
            {st.done ? st.doneText : st.todo}
          </Text>
        ))}
      </View>
    </View>
  );
}

type RowProps = { title: string; sub: string; icon: IconName; area: TintArea; tone?: Tone; strong?: boolean; onPress: () => void };

function AreaRow({ title, sub, icon, area, tone = 'secondary', strong, onPress }: RowProps) {
  return (
    <ListRow
      title={title}
      value={sub}
      valueTone={tone}
      valueStrong={strong}
      icon={icon}
      iconColor={areaColors[area]}
      onPress={onPress}
      accessibilityLabel={`${title}, ${sub}`}
    />
  );
}

function voteSub(trip: TripDetail) {
  if (trip.status === 'locked') {
    const place = trip.destinations.find((d) => d.id === trip.locked_destination_id);
    return place ? `${place.title} won` : 'Voting closed';
  }
  const leader = trip.destinations[0];
  if (!leader) return 'No places yet';
  const voted = votedCount(trip.destinations);
  if (voted === 0) return 'Nobody has voted yet';
  return `${leader.title} leads, ${voted} of ${trip.members.length} voted`;
}

export default function TripScreen() {
  const id = useTripId();
  const { session } = useAuth();
  const me = session?.user.id;
  const { trip, loading, error, refresh, revalidate } = useTrip(id, me);
  const { stats, refresh: refreshStats, revalidate: revalidateStats } = useTripStats(id);
  const split = useSplit(id, me);
  const { refresh: refreshSplit, revalidate: revalidateSplit } = split;
  const { colors } = useTheme();
  const { share } = useShareOrCopy();
  const toast = useToast();

  const reloadExtras = useCallback(() => {
    refreshStats();
    refreshSplit();
  }, [refreshStats, refreshSplit]);

  useFocusEffect(
    useCallback(() => {
      revalidate();
      revalidateStats();
      revalidateSplit();
    }, [revalidate, revalidateStats, revalidateSplit]),
  );

  // The trip itself stays fresh from the trip layout; only the stats and the split are watched here.
  useTripLive(id, reloadExtras);

  // If the trip disappears while you're looking at it (the organiser deleted it), go back to your trips.
  const hadTrip = useRef(false);
  useEffect(() => {
    if (trip) hadTrip.current = true;
    else if (hadTrip.current && !loading && !error) router.replace('/');
  }, [trip, loading, error]);

  // Celebrate a lock once per trip on this device; an unlock resets it so the next lock celebrates again.
  const status = trip?.status;
  const tripId = trip?.id;
  useFocusEffect(
    useCallback(() => {
      if (!tripId || !status) return;
      let active = true;
      if (status === 'planning') {
        forgetLockedSeen(tripId);
        return;
      }
      hasSeenLocked(tripId).then((seen) => {
        if (!active || seen) return;
        markLockedSeen(tripId);
        router.push({ pathname: '/trip/[id]/locked', params: { id: tripId } });
      });
      return () => {
        active = false;
      };
    }, [tripId, status]),
  );

  const next = trip ? pipNext(trip, me, today(), { stats, transfers: split.transfers }) : null;

  const action = next?.action;
  const runPip = useCallback(() => {
    if (!trip || !action) return;
    const go: Record<PipAction, () => void> = {
      lock: () => openSheet(trip.id, 'lock'),
      days: () => openTab(trip.id, 'vote', 'dates'),
      suggest: () => openSheet(trip.id, 'suggest'),
      vote: () => openTab(trip.id, 'vote', 'places'),
      invite: () => openSheet(trip.id, 'invite'),
      share: () => {
        const place = trip.destinations.find((d) => d.id === trip.locked_destination_id)?.title ?? 'a place to be decided';
        const dates = trip.locked_start && trip.locked_end ? formatTripDates(trip.locked_start, trip.locked_end) : '';
        share(planMessage(trip.name, dates, place));
      },
      nudge: () => {
        nudgeTrip(trip.id, 'vote').then(
          (n) => toast.show(nudgeSentText(n)),
          (e: Error) => toast.show(e.message),
        );
      },
      plan: () => openTab(trip.id, 'plan'),
      split: () => openTab(trip.id, 'split'),
      photos: () => openTab(trip.id, 'photos'),
    };
    go[action]();
  }, [trip, action, share, toast]);
  useRegisterPipAction(next?.label ?? null, next ? runPip : null);
  const organiser = !!trip?.members.some((m) => m.user_id === me && m.role === 'organiser');
  const tourSteps = useMemo(() => tripSteps(organiser), [organiser]);
  const nextTarget = useTourTarget('trip.next');
  useAutoTour('trip', tourSteps, !!trip);

  if (loading && !trip) {
    return (
      <Screen withNav scroll={false} contentStyle={styles.center}>
        <Pip mood="hmm" size={96} />
        <ActivityIndicator color={colors.iris} accessibilityLabel="Loading trip" />
      </Screen>
    );
  }

  if (!trip) {
    return (
      <Screen withNav footer={<Button label={error ? 'Try again' : 'Back to your trips'} onPress={error ? refresh : goBack} />}>
        <View style={styles.header}>
          <IconButton icon="back" accessibilityLabel="Back to your trips" onPress={goBack} />
        </View>
        <View style={[styles.center, { gap: space.md }]}>
          <Pip mood="hmm" size={96} />
          <Text variant="title" style={styles.centerText}>
            {error ? 'Something went wrong' : 'Trip not found'}
          </Text>
          <Text variant="body" tone="secondary" style={styles.centerText}>
            {error ?? "This trip doesn't exist, or you're not a member of it."}
          </Text>
        </View>
      </Screen>
    );
  }

  const isLocked = trip.status === 'locked';
  const isOrganiser = organiser;
  const splitText = splitCardText(stats, trip.currency);

  return (
    <Screen withNav bleed>
      <Hero trip={trip} />
      <View style={styles.content}>
        {error ? (
          <Text variant="caption" tone="danger" accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}

        <Progress trip={trip} />

        {next ? (
          <View {...nextTarget} style={styles.next}>
            <View style={styles.nextText} accessible>
              <Text variant="caption" tone="secondary" style={styles.nextKicker}>
                Next step
              </Text>
              <Text variant="heading" accessibilityRole="text">
                {next.text}
              </Text>
            </View>
            <Button
              label={next.label}
              accessibilityLabel={next.action === 'lock' ? 'Lock in the plan' : undefined}
              onPress={runPip}
            />
          </View>
        ) : null}

        {isLocked ? <LockedSummary trip={trip} /> : null}

        <ListGroup inset={ICON_ROW_INSET}>
          <AreaRow title="Vote" sub={voteSub(trip)} icon="vote" area="vote" onPress={() => openTab(trip.id, 'vote', 'places')} />
          <AreaRow title="Plan" sub={planCardText(trip, stats)} icon="plan" area="plan" onPress={() => openTab(trip.id, 'plan')} />
          <AreaRow
            title="Split"
            sub={splitText.text}
            icon="split"
            area="split"
            tone={splitText.tone === 'owed' ? 'positive' : splitText.tone === 'owe' ? 'owe' : 'secondary'}
            strong={splitText.tone !== 'muted'}
            onPress={() => openTab(trip.id, 'split')}
          />
          <AreaRow title="Photos" sub={photosCardText(stats?.photo_count ?? 0)} icon="photos" area="photos" onPress={() => openTab(trip.id, 'photos')} />
        </ListGroup>

        <ListGroup>
          <ListRow
            title="Trip settings"
            sub={isOrganiser ? 'Rename, privacy, people' : 'Leave trip'}
            onPress={() => openSheet(trip.id, 'settings')}
            accessibilityLabel="Trip settings"
            accessibilityHint={isOrganiser ? 'Rename, privacy, people' : 'Leave trip'}
          />
        </ListGroup>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md },
  centerText: { textAlign: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  content: { gap: space.s20, paddingHorizontal: space.screenX, paddingTop: space.s20 },
  hero: { minHeight: 300, justifyContent: 'space-between', overflow: 'hidden' },
  heroPip: { position: 'absolute', right: -6, bottom: 54, opacity: 0.95 },
  scrimTop: { position: 'absolute', left: 0, right: 0, top: 0, height: 120 },
  scrimBottom: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 170 },
  heroBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.lg },
  heroBarRight: { flexDirection: 'row', alignItems: 'center', gap: space.s10 },
  glass: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: MIN_TOUCH / 2, backgroundColor: GLASS, alignItems: 'center', justifyContent: 'center' },
  faces: { height: MIN_TOUCH, paddingHorizontal: space.s6, borderRadius: MIN_TOUCH / 2, backgroundColor: GLASS, justifyContent: 'center' },
  heroBottom: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingHorizontal: space.s20, paddingBottom: space.s20, paddingTop: space.xxxl },
  heroText: { flex: 1, gap: space.xxs },
  onPhoto: { color: '#FFFFFF' },
  onPhotoSoft: { color: 'rgba(255, 255, 255, 0.9)' },
  progress: { gap: space.s10 },
  progressRow: { flexDirection: 'row', gap: space.s6 },
  progressBar: { flex: 1, height: 4, borderRadius: 2 },
  progressLabel: { flex: 1, fontWeight: '600' },
  next: { gap: space.md },
  nextText: { gap: space.xs },
  nextKicker: { fontWeight: '600' },
});
