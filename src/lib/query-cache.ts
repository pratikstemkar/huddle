/**
 * A small shared stale-while-revalidate store, so every screen that shows the same data reads one copy.
 *
 * - One module-level entry per string key. `useSharedQuery` subscribes to it with `useSyncExternalStore`,
 *   so screens that stay mounted (tabs) and screens opened later show the cached data at once.
 * - Nothing fetches on mount. Callers drive it: `revalidate()` on focus (fetches only when the data is
 *   older than `staleMs`), `refresh()` after a mutation (always fetches).
 * - Only one fetch per key runs at a time. A `refresh()` during a fetch queues exactly one more run after
 *   it, so a refresh after a mutation always sees post-mutation data, and its promise waits for that run.
 * - A failed fetch keeps the previous data and exposes the error.
 * - `persist: true` also keeps the data in AsyncStorage, so a cold start shows last time's data while the
 *   network answers. Saved data is filed under the signed-in user (`setCacheUser`), so one user never reads
 *   another's, and nothing is saved or read while signed out. `clearQueryCache()` on sign-out wipes it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

export type QueryOptions<T> = {
  /** How long fetched data counts as fresh for `revalidate()`. Default 30 seconds. */
  staleMs?: number;
  /** Keep the data in AsyncStorage across launches, filed under the signed-in user (see `setCacheUser`). */
  persist?: boolean;
  /** Turns the data into something `JSON.stringify` keeps (Maps, Sets). Default: as is. */
  serialize?: (data: T) => unknown;
  /** The reverse of `serialize`. */
  deserialize?: (stored: unknown) => T;
};

export type SharedQuery<T> = {
  data: T | undefined;
  error: unknown | null;
  /** True only while there is no data yet and a fetch is pending or hasn't started. */
  loading: boolean;
  /** Fetches now (queued behind a running fetch). Never rejects; failures land in `error`. */
  refresh: () => Promise<void>;
  /** Fetches only if there's no fresh data. Fire and forget. */
  revalidate: () => void;
  /** Changes the cached data in place (optimistic updates) without counting as a fetch. */
  mutate: (updater: (prev: T | undefined) => T | undefined) => void;
};

export const DEFAULT_STALE_MS = 30_000;
export const STORAGE_PREFIX = 'huddle.cache.v1.';
const PERSIST_DELAY_MS = 400;

/** Key prefix of the home trip list (`trips:<userId>`), shared so anything that adds or removes a trip can invalidate it. */
export const TRIPS_KEY = 'trips:';

type Snapshot = { data: unknown; error: unknown | null; settled: boolean; pending: boolean };

type Entry = {
  data: unknown;
  error: unknown | null;
  /** A fetch has finished (well or badly). */
  settled: boolean;
  /** When the last fetch succeeded; 0 for never (hydrated data counts as never). */
  fetchedAt: number;
  /** Bumped by `invalidate`; data fetched by a run that began before it is out of date. */
  staleGen: number;
  stale: boolean;
  inflight: Promise<void> | null;
  again: boolean;
  fetcher: (() => Promise<unknown>) | null;
  opts: QueryOptions<any>;
  hydrating: boolean;
  persistTimer: ReturnType<typeof setTimeout> | undefined;
  snap: Snapshot;
};

const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
let generation = 0;
let invalidations = 0;
/** Whose data is saved and read back from AsyncStorage; null while signed out (nothing is). */
let cacheUser: string | null = null;

/** Where `key`'s data is saved for the signed-in user, or null while signed out. */
export function storageKey(key: string) {
  return cacheUser ? `${STORAGE_PREFIX}${cacheUser}/${key}` : null;
}

const EMPTY: Snapshot = { data: undefined, error: null, settled: false, pending: false };

function getEntry(key: string): Entry {
  let e = entries.get(key);
  if (!e) {
    e = {
      data: undefined,
      error: null,
      settled: false,
      fetchedAt: 0,
      staleGen: 0,
      stale: false,
      inflight: null,
      again: false,
      fetcher: null,
      opts: {},
      hydrating: false,
      persistTimer: undefined,
      snap: EMPTY,
    };
    entries.set(key, e);
  }
  return e;
}

/** Publishes the entry's current state to its subscribers. */
function commit(key: string, e: Entry) {
  if (entries.get(key) !== e) return; // cleared while fetching
  e.snap = { data: e.data, error: e.error, settled: e.settled, pending: e.inflight !== null };
  for (const l of [...(listeners.get(key) ?? [])]) l();
}

