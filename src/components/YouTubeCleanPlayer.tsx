import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildCleanYouTubeEmbedUrl } from '../utils/youtube.ts';

interface YouTubeCleanPlayerProps {
  videoId: string;
  title?: string;
  mode?: 'locked' | 'admin';
  isShorts?: boolean;
  fitMode?: 'match-container' | 'cover-shorts-in-landscape';
  silentLoopOnly?: boolean;
  className?: string;
}

export const YouTubeCleanPlayer: React.FC<YouTubeCleanPlayerProps> = ({
  videoId,
  title = 'Vidéo ELECTRO-MEN',
  mode = 'locked',
  isShorts = false,
  fitMode = 'match-container',
  silentLoopOnly = false,
  className = ''
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const iframeLoadedRef = useRef(false);
  const hasPlaybackStartedRef = useRef(false);
  const autoplayCheckTimerRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(silentLoopOnly);
  const [isAutoMuted, setIsAutoMuted] = useState(false);
  const [volume, setVolume] = useState(100);

  const origin = typeof window !== 'undefined' ? window.location.origin : undefined;

  const embedUrl = useMemo(
    () =>
      buildCleanYouTubeEmbedUrl(videoId, {
        enableJsApi: true,
        origin,
        mute: silentLoopOnly
      }),
    [videoId, origin, silentLoopOnly]
  );

  const sendCommand = useCallback(
    (func: 'playVideo' | 'pauseVideo' | 'mute' | 'unMute' | 'setVolume', args: unknown[] = []) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(
        JSON.stringify({
          event: 'command',
          func,
          args
        }),
        '*'
      );
    },
    []
  );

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

  const unmuteAndPlay = useCallback(() => {
    if (silentLoopOnly) return;
    sendCommand('unMute');
    sendCommand('setVolume', [volume]);
    sendCommand('playVideo');
    setIsMuted(false);
    setIsAutoMuted(false);
    setIsPlaying(true);
  }, [sendCommand, silentLoopOnly, volume]);

  useEffect(() => {
    iframeLoadedRef.current = false;
    hasPlaybackStartedRef.current = false;
    setIsPlaying(true);
    setIsMuted(silentLoopOnly);
    setIsAutoMuted(false);
    if (autoplayCheckTimerRef.current !== null) {
      window.clearTimeout(autoplayCheckTimerRef.current);
      autoplayCheckTimerRef.current = null;
    }
  }, [videoId, silentLoopOnly]);

  // Listen to YouTube IFrame state events to confirm autoplay & loop cleanly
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
      const data = payload as {
        info?: { playerState?: number; muted?: boolean; volume?: number } | number;
      };
      const infoObj = typeof data.info === 'object' && data.info !== null ? data.info : null;
      const playerState =
        typeof data.info === 'number'
          ? data.info
          : infoObj && typeof infoObj.playerState === 'number'
          ? infoObj.playerState
          : undefined;

      if (playerState === 1 || playerState === 3) {
        hasPlaybackStartedRef.current = true;
        setIsPlaying(true);
        if (autoplayCheckTimerRef.current !== null) {
          window.clearTimeout(autoplayCheckTimerRef.current);
          autoplayCheckTimerRef.current = null;
        }
      } else if (playerState === 2) {
        setIsPlaying(false);
      } else if (playerState === 0) {
        // Guarantee continuous infinite loop even if YouTube skips loop cycle
        sendCommand('playVideo');
      }

      if (infoObj && typeof infoObj.muted === 'boolean' && !silentLoopOnly) {
        setIsMuted(infoObj.muted);
        if (!infoObj.muted) {
          setIsAutoMuted(false);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      if (autoplayCheckTimerRef.current !== null) {
        window.clearTimeout(autoplayCheckTimerRef.current);
        autoplayCheckTimerRef.current = null;
      }
    };
  }, [sendCommand, silentLoopOnly]);

  // If browser blocked unmuted autoplay, automatically unmute on user's very first interaction anywhere on the page
  useEffect(() => {
    if (!isAutoMuted || silentLoopOnly) return;

    const handleFirstInteraction = () => {
      unmuteAndPlay();
    };

    window.addEventListener('pointerdown', handleFirstInteraction, { capture: true, once: true });
    window.addEventListener('touchstart', handleFirstInteraction, { capture: true, once: true });
    window.addEventListener('keydown', handleFirstInteraction, { capture: true, once: true });

    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction, { capture: true });
      window.removeEventListener('touchstart', handleFirstInteraction, { capture: true });
      window.removeEventListener('keydown', handleFirstInteraction, { capture: true });
    };
  }, [isAutoMuted, silentLoopOnly, unmuteAndPlay]);

  const handleIframeLoad = () => {
    iframeLoadedRef.current = true;
    registerYouTubeListener();
    window.setTimeout(registerYouTubeListener, 250);

    if (silentLoopOnly) {
      sendCommand('mute');
      sendCommand('playVideo');
      return;
    }

    sendCommand('unMute');
    sendCommand('playVideo');

    if (autoplayCheckTimerRef.current !== null) {
      window.clearTimeout(autoplayCheckTimerRef.current);
    }
    // If browser autoplay policy blocked unmuted start, immediately fall back to muted autoplay
    // and enable sound on the very first user click/interaction
    autoplayCheckTimerRef.current = window.setTimeout(() => {
      if (!hasPlaybackStartedRef.current && iframeLoadedRef.current) {
        sendCommand('mute');
        sendCommand('playVideo');
        setIsMuted(true);
        setIsAutoMuted(true);
      }
    }, 950);
  };

  const handleAdminTogglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isPlaying) {
      sendCommand('pauseVideo');
      setIsPlaying(false);
    } else {
      sendCommand('playVideo');
      setIsPlaying(true);
    }
  };

  const handleAdminToggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isMuted) {
      unmuteAndPlay();
    } else {
      sendCommand('mute');
      setIsMuted(true);
      setIsAutoMuted(false);
    }
  };

  const handleAdminVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const nextVol = Number(e.target.value);
    setVolume(nextVol);
    sendCommand('setVolume', [nextVol]);
    if (nextVol === 0) {
      sendCommand('mute');
      setIsMuted(true);
    } else {
      sendCommand('unMute');
      setIsMuted(false);
      setIsAutoMuted(false);
    }
  };

  const iframePositionClass =
    isShorts && fitMode === 'cover-shorts-in-landscape'
      ? 'absolute w-full aspect-[9/16] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 scale-[1.35] origin-center border-0 pointer-events-none'
      : 'absolute inset-0 w-full h-full scale-[1.35] origin-center border-0 pointer-events-none';

  return (
    <div className={`relative w-full h-full overflow-hidden bg-slate-950 select-none ${className}`}>
      {/* Scaled/cropped YouTube embed (scale-[1.35] centered): fills 100% of frame & hides YouTube header, channel avatar, email & logo */}
      <iframe
        ref={iframeRef}
        src={embedUrl}
        title={title}
        onLoad={handleIframeLoad}
        className={iframePositionClass}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />

      {/* Transparent protective shield: blocks YouTube hover UI, pause-on-click, context menu, and external links */}
      <div
        aria-hidden="true"
        onContextMenu={(e) => e.preventDefault()}
        className="absolute inset-0 z-10 pointer-events-auto bg-transparent"
      />

      {/* Discrete unmute button shown ONLY if browser autoplay policy temporarily muted audio */}
      {isAutoMuted && !silentLoopOnly && mode === 'locked' && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            unmuteAndPlay();
          }}
          className="absolute bottom-2.5 right-2.5 z-20 px-2.5 py-1 rounded-full bg-slate-950/75 hover:bg-slate-950 text-white border border-white/20 text-[11px] font-medium inline-flex items-center gap-1 shadow-md cursor-pointer backdrop-blur-xs transition-colors"
        >
          <span className="material-symbols-outlined text-sm text-amber-400">volume_up</span>
          <span>Activer le son</span>
        </button>
      )}

      {/* Admin-only controls (Play/Pause + Sound/Volume) */}
      {mode === 'admin' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-x-0 bottom-0 z-20 p-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleAdminTogglePlay}
              aria-label={isPlaying ? 'Mettre en pause' : 'Lire'}
              className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <span className="material-symbols-outlined text-base">
                {isPlaying ? 'pause' : 'play_arrow'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleAdminToggleMute}
              aria-label={isMuted ? 'Activer le son' : 'Couper le son'}
              className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <span className="material-symbols-outlined text-base">
                {isMuted ? 'volume_off' : 'volume_up'}
              </span>
            </button>

            <input
              type="range"
              min={0}
              max={100}
              value={isMuted ? 0 : volume}
              onChange={handleAdminVolumeChange}
              aria-label="Volume"
              className="w-16 sm:w-20 accent-amber-400 cursor-pointer h-1"
            />
          </div>

          {isAutoMuted && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                unmuteAndPlay();
              }}
              className="px-2 py-0.5 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <span className="material-symbols-outlined text-xs">volume_up</span>
              <span>Activer le son</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
