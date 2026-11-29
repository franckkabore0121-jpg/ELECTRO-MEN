import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildCleanYouTubeEmbedUrl,
  getYouTubeThumbnailCandidates
} from '../utils/youtube.ts';

interface YouTubeCleanPlayerProps {
  videoId: string;
  title?: string;
  posterUrl?: string;
  className?: string;
}

export const YouTubeCleanPlayer: React.FC<YouTubeCleanPlayerProps> = ({
  videoId,
  title = 'Lecteur vidéo ELECTRO-MEN',
  posterUrl,
  className = ''
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const iframeLoadedRef = useRef(false);
  const pendingPlayRef = useRef(false);
  const playbackConfirmTimerRef = useRef<number | null>(null);
  const isPlayingRef = useRef(false);

  const [hasStarted, setHasStarted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [thumbIndex, setThumbIndex] = useState(0);
  const [thumbFailed, setThumbFailed] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : undefined;

  const embedUrl = useMemo(
    () => buildCleanYouTubeEmbedUrl(videoId, { enableJsApi: true, origin }),
    [videoId, origin]
  );

  const thumbnailSources = useMemo(() => {
    const candidates = getYouTubeThumbnailCandidates(videoId);
    const trimmedPoster = (posterUrl || '').trim();
    return trimmedPoster ? [trimmedPoster, ...candidates] : candidates;
  }, [posterUrl, videoId]);

  const sendCommand = useCallback((func: 'playVideo' | 'pauseVideo' | 'mute' | 'unMute') => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({
        event: 'command',
        func,
        args: []
      }),
      '*'
    );
  }, []);

  const registerYouTubeListener = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({
        event: 'listening',
        id: videoId
      }),
      '*'
    );
  }, [videoId]);

  useEffect(() => {
    iframeLoadedRef.current = false;
    pendingPlayRef.current = false;
    isPlayingRef.current = false;
    setHasStarted(false);
    setIsPlaying(false);
    setIsMuted(false);
    setThumbIndex(0);
    setThumbFailed(false);
    if (playbackConfirmTimerRef.current !== null) {
      window.clearTimeout(playbackConfirmTimerRef.current);
      playbackConfirmTimerRef.current = null;
    }
  }, [videoId, posterUrl]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (
        typeof event.origin === 'string' &&
        !event.origin.includes('youtube-nocookie.com') &&
        !event.origin.includes('youtube.com')
      ) {
        return;
      }
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      let payload: unknown = event.data;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }
      if (!payload || typeof payload !== 'object') return;
      const data = payload as { event?: string; info?: { playerState?: number } | number };
      const playerState =
        typeof data.info === 'number'
          ? data.info
          : data.info && typeof data.info.playerState === 'number'
          ? data.info.playerState
          : undefined;

      if (playerState === 1) {
        isPlayingRef.current = true;
        setHasStarted(true);
        setIsPlaying(true);
        if (playbackConfirmTimerRef.current !== null) {
          window.clearTimeout(playbackConfirmTimerRef.current);
          playbackConfirmTimerRef.current = null;
        }
      } else if (playerState === 2) {
        isPlayingRef.current = false;
        setIsPlaying(false);
      } else if (playerState === 0) {
        isPlayingRef.current = false;
        setIsPlaying(false);
        setHasStarted(false);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      if (playbackConfirmTimerRef.current !== null) {
        window.clearTimeout(playbackConfirmTimerRef.current);
      }
    };
  }, []);

  const handlePlay = () => {
    setHasStarted(true);
    setIsPlaying(true);
    isPlayingRef.current = false;

    if (iframeLoadedRef.current) {
      registerYouTubeListener();
      sendCommand('playVideo');
    } else {
      pendingPlayRef.current = true;
    }

    if (playbackConfirmTimerRef.current !== null) {
      window.clearTimeout(playbackConfirmTimerRef.current);
    }
    playbackConfirmTimerRef.current = window.setTimeout(() => {
      // Fallback for strict mobile autoplay policies if unmuted play was blocked
      if (!isPlayingRef.current && iframeLoadedRef.current) {
        sendCommand('mute');
        sendCommand('playVideo');
        setIsMuted(true);
      }
    }, 950);
  };

  const handlePause = () => {
    if (playbackConfirmTimerRef.current !== null) {
      window.clearTimeout(playbackConfirmTimerRef.current);
      playbackConfirmTimerRef.current = null;
    }
    pendingPlayRef.current = false;
    isPlayingRef.current = false;
    setIsPlaying(false);
    sendCommand('pauseVideo');
  };

  const handleTogglePlayPause = () => {
    if (isPlaying) {
      handlePause();
    } else {
      handlePlay();
    }
  };

  const handleToggleMute = (event: React.MouseEvent) => {
    event.stopPropagation();
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    sendCommand(nextMuted ? 'mute' : 'unMute');
  };

  const handleThumbnailError = () => {
    if (thumbIndex + 1 < thumbnailSources.length) {
      setThumbIndex((prev) => prev + 1);
    } else {
      setThumbFailed(true);
    }
  };

  const activeThumb = !thumbFailed ? thumbnailSources[thumbIndex] : null;
  const showCoverOverlay = !hasStarted || !isPlaying;

  return (
    <div
      className={`relative w-full h-full overflow-hidden bg-slate-950 select-none group ${className}`}
    >
      {/* Slight proportional crop (118%) hides top title bar & bottom YouTube branding/logo */}
      <iframe
        ref={iframeRef}
        src={embedUrl}
        title={title}
        onLoad={() => {
          iframeLoadedRef.current = true;
          registerYouTubeListener();
          window.setTimeout(registerYouTubeListener, 250);
          if (pendingPlayRef.current) {
            pendingPlayRef.current = false;
            sendCommand('playVideo');
          }
        }}
        className="absolute w-[118%] h-[118%] -left-[9%] -top-[9%] border-0 pointer-events-none"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />

      {/* Interactive surface: blocks direct YouTube hover/clicks and handles Play/Pause cleanly */}
      <div
        role="button"
        tabIndex={0}
        onClick={handleTogglePlayPause}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleTogglePlayPause();
          }
        }}
        aria-label={isPlaying ? 'Mettre la vidéo en pause' : 'Lire la vidéo'}
        className="absolute inset-0 z-10 cursor-pointer touch-manipulation focus:outline-none"
      >
        {/* Clean custom cover before launch & while paused (hides YouTube title, channel icon & Watch on YouTube) */}
        {showCoverOverlay && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950 transition-opacity duration-200">
            {!hasStarted && activeThumb ? (
              <img
                src={activeThumb}
                alt={title}
                onError={handleThumbnailError}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900"
              />
            )}

            <div
              aria-hidden="true"
              className={`absolute inset-0 ${
                !hasStarted
                  ? 'bg-slate-950/35'
                  : 'bg-slate-950/75 backdrop-blur-[2px]'
              }`}
            />

            <span
              className="relative z-10 w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg ring-4 ring-amber-400/30 transition-transform duration-150 group-hover:scale-105 active:scale-95"
            >
              <span className="material-symbols-outlined text-3xl sm:text-4xl translate-x-[1px]">
                play_arrow
              </span>
            </span>
          </div>
        )}

        {/* Minimalist floating Play/Pause & Mute controls while video is active */}
        {hasStarted && isPlaying && (
          <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3 flex items-center justify-between opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200 pointer-events-none">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handlePause();
              }}
              aria-label="Mettre en pause"
              className="pointer-events-auto w-9 h-9 rounded-full bg-slate-950/70 hover:bg-slate-950 text-white border border-white/15 flex items-center justify-center shadow-md cursor-pointer transition-colors"
            >
              <span className="material-symbols-outlined text-lg">pause</span>
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={isMuted ? 'Activer le son' : 'Couper le son'}
              className="pointer-events-auto w-9 h-9 rounded-full bg-slate-950/70 hover:bg-slate-950 text-white border border-white/15 flex items-center justify-center shadow-md cursor-pointer transition-colors"
            >
              <span className="material-symbols-outlined text-lg">
                {isMuted ? 'volume_off' : 'volume_up'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
