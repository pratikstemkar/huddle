import { useEffect, useState } from 'react';

/** Where Huddle's APKs are published. The only site a notification may open. */
export const RELEASES_URL = 'https://github.com/pratikstemkar/huddle/releases/';
const RELEASES_API = 'https://api.github.com/repos/pratikstemkar/huddle/releases/';

/** The latest release's page: where the APK lives when its own link can't be looked up. */
export const LATEST_RELEASE_URL = `${RELEASES_URL}latest`;

/** The APK attached to the release the API url names, or `fallback` (its page) when it can't be found. */
async function apkUrlFrom(api: string, fallback: string): Promise<string> {
  try {
    const res = await fetch(api, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) return fallback;
    const release = (await res.json()) as { assets?: { name?: string; browser_download_url?: string }[] };
    const apk = release.assets?.find((a) => a.name?.endsWith('.apk') && a.browser_download_url?.startsWith(RELEASES_URL));
    return apk?.browser_download_url ?? fallback;
  } catch {
    return fallback;
  }
}

/** The direct download link of the latest release's APK, or the release page when it can't be found. */
export function latestApkUrl(): Promise<string> {
  return apkUrlFrom(`${RELEASES_API}latest`, LATEST_RELEASE_URL);
}

/**
 * The direct download link of the APK on a release page (`…/releases/tag/v1.4.0`), so a "needs a new
 * download" notification starts the download instead of opening the page. Any other link, or a release
 * whose APK can't be found, comes back unchanged.
 */
export function releaseApkUrl(page: string): Promise<string> {
  const tag = page.startsWith(`${RELEASES_URL}tag/`) ? page.slice(`${RELEASES_URL}tag/`.length) : '';
  if (!/^v[0-9A-Za-z.+-]+$/.test(tag)) return Promise.resolve(page);
  return apkUrlFrom(`${RELEASES_API}tags/${tag}`, page);
}

/**
 * The APK link, looked up ahead of the tap so the download starts from the tap itself (a link opened
 * after an await can be blocked as a popup). The release page until the lookup lands.
 */
export function useLatestApkUrl() {
  const [url, setUrl] = useState(LATEST_RELEASE_URL);
  useEffect(() => {
    let live = true;
    latestApkUrl().then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, []);
  return url;
}

export type VisitorPlatform = 'android' | 'ios' | 'desktop';

/** Which phone the web visitor is on, from the browser. iPads asking for the desktop site report a Mac with touch. */
export function visitorPlatform(userAgent: string, maxTouchPoints = 0): VisitorPlatform {
  if (/android/i.test(userAgent)) return 'android';
  if (/iphone|ipad|ipod/i.test(userAgent)) return 'ios';
  if (/macintosh/i.test(userAgent) && maxTouchPoints > 1) return 'ios';
  return 'desktop';
}

export function currentVisitorPlatform(): VisitorPlatform {
  if (typeof navigator === 'undefined') return 'desktop';
  return visitorPlatform(navigator.userAgent ?? '', navigator.maxTouchPoints ?? 0);
}
