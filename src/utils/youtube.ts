/**
 * Clean privacy-enhanced YouTube embed URL helpers.
 */

export const YOUTUBE_EMBED_PARAMS =
  'autoplay=0&controls=0&modestbranding=1&rel=0&showinfo=0&iv_load_policy=3&disablekb=1&playsinline=1';

const YOUTUBE_ID_REGEX =
  /(?:youtube(?:-nocookie)?\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts|live)\/|.*[?&]v=)|youtu\.be\/)([A-Za-z0-9_-]{11})/i;

export function extractYouTubeVideoId(rawUrl?: string): string | null {
  const url = (rawUrl || '').trim();
  if (!url) return null;
  const match = url.match(YOUTUBE_ID_REGEX);
  return match && match[1] ? match[1] : null;
}

export function buildCleanYouTubeEmbedUrl(
  videoId: string,
  options?: { enableJsApi?: boolean; origin?: string }
): string {
  const cleanId = encodeURIComponent(videoId.trim());
  const enableJsApi = options?.enableJsApi !== false;
  const base = `https://www.youtube-nocookie.com/embed/${cleanId}?${YOUTUBE_EMBED_PARAMS}`;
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