function subscribe(key: string, listener: () => void) {
  let set = listeners.get(key);
  if (!set) listeners.set(key, (set = new Set()));
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0 && listeners.get(key) === set) listeners.delete(key);
  };
}

function hasSubscribers(key: string) {
  return (listeners.get(key)?.size ?? 0) > 0;
}

// -- Persistence (every storage call is best effort) ----------------------------------------------

function schedulePersist(key: string, e: Entry) {
  if (!e.opts.persist || e.data === undefined) return;
  const target = storageKey(key);
  if (!target) return;
  clearTimeout(e.persistTimer);
  const gen = generation;
  e.persistTimer = setTimeout(() => {
    e.persistTimer = undefined;
    // Cleared (sign-out) since this was scheduled: never write the old user's data back.
    if (gen !== generation || entries.get(key) !== e || e.data === undefined) return;
    try {
      const d = e.opts.serialize ? e.opts.serialize(e.data) : e.data;
      AsyncStorage.setItem(target, JSON.stringify({ at: Date.now(), d })).catch(() => {});
    } catch {
      // Unserialisable data: skip persisting.
    }
  }, PERSIST_DELAY_MS);
}

async function hydrate(key: string, opts: QueryOptions<any>) {
  const e = getEntry(key);
  const source = storageKey(key);
  if (!source || e.hydrating || e.settled || e.data !== undefined) return;
  e.hydrating = true;
  const gen = generation;
  try {
    const raw = await AsyncStorage.getItem(source);
    if (!raw || gen !== generation || entries.get(key) !== e) return;
    // A fetch (or an optimistic edit) got there first: fresher than what's on disk.
    if (e.settled || e.data !== undefined) return;
    const stored = JSON.parse(raw) as { d?: unknown };
    if (stored.d === undefined) return;
    // Hydrated data is shown but never counts as fresh (`fetchedAt` stays 0), so a fetch still runs.
    e.data = opts.deserialize ? opts.deserialize(stored.d) : stored.d;
    commit(key, e);
  } catch {
    // Missing, corrupt or from an incompatible build: behave as if there was nothing.
  }
}

// -- Fetching ---------------------------------------------------------------------------------------

async function fetchOnce(key: string, e: Entry) {
  const fetcher = e.fetcher;
  if (!fetcher) return;
  const gen = e.staleGen;
  try {
    const data = await fetcher();
    if (entries.get(key) !== e) return;
    e.data = data;
    e.error = null;
    e.fetchedAt = Date.now();
    e.stale = e.staleGen > gen;
    e.settled = true;
    schedulePersist(key, e);
  } catch (error) {
    if (entries.get(key) !== e) return;
    // Stale data is better than none: keep it and say what went wrong.
    e.error = error ?? new Error('Fetch failed');
    e.settled = true;
  }
  commit(key, e);
}

function begin(key: string, e: Entry): Promise<void> {
  e.inflight = (async () => {
    try {
      do {
        e.again = false;
        await fetchOnce(key, e);
      } while (e.again && entries.get(key) === e);
    } finally {
      e.inflight = null;
      commit(key, e);
    }
  })();
  commit(key, e);
  return e.inflight;
}

/** Forces a fetch; if one is running, queues one more run after it and resolves when that has landed. */
function refreshKey(key: string, fetcher: () => Promise<unknown>, opts: QueryOptions<any>): Promise<void> {
  const e = getEntry(key);
  e.fetcher = fetcher;
  e.opts = opts;
  if (e.inflight) {
    e.again = true;
    return e.inflight;
  }
  return begin(key, e);
}

function revalidateKey(key: string, fetcher: () => Promise<unknown>, opts: QueryOptions<any>) {
  const e = getEntry(key);
  e.fetcher = fetcher;
  e.opts = opts;
  if (e.inflight) return;
  const staleMs = opts.staleMs ?? DEFAULT_STALE_MS;
  if (e.fetchedAt === 0 || e.stale || Date.now() - e.fetchedAt > staleMs) begin(key, e).catch(() => {});
}

function setData(key: string, e: Entry, data: unknown, fresh: boolean) {
  e.data = data;
  if (fresh) {
    e.fetchedAt = Date.now();
    e.error = null;
    e.settled = true;
  }
  schedulePersist(key, e);
  commit(key, e);
}

// -- Public API -------------------------------------------------------------------------------------

