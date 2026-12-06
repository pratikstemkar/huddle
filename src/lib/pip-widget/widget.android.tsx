import { Box, Button, Column, Image, Row, Text } from '@expo/ui/jetpack-compose';
import { background, cornerRadius, fillMaxHeight, fillMaxSize, fillMaxWidth, paddingAll, width } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { PipWidgetProps } from './types';

/**
 * Pip on the Android home screen: Pip on the left, his line on the right. Runs in the widget's own JS
 * runtime (components are globals there; only the modifiers Android widgets support). Tapping Pip pets
 * him. Android widgets from expo-widgets can't open the app on a tap, so `url` is unused here.
 */
const PipWidget = (props: PipWidgetProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme === 'dark';
  const tints = dark
    ? { night: '#2B2F5E', morning: '#4A3B22', day: '#2A4250', evening: '#4A2A36' }
    : { night: '#DDE0F7', morning: '#FFF1CC', day: '#E9EAFF', evening: '#FFE3EA' };
  const bg = tints[props.slot] ?? tints.day;
  const card = dark ? '#1A1C2C' : '#FFFFFF';
  const ink = dark ? '#F1F2FA' : '#171A2F';
  const accent = dark ? '#A9ACFF' : '#3F43C9';
  const petted = !!props.petted;
  const image = petted ? props.petImage : props.image;
  const line = petted ? props.petLine : props.line;
  const title = petted ? '' : props.title;

  return (
    <Row modifiers={[fillMaxSize(), background(bg), cornerRadius(24), paddingAll(10)]} verticalAlignment="center">
      {image ? (
        <Button onClick={() => ({ petted: !petted })} colors={{ containerColor: bg }} modifiers={[width(118), fillMaxHeight()]}>
          <Image source={{ uri: image }} contentScale="fit" contentDescription="Pip the penguin" modifiers={[fillMaxSize()]} />
        </Button>
      ) : null}
      <Box modifiers={[fillMaxSize(), paddingAll(4)]} contentAlignment="centerStart">
        <Column modifiers={[fillMaxWidth(), background(card), cornerRadius(16), paddingAll(10)]}>
          {title ? (
            <Text color={accent} maxLines={1} style={{ fontSize: 24, fontWeight: '800' }}>
              {title}
            </Text>
          ) : null}
          <Text color={ink} maxLines={4} style={{ fontSize: 14, fontWeight: '600' }}>
            {line}
          </Text>
        </Column>
      </Box>
    </Row>
  );
};

export const pipWidget = createWidget<PipWidgetProps>('PipWidget', PipWidget, {
  image: '',
  petImage: '',
  petLine: '',
  title: '',
  line: 'Open Huddle and say hi!',
  url: 'huddle:///',
  slot: 'day',
});
