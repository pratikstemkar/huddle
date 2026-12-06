import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';

import { today } from '@/lib/dates';
import { useTrips } from '@/lib/trips';
import { pipWidgetState, SIGNED_OUT, type PipWidgetState } from './day';
import { registerPipWidgetTask, syncPipWidget } from './sync';

/**
 * Feeds the Pip home-screen widget from the trips the app already loads: on sign-in and sign-out, whenever
 * the list changes (votes, a lock, live updates), and when Huddle goes to the background.
 */
export function usePipWidget(userId: string | undefined, authLoading: boolean) {
  const { trips, summaries, loaded } = useTrips(userId);
  const day = today();

  const state = useMemo<PipWidgetState | null>(() => {
    if (authLoading) return null;
    if (!userId) return SIGNED_OUT;
    // Wait for the first load: an empty list before then would have Pip say there are no trips.
    if (!loaded) return null;
    return pipWidgetState(trips, summaries, day);
  }, [authLoading, userId, loaded, trips, summaries, day]);

  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
    if (state) syncPipWidget(state);
  }, [state]);

  useEffect(() => {
    registerPipWidgetTask();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' && latest.current) syncPipWidget(latest.current);
    });
    return () => sub.remove();
  }, []);
}
