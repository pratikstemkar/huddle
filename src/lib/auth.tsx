import type { Session } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import { makeRedirectUri } from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { posthog } from '@/config/posthog';

import { DEV_PASSWORD, devAuthEnabled } from './dev-auth';
import { unregisterPush } from './notifications';
import { exchangeOAuthCode, OAUTH_CALLBACK_PATH, oauthCode } from './oauth-callback';
import { clearQueryCache, setCacheUser } from './query-cache';
import { clearSignedPhotoCache } from './signed-url-cache';
import { supabase } from './supabase';

WebBrowser.maybeCompleteAuthSession();

type AuthContextValue = {
  session: Session | null;
  /** True until the stored session has been read on launch. */
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  signInAsDevUser: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function signInWithGoogle() {
  if (Platform.OS === 'web') {
    // Full-page redirect; supabase-js picks the session up from the URL on return.
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) throw error;
    return;
  }

  // Native: open Google in an in-app browser and catch the redirect back to the app.
  const redirectTo = makeRedirectUri({ path: OAUTH_CALLBACK_PATH });
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw error;

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return; // user cancelled

  const code = oauthCode(result.url);
  if (!code) throw new Error("Google didn't return a sign-in code. Try again.");
  await exchangeOAuthCode(code);
}

async function signInWithApple() {
  if (Platform.OS !== 'ios') throw new Error('Sign in with Apple is only available on iPhone.');
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
    if (!credential.identityToken) throw new Error("Apple didn't return a token. Try again.");
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken });
    if (error) throw error;

    // Apple only shares the name on the very first sign-in, so save it now.
    const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ');
    // The profile row was created before we knew it, so update that too (it's what trip-mates see).
    if (name) {
      const { data } = await supabase.auth.updateUser({ data: { full_name: name } });
      const id = data?.user?.id;
      if (id) await supabase.from('profiles').update({ display_name: name.slice(0, 40) }).eq('id', id);
    }
  } catch (e: any) {
    if (e?.code === 'ERR_REQUEST_CANCELED') return;
    throw e;
  }
}

async function signInAsDevUser(email: string) {
  if (!devAuthEnabled) throw new Error('Developer sign-in is turned off.');
  const { error } = await supabase.auth.signInWithPassword({ email, password: DEV_PASSWORD });
  if (error) throw error;
}

function identifySession(session: Session) {
  const metadata = session.user.user_metadata ?? {};
  const name = typeof metadata.full_name === 'string' ? metadata.full_name : typeof metadata.name === 'string' ? metadata.name : undefined;

  posthog?.identify(session.user.id, {
    ...(session.user.email ? { email: session.user.email } : {}),
    ...(name ? { name } : {}),
  });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const identifiedUserId = useRef<string | null>(null);

  useEffect(() => {
    const identifyOnce = (next: Session) => {
      if (identifiedUserId.current === next.user.id) return;
      identifySession(next);
      identifiedUserId.current = next.user.id;
    };

    supabase.auth
      .getSession()
      .then(({ data }) => {
        // Before the signed-in screens mount, so they read this user's saved data.
        setCacheUser(data.session?.user.id ?? null);
        setSession(data.session);
        if (data.session) identifyOnce(data.session);
      })
      .finally(() => setLoading(false));

    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setCacheUser(next?.user.id ?? null);
      setSession(next);
      if (event === 'SIGNED_OUT') {
        posthog?.reset();
        identifiedUserId.current = null;
        // Whoever signs in next on this device must never see this user's cached trips.
        clearQueryCache();
        clearSignedPhotoCache();
      } else if (next) {
        identifyOnce(next);
      }
    });

    return () => data.subscription.unsubscribe();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      loading,
      signInWithGoogle,
      signInWithApple,
      signInAsDevUser,
      signOut: async () => {
        await unregisterPush();
        await supabase.auth.signOut();
      },
    }),
    [session, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

export function displayName(session: Session | null) {
  const meta = session?.user.user_metadata ?? {};
  return (meta.full_name || meta.name || session?.user.email?.split('@')[0] || 'Traveller') as string;
}
