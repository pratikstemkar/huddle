// Shared test setup: no test talks to a real Supabase project or native module.

import { clearQueryCache, setCacheUser } from './src/lib/query-cache';
import { clearSignedPhotoCache } from './src/lib/signed-url-cache';
import { resetRouterMock } from './test-utils/expo-router-mock';
import { resetNotificationMocks } from './test-utils/notifications-mock';
import { resetPhotoMocks } from './test-utils/photo-mocks';
import { resetSupabaseMock } from './test-utils/supabase-mock';

jest.mock('@/lib/supabase', () => ({
  ...jest.requireActual('./test-utils/supabase-mock'),
  isSupabaseConfigured: true,
}));

// Haptics are fire-and-forget; tests assert on them through this mock.
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  selectionAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
  NotificationFeedbackType: { Success: 'success' },
}));

// Confirm and toast are in-app overlays; tests drive these fakes (see test-utils/ui-mocks) instead of a Modal.
jest.mock('@/components/ui/confirm-sheet', () => require('./test-utils/ui-mocks').confirmSheet);
jest.mock('@/components/ui/toast', () => require('./test-utils/ui-mocks').toast);

// Gesture Handler needs a native root view; tests drive the pan callbacks directly (see test-utils/gesture-mock).
jest.mock('react-native-gesture-handler', () => require('./test-utils/gesture-mock').gestureHandler);

// Photo picking, resizing and the device's Huddle folder are native; tests drive these fakes instead.
jest.mock('expo-image-picker', () => require('./test-utils/photo-mocks').imagePicker);
jest.mock('expo-image-manipulator', () => require('./test-utils/photo-mocks').imageManipulator);
jest.mock('expo-file-system', () => require('./test-utils/photo-mocks').fileSystem);

// Safe-area insets are zero in tests; screens read them for padding around the floating tab bar.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// Push is native; tests run as a phone with permission granted (see test-utils/notifications-mock).
jest.mock('expo-notifications', () => require('./test-utils/notifications-mock').notifications);
jest.mock('expo-device', () => require('./test-utils/notifications-mock').device);

// The home-screen widget is native (expo-widgets, background tasks); tests check the frames it would get in pip-widget/day.
jest.mock('@/lib/pip-widget/sync', () => ({ syncPipWidget: jest.fn(), registerPipWidgetTask: jest.fn() }));

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

// Reanimated runs its web implementation in tests (see the jest `resolver` in package.json).
require('react-native-reanimated').setUpTests();

beforeEach(async () => {
  jest.clearAllMocks();
  // The shared data cache is module-level; every test starts with it empty (memory and AsyncStorage).
  await clearQueryCache();
  // Signed out: nothing is saved to AsyncStorage unless a test signs someone in.
  setCacheUser(null);
  // Signed photo links are cached for the session; every test starts without them.
  clearSignedPhotoCache();
  resetSupabaseMock();
  resetRouterMock();
  resetPhotoMocks();
  resetNotificationMocks();
});
