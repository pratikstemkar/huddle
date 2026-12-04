// The signed photo link cache lives apart from place-photo.ts so it can be cleared (on sign-out, and between
// tests) without importing the Supabase client.

export type Signed = { url: string; expiresAt: number };
export const signedCache = new Map<string, Signed>();
/** Paths being signed right now, so two callers asking for the same photo share one request. */
export const signing = new Map<string, Promise<string | null>>();

/** Empties the signed link cache. For tests, and for sign-out. */
export function clearSignedPhotoCache() {
  signedCache.clear();
  signing.clear();
}
