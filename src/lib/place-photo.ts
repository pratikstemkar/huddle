import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { signedCache, signing } from './signed-url-cache';
import { supabase } from './supabase';

/** Every place photo is stored at this size, so cards and covers always crop the same way. */
export const PHOTO_WIDTH = 1600;
export const PHOTO_HEIGHT = 900;
const PHOTO_QUALITY = 0.75;
export const PHOTO_BUCKET = 'place-photos';
/** The trip album's bucket (see trip-photos.ts). Defined here so trip deletion can clear both. */
export const ALBUM_BUCKET = 'trip-photos';
/**
 * How long a signed photo link works. Links are cached in memory and reused until they're close to expiring
 * (see `signPhotos`), so the same photo keeps the same URL and the browser's image cache stays warm.
 */
const SIGNED_URL_SECONDS = 6 * 60 * 60;
/** A cached link with less than this left is signed again, so a photo never fails to load mid-view. */
const SIGNED_URL_MARGIN_MS = 10 * 60 * 1000;

export type PreparedPhoto = { uri: string; width: number; height: number };

/** The largest centred 16:9 rectangle that fits inside a `width` x `height` image. */
export function cropRect(width: number, height: number) {
  const target = PHOTO_WIDTH / PHOTO_HEIGHT;
  if (width / height > target) {
    const w = Math.round(height * target);
    return { originX: Math.floor((width - w) / 2), originY: 0, width: w, height };
  }
  const h = Math.round(width / target);
  return { originX: 0, originY: Math.floor((height - h) / 2), width, height: h };
}

/**
 * Lets the person choose a photo from their library or take one. Returns null if they cancel, or
 * throws `PhotoPermissionError` when the camera isn't allowed.
 */
export async function pickPhoto(from: 'library' | 'camera'): Promise<string | null> {
  if (from === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new PhotoPermissionError();
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
  const result = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.length) return null;
  return result.assets[0].uri;
}

export class PhotoPermissionError extends Error {
  constructor() {
    super('Camera permission denied');
  }
}

