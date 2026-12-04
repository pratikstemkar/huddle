import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import {
  clearSignedPhotoCache,
  cropRect,
  deleteLocalCopy,
  deleteLocalTrip,
  downloadLocalCopy,
  keepLocalCopy,
  localPhotoUri,
  PhotoPermissionError,
  pickPhoto,
  preparePhoto,
  removePhotos,
  removeTripFolder,
  removeTripPhotos,
  signPhotos,
  uploadPhoto,
} from '@/lib/place-photo';
import { photoState } from '../../test-utils/photo-mocks';
import { queueResult, storageCallsFor } from '../../test-utils/supabase-mock';

const { File } = jest.requireMock('expo-file-system') as typeof import('../../test-utils/photo-mocks').fileSystem;

describe('cropRect', () => {
  it('trims the sides of a wide photo', () => {
    expect(cropRect(4000, 1000)).toEqual({ originX: 1111, originY: 0, width: 1778, height: 1000 });
  });

  it('trims the top and bottom of a tall photo', () => {
    expect(cropRect(3000, 4000)).toEqual({ originX: 0, originY: 1156, width: 3000, height: 1688 });
  });

  it('keeps a photo that is already 16:9', () => {
    expect(cropRect(1920, 1080)).toEqual({ originX: 0, originY: 0, width: 1920, height: 1080 });
  });
});

describe('preparePhoto', () => {
  it('crops the middle 16:9, resizes to 1600x900 and saves a JPEG', async () => {
    photoState.decodedSize = { width: 4000, height: 3000 };
    await expect(preparePhoto('file:///pick.heic')).resolves.toEqual({ uri: 'file:///cache/prepared.jpg', width: 1600, height: 900 });
    expect(photoState.actions).toEqual([
      ['crop', { originX: 0, originY: 375, width: 4000, height: 2250 }],
      ['resize', { width: 1600, height: 900 }],
      ['save', { format: 'jpeg', compress: 0.75 }],
    ]);
  });

  it('throws when the photo cannot be read', async () => {
    photoState.failDecode = true;
    await expect(preparePhoto('file:///broken')).rejects.toThrow('decode failed');
  });
});

describe('pickPhoto', () => {
  it('returns the chosen photo', async () => {
    photoState.pickerResult = { canceled: false, assets: [{ uri: 'file:///a.jpg', width: 1, height: 1 }] };
    await expect(pickPhoto('library')).resolves.toBe('file:///a.jpg');
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 1, exif: false });
  });

  it('returns null when cancelled', async () => {
    await expect(pickPhoto('library')).resolves.toBeNull();
  });

  it('asks for the camera and throws when it is denied', async () => {
    photoState.cameraGranted = false;
    await expect(pickPhoto('camera')).rejects.toBeInstanceOf(PhotoPermissionError);
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  });

  it('takes a photo once the camera is allowed', async () => {
    photoState.pickerResult = { canceled: false, assets: [{ uri: 'file:///cam.jpg', width: 1, height: 1 }] };
    await expect(pickPhoto('camera')).resolves.toBe('file:///cam.jpg');
  });
});

describe('storage helpers', () => {
  beforeEach(() => clearSignedPhotoCache());

  it('signs each path once', async () => {
    queueResult('storage:createSignedUrls', { data: [{ path: 'a', signedUrl: 'https://s/a' }, { path: 'b', signedUrl: null }] });
    const urls = await signPhotos(['a', null, 'a', 'b']);
    expect(storageCallsFor('createSignedUrls')[0].args).toEqual([['a', 'b'], 6 * 60 * 60]);
    expect(Object.fromEntries(urls)).toEqual({ a: 'https://s/a' });
  });

  it('signs in the place-photos bucket unless told otherwise', async () => {
    await signPhotos(['a']);
    await signPhotos(['b'], 'trip-photos');
    expect(storageCallsFor('createSignedUrls').map((c) => c.bucket)).toEqual(['place-photos', 'trip-photos']);
  });

  it('removes from the bucket it is given', async () => {
    await removePhotos(['t1/a.jpg'], 'trip-photos');
    expect(storageCallsFor('remove')[0]).toMatchObject({ bucket: 'trip-photos', args: [['t1/a.jpg']] });
  });

  it("doesn't call storage to remove nothing", async () => {
    await removePhotos([]);
    expect(storageCallsFor('remove')).toHaveLength(0);
  });
});

