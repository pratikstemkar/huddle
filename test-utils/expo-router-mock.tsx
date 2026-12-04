/**
 * A stand-in for `expo-router` in screen tests:
 *   jest.mock('expo-router', () => require('../../test-utils/expo-router-mock'));
 * `router` methods are jest mocks, `setParams` sets what `useLocalSearchParams` returns,
 * and `useFocusEffect` runs like an effect and `useIsFocused` is true unless a test calls `setFocused(false)`.
 */
import { useEffect, type ReactNode } from 'react';

let params: Record<string, string | undefined> = {};
let focused = true;

export function setParams(next: Record<string, string | undefined>) {
  params = next;
}

/** Whether `useIsFocused` reports the screen as shown (default true); rerender the screen after changing it. */
export function setFocused(next: boolean) {
  focused = next;
}

export const router = {
  push: jest.fn(),
  navigate: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  dismiss: jest.fn(),
  dismissAll: jest.fn(),
  dismissTo: jest.fn(),
  canGoBack: jest.fn(() => true),
};

export function resetRouterMock() {
  params = {};
  focused = true;
  for (const fn of Object.values(router)) fn.mockClear();
  router.canGoBack.mockReturnValue(true);
}

export const useLocalSearchParams = () => params;

export function useFocusEffect(effect: () => void | (() => void)) {
  useEffect(effect, [effect]);
}

export const useIsFocused = () => focused;

export function Link({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
