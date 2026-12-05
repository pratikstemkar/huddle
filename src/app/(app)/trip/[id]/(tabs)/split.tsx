import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { useRegisterPipAction } from '@/components/nav/pip-action';
import { TripBack } from '@/components/nav/trip-back';
import { Pip } from '@/components/pip/pip';
import { BalanceCard } from '@/components/split/balance-card';
import { MyLines } from '@/components/split/my-lines';
import { useMoneyNames } from '@/components/split/people';
import { SplitFeed } from '@/components/split/split-feed';
import { useConfirm } from '@/components/ui/confirm-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { useAuth } from '@/lib/auth';
import { formatMoney } from '@/lib/money';
import { useTripLive } from '@/lib/realtime';
import { splitFeed, undoSettlement, useSplit } from '@/lib/split';
import { useTrip, type TripMember } from '@/lib/trips';
import { space } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';
import { useTripId } from '@/components/nav/trip-id';

const LIVE_TABLES = ['expenses', 'settlements', 'trip_members'] as const;

const NO_MEMBERS: TripMember[] = [];

export default function SplitTab() {
  const confirm = useConfirm();
  const id = useTripId();
  const { session } = useAuth();
  const me = session?.user.id;
  const { colors } = useTheme();
  const { trip, loading: tripLoading, error: tripError, revalidate: revalidateTrip, refresh: refreshTrip } = useTrip(id, me);
  const split = useSplit(id, me);
  const { refresh: refreshSplit, revalidate: revalidateSplit } = split;
  const [undoError, setUndoError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      revalidateTrip();
      revalidateSplit();
    }, [revalidateTrip, revalidateSplit]),
  );
  // The trip itself stays fresh from the trip layout; only the split is watched here.
  useTripLive(id, refreshSplit, [...LIVE_TABLES]);

  const addExpense = useCallback(() => {
    if (id) router.push({ pathname: '/trip/[id]/expense', params: { id } });
  }, [id]);
  useRegisterPipAction('Add expense', addExpense);

  const net = split.lines?.net ?? 0;
  const settlementCount = split.settlements.length;
  const [cheer, setCheer] = useState(0);
  const prev = useRef<{ net: number; settlements: number } | null>(null);
  useEffect(() => {
    if (split.loading) return;
    const p = prev.current;
    if (p && p.net !== 0 && net === 0 && p.settlements !== settlementCount) setCheer((c) => c + 1);
    prev.current = { net, settlements: settlementCount };
  }, [net, settlementCount, split.loading]);

  const names = useMoneyNames(trip?.members ?? NO_MEMBERS, split.expenses, split.settlements);
  const feed = useMemo(() => splitFeed(split.expenses, split.settlements), [split.expenses, split.settlements]);

  if ((tripLoading && !trip) || split.loading) {
    return (
      <Screen withNav scroll={false} contentStyle={styles.center}>
        <ActivityIndicator color={colors.iris} accessibilityLabel="Loading" />
      </Screen>
    );
  }

  if (!trip) {
    return (
      <Screen withNav>
        <Text variant="title">Split</Text>
        <Text variant="body" tone="secondary" style={{ marginTop: space.md }}>
          {tripError ?? "This trip doesn't exist, or you're not a member of it."}
        </Text>
        {tripError ? <Button label="Try again" variant="outline" onPress={refreshTrip} style={{ marginTop: space.lg }} /> : null}
      </Screen>
    );
  }

  const currency = trip.currency || 'INR';
  const isOrganiser = trip.members.some((m) => m.user_id === me && m.role === 'organiser');
  const empty = !split.loading && !split.error && feed.length === 0;

  const settle = () => router.push({ pathname: '/trip/[id]/settle', params: { id: trip.id } });
  const editExpense = (expense: string) => router.push({ pathname: '/trip/[id]/expense', params: { id: trip.id, expense } });
  const undo = async (settlementId: string) => {
    const ok = await confirm({ title: 'Undo this payment?', message: 'It comes off the balances for everyone.', confirmLabel: 'Undo', destructive: true });
    if (!ok) return;
    setUndoError(null);
    try {
      await undoSettlement(settlementId);
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      refreshSplit();
    } catch {
      setUndoError("Couldn't undo that payment. Check your connection and try again.");
    }
  };

  return (
    <Screen withNav contentStyle={styles.content}>
      <TripBack />
      <View style={styles.headerBlock}>
        <Text variant="callout" tone="secondary" numberOfLines={2}>
          {`${trip.name} · ${formatMoney(split.spent, currency)} spent`}
        </Text>
        <Text variant="title">Split</Text>
      </View>

      {!empty && !split.error ? <BalanceCard net={net} currency={currency} cheer={cheer} /> : null}

      <View style={styles.actions}>
        <Button label="Add expense" icon={<Icon name="plus" size={18} color={colors.onIris} />} onPress={addExpense} style={styles.action} />
        {!empty && !split.error && net !== 0 ? (
          <Button label="Settle up" variant="secondary" onPress={settle} accessibilityHint="Record a payment" style={styles.action} />
        ) : null}
      </View>

      {split.error ? (
        <Card style={{ gap: space.md }}>
          <Text variant="body" tone="secondary" accessibilityLiveRegion="polite">
            {split.error}
          </Text>
          <Button label="Try again" variant="outline" size="sm" onPress={refreshSplit} />
        </Card>
      ) : null}

      {empty ? (
        <Card style={styles.empty}>
          <Pip mood="snooze" size={120} />
          <Text variant="body" tone="secondary" style={styles.emptyText}>
            No expenses yet. Add the first one and Huddle does the maths.
          </Text>
        </Card>
      ) : !split.error ? (
        <>
          {split.lines ? <MyLines owedToMe={split.lines.owedToMe} iOwe={split.lines.iOwe} names={names} currency={currency} /> : null}
          {undoError ? (
            <Text variant="caption" tone="danger" accessibilityLiveRegion="polite">
              {undoError}
            </Text>
          ) : null}
          <Text variant="heading" style={styles.section}>
            Expenses
          </Text>
          <SplitFeed
            items={feed}
            names={names}
            me={me}
            currency={currency}
            isOrganiser={isOrganiser}
            onEditExpense={editExpense}
            onUndoSettlement={undo}
          />
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  content: { gap: space.s18 },
  headerBlock: { gap: space.xs },
  actions: { flexDirection: 'row', gap: space.s10 },
  action: { flex: 1, paddingHorizontal: space.md },
  section: { marginHorizontal: space.xs, marginBottom: -space.s10 },
  empty: { alignItems: 'center', gap: space.md, paddingVertical: space.xxl },
  emptyText: { textAlign: 'center' },
});