describe('the Huddle folder on the device', () => {
  const file = 'file:///docs/huddle/trips/t1/places/d1.jpg';

  it('keeps, finds and deletes a copy', () => {
    expect(localPhotoUri('t1', 'd1')).toBeNull();
    keepLocalCopy('t1', 'd1', 'file:///cache/prepared.jpg');
    expect(localPhotoUri('t1', 'd1')).toBe(file);
    deleteLocalCopy('t1', 'd1');
    expect(localPhotoUri('t1', 'd1')).toBeNull();
  });

  it('downloads a photo once', async () => {
    await Promise.all([downloadLocalCopy('t1', 'd1', 'https://s/d1'), downloadLocalCopy('t1', 'd1', 'https://s/d1')]);
    await downloadLocalCopy('t1', 'd1', 'https://s/d1');
    expect(File.downloadFileAsync).toHaveBeenCalledTimes(1);
    expect(localPhotoUri('t1', 'd1')).toBe(file);
  });

  it('ignores a failed download', async () => {
    File.downloadFileAsync.mockRejectedValueOnce(new Error('offline'));
    await expect(downloadLocalCopy('t1', 'd1', 'https://s/d1')).resolves.toBeUndefined();
    expect(localPhotoUri('t1', 'd1')).toBeNull();
  });

  it('keeps nothing on web', () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    try {
      keepLocalCopy('t1', 'd1', 'file:///x.jpg');
      expect(localPhotoUri('t1', 'd1')).toBeNull();
      expect(photoState.files.size).toBe(0);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    }
  });
});

describe('removeTripFolder', () => {
  const files = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ name: `p${from + i}.jpg` }));

  it("removes every photo in the trip's folder", async () => {
    queueResult('storage:list', { data: files(2) });
    await removeTripFolder('place-photos', 't1');
    expect(storageCallsFor('list')[0]).toMatchObject({ bucket: 'place-photos', args: ['t1', { limit: 1000, offset: 0 }] });
    expect(storageCallsFor('remove').map((c) => c.args[0])).toEqual([['t1/p0.jpg', 't1/p1.jpg']]);
  });

  it('does nothing for a trip without photos', async () => {
    queueResult('storage:list', { data: [] });
    await removeTripFolder('place-photos', 't1');
    expect(storageCallsFor('remove')).toHaveLength(0);
  });

  it('pages through a folder with more than one listing of photos', async () => {
    queueResult('storage:list', { data: files(1000) });
    queueResult('storage:list', { data: files(1, 1000) });
    await removeTripFolder('place-photos', 't1');
    expect(storageCallsFor('list').map((c) => (c.args[1] as { offset: number }).offset)).toEqual([0, 1000]);
    expect(storageCallsFor('remove').map((c) => (c.args[0] as string[]).length)).toEqual([1000, 1]);
  });

  it('throws when the photos cannot be listed', async () => {
    queueResult('storage:list', { error: { message: 'offline' } });
    await expect(removeTripFolder('place-photos', 't1')).rejects.toEqual({ message: 'offline' });
    expect(storageCallsFor('remove')).toHaveLength(0);
  });

  it('throws when the photos cannot be removed', async () => {
    queueResult('storage:list', { data: files(1) });
    queueResult('storage:remove', { error: { message: 'offline' } });
    await expect(removeTripFolder('place-photos', 't1')).rejects.toEqual({ message: 'offline' });
  });

  it('lists and removes in the bucket it is given', async () => {
    queueResult('storage:list', { data: files(1) });
    await removeTripFolder('trip-photos', 't1');
    expect(storageCallsFor('list')[0].bucket).toBe('trip-photos');
    expect(storageCallsFor('remove')[0]).toMatchObject({ bucket: 'trip-photos', args: [['t1/p0.jpg']] });
  });
});

describe('removeTripPhotos', () => {
  it("clears the trip's place photos, then its album", async () => {
    queueResult('storage:list', { data: [{ name: 'd1.jpg' }] }, { data: [{ name: 'a1.jpg' }, { name: 'a1-thumb.jpg' }] });
    await removeTripPhotos('t1');
    expect(storageCallsFor('list').map((c) => c.bucket)).toEqual(['place-photos', 'trip-photos']);
    expect(storageCallsFor('remove').map((c) => [c.bucket, c.args[0]])).toEqual([
      ['place-photos', ['t1/d1.jpg']],
      ['trip-photos', ['t1/a1.jpg', 't1/a1-thumb.jpg']],
    ]);
  });

  it('stops before the album when the place photos cannot be removed', async () => {
    queueResult('storage:list', { error: { message: 'offline' } });
    await expect(removeTripPhotos('t1')).rejects.toEqual({ message: 'offline' });
    expect(storageCallsFor('list')).toHaveLength(1);
  });

  it('throws when the album cannot be listed', async () => {
    queueResult('storage:list', { data: [] }, { error: { message: 'offline' } });
    await expect(removeTripPhotos('t1')).rejects.toEqual({ message: 'offline' });
  });
});

