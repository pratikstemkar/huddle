import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { ListGroup, ListRow } from '@/components/ui/list';
import { Text } from '@/components/ui/text';
import { formatMoney } from '@/lib/money';
import type { Transfer } from '@/lib/split';
import { space } from '@/theme/tokens';

type Props = {
  owedToMe: Transfer[];
  iOwe: Transfer[];
  names: Map<string, string>;
  currency: string;
};

type Line = { key: string; who: string; label: string; amount: number; owe: boolean };

const FACE = 36;

/** The payments that involve me, one row each: "Arjun owes you ₹1,850", "You owe Zoe ₹600". */
export function MyLines({ owedToMe, iOwe, names, currency }: Props) {
  const lines: Line[] = [
    ...owedToMe.map((t) => {
      const who = names.get(t.from) ?? 'Someone';
      return { key: `in:${t.from}`, who, label: `${who} owes you`, amount: t.amount_minor, owe: false };
    }),
    ...iOwe.map((t) => {
      const who = names.get(t.to) ?? 'Someone';
      return { key: `out:${t.to}`, who, label: `You owe ${who}`, amount: t.amount_minor, owe: true };
    }),
  ];
  if (!lines.length) return null;

  return (
    <View style={styles.section}>
      <Text variant="heading" style={styles.title}>
        To settle
      </Text>
      <ListGroup inset={space.s14 + FACE + space.md}>
        {lines.map((l) => {
          const amount = formatMoney(l.amount, currency);
          return (
            <ListRow
              key={l.key}
              title={l.label}
              value={amount}
              valueTone={l.owe ? 'owe' : 'positive'}
              valueStrong
              leading={
                <View aria-hidden>
                  <Avatar name={l.who} size={FACE} />
                </View>
              }
              accessibilityLabel={`${l.label} ${amount}`}
            />
          );
        })}
      </ListGroup>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  title: { marginHorizontal: space.xs },
});
