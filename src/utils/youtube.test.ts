import { describe, expect, it } from 'vitest';
import {
  buildCleanYouTubeEmbedUrl,
  extractYouTubeVideoId,
  getYouTubeThumbnailCandidates,
  isYouTubeShortsUrl,
  normalizeYouTubeUrlIfNeeded
} from './youtube.ts';

describe('youtube embed helpers', () => {
  it('extracts video IDs from standard watch, short, embed, and nocookie URLs', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc123')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/abcDEF12345')).toBe('abcDEF12345');
    expect(extractYouTubeVideoId('https://youtube.com/shorts/odHayz3rCmM')).toBe('odHayz3rCmM');
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=odHayz3rCmM')).toBe('odHayz3rCmM');
    expect(extractYouTubeVideoId('https://youtu.be/odHayz3rCmM')).toBe('odHayz3rCmM');
    expect(extractYouTubeVideoId('https://www.youtube-nocookie.com/embed/xyz98765432')).toBe('xyz98765432');
    expect(extractYouTubeVideoId('https://example.com/video.mp4')).toBeNull();
  });

  it('detects YouTube Shorts URLs cleanly', () => {
    expect(isYouTubeShortsUrl('https://youtube.com/shorts/odHayz3rCmM')).toBe(true);
    expect(isYouTubeShortsUrl('https://www.youtube.com/shorts/odHayz3rCmM?si=123')).toBe(true);
    expect(isYouTubeShortsUrl('https://www.youtube.com/watch?v=odHayz3rCmM')).toBe(false);
    expect(isYouTubeShortsUrl('https://youtu.be/odHayz3rCmM')).toBe(false);
  });

  it('builds a clean looping youtube-nocookie embed URL with autoplay, playlist, mute=0 and hidden UI', () => {
    const url = buildCleanYouTubeEmbedUrl('odHayz3rCmM', {
      enableJsApi: true,
      origin: 'https://electromen.bf'
    });
    expect(url).toContain('https://www.youtube-nocookie.com/embed/odHayz3rCmM?');
    expect(url).toContain(
      'autoplay=1&loop=1&playlist=odHayz3rCmM&mute=0&controls=0&modestbranding=1&rel=0&showinfo=0&iv_load_policy=3&disablekb=1&playsinline=1'
    );
    expect(url).toContain('enablejsapi=1');
    expect(url).toContain('origin=https%3A%2F%2Felectromen.bf');
  });

  it('normalizes bare YouTube links without touching regular image URLs', () => {
    expect(normalizeYouTubeUrlIfNeeded('youtube.com/shorts/odHayz3rCmM')).toBe(
      'https://youtube.com/shorts/odHayz3rCmM'
    );
    expect(normalizeYouTubeUrlIfNeeded('https://youtu.be/odHayz3rCmM')).toBe(
      'https://youtu.be/odHayz3rCmM'
    );
    expect(normalizeYouTubeUrlIfNeeded('/assets/img/poster.webp')).toBe('/assets/img/poster.webp');
  });

  it('provides thumbnail fallback candidates', () => {
    expect(getYouTubeThumbnailCandidates('dQw4w9WgXcQ')).toEqual([
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg',
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    ]);
  });
});
