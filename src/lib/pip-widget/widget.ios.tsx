import { Button, HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  background,
  buttonStyle,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  padding,
  resizable,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { PipWidgetProps } from './types';

/**
 * Pip on the iPhone home screen. Runs inside the widget extension's own JS runtime: no hooks, no imports
 * at runtime (the components above are globals there), and every constant lives inside the function.
 * Small: Pip's line on top, Pip below. Medium: Pip on the left, the line on the right.
 * Tapping Pip pets him (iOS 17+); tapping anywhere else opens the screen the line is about.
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
  const wide = env.widgetFamily === 'systemMedium' || env.widgetFamily === 'systemLarge';
  const petted = !!props.petted;
  const image = petted ? props.petImage : props.image;
  const line = petted ? props.petLine : props.line;
  const title = petted ? '' : props.title;

  const bubble = (
    <VStack
      alignment="leading"
      spacing={2}
      modifiers={[padding({ horizontal: 10, vertical: 8 }), frame({ maxWidth: 10000, alignment: 'leading' }), background(card), clipShape('roundedRectangle', 14)]}>
      {title ? (
        <Text modifiers={[font({ size: wide ? 26 : 19, weight: 'heavy', design: 'rounded' }), foregroundStyle(accent), lineLimit(1), minimumScaleFactor(0.6)]}>
          {title}
        </Text>
      ) : null}
      <Text modifiers={[font({ size: wide ? 15 : 12, weight: 'semibold', design: 'rounded' }), foregroundStyle(ink), lineLimit(wide ? 4 : 2), minimumScaleFactor(0.75)]}>
        {line}
      </Text>
    </VStack>
  );

  const pip = image ? (
    <Button onPress={() => ({ petted: !petted })} modifiers={[buttonStyle('plain')]}>
      <Image uiImage={image} modifiers={[resizable(), aspectRatio({ contentMode: 'fit' })]} />
    </Button>
  ) : (
    <Spacer />
  );

  const root = [containerBackground(bg, 'widget'), widgetURL(props.url)];
  if (wide) {
    return (
      <HStack spacing={10} modifiers={root}>
        <VStack modifiers={[frame({ width: 128 })]}>{pip}</VStack>
        <VStack alignment="leading">
          <Spacer />
          {bubble}
          <Spacer />
        </VStack>
      </HStack>
    );
  }
  return (
    <VStack spacing={4} modifiers={root}>
      {bubble}
      {pip}
    </VStack>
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
