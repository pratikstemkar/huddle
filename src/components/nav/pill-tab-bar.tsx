import * as Haptics from 'expo-haptics';
import { TabTrigger, useTabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTourTarget } from '@/components/tour/tour';
import { tabAtX } from '@/components/nav/tab-at-x';
import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { MAX_CONTENT_WIDTH, NAV_BOTTOM, NAV_HEIGHT, NAV_INSET, shadow, space, tripColors } from '@/theme/tokens';
import { useReducedMotion, useTheme } from '@/theme/use-theme';

export type PillTab = { name: string; label: string; icon: IconName; /** A count shown on the icon; hidden at 0. */ badge?: number };

type TabItemProps = Omit<TabTriggerSlotProps, 'ref'> & {
  label: string;
  icon: IconName;
  badge?: number;
  index: number;
  /** Lets a guided tour point at this tab. */
  tourId?: string;
  /** Tells the bar which tab is focused so the highlight can slide to it. */
  onFocused: (index: number) => void;
  /** True just after a hold-and-slide, when the release must not also count as a tap. */
  ignorePress: () => boolean;
};

// The trigger's own long press would switch back to the tab the finger started on mid-slide, so it is dropped.
function TabItem({ label, icon, badge, index, tourId, onFocused, ignorePress, isFocused, onPress, onLongPress: _drop, ...rest }: TabItemProps) {
  const { colors } = useTheme();
  const tour = useTourTarget(tourId);
  useEffect(() => {
    if (isFocused) onFocused(index);
  }, [isFocused, index, onFocused]);
  const tint = isFocused ? colors.irisText : colors.textSecondary;
  return (
    <Pressable
      {...rest}
      {...tour}
      accessibilityRole="tab"
      accessibilityLabel={badge ? `${label}, ${badge} waiting` : label}
      aria-selected={!!isFocused}
      onPress={(e) => {
        if (ignorePress()) return;
        if (!isFocused && Platform.OS !== 'web') Haptics.selectionAsync();
        onPress?.(e);
      }}
      style={styles.item}>
      <View>
        <Icon name={icon} size={22} color={tint} />
        {badge ? (
          <View aria-hidden style={[styles.badge, { backgroundColor: tripColors.coral, borderColor: isFocused ? colors.tint.vote : colors.navGlass }]}>
            <Text variant="badge" style={styles.badgeText}>
              {badge > 9 ? '9+' : badge}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="tab" style={{ color: tint }} numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </Pressable>
  );
}

function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return open;
}

type Props = {
  tabs: PillTab[];
  /** The round button after the pill, usually `<PipButton />`. */
  trailing?: ReactNode;
  accessibilityLabel: string;
  /** Tabs become tour targets named `<tourPrefix>.tab.<name>`. */
  tourPrefix?: string;
};

/** The floating glass tab bar. Render it inside expo-router/ui `<Tabs>`; triggers match tabs by name. */
export function PillTabBar({ tabs, trailing, accessibilityLabel, tourPrefix }: Props) {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const reduced = useReducedMotion();
  const [pillWidth, setPillWidth] = useState(0);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const x = useSharedValue(0);
  const lift = useSharedValue(1);
  const slotWidth = pillWidth > 0 ? (pillWidth - PILL_PAD * 2 - 2) / tabs.length : 0;
  const { switchTab } = useTabTrigger({ name: tabs[0]?.name ?? '' });

  // Hold a tab, then slide: the tab under the finger opens as it crosses each one.
  const scrubIndex = useRef<number | null>(null);
  const tapGuard = useRef(false);
  const guardTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(guardTimer.current), []);
  const openAt = (px: number, strong: boolean) => {
    const i = tabAtX(px, { pad: PILL_PAD, slotWidth, count: tabs.length });
    if (i === scrubIndex.current) return;
    scrubIndex.current = i;
    const tab = tabs[i];
    if (!tab) return;
    if (Platform.OS !== 'web') {
      if (strong) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      else Haptics.selectionAsync();
    }
    setFocusedIndex(i);
    switchTab(tab.name, {});
  };
  const pan = usePanGesture({
    enabled: slotWidth > 0,
    runOnJS: true,
    activateAfterLongPress: HOLD_MS,
    onActivate: (e) => {
      tapGuard.current = true;
      clearTimeout(guardTimer.current);
      scrubIndex.current = null;
      if (!reduced) lift.set(withTiming(1.04, { duration: 120 }));
      openAt(e.x, true);
    },
    onUpdate: (e) => {
      if (scrubIndex.current !== null) openAt(e.x, false);
    },
    onFinalize: () => {
      if (!tapGuard.current) return;
      scrubIndex.current = null;
      lift.set(reduced ? 1 : withTiming(1, { duration: 160 }));
      // The tap the platform may still deliver on release must not jump back to where the finger started.
      clearTimeout(guardTimer.current);
      guardTimer.current = setTimeout(() => {
        tapGuard.current = false;
      }, TAP_GUARD_MS);
    },
  });

  useEffect(() => {
    if (slotWidth === 0) return;
    const target = PILL_PAD + focusedIndex * slotWidth;
    // First measurement jumps; later changes glide without overshoot, so quick taps reverse cleanly.
    if (reduced || x.get() === 0) x.set(target);
    else x.set(withTiming(target, { duration: 220, easing: Easing.out(Easing.cubic) }));
  }, [focusedIndex, slotWidth, reduced, x]);

  const highlight = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { scale: lift.get() }] }));
  if (keyboardOpen) return null;
  return (
    <View pointerEvents="box-none" style={[styles.dock, { bottom: NAV_BOTTOM + insets.bottom }]}>
      <View pointerEvents="box-none" style={styles.bar}>
        <GestureDetector gesture={pan}>
          <View
            accessibilityRole="tablist"
            accessibilityLabel={accessibilityLabel}
            style={[
              styles.pill,
              { backgroundColor: colors.navGlass, boxShadow: shadow[scheme].nav },
              Platform.OS === 'web' && ({ backdropFilter: 'blur(24px) saturate(1.6)' } as object),
            ]}
            onLayout={(e: LayoutChangeEvent) => setPillWidth(e.nativeEvent.layout.width)}>
            {slotWidth > 0 && (
              <Animated.View
                pointerEvents="none"
                testID="tab-highlight"
                style={[styles.highlight, { width: slotWidth, backgroundColor: colors.tint.vote }, highlight]}
              />
            )}
            {tabs.map((t, i) => (
              <TabTrigger key={t.name} name={t.name} asChild>
                <TabItem
                  label={t.label}
                  icon={t.icon}
                  badge={t.badge}
                  index={i}
                  tourId={tourPrefix ? `${tourPrefix}.tab.${t.name}` : undefined}
                  onFocused={setFocusedIndex}
                  ignorePress={() => tapGuard.current}
                />
              </TabTrigger>
            ))}
          </View>
        </GestureDetector>
        {trailing}
      </View>
    </View>
  );
}

const PILL_PAD = 4;
/** How long a press must rest on the bar before sliding switches tabs. */
const HOLD_MS = 250;
const TAP_GUARD_MS = 400;

const styles = StyleSheet.create({
  dock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, paddingHorizontal: NAV_INSET, flexDirection: 'row', alignItems: 'center', gap: space.navGap },
  pill: { flex: 1, height: NAV_HEIGHT, padding: PILL_PAD, borderRadius: NAV_HEIGHT / 2, flexDirection: 'row' },
  highlight: { position: 'absolute', top: PILL_PAD, bottom: PILL_PAD, left: 0, borderRadius: NAV_HEIGHT / 2 - PILL_PAD },
  badge: { position: 'absolute', top: -6, right: -12, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 10, lineHeight: 12, fontWeight: '700', color: '#171A2F' },
  item: { flex: 1, borderRadius: NAV_HEIGHT / 2 - PILL_PAD, alignItems: 'center', justifyContent: 'center', gap: space.xxs },
});
