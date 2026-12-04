import type { TripColor } from '@/theme/tokens';
import { getQueryData, invalidate, useSharedQuery } from './query-cache';
import { supabase } from './supabase';

export type Profile = {
  id: string;
  display_name: string;
  avatar_url: string | null;
  avatar_color: TripColor | null;
};

export const MAX_NAME = 40;

const profileKey = (userId: string) => `profile:${userId}`;

/**
 * Loads my own profile row. `profile` stays null until loaded (or if the row is missing). Shared and cached, and
 * kept between launches so the home screen has my name and avatar at once; nothing loads until a caller runs
 * `revalidate()` (fetches only when over 30s old) or `refresh()`.
 */
export function useMyProfile(userId: string | undefined) {
  const key = userId ? profileKey(userId) : null;
  const { data, loading, error, refresh, revalidate } = useSharedQuery<Profile | null>(
    key,
    async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, display_name, avatar_url, avatar_color')
        .eq('id', userId!)
        .maybeSingle();
      if (error) throw error;
      // No row (yet): keep showing the last one we had.
      return (data as Profile | null) ?? getQueryData<Profile | null>(key!) ?? null;
    },
    { persist: true },
  );
  return {
    profile: data ?? null,
    loading,
    error: error ? "Couldn't load your profile. Check your connection and try again." : null,
    refresh,
    revalidate,
  };
}

/** Updates my name, photo and avatar colour. RLS only lets you edit your own row. */
export async function updateProfile(userId: string, patch: Partial<Pick<Profile, 'display_name' | 'avatar_url' | 'avatar_color'>>) {
  const { data, error } = await supabase.from('profiles').update(patch).eq('id', userId).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Not updated');
  invalidate(profileKey(userId));
}
