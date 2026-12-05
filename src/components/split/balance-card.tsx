import { StyleSheet, View } from 'react-native';

import { Pip } from '@/components/pip/pip';
import { Text } from '@/components/ui/text';
import { formatMoney } from '@/lib/money';
import { space, type } from '@/theme/tokens';

type Props = {
  /** What I'm owed minus what I owe, in minor units. */
  net: number;
  currency: string;
  /** Bumped when a settlement has just brought me to zero: Pip cheers once. */
  cheer: number;
};

const PIP_SIZE = 72;

/** My balance at the top of Split: a big number in green when I'm owed, orange when I owe, with Pip beside it. */
export function BalanceCard({ net, currency, cheer }: Props) {
  const square = net === 0;
  const label = square ? "You're all square" : net > 0 ? "You're owed" : 'You owe';
  const amount = formatMoney(Math.abs(net), currency);

  return (
    <View style={styles.wrap}>
      <View style={styles.text} accessible accessibilityLabel={`${label} ${amount}`}>
        <Text variant="label" tone="secondary">
          {label}
        </Text>
        <Text variant="hero" tone={square ? 'primary' : net > 0 ? 'positive' : 'owe'} style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>
          {amount}
        </Text>
      </View>
      <View pointerEvents="none">
        <Pip mood={cheer ? 'yay' : 'idle'} replay={cheer} size={PIP_SIZE} wavePose={!square} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'flex-end', gap: space.md },
  text: { flex: 1, minWidth: 0, gap: space.xxs },
  amount: { fontSize: 48, lineHeight: 54, letterSpacing: -1.6, fontVariant: type.number.fontVariant },
});
