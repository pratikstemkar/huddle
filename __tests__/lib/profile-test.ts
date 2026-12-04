import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { updateProfile, useMyProfile } from '@/lib/profile';
import { setCacheUser, storageKey } from '@/lib/query-cache';
import { queriesFor, queueResult } from '../../test-utils/supabase-mock';

describe('useMyProfile', () => {
  it('loads my profile row', async () => {
    const row = { id: 'me', display_name: 'Aarav', avatar_url: null, avatar_color: 'iris' };
    queueResult('profiles', { data: row });
    const { result } = await renderHook(() => useMyProfile('me'));
    expect(result.current.loading).toBe(true);
    await act(() => result.current.refresh());
    expect(result.current).toMatchObject({ loading: false, error: null, profile: row });
    expect(queriesFor('profiles')[0].ops).toEqual([
      ['select', ['id, display_name, avatar_url, avatar_color']],
      ['eq', ['id', 'me']],
      ['maybeSingle', []],
    ]);
  });

  it('reports an error and keeps the last profile', async () => {
    queueResult('profiles', { data: { id: 'me', display_name: 'A' } }, { error: { message: 'offline' } });
    const { result } = await renderHook(() => useMyProfile('me'));
    await act(() => result.current.refresh());
    await act(() => result.current.refresh());
    expect(result.current.error).toBe("Couldn't load your profile. Check your connection and try again.");
    expect(result.current.profile).toMatchObject({ display_name: 'A' });
  });

  it('shows the cached profile at once on another mount and keeps it between launches', async () => {
    setCacheUser('me');
    const row = { id: 'me', display_name: 'Aarav', avatar_url: null, avatar_color: 'iris' };
    queueResult('profiles', { data: row });
    const first = await renderHook(() => useMyProfile('me'));
    await act(() => first.result.current.refresh());
    const second = await renderHook(() => useMyProfile('me'));
    expect(second.result.current).toMatchObject({ loading: false, profile: row });
    second.result.current.revalidate();
    expect(queriesFor('profiles')).toHaveLength(1);
    await waitFor(async () => expect(await AsyncStorage.getItem(storageKey('profile:me')!)).toContain('Aarav'));
  });

  it('keeps the last profile when the row comes back empty', async () => {
    queueResult('profiles', { data: { id: 'me', display_name: 'A' } }, { data: null });
    const { result } = await renderHook(() => useMyProfile('me'));
    await act(() => result.current.refresh());
    await act(() => result.current.refresh());
    expect(result.current.profile).toMatchObject({ display_name: 'A' });
  });

  it('skips the query when signed out', async () => {
    const { result } = await renderHook(() => useMyProfile(undefined));
    await act(() => result.current.refresh());
    expect(result.current.loading).toBe(false);
    expect(queriesFor('profiles')).toEqual([]);
  });
});

describe('updateProfile', () => {
  it('updates my row', async () => {
    queueResult('profiles', { data: [{ id: 'me' }] });
    await updateProfile('me', { display_name: 'Ravi', avatar_color: 'mint' });
    expect(queriesFor('profiles')[0].ops).toEqual([
      ['update', [{ display_name: 'Ravi', avatar_color: 'mint' }]],
      ['eq', ['id', 'me']],
      ['select', ['id']],
    ]);
  });

  it('throws when RLS updated nothing', async () => {
    queueResult('profiles', { data: [] });
    await expect(updateProfile('me', { display_name: 'R' })).rejects.toThrow('Not updated');
  });

  it('throws the database error', async () => {
    queueResult('profiles', { error: { message: 'too long' } });
    await expect(updateProfile('me', { display_name: 'R' })).rejects.toEqual({ message: 'too long' });
  });
});

describe('updateProfile refreshes what is on screen', () => {
  it('refetches a mounted profile after saving', async () => {
    queueResult('profiles', { data: { id: 'me', display_name: 'Old' } }, { data: [{ id: 'me' }] }, { data: { id: 'me', display_name: 'New' } });
    const { result } = await renderHook(() => useMyProfile('me'));
    await act(() => result.current.refresh());
    await act(() => updateProfile('me', { display_name: 'New' }));
    await waitFor(() => expect(result.current.profile).toMatchObject({ display_name: 'New' }));
  });
});
