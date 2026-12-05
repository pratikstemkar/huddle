import * as Haptics from 'expo-haptics';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState, type ReactElement } from 'react';

import { PillTabBar, type PillTab } from '@/components/nav/pill-tab-bar';
import { tabAtX } from '@/components/nav/tab-at-x';
import { pan } from '../../test-utils/gesture-mock';

// A tiny stand-in for expo-router/ui's Tabs: one focused tab, switched by triggers or by switchTab.
const mockNav = { focused: 'a', switchTab: jest.fn(), longPress: jest.fn(), set: (_: string) => {} };
jest.mock('expo-router/ui', () => ({
  TabTrigger: ({ name, children }: { name: string; children: ReactElement<Record<string, unknown>> }) =>
    require('react').cloneElement(children, { isFocused: mockNav.focused === name, onPress: () => mockNav.set(name), onLongPress: mockNav.longPress }),
  useTabTrigger: () => ({ switchTab: (name: string, o: object) => (mockNav.switchTab(name, o), mockNav.set(name)) }),
}));
jest.mock('@/components/tour/tour', () => ({ useTourTarget: () => ({}) }));

const TABS: PillTab[] = [
  { name: 'a', label: 'Alpha', icon: 'trip' },
  { name: 'b', label: 'Bravo', icon: 'vote' },
  { name: 'c', label: 'Charlie', icon: 'plan' },
];

function Harness() {
  const [focused, setFocused] = useState('a');
  mockNav.focused = focused;
  mockNav.set = setFocused;
  return <PillTabBar accessibilityLabel="Main" tabs={TABS} />;
}

// Pill of 310 wide: slots are (310 - 8 - 2) / 3 = 100 wide, starting at x = 4.
const WIDTH = 310;
const at = (slot: number) => ({ x: 4 + slot * 100 + 50, y: 20 });
const selected = (label: string) => screen.getByLabelText(label).props.accessibilityState?.selected;
const run = async (fn: () => void) => act(async () => fn());

async function renderBar() {
  await render(<Harness />);
  await run(() => fireEvent(screen.getByLabelText('Main'), 'layout', { nativeEvent: { layout: { width: WIDTH, height: 64 } } }));
}

describe('tabAtX', () => {
  const geo = { pad: 4, slotWidth: 100, count: 3 };
  it('maps a finger to the tab under it', () => {
    expect(tabAtX(10, geo)).toBe(0);
    expect(tabAtX(150, geo)).toBe(1);
    expect(tabAtX(299, geo)).toBe(2);
  });
  it('clamps past either end', () => {
    expect(tabAtX(-40, geo)).toBe(0);
    expect(tabAtX(900, geo)).toBe(2);
  });
  it('is safe before the bar is measured', () => {
    expect(tabAtX(50, { pad: 4, slotWidth: 0, count: 3 })).toBe(0);
  });
});

describe('PillTabBar hold and slide', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockNav.switchTab.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('still switches tabs on a tap', async () => {
    await renderBar();
    await run(() => fireEvent.press(screen.getByLabelText('Bravo')));
    expect(selected('Bravo')).toBe(true);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  });

  it('listens only after a short hold, once the bar is measured', async () => {
    await renderBar();
    expect(pan.config?.enabled).toBe(true);
    expect(pan.config?.activateAfterLongPress).toBeGreaterThan(100);
  });

  it('opens the held tab with a firm buzz, then each tab slid onto with a tick', async () => {
    await renderBar();
    await run(() => pan.config!.onActivate(at(1)));
    expect(mockNav.switchTab).toHaveBeenLastCalledWith('b', {});
    expect(Haptics.impactAsync).toHaveBeenCalledWith('medium');

    await run(() => pan.config!.onUpdate(at(1)));
    expect(mockNav.switchTab).toHaveBeenCalledTimes(1);
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();

    await run(() => pan.config!.onUpdate(at(2)));
    await run(() => pan.config!.onUpdate({ x: 1000, y: 20 }));
    await run(() => pan.config!.onUpdate(at(0)));
    expect(mockNav.switchTab.mock.calls.map((c) => c[0])).toEqual(['b', 'c', 'a']);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
    expect(selected('Alpha')).toBe(true);
  });

  it('ignores the release tap, so the slide is not undone', async () => {
    await renderBar();
    await run(() => pan.config!.onActivate(at(0)));
    await run(() => pan.config!.onUpdate(at(2)));
    await run(() => pan.config!.onFinalize());
    await run(() => fireEvent.press(screen.getByLabelText('Alpha')));
    expect(selected('Charlie')).toBe(true);

    await run(() => jest.advanceTimersByTime(500));
    await run(() => fireEvent.press(screen.getByLabelText('Alpha')));
    expect(selected('Alpha')).toBe(true);
  });

  it('drops the trigger long press, which would fight the slide', async () => {
    await renderBar();
    expect(screen.getByLabelText('Alpha').props.onLongPress).toBeUndefined();
  });
});
