import { act, render } from '@testing-library/react-native';

import { PrefetchTripTabs } from '@/components/trip/prefetch-tabs';
import { getQueryData, invalidate } from '@/lib/query-cache';
import { tripDataKey } from '@/lib/query-keys';
import { queriesFor, queueResult } from '../../test-utils/supabase-mock';

const TRIP = 'aaaaaaaa-0000-0000-0000-000000000001';
const TABLES = ['expenses', 'settlements', 'itinerary_items', 'trip_photos', 'trip_stats', 'destinations', 'votes', 'availability', 'day_counts'];

describe('PrefetchTripTabs', () => {
  it("loads every tab's data once in the background", async () => {
    queueResult('itinerary_items', { data: [{ id: 'i1', trip_id: TRIP, day: '2027-03-12', title: 'Ferry' }] });
    await render(<PrefetchTripTabs tripId={TRIP} me="me" />);
    await act(async () => {});
    for (const table of TABLES) expect([table, queriesFor(table)]).toEqual([table, [expect.objectContaining({ table })]]);
    // What it loaded is in the shared cache, ready for the Plan tab.
    expect(getQueryData(tripDataKey(TRIP, 'plan'))).toEqual([expect.objectContaining({ id: 'i1' })]);
  });

  it("holds on to nothing afterwards, so later changes don't refetch tabs nobody is looking at", async () => {
    await render(<PrefetchTripTabs tripId={TRIP} me="me" />);
    await act(async () => {});
    const before = queriesFor('itinerary_items').length;
    invalidate(`trip:${TRIP}:`);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(queriesFor('itinerary_items')).toHaveLength(before);
  });

  it('skips data that is still fresh', async () => {
    const first = await render(<PrefetchTripTabs tripId={TRIP} me="me" />);
    await act(async () => {});
    await first.unmount();
    await render(<PrefetchTripTabs tripId={TRIP} me="me" />);
    await act(async () => {});
    expect(queriesFor('expenses')).toHaveLength(1);
  });
});
