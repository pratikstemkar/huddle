import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';

import { clearQueryCache, getQueryData, invalidate, setCacheUser, setQueryData, STORAGE_PREFIX, storageKey, useSharedQuery } from '@/lib/query-cache';

/** A fetcher whose calls the test settles by hand. */
function controlled<T>() {
  const calls: { resolve: (v: T) => void; reject: (e: unknown) => void }[] = [];
  const fetcher = jest.fn(
    () =>
      new Promise<T>((resolve, reject) => {
        calls.push({ resolve, reject });
      }),
  );
  return { fetcher, calls };
}

const settle = () => act(async () => {});

describe('useSharedQuery', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('fetches nothing until asked, and reports loading meanwhile', async () => {
    const fetcher = jest.fn().mockResolvedValue(1);
    const { result } = await renderHook(() => useSharedQuery('k', fetcher));
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ data: undefined, loading: true, error: null });
    await act(() => result.current.refresh());
    expect(result.current).toMatchObject({ data: 1, loading: false, error: null });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('shares one copy between hooks on the same key', async () => {
    const fetcher = jest.fn().mockResolvedValue('a');
    const first = await renderHook(() => useSharedQuery('k', fetcher));
    const second = await renderHook(() => useSharedQuery('k', fetcher));
    await act(() => first.result.current.refresh());
    expect(second.result.current.data).toBe('a');
    // The second screen opening later shows it at once and, being fresh, doesn't fetch again.
    second.result.current.revalidate();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('keeps refresh, revalidate and mutate the same functions between renders', async () => {
    const { result, rerender } = await renderHook(() => useSharedQuery('k', async () => 1));
    const before = { ...result.current };
    await act(() => result.current.refresh());
    await rerender({});
    expect(result.current.refresh).toBe(before.refresh);
    expect(result.current.revalidate).toBe(before.revalidate);
    expect(result.current.mutate).toBe(before.mutate);
  });

  it('does nothing without a key', async () => {
    const fetcher = jest.fn().mockResolvedValue(1);
    const { result } = await renderHook(() => useSharedQuery(null, fetcher));
    await act(() => result.current.refresh());
    result.current.revalidate();
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ data: undefined, loading: false });
  });

  describe('refresh', () => {
    it('starts no parallel fetch while one is running, and runs exactly one more after it', async () => {
      const { fetcher, calls } = controlled<string>();
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));

      let a!: Promise<void>, b!: Promise<void>, c!: Promise<void>;
      await act(async () => {
        a = result.current.refresh();
        b = result.current.refresh();
        c = result.current.refresh();
      });
      expect(fetcher).toHaveBeenCalledTimes(1);

      let done = 0;
      void Promise.all([a, b, c]).then(() => done++);
      await act(async () => calls[0].resolve('before the change'));
      // The queued run starts only after the first one finished.
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(result.current.data).toBe('before the change');
      expect(done).toBe(0);

      await act(async () => calls[1].resolve('after the change'));
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(done).toBe(1);
      expect(result.current.data).toBe('after the change');
    });

    it('runs one more fetch when called during the trailing run too', async () => {
      const { fetcher, calls } = controlled<number>();
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(async () => {
        void result.current.refresh();
        void result.current.refresh();
      });
      await act(async () => calls[0].resolve(1));
      await act(async () => {
        void result.current.refresh(); // during the trailing run
      });
      await act(async () => calls[1].resolve(2));
      expect(fetcher).toHaveBeenCalledTimes(3);
      await act(async () => calls[2].resolve(3));
      expect(result.current.data).toBe(3);
    });

    it('never rejects', async () => {
      const { result } = await renderHook(() =>
        useSharedQuery('k', async () => {
          throw new Error('offline');
        }),
      );
      await expect(act(() => result.current.refresh())).resolves.toBeUndefined();
    });
  });

  describe('revalidate', () => {
    it('fetches when never fetched, then not while fresh, then again once stale', async () => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      const fetcher = jest.fn().mockResolvedValue('x');
      const { result } = await renderHook(() => useSharedQuery('k', fetcher, { staleMs: 1000 }));

      await act(async () => result.current.revalidate());
      expect(fetcher).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(999);
      await act(async () => result.current.revalidate());
      expect(fetcher).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(2);
      await act(async () => result.current.revalidate());
      expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it('defaults to 30 seconds', async () => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      const fetcher = jest.fn().mockResolvedValue('x');
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(async () => result.current.revalidate());
      jest.advanceTimersByTime(29_000);
      await act(async () => result.current.revalidate());
      expect(fetcher).toHaveBeenCalledTimes(1);
      jest.advanceTimersByTime(2_000);
      await act(async () => result.current.revalidate());
      expect(fetcher).toHaveBeenCalledTimes(2);
    });

    it('joins a running fetch instead of starting another', async () => {
      const { fetcher } = controlled<number>();
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(async () => {
        result.current.revalidate();
        result.current.revalidate();
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it('retries after a failed fetch', async () => {
      const fetcher = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('ok');
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(async () => result.current.revalidate());
      expect(result.current.error).toBeInstanceOf(Error);
      await act(async () => result.current.revalidate());
      expect(result.current).toMatchObject({ data: 'ok', error: null });
    });
  });

  describe('mutate', () => {
    it('changes the cached data for every subscriber', async () => {
      const first = await renderHook(() => useSharedQuery<number[]>('k', async () => [1]));
      const second = await renderHook(() => useSharedQuery<number[]>('k', async () => [1]));
      await act(() => first.result.current.refresh());
      await act(async () => first.result.current.mutate((prev) => [...(prev ?? []), 2]));
      expect(second.result.current.data).toEqual([1, 2]);
    });

    it('can set data before the first fetch, and a fetch still runs after', async () => {
      const fetcher = jest.fn().mockResolvedValue('server');
      const { result } = await renderHook(() => useSharedQuery<string>('k', fetcher));
      await act(async () => result.current.mutate(() => 'optimistic'));
      expect(result.current).toMatchObject({ data: 'optimistic', loading: false });
      await act(async () => result.current.revalidate());
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(result.current.data).toBe('server');
    });
  });

  describe('errors', () => {
    it('keeps the previous data and exposes the error, then clears it on success', async () => {
      const fetcher = jest.fn().mockResolvedValueOnce('good').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce('better');
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(() => result.current.refresh());
      await act(() => result.current.refresh());
      expect(result.current.data).toBe('good');
      expect(result.current.error).toEqual(new Error('offline'));
      expect(result.current.loading).toBe(false);
      await act(() => result.current.refresh());
      expect(result.current).toMatchObject({ data: 'better', error: null });
    });

    it('is not loading after a first fetch fails, but is while retrying', async () => {
      const { fetcher, calls } = controlled<string>();
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(async () => {
        void result.current.refresh();
      });
      expect(result.current.loading).toBe(true);
      await act(async () => calls[0].reject(new Error('offline')));
      expect(result.current).toMatchObject({ data: undefined, loading: false });
      expect(result.current.error).toBeTruthy();
      await act(async () => {
        void result.current.refresh();
      });
      expect(result.current.loading).toBe(true);
    });
  });

  describe('invalidate', () => {
    it('refetches matching entries that have a screen showing them, after a tick', async () => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      const a = jest.fn().mockResolvedValue('a');
      const b = jest.fn().mockResolvedValue('b');
      const first = await renderHook(() => useSharedQuery('trip:1:me', a));
      await renderHook(() => useSharedQuery('trips:me', b));
      await act(() => first.result.current.refresh());
      expect(a).toHaveBeenCalledTimes(1);

      invalidate('trip:1');
      expect(a).toHaveBeenCalledTimes(1);
      await act(async () => jest.advanceTimersByTime(1));
      expect(a).toHaveBeenCalledTimes(2);
      expect(b).not.toHaveBeenCalled();
    });

    it('shares the fetch with a refresh made right after the change', async () => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      const fetcher = jest.fn().mockResolvedValue('x');
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(() => result.current.refresh());
      fetcher.mockClear();

      invalidate('k');
      await act(() => result.current.refresh());
      await act(async () => jest.advanceTimersByTime(1));
      expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it('queues another run when a fetch that may predate the change is running', async () => {
      const { fetcher, calls } = controlled<string>();
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(async () => {
        void result.current.refresh();
      });
      invalidate('k');
      await act(async () => calls[0].resolve('old'));
      expect(fetcher).toHaveBeenCalledTimes(2);
      await act(async () => calls[1].resolve('new'));
      expect(result.current.data).toBe('new');
    });

    it('leaves entries nobody is showing for their next revalidate', async () => {
      const fetcher = jest.fn().mockResolvedValue('x');
      const { result, unmount } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(() => result.current.refresh());
      await unmount();
      invalidate('k');
      await settle();
      expect(fetcher).toHaveBeenCalledTimes(1);

      const again = await renderHook(() => useSharedQuery('k', fetcher));
      expect(again.result.current.data).toBe('x'); // shown at once
      await act(async () => again.result.current.revalidate());
      expect(fetcher).toHaveBeenCalledTimes(2); // but not trusted
    });

    it('with refetch: false only marks the entry stale', async () => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      const fetcher = jest.fn().mockResolvedValue('x');
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(() => result.current.refresh());
      invalidate('k', { refetch: false });
      await act(async () => jest.advanceTimersByTime(10));
      expect(fetcher).toHaveBeenCalledTimes(1);
      await act(async () => result.current.revalidate());
      expect(fetcher).toHaveBeenCalledTimes(2);
    });
  });

  describe('getQueryData / setQueryData', () => {
    it('reads and seeds the cache, counting seeded data as fresh', async () => {
      const fetcher = jest.fn().mockResolvedValue('server');
      const { result } = await renderHook(() => useSharedQuery<string>('k', fetcher));
      await act(async () => setQueryData('k', 'seeded'));
      expect(getQueryData('k')).toBe('seeded');
      expect(result.current).toMatchObject({ data: 'seeded', loading: false });
      await act(async () => result.current.revalidate());
      expect(fetcher).not.toHaveBeenCalled();
    });
  });

  describe('clearQueryCache', () => {
    it('empties the cache for mounted screens and forgets what a running fetch finds', async () => {
      const { fetcher, calls } = controlled<string>();
      const { result } = await renderHook(() => useSharedQuery('k', fetcher));
      await act(async () => {
        void result.current.refresh();
      });
      await act(async () => {
        await clearQueryCache();
      });
      await act(async () => calls[0].resolve('previous user'));
      expect(getQueryData('k')).toBeUndefined();
      expect(result.current.data).toBeUndefined();
    });
  });

  describe('persist', () => {
    const stored = (key: string) => AsyncStorage.getItem(storageKey(key)!);
    beforeEach(() => setCacheUser('u1'));

    it('shows saved data at once, still fetches, and saves what it fetched', async () => {
      await AsyncStorage.setItem(storageKey('trips:u1')!, JSON.stringify({ at: 1, d: ['old'] }));
      const fetcher = jest.fn().mockResolvedValue(['new']);
      const { result } = await renderHook(() => useSharedQuery<string[]>('trips:u1', fetcher, { persist: true }));
      await settle();
      expect(result.current).toMatchObject({ data: ['old'], loading: false });

      // Saved data is shown but never counts as fresh.
      await act(async () => result.current.revalidate());
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(result.current.data).toEqual(['new']);

      await act(async () => {
        await new Promise((r) => setTimeout(r, 600));
      });
      expect(JSON.parse((await stored('trips:u1'))!).d).toEqual(['new']);
    });

    it('does not let saved data overwrite a fetch that landed first', async () => {
      await AsyncStorage.setItem(storageKey('k')!, JSON.stringify({ at: 1, d: 'old' }));
      const fetcher = jest.fn().mockResolvedValue('new');
      const { result } = await renderHook(() => useSharedQuery<string>('k', fetcher, { persist: true }));
      await act(() => result.current.refresh());
      await settle();
      expect(result.current.data).toBe('new');
    });

    it('round-trips Maps through serialize and deserialize', async () => {
      const options = {
        persist: true,
        serialize: (m: Map<string, number>) => [...m],
        deserialize: (raw: unknown) => new Map(raw as [string, number][]),
      };
      const first = await renderHook(() => useSharedQuery('m', async () => new Map([['a', 1]]), options));
      await act(() => first.result.current.refresh());
      await act(async () => {
        await new Promise((r) => setTimeout(r, 600));
      });
      await first.unmount();

      // A new launch: the in-memory cache is gone, the disk copy isn't.
      const data = (await stored('m'))!;
      await clearQueryCache();
      await AsyncStorage.setItem(storageKey('m')!, data);
      const second = await renderHook(() => useSharedQuery('m', async () => new Map(), options));
      await settle();
      expect(second.result.current.data).toEqual(new Map([['a', 1]]));
    });

    it('is wiped by clearQueryCache, and an earlier save does not come back', async () => {
      const { result } = await renderHook(() => useSharedQuery('k', async () => 'mine', { persist: true }));
      await act(() => result.current.refresh()); // save pending
      await act(async () => {
        await clearQueryCache();
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 600));
      });
      expect(await stored('k')).toBeNull();
      expect(await AsyncStorage.getAllKeys()).toEqual([]);
    });

    it('ignores corrupt saved data and storage failures', async () => {
      await AsyncStorage.setItem(storageKey('k')!, '{not json');
      // Once, not mockRestore(): the storage mock's functions are jest.fn()s, and restoring one wipes its implementation.
      jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
      const { result } = await renderHook(() => useSharedQuery('k', async () => 'ok', { persist: true }));
      await settle();
      expect(result.current.data).toBeUndefined();
      await act(() => result.current.refresh());
      await act(async () => {
        await new Promise((r) => setTimeout(r, 600));
      });
      expect(result.current).toMatchObject({ data: 'ok', error: null });
    });

    it('saves and reads nothing while signed out', async () => {
      const theirs = storageKey('k')!;
      await AsyncStorage.setItem(theirs, JSON.stringify({ at: 1, d: 'theirs' }));
      setCacheUser(null);
      expect(storageKey('k')).toBeNull();
      const { result } = await renderHook(() => useSharedQuery('k', async () => 'anon', { persist: true }));
      await settle();
      expect(result.current.data).toBeUndefined();
      await act(() => result.current.refresh());
      await act(async () => {
        await new Promise((r) => setTimeout(r, 600));
      });
      // Only what was there before: nothing written for nobody.
      expect(await AsyncStorage.getAllKeys()).toEqual([theirs]);
    });

    it("never shows one user another user's saved data", async () => {
      await AsyncStorage.setItem(storageKey('k')!, JSON.stringify({ at: 1, d: 'u1 data' }));
      setCacheUser('u2');
      const { result } = await renderHook(() => useSharedQuery('k', async () => 'u2 data', { persist: true }));
      await settle();
      expect(result.current.data).toBeUndefined();
    });

    it('removes saves from before data was filed per user, and keeps the rest', async () => {
      setCacheUser(null);
      await AsyncStorage.multiSet([
        [STORAGE_PREFIX + 'trips:u1', '{}'],
        [STORAGE_PREFIX + 'u1/trips:u1', '{}'],
        ['huddle.theme', 'dark'],
      ]);
      setCacheUser('u1');
      await settle();
      expect([...(await AsyncStorage.getAllKeys())].sort()).toEqual(['huddle.cache.v1.u1/trips:u1', 'huddle.theme']);
    });

    it('drops what is in memory when another user signs straight in', async () => {
      setQueryData('k', 'u1 data');
      setCacheUser('u1'); // same user (a token refresh): kept
      expect(getQueryData('k')).toBe('u1 data');
      setCacheUser('u2');
      expect(getQueryData('k')).toBeUndefined();
    });

    it('leaves clearQueryCache working when storage throws', async () => {
      jest.spyOn(AsyncStorage, 'getAllKeys').mockRejectedValueOnce(new Error('nope'));
      await expect(clearQueryCache()).resolves.toBeUndefined();
    });
  });
});
