import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { MIN_TOUCH, radius, space } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';
import { Icon, type IconName } from './icon';
import { Text, type Tone } from './text';

type GroupProps = {
  children: ReactNode;
  /** Where the hairline between rows starts, from the left edge: line it up with the row text. */
  inset?: number;
  style?: ViewStyle;
};

/** White rounded group of rows with hairlines between them, like an iOS settings list. */
export function ListGroup({ children, inset = space.lg, style }: GroupProps) {
  const { colors } = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={[styles.group, { backgroundColor: colors.card }, style]}>
      {rows.map((row, i) => (
        <Fragment key={row.key ?? i}>
          {i > 0 ? <View aria-hidden style={[styles.separator, { marginLeft: inset, backgroundColor: colors.separator }]} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

type RowProps = {
  title: string;
  /** A second line under the title. */
  sub?: string;
  /** Right-aligned text, e.g. a date or an amount. */
  value?: string;
  valueTone?: Tone;
  /** Shows the value in semibold. */
  valueStrong?: boolean;
  /** A small coloured square with a white icon at the start of the row. */
  icon?: IconName;
  iconColor?: string;
  /** Replaces the icon square, e.g. an avatar or a photo. */
  leading?: ReactNode;
  /** Anything after the value, before the chevron. */
  trailing?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: ViewStyle;
};

/** One row of a `ListGroup`. Pressable rows end with a chevron. */
export function ListRow({
  title,
  sub,
  value,
  valueTone = 'secondary',
  valueStrong,
  icon,
  iconColor,
  leading,
  trailing,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  style,
}: RowProps) {
  const { colors } = useTheme();
  const content = (
    <>
      {leading ??
        (icon ? (
          <View aria-hidden style={[styles.icon, { backgroundColor: iconColor ?? colors.iris }]}>
            <Icon name={icon} size={17} color="#FFFFFF" strokeWidth={2.4} />
          </View>
        ) : null)}
      <View style={styles.text}>
        <Text variant="body" style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        {sub ? (
          <Text variant="caption" tone="secondary" numberOfLines={2}>
            {sub}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text variant="label" tone={valueTone} style={[styles.value, !valueStrong && styles.valueRegular]} numberOfLines={2}>
          {value}
        </Text>
      ) : null}
      {trailing}
      {onPress ? <Icon name="chevronRight" size={16} color={colors.textMuted} strokeWidth={2.5} /> : null}
    </>
  );
  if (!onPress) {
    return (
      <View style={[styles.row, style]} accessible={!!accessibilityLabel} accessibilityLabel={accessibilityLabel}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, sub, value].filter(Boolean).join(', ')}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }, style]}>
      {content}
    </Pressable>
  );
}

/** Where the hairline should start for rows with an icon square: past the square. */
export const ICON_ROW_INSET = space.s14 + 30 + space.md;

const styles = StyleSheet.create({
  group: { borderRadius: radius.group, overflow: 'hidden' },
  separator: { height: StyleSheet.hairlineWidth },
  row: { minHeight: Math.max(MIN_TOUCH, 54), flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.s14, paddingVertical: space.s10 },
  icon: { width: 30, height: 30, borderRadius: radius.iconSm, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 1 },
  title: { fontWeight: '500' },
  value: { flexShrink: 1, textAlign: 'right', maxWidth: '55%' },
  valueRegular: { fontWeight: '400' },
});