/** Crops the middle 16:9 of a photo and resizes it to 1600x900 JPEG. Runs off the JS thread. */
export async function preparePhoto(uri: string): Promise<PreparedPhoto> {
  // Decoding first gives the real size after EXIF rotation; the picker's width/height can be 0 or unrotated.
  const original = await ImageManipulator.manipulate(uri).renderAsync();
  const rendered = await ImageManipulator.manipulate(original)
    .crop(cropRect(original.width, original.height))
    .resize({ width: PHOTO_WIDTH, height: PHOTO_HEIGHT })
    .renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

export function photoPath(tripId: string, destinationId: string) {
  return `${tripId}/${destinationId}.jpg`;
}

/** The bytes of a local photo, ready to upload. */
export async function readBytes(uri: string): Promise<ArrayBuffer> {
  if (Platform.OS === 'web') return (await fetch(uri)).arrayBuffer();
  return new File(uri).arrayBuffer();
}

/** Uploads a prepared photo and returns its path in the bucket. */
export async function uploadPhoto(tripId: string, destinationId: string, uri: string): Promise<string> {
  const path = photoPath(tripId, destinationId);
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, await readBytes(uri), { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  forgetSigned(PHOTO_BUCKET, [path]);
  return path;
}

/** Removes photos from a bucket. Best effort: a leftover photo is only visible to the trip's members. */
export async function removePhotos(paths: string[], bucket = PHOTO_BUCKET) {
  if (!paths.length) return;
  forgetSigned(bucket, paths);
  await supabase.storage.from(bucket).remove(paths);
}

/** Storage lists and removes at most this many objects per call. */
const STORAGE_PAGE = 1000;

/**
 * Removes every file in a trip's folder of one bucket, including ones left by an upload that failed to
 * save. Throws if the files can't be listed or removed, so the caller can stop instead of stranding them.
 */
export async function removeTripFolder(bucketName: string, tripId: string) {
  forgetSignedFolder(bucketName, tripId);
  const bucket = supabase.storage.from(bucketName);
  const paths: string[] = [];
  for (let offset = 0; ; offset += STORAGE_PAGE) {
    const { data, error } = await bucket.list(tripId, { limit: STORAGE_PAGE, offset });
    if (error) throw error;
    paths.push(...(data ?? []).map((f) => `${tripId}/${f.name}`));
    if (!data || data.length < STORAGE_PAGE) break;
  }
  for (let i = 0; i < paths.length; i += STORAGE_PAGE) {
    const { error } = await bucket.remove(paths.slice(i, i + STORAGE_PAGE));
    if (error) throw error;
  }
}

/**
 * Removes a trip's place photos and its album. Call it before deleting the trip: once the trip is gone,
 * nobody is a member and its files can't be reached. Throws if anything can't be removed.
 */
export async function removeTripPhotos(tripId: string) {
  await removeTripFolder(PHOTO_BUCKET, tripId);
  await removeTripFolder(ALBUM_BUCKET, tripId);
}

// --- Signed links -----------------------------------------------------------------------------------
// Signing is a network call and mints a new URL each time, which makes the browser re-download an image it
// already has. So links are kept for the session, reused until they near expiry, and signed in one batch.

/** Past this many cached links, expired ones are dropped on the next sign. */
const SIGNED_CACHE_LIMIT = 500;

const signedKey = (bucket: string, path: string) => `${bucket}/${path}`;

function forgetSigned(bucket: string, paths: string[]) {
  for (const path of paths) {
    const key = signedKey(bucket, path);
    signedCache.delete(key);
    signing.delete(key);
  }
}

function forgetSignedFolder(bucket: string, tripId: string) {
  const prefix = signedKey(bucket, `${tripId}/`);
  for (const map of [signedCache, signing] as Map<string, unknown>[]) {
    for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
  }
}

export { clearSignedPhotoCache } from './signed-url-cache';

/**
 * Links for photos in a bucket, by path. Paths that can't be signed are left out. Links are cached, so
 * photos seen before come back with the same URL and no network call; only the missing ones are signed,
 * together in one request.
 */
export async function signPhotos(paths: (string | null | undefined)[], bucket = PHOTO_BUCKET): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
  const urls = new Map<string, string>();
  const waiting: Promise<void>[] = [];
  const missing: string[] = [];
  const now = Date.now();
  for (const path of unique) {
    const key = signedKey(bucket, path);
    const cached = signedCache.get(key);
    if (cached && cached.expiresAt - now > SIGNED_URL_MARGIN_MS) {
      urls.set(path, cached.url);
      continue;
    }
    const inFlight = signing.get(key);
    if (inFlight) {
      waiting.push(
        inFlight.then((url) => {
          if (url) urls.set(path, url);
        }),
      );
    } else {
      missing.push(path);
    }
  }
  if (missing.length) {
    const request = supabase.storage
      .from(bucket)
      .createSignedUrls(missing, SIGNED_URL_SECONDS)
      .then(({ data, error }) => {
        const signed = new Map<string, string>();
        if (error || !data) return signed;
        for (const row of data) if (row.path && row.signedUrl) signed.set(row.path, row.signedUrl);
        return signed;
      });
    for (const path of missing) {
      const key = signedKey(bucket, path);
      const one = request.then((signed) => {
        const url = signed.get(path) ?? null;
        // Skip the write if the file was removed while we were signing it.
        if (url && signing.get(key) === one) {
          if (signedCache.size >= SIGNED_CACHE_LIMIT) {
            for (const [k, v] of signedCache) if (v.expiresAt <= Date.now()) signedCache.delete(k);
          }
          signedCache.set(key, { url, expiresAt: now + SIGNED_URL_SECONDS * 1000 });
        }
        return url;
      });
      const cleanup = () => {
        if (signing.get(key) === one) signing.delete(key);
      };
      one.then(cleanup, cleanup);
      signing.set(key, one);
      waiting.push(
        one.then((url) => {
          if (url) urls.set(path, url);
        }),
      );
    }
  }
  await Promise.all(waiting);
  return urls;
}

// --- Copies on the device ---------------------------------------------------------------------------
// Native only (web has no file system; the browser cache does this job there). Laid out as
//   <documents>/huddle/trips/<trip_id>/places/<destination_id>.jpg
// so a whole trip's photos can be cleared together.

const canStoreLocally = () => Platform.OS !== 'web';

function huddleDir() {
  return new Directory(Paths.document, 'huddle');
}

function tripDir(tripId: string) {
  return new Directory(huddleDir(), 'trips', tripId);
}

function localFile(tripId: string, destinationId: string) {
  return new File(tripDir(tripId), 'places', `${destinationId}.jpg`);
}

/** The device copy of a place's photo, if there is one. */
export function localPhotoUri(tripId: string, destinationId: string): string | null {
  if (!canStoreLocally()) return null;
  try {
    const file = localFile(tripId, destinationId);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}

/** Copies a photo into the Huddle folder on the device. Never throws: the upload is what matters. */
export function keepLocalCopy(tripId: string, destinationId: string, uri: string) {
  if (!canStoreLocally()) return;
  try {
    const target = localFile(tripId, destinationId);
    target.parentDirectory.create({ intermediates: true, idempotent: true });
    new File(uri).copy(target);
  } catch {
    // Out of space or similar; the photo still loads from Supabase.
  }
}

const downloading = new Set<string>();

/** Saves another member's photo into the Huddle folder in the background, once. */
export async function downloadLocalCopy(tripId: string, destinationId: string, url: string) {
  if (!canStoreLocally() || downloading.has(destinationId) || localPhotoUri(tripId, destinationId)) return;
  downloading.add(destinationId);
  try {
    const target = localFile(tripId, destinationId);
    target.parentDirectory.create({ intermediates: true, idempotent: true });
    await File.downloadFileAsync(url, target);
  } catch {
    // Offline or the link expired; try again next time the photo is shown.
  } finally {
    downloading.delete(destinationId);
  }
}

export function deleteLocalCopy(tripId: string, destinationId: string) {
  if (!canStoreLocally()) return;
  try {
    const file = localFile(tripId, destinationId);
    if (file.exists) file.delete();
  } catch {
    // Nothing to clean up.
  }
}

/** Removes every photo kept for a trip, e.g. after leaving or deleting it. */
export function deleteLocalTrip(tripId: string) {
  forgetSignedFolder(PHOTO_BUCKET, tripId);
  forgetSignedFolder(ALBUM_BUCKET, tripId);
  if (!canStoreLocally()) return;
  try {
    const dir = tripDir(tripId);
    if (dir.exists) dir.delete();
  } catch {
    // Nothing to clean up.
  }
}
