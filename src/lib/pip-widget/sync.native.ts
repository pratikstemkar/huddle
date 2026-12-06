import AsyncStorage from '@react-native-async-storage/async-storage';
import { Asset } from 'expo-asset';
import * as BackgroundTask from 'expo-background-task';
import { Directory, File } from 'expo-file-system';
import * as Linking from 'expo-linking';
import * as TaskManager from 'expo-task-manager';
import { widgetsDirectory } from 'expo-widgets';
import { Platform } from 'react-native';

import { PET_LINE, pipFrameAt, pipTimeline, SIGNED_OUT, type PipFrame, type PipScene, type PipWidgetState } from './day';
import type { PipWidgetProps } from './types';
import { pipWidget } from './widget';

/**
 * Keeps the Pip widget fed. The widget can't fetch anything itself, so the app hands it frames:
 * iOS gets a day of them up front (WidgetKit swaps them on time, app closed or not); Android shows one
 * at a time, so a background task wakes about every 30 minutes and moves Pip on.
 */

const ART: Record<PipScene, number> = {
  stretch: require('../../../assets/widget/pip-stretch.png'),
  coffee: require('../../../assets/widget/pip-coffee.png'),
  map: require('../../../assets/widget/pip-map.png'),
  suitcase: require('../../../assets/widget/pip-suitcase.png'),
  snowman: require('../../../assets/widget/pip-snowman.png'),
  slide: require('../../../assets/widget/pip-slide.png'),
  camera: require('../../../assets/widget/pip-camera.png'),
  reading: require('../../../assets/widget/pip-reading.png'),
  sunset: require('../../../assets/widget/pip-sunset.png'),
  stars: require('../../../assets/widget/pip-stars.png'),
  sleep: require('../../../assets/widget/pip-sleep.png'),
  wave: require('../../../assets/widget/pip-wave.png'),
  calendar: require('../../../assets/widget/pip-calendar.png'),
  packing: require('../../../assets/widget/pip-packing.png'),
  tomorrow: require('../../../assets/widget/pip-tomorrow.png'),
  beach: require('../../../assets/widget/pip-beach.png'),
  happy: require('../../../assets/widget/pip-happy.png'),
  hello: require('../../../assets/widget/pip-hello.png'),
};

/** Bump when the art changes so phones copy the new pictures into the widgets folder. */
const ART_VERSION = '1';
const ART_KEY = 'huddle.widget.art';
const STATE_KEY = 'huddle.widget.state';
export const PIP_WIDGET_TASK = 'huddle-pip-widget';

let artReady: Promise<boolean> | null = null;

const artFile = (scene: PipScene) => new File(new Directory(widgetsDirectory), `pip-${scene}.png`);

/** Copies Pip's scenes into the folder the widget can read, once per art version. */
function ensureArt(): Promise<boolean> {
  artReady ??= (async () => {
    if (!widgetsDirectory) return false;
    const done = (await AsyncStorage.getItem(ART_KEY)) === ART_VERSION && artFile('hello').exists;
    if (done) return true;
    for (const [scene, mod] of Object.entries(ART) as [PipScene, number][]) {
      const asset = Asset.fromModule(mod);
      await asset.downloadAsync();
      if (!asset.localUri) throw new Error(`No local copy of ${scene}`);
      const target = artFile(scene);
      if (target.exists) target.delete();
      new File(asset.localUri).copy(target);
    }
    await AsyncStorage.setItem(ART_KEY, ART_VERSION);
    return true;
  })().catch(() => {
    artReady = null;
    return false;
  });
  return artReady;
}

function toProps(frame: PipFrame, withArt: boolean): PipWidgetProps {
  return {
    image: withArt ? artFile(frame.scene).uri : '',
    petImage: withArt ? artFile('happy').uri : '',
    petLine: PET_LINE,
    title: frame.title ?? '',
    line: frame.line,
    url: Linking.createURL(frame.path),
    slot: frame.slot,
    petted: false,
  };
}

async function push(state: PipWidgetState, now: Date) {
  if (!pipWidget) return;
  const withArt = await ensureArt();
  if (Platform.OS === 'ios') {
    pipWidget.updateTimeline(pipTimeline(state, now).map(({ date, frame }) => ({ date, props: toProps(frame, withArt) })));
  } else {
    pipWidget.updateSnapshot(toProps(pipFrameAt(state, now), withArt));
  }
}

let lastSent = '';

/** Saves what Pip knows and refreshes the widget. Skips the work when nothing changed this half hour. */
export async function syncPipWidget(state: PipWidgetState, now = new Date()) {
  if (!pipWidget) return;
  const json = JSON.stringify(state);
  const stamp = `${json}@${Math.floor(now.getTime() / (30 * 60_000))}`;
  if (stamp === lastSent) return;
  lastSent = stamp;
  try {
    await AsyncStorage.setItem(STATE_KEY, json);
    await push(state, now);
  } catch {
    lastSent = '';
  }
}

async function savedState(): Promise<PipWidgetState> {
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    return raw ? (JSON.parse(raw) as PipWidgetState) : SIGNED_OUT;
  } catch {
    return SIGNED_OUT;
  }
}

// Background wake-ups: move Pip to the current half hour from what the app last saw (no network).
TaskManager.defineTask(PIP_WIDGET_TASK, async () => {
  try {
    await push(await savedState(), new Date());
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Asks the OS to wake the app about every 30 minutes for the widget. Safe to call on every launch. */
export async function registerPipWidgetTask() {
  if (!pipWidget) return;
  try {
    if (await TaskManager.isTaskRegisteredAsync(PIP_WIDGET_TASK)) return;
    await BackgroundTask.registerTaskAsync(PIP_WIDGET_TASK, { minimumInterval: 30 });
  } catch {
    // Background work can be restricted (Low Power Mode, battery saver). The widget then moves on app opens.
  }
}
