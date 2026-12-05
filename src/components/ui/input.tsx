import { useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';

import { radius, space } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';
import { Text } from './text';

export type InputProps = TextInputProps & {
  label: string;
  error?: string | null;
  containerStyle?: ViewStyle;
  /** Sits beside the field, centred on it (not on the label or error), e.g. a Paste button. */
  trailing?: ReactNode;
};

/** A labelled text field. The label doubles as the accessible name. */
export function Input({ label, error, containerStyle, trailing, style, onFocus, onBlur, accessibilityLabel, ...rest }: InputProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const border = error
    ? { borderWidth: 2, borderColor: colors.danger, paddingHorizontal: 17 }
    : focused
      ? { borderWidth: 2, borderColor: colors.iris, paddingHorizontal: 17 }
      : { borderWidth: 0, paddingHorizontal: 19 };
  return (
    <View style={[styles.wrap, containerStyle]}>
      <Text variant="caption" tone="secondary" style={styles.label}>
        {label}
      </Text>
      <View style={styles.row}>
        <TextInput
          accessibilityLabel={accessibilityLabel ?? label}
          placeholderTextColor={colors.textMuted}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[styles.input, { backgroundColor: colors.card, color: colors.text }, border, style]}
          {...rest}
        />
        {trailing}
      </View>
      {error ? (
        <Text variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  label: { fontWeight: '600', marginHorizontal: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: { flex: 1, minWidth: 0, minHeight: 56, paddingHorizontal: space.s18, borderRadius: radius.md, fontSize: 17, fontWeight: '600' },
});
