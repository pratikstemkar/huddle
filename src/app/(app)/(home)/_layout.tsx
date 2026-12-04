import { router, useIsFocused, usePathname } from 'expo-router';
import { useMemo, useState } from 'react';
import { TabList, Tabs, TabTrigger } from 'expo-router/ui';
import { StyleSheet } from 'react-native';

import { PillTabBar, type PillTab } from '@/components/nav/pill-tab-bar';
import { PipButton } from '@/components/nav/pip-button';
import { SlidingTabSlot } from '@/components/nav/sliding-tab-slot';
import { useAuth } from '@/lib/auth';
import { useGroupInviteCount, useGroupsLive } from '@/lib/groups';
import { useTheme } from '@/theme/use-theme';

/** Pip's bubble lines: all of them say the button starts a trip. */
const PIP_LINES = ['New trip', 'Plan a new trip?', 'Where to next?', 'Start a trip with your gang', 'Got a trip in mind?', 'Tap me to plan a trip'];

export default function HomeTabsLayout() {
  const { colors } = useTheme();
  const pathname = usePathname();
  const { session } = useAuth();
  const me = session?.user.id;
  // Recount when an invite arrives and when the home tabs come back into view (this layout stays mounted under
  // trip screens, so it must not recount on every navigation), so the badge stays honest.
  const [tick, setTick] = useState(0);
  const focused = useIsFocused();
  const invites = useGroupInviteCount(me, String(tick), focused);
  useGroupsLive(!!me, () => setTick((t) => t + 1));
  const tabs = useMemo<PillTab[]>(
    () => [
      { name: 'index', label: 'Trips', icon: 'trips' },
      { name: 'groups', label: 'Groups', icon: 'groups', badge: invites },
      { name: 'profile', label: 'You', icon: 'you' },
    ],
    [invites],
  );
  return (
    <Tabs style={[styles.root, { backgroundColor: colors.bg }]}>
      <SlidingTabSlot />
      <PillTabBar
        accessibilityLabel="Main"
        tabs={tabs}
        tourPrefix="home"
        trailing={
          <PipButton
            accessibilityLabel="New trip"
            accessibilityHint="Pip: start a new trip"
            hints={PIP_LINES}
            hintKey={pathname}
            tourId="home.pip"
            onPress={() => router.push('/new-trip')}
          />
        }
      />
      <TabList style={styles.hidden}>
        <TabTrigger name="index" href="/" />
        <TabTrigger name="groups" href="/groups" />
        <TabTrigger name="profile" href="/profile" />
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  hidden: { display: 'none' },
});