describe('signed link cache', () => {
  const HOUR = 60 * 60 * 1000;
  let now = 1_000_000;
  let nowSpy: jest.SpyInstance;

  beforeEach(() => {
    clearSignedPhotoCache();
    now = 1_000_000;
    nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => nowSpy.mockRestore());

  const signed = (...paths: string[]) => ({ data: paths.map((p) => ({ path: p, signedUrl: `https://s/${p}` })) });

  it('reuses a link without calling storage again', async () => {
    queueResult('storage:createSignedUrls', signed('a', 'b'));
    const first = await signPhotos(['a', 'b']);
    const second = await signPhotos(['b', 'a']);
    expect(storageCallsFor('createSignedUrls')).toHaveLength(1);
    expect(Object.fromEntries(second)).toEqual(Object.fromEntries(first));
  });

  it('signs only the paths it is missing, in one call', async () => {
    queueResult('storage:createSignedUrls', signed('a'), signed('b', 'c'));
    await signPhotos(['a']);
    const urls = await signPhotos(['a', 'b', 'c']);
    expect(storageCallsFor('createSignedUrls').map((c) => c.args[0])).toEqual([['a'], ['b', 'c']]);
    expect(Object.fromEntries(urls)).toEqual({ a: 'https://s/a', b: 'https://s/b', c: 'https://s/c' });
  });

  it('keeps links per bucket', async () => {
    queueResult('storage:createSignedUrls', signed('a'), { data: [{ path: 'a', signedUrl: 'https://album/a' }] });
    await signPhotos(['a']);
    const album = await signPhotos(['a'], 'trip-photos');
    expect(album.get('a')).toBe('https://album/a');
    expect(storageCallsFor('createSignedUrls')).toHaveLength(2);
  });

  it('signs again once a link has less than ten minutes left', async () => {
    queueResult('storage:createSignedUrls', signed('a'), { data: [{ path: 'a', signedUrl: 'https://s/a2' }] });
    await signPhotos(['a']);
    now += 6 * HOUR - 11 * 60 * 1000;
    expect((await signPhotos(['a'])).get('a')).toBe('https://s/a');
    expect(storageCallsFor('createSignedUrls')).toHaveLength(1);
    now += 2 * 60 * 1000;
    expect((await signPhotos(['a'])).get('a')).toBe('https://s/a2');
    expect(storageCallsFor('createSignedUrls')).toHaveLength(2);
  });

  it("doesn't remember paths that couldn't be signed", async () => {
    queueResult('storage:createSignedUrls', { error: { message: 'offline' } }, signed('a'));
    expect((await signPhotos(['a'])).size).toBe(0);
    expect((await signPhotos(['a'])).get('a')).toBe('https://s/a');
  });

  it('shares one request between callers asking for the same photo at once', async () => {
    queueResult('storage:createSignedUrls', signed('a', 'b'), signed('c'));
    const [one, two, three] = await Promise.all([signPhotos(['a', 'b']), signPhotos(['b', 'a']), signPhotos(['a', 'c'])]);
    expect(storageCallsFor('createSignedUrls').map((c) => c.args[0])).toEqual([['a', 'b'], ['c']]);
    expect(Object.fromEntries(one)).toEqual({ a: 'https://s/a', b: 'https://s/b' });
    expect(Object.fromEntries(two)).toEqual({ a: 'https://s/a', b: 'https://s/b' });
    expect(Object.fromEntries(three)).toEqual({ a: 'https://s/a', c: 'https://s/c' });
  });

  it('signs again after the photos are removed', async () => {
    queueResult('storage:createSignedUrls', signed('t1/a.jpg', 't1/b.jpg'), signed('t1/a.jpg'));
    await signPhotos(['t1/a.jpg', 't1/b.jpg']);
    await removePhotos(['t1/a.jpg']);
    await signPhotos(['t1/a.jpg', 't1/b.jpg']);
    expect(storageCallsFor('createSignedUrls').map((c) => c.args[0])).toEqual([['t1/a.jpg', 't1/b.jpg'], ['t1/a.jpg']]);
  });

  it("signs again after a place's photo is uploaded over", async () => {
    queueResult('storage:createSignedUrls', signed('t1/d1.jpg'), signed('t1/d1.jpg'));
    await signPhotos(['t1/d1.jpg']);
    await uploadPhoto('t1', 'd1', 'file:///cache/prepared.jpg');
    await signPhotos(['t1/d1.jpg']);
    expect(storageCallsFor('createSignedUrls')).toHaveLength(2);
  });

  it("forgets a trip's links when its folder is cleared", async () => {
    queueResult('storage:createSignedUrls', signed('t1/a.jpg', 't2/a.jpg'), signed('t1/a.jpg'));
    queueResult('storage:list', { data: [{ name: 'a.jpg' }] });
    await signPhotos(['t1/a.jpg', 't2/a.jpg']);
    await removeTripFolder('place-photos', 't1');
    await signPhotos(['t1/a.jpg', 't2/a.jpg']);
    expect(storageCallsFor('createSignedUrls').map((c) => c.args[0])).toEqual([['t1/a.jpg', 't2/a.jpg'], ['t1/a.jpg']]);
  });

  it("forgets a trip's links when its device copies are deleted", async () => {
    queueResult('storage:createSignedUrls', signed('t1/a.jpg'), signed('t1/a.jpg'));
    await signPhotos(['t1/a.jpg']);
    deleteLocalTrip('t1');
    await signPhotos(['t1/a.jpg']);
    expect(storageCallsFor('createSignedUrls')).toHaveLength(2);
  });
});
