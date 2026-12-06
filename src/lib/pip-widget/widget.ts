import type { Widget } from 'expo-widgets';

import type { PipWidgetProps } from './types';

/** Web has no home-screen widget; the iOS and Android layouts are in widget.ios.tsx and widget.android.tsx. */
export const pipWidget: Widget<PipWidgetProps> | null = null;
