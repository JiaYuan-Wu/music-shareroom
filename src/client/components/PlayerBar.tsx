import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Heart,
  Loader2,
  Pause,
  Play,
  SkipForward,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { PlaybackState, Track } from '../../shared/types';
import {
  computeTargetPositionSec,
  shouldSeekCorrection,
  type ConnectionStatus,
} from '../hooks/useRoomSync';

export interface PlayerBarProps {
  playback: PlaybackState;
  serverTimeOffsetMs: number;
  sessionToken: string | null;
  neteaseSessionToken?: string | null;
  connectionStatus: ConnectionStatus;
  onPlay: () => void;
  onPause: () => void;
  onSeek: (positionSec: number) => void;
  onNext: () => void;
  onTrackEnded: (queueId: string) => void;
  onAddToPlaylist?: (track: Track) => void;
}

export function buildStreamUrl(
  track: Track | null,
  sessions: { qqSessionToken?: string | null; neteaseSessionToken?: string | null },
): string | null {
  if (!track?.mid) return null;
  if (track.source === 'netease') {
    const base = `/api/netease/stream/${encodeURIComponent(track.mid)}`;
    return sessions.neteaseSessionToken
      ? `${base}?session=${encodeURIComponent(sessions.neteaseSessionToken)}`
      : base;
  }
  const base = `/api/qq/stream/${encodeURIComponent(track.mid)}`;
  return sessions.qqSessionToken
    ? `${base}?session=${encodeURIComponent(sessions.qqSessionToken)}`
    : base;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({
  playback,
  serverTimeOffsetMs,
  sessionToken,
  neteaseSessionToken,
  connectionStatus,
  onPlay,
  onPause,
  onSeek,
  onNext,
  onTrackEnded,
  onAddToPlaylist,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [displaySec, setDisplaySec] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragSec, setDragSec] = useState<number>(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState<boolean>(false);

  const currentItem = playback.currentItem;
  const track = currentItem?.track ?? null;
  const durationSec = track?.durationSec ?? 0;

  const streamUrl = useMemo(
    () =>
      buildStreamUrl(track, {
        qqSessionToken: sessionToken,
        neteaseSessionToken,
      }),
    [track, sessionToken, neteaseSessionToken],
  );

  // Sync audio element with server playback state
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentItem || playback.status === 'idle' || !streamUrl) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setDisplaySec(0);
      setAutoplayBlocked(false);
      return;
    }

    const targetSec = computeTargetPositionSec(playback, serverTimeOffsetMs, Date.now());
    if (!isDragging) {
      setDisplaySec(targetSec);
    }

    if (audio.getAttribute('data-stream-url') !== streamUrl) {
      audio.setAttribute('data-stream-url', streamUrl);
      audio.src = streamUrl;
      audio.load();
    }

    const applySeek = () => {
      if (durationSec > 0 && shouldSeekCorrection(audio.currentTime || 0, targetSec, 2)) {
        try {
          audio.currentTime = targetSec;
        } catch {
          // Ignore seek errors before metadata is loaded
        }
      }
    };

    if (playback.status === 'playing') {
      applySeek();
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise
          .then(() => {
            setAutoplayBlocked(false);
          })
          .catch((err: unknown) => {
            const name = err instanceof Error ? err.name : '';
            if (name === 'NotAllowedError' || name === 'AbortError' || true) {
              setAutoplayBlocked(true);
            }
          });
      }
    } else {
      audio.pause();
      applySeek();
      setAutoplayBlocked(false);
    }
  }, [
    playback,
    serverTimeOffsetMs,
    streamUrl,
    currentItem,
    durationSec,
    isDragging,
  ]);

  // Periodic drift correction & progress display tick
  useEffect(() => {
    const timer = window.setInterval(() => {
      const audio = audioRef.current;
      if (!currentItem || playback.status === 'idle') return;

      const targetSec = computeTargetPositionSec(playback, serverTimeOffsetMs, Date.now());
      if (!isDragging) {
        setDisplaySec(
          playback.status === 'playing' && audio && !audio.paused && audio.currentTime > 0
            ? audio.currentTime
            : targetSec,
        );
      }

      if (
        playback.status === 'playing' &&
        audio &&
        !audio.paused &&
        durationSec > 0 &&
        shouldSeekCorrection(audio.currentTime, targetSec, 2)
      ) {
        try {
          audio.currentTime = targetSec;
        } catch {
          // Ignore seek errors
        }
      }
    }, 500);

    return () => window.clearInterval(timer);
  }, [playback, serverTimeOffsetMs, currentItem, durationSec, isDragging]);

  const handleUnlockAutoplay = () => {
    const audio = audioRef.current;
    if (!audio || !currentItem) return;
    const targetSec = computeTargetPositionSec(playback, serverTimeOffsetMs, Date.now());
    try {
      if (durationSec > 0) {
        audio.currentTime = targetSec;
      }
    } catch {
      // Ignore
    }
    audio
      .play()
      .then(() => {
        setAutoplayBlocked(false);
      })
      .catch(() => {
        setAutoplayBlocked(true);
      });
  };

  const handleLoadedMetadata = () => {
    const audio = audioRef.current;
    if (!audio || !currentItem) return;
    const targetSec = computeTargetPositionSec(playback, serverTimeOffsetMs, Date.now());
    if (durationSec > 0 && shouldSeekCorrection(audio.currentTime, targetSec, 2)) {
      try {
        audio.currentTime = targetSec;
      } catch {
        // Ignore
      }
    }
  };

  const handleEnded = () => {
    if (currentItem) {
      onTrackEnded(currentItem.queueId);
    }
  };

  const currentSliderValue = isDragging ? dragSec : displaySec;
  const maxSliderValue = durationSec > 0 ? durationSec : 100;

  const renderSyncBadge = () => {
    if (connectionStatus === 'connected') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
          <Wifi className="h-3.5 w-3.5" />
          已同步
        </span>
      );
    }
    if (connectionStatus === 'connecting' || connectionStatus === 'reconnecting') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          重连中
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-300">
        <WifiOff className="h-3.5 w-3.5" />
        已断开
      </span>
    );
  };

  return (
    <>
      <audio
        ref={audioRef}
        preload="auto"
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleEnded}
      />

      {/* Mobile autoplay unlock overlay/banner */}
      {autoplayBlocked && playback.status === 'playing' && currentItem && (
        <div className="fixed inset-x-0 bottom-24 z-40 flex justify-center px-4 lg:bottom-28">
          <button
            type="button"
            onClick={handleUnlockAutoplay}
            className="flex items-center gap-2 rounded-full bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/30 transition hover:bg-emerald-400 active:scale-95"
          >
            <Volume2 className="h-4 w-4 animate-pulse" />
            浏览器拦截了自动播放 · 点击同步收听
          </button>
        </div>
      )}

      <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-800/80 bg-slate-900/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-3 py-2.5 sm:px-6 lg:flex-row lg:items-center lg:gap-6 lg:py-3">
          {/* Track info */}
          <div className="flex min-w-0 items-center justify-between gap-3 lg:w-72 lg:shrink-0">
            <div className="flex min-w-0 items-center gap-3">
              {track?.coverUrl ? (
                <img
                  src={track.coverUrl}
                  alt={track.title}
                  className={`h-11 w-11 shrink-0 rounded-lg object-cover ring-1 ring-white/10 ${
                    playback.status === 'playing' ? 'animate-[spin_18s_linear_infinite]' : ''
                  }`}
                />
              ) : (
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-400 ring-1 ring-white/10">
                  <Disc3
                    className={`h-6 w-6 ${
                      playback.status === 'playing' ? 'animate-spin text-emerald-400' : ''
                    }`}
                  />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-100">
                  {track ? track.title : '暂无播放歌曲'}
                </p>
                <p className="truncate text-xs text-slate-400">
                  {track
                    ? `${track.artist}${currentItem?.addedBy ? ` · 点歌: ${currentItem.addedBy}` : ''}`
                    : '从右侧搜索或歌单点一首歌吧'}
                </p>
              </div>

              {track && onAddToPlaylist && track.source === 'qq' && (
                <button
                  type="button"
                  onClick={() => onAddToPlaylist(track)}
                  aria-label={`收藏 ${track.title} 到 QQ 歌单`}
                  title="收藏到 QQ 歌单"
                  className="shrink-0 rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-400"
                >
                  <Heart className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="shrink-0 lg:hidden">{renderSyncBadge()}</div>
          </div>

          {/* Progress & Controls */}
          <div className="flex flex-1 flex-col gap-1.5">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!currentItem}
                  onClick={playback.status === 'playing' ? onPause : onPlay}
                  aria-label={playback.status === 'playing' ? '暂停' : '播放'}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                >
                  {playback.status === 'playing' ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={!currentItem}
                  onClick={onNext}
                  aria-label="下一首"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-800 text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </div>

              <span className="w-10 text-right font-mono text-xs text-slate-400">
                {formatTime(currentSliderValue)}
              </span>

              <input
                type="range"
                min={0}
                max={maxSliderValue}
                step={1}
                disabled={!currentItem || durationSec <= 0}
                value={Math.min(maxSliderValue, Math.max(0, currentSliderValue))}
                onChange={(e) => {
                  setIsDragging(true);
                  setDragSec(Number(e.target.value));
                }}
                onMouseUp={() => {
                  if (isDragging) {
                    setIsDragging(false);
                    onSeek(dragSec);
                  }
                }}
                onTouchEnd={() => {
                  if (isDragging) {
                    setIsDragging(false);
                    onSeek(dragSec);
                  }
                }}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-slate-700 accent-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
              />

              <span className="w-10 font-mono text-xs text-slate-400">
                {formatTime(durationSec)}
              </span>
            </div>
          </div>

          {/* Desktop sync badge */}
          <div className="hidden shrink-0 items-center lg:flex">{renderSyncBadge()}</div>
        </div>
      </footer>
    </>
  );
};