/** What's cached under `key`, or undefined. */
export function getQueryData<T>(key: string): T | undefined {
  return entries.get(key)?.data as T | undefined;
}

/** Puts `data` in the cache as if it had just been fetched. */
export function setQueryData<T>(key: string, data: T) {
  setData(key, getEntry(key), data, true);
}

/**
 * Marks every entry whose key starts with `prefix` out of date. Those with a screen showing them fetch again
 * right away (after a tick, so a `refresh()` the caller makes next shares the fetch); the rest fetch next
 * time they're revalidated. Pass `{ refetch: false }` to leave even those to their next `revalidate()`
 * (for a list that sits behind the screen making the change and reloads when you come back to it).
 */
export function invalidate(prefix: string, opts: { refetch?: boolean } = {}) {
  for (const [key, e] of entries) {
    if (!key.startsWith(prefix)) continue;
    e.staleGen = ++invalidations;
    e.stale = true;
    if (e.inflight) e.again = true; // what it's fetching may predate the change
    else if (opts.refetch !== false && hasSubscribers(key) && e.fetcher) {
      setTimeout(() => {
        if (entries.get(key) === e && e.stale && !e.inflight && hasSubscribers(key)) begin(key, e).catch(() => {});
      }, 0);
    }
  }
}

/** Empties the in-memory cache and cancels pending saves; screens showing data fall back to nothing. */
function dropMemory() {
  generation++;
  const keys = [...listeners.keys()];
  for (const e of entries.values()) clearTimeout(e.persistTimer);
  entries.clear();
  for (const key of keys) for (const l of [...(listeners.get(key) ?? [])]) l();
}

/**
 * Says whose data to save and read back (null: signed out, nothing is). Call it before the signed-in screens
 * mount, so they find last launch's data. Switching straight to another user also drops what's in memory.
 */
export function setCacheUser(userId: string | null) {
  if (userId === cacheUser) return;
  if (cacheUser && userId) dropMemory();
  cacheUser = userId;
  if (userId) dropUnfiledSaves().catch(() => {});
}

/** Saves from builds before data was filed per user (`<prefix><key>`, no `<user>/`): unreadable now, so remove them. */
async function dropUnfiledSaves() {
  const old = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(STORAGE_PREFIX) && !k.slice(STORAGE_PREFIX.length).includes('/'));
  if (old.length) await AsyncStorage.multiRemove(old);
}

/** Drops everything cached, in memory and on disk. Call it on sign-out so the next user sees none of it. */
export async function clearQueryCache() {
  dropMemory();
  try {
    const stored = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(STORAGE_PREFIX));
    if (stored.length) await AsyncStorage.multiRemove(stored);
  } catch {
    // Nothing more to do.
  }
}

/**
 * Reads the shared data for `key` (null: nothing to read). `fetcher` must throw when it fails, and must only
 * depend on what's in `key`. Nothing is fetched until `refresh()` or `revalidate()` is called.
 */
export function useSharedQuery<T>(key: string | null, fetcher: () => Promise<T>, opts?: QueryOptions<T>): SharedQuery<T> {
  const latest = useRef({ fetcher, opts });
  useEffect(() => {
    latest.current = { fetcher, opts };
  });
  const persist = !!opts?.persist;

  const sub = useCallback((cb: () => void) => (key ? subscribe(key, cb) : () => {}), [key]);
  const snapshot = useCallback(() => (key ? getEntry(key).snap : EMPTY), [key]);
  const snap = useSyncExternalStore(sub, snapshot, snapshot);

  useEffect(() => {
    if (key && persist) hydrate(key, latest.current.opts ?? {}).catch(() => {});
  }, [key, persist]);

  const refresh = useCallback(async () => {
    if (!key) return;
    await refreshKey(key, latest.current.fetcher, latest.current.opts ?? {});
  }, [key]);

  const revalidate = useCallback(() => {
    if (key) revalidateKey(key, latest.current.fetcher, latest.current.opts ?? {});
  }, [key]);

  const mutate = useCallback(
    (updater: (prev: T | undefined) => T | undefined) => {
      if (!key) return;
      const e = getEntry(key);
      setData(key, e, updater(e.data as T | undefined), false);
    },
    [key],
  );

  return {
    data: snap.data as T | undefined,
    error: snap.error,
    loading: key !== null && snap.data === undefined && (snap.pending || !snap.settled),
    refresh,
    revalidate,
    mutate,
  };
}
