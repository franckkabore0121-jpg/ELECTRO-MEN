/**
 * Clean privacy-enhanced YouTube embed URL helpers.
 */

const YOUTUBE_ID_REGEX =
  /(?:youtube(?:-nocookie)?\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts|live)\/|.*[?&]v=)|youtu\.be\/)([A-Za-z0-9_-]{11})/i;

export function extractYouTubeVideoId(rawUrl?: string): string | null {
  const url = (rawUrl || '').trim();
  if (!url) return null;
  const match = url.match(YOUTUBE_ID_REGEX);
  return match && match[1] ? match[1] : null;
}

export function isYouTubeShortsUrl(rawUrl?: string): boolean {
  const url = (rawUrl || '').trim().toLowerCase();
  if (!url) return false;
  return /youtube(?:-nocookie)?\.com\/shorts\/[A-Za-z0-9_-]{11}/i.test(url);
}

export function buildCleanYouTubeEmbedUrl(
  videoId: string,
  options?: { enableJsApi?: boolean; origin?: string; mute?: boolean }
): string {
  const cleanId = encodeURIComponent(videoId.trim());
  const enableJsApi = options?.enableJsApi !== false;
  const muteValue = options?.mute ? '1' : '0';
  const base =
    `https://www.youtube-nocookie.com/embed/${cleanId}` +
    `?autoplay=1&loop=1&playlist=${cleanId}&mute=${muteValue}` +
    `&controls=0&modestbranding=1&rel=0&showinfo=0&iv_load_policy=3&disablekb=1&playsinline=1`;
  if (!enableJsApi) {
    return base;
  }
  const originParam =
    options?.origin && /^https?:\/\//i.test(options.origin)
      ? `&origin=${encodeURIComponent(options.origin)}`
      : '';
  return `${base}&enablejsapi=1${originParam}`;
}

export function getYouTubeThumbnailCandidates(videoId: string): string[] {
  const cleanId = encodeURIComponent(videoId.trim());
  return [
    `https://i.ytimg.com/vi/${cleanId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`
  ];
}

export function normalizeYouTubeUrlIfNeeded(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed) && extractYouTubeVideoId(trimmed)) {
    return `https://${trimmed.replace(/^\/+/, '')}`;
  }
  return trimmed;
}
