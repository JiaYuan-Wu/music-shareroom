import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Heart,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  SkipForward,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  AudioEffectPreset,
  AudioQuality,
  ChatMessage,
  PlaybackState,
  PlayMode,
  Track,
} from '../../shared/types';
import { AUDIO_EFFECT_PRESETS, useAudioEffects } from '../hooks/useAudioEffects';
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
  playMode?: PlayMode;
  autoRecommend?: boolean;
  audioQuality?: AudioQuality;
  audioEffect?: AudioEffectPreset;
  chatMessages?: ChatMessage[];
  danmakuEnabled?: boolean;
  lyricsEnabled?: boolean;
  onPlay: () => void;
  onPause: () => void;
  onSeek: (positionSec: number) => void;
  onNext: () => void;
  onTrackEnded: (queueId: string) => void;
  onAddToPlaylist?: (track: Track) => void;
  onChangePlayMode?: (mode: PlayMode) => void;
  onChangeAutoRecommend?: (enabled: boolean) => void;
  onChangeQuality?: (quality: AudioQuality) => void;
  onChangeEffect?: (effect: AudioEffectPreset) => void;
  onToggleLyrics?: () => void;
  onTimeUpdate?: (currentSec: number) => void;
}

const VOLUME_STORAGE_KEY = 'shareroom_volume';
const MUTED_STORAGE_KEY = 'shareroom_muted';

/**
 * Clamps an audio volume value into [0, 1], falling back to 1 for non-finite inputs.
 */
export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

function getInitialVolume(): number {
  try {
    const saved = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (saved !== null && saved.trim() !== '') {
      return clampVolume(Number(saved));
    }
  } catch {
    // Ignore storage errors
  }
  return 1;
}

function getInitialMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function buildStreamUrl(
  track: Track | null,
  sessions: { qqSessionToken?: string | null; neteaseSessionToken?: string | null },
  quality?: AudioQuality,
): string | null {
  if (!track?.mid) return null;
  const isNetease = track.source === 'netease';
  const base = isNetease
    ? `/api/netease/stream/${encodeURIComponent(track.mid)}`
    : `/api/qq/stream/${encodeURIComponent(track.mid)}`;

  const params = new URLSearchParams();
  const token = isNetease ? sessions.neteaseSessionToken : sessions.qqSessionToken;
  if (token) {
    params.set('session', token);
  }
  if (quality && quality !== 'standard') {
    params.set('quality', quality);
  }

  const query = params.toString();
  return query ? `${base}?${query}` : base;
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
  playMode = 'sequence',
  autoRecommend = false,
  audioQuality = 'standard',
  audioEffect = 'flat',
  chatMessages = [],
  danmakuEnabled = true,
  lyricsEnabled = true,
  onPlay,
  onPause,
  onSeek,
  onNext,
  onTrackEnded,
  onAddToPlaylist,
  onChangePlayMode,
  onChangeAutoRecommend,
  onChangeQuality,
  onChangeEffect,
  onToggleLyrics,
  onTimeUpdate,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [displaySec, setDisplaySec] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragSec, setDragSec] = useState<number>(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(getInitialVolume);
  const [muted, setMuted] = useState<boolean>(getInitialMuted);

  useAudioEffects(audioRef, audioEffect);

  // Sync volume & mute state to <audio> and persist to localStorage
  useEffect(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.volume = clampVolume(volume);
      audio.muted = muted;
    }
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, String(clampVolume(volume)));
      window.localStorage.setItem(MUTED_STORAGE_KEY, String(muted));
    } catch {
      // Ignore storage errors
    }
  }, [volume, muted]);

  const currentItem = playback.currentItem;
  const track = currentItem?.track ?? null;
  const durationSec = track?.durationSec ?? 0;

  const streamUrl = useMemo(
    () =>
      buildStreamUrl(
        track,
        {
          qqSessionToken: sessionToken,
          neteaseSessionToken,
        },
        audioQuality,
      ),
    [track, sessionToken, neteaseSessionToken, audioQuality],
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

  useEffect(() => {
    onTimeUpdate?.(displaySec);
  }, [displaySec, onTimeUpdate]);

  const handleAudioTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio || isDragging || playback.status !== 'playing') return;
    if (Number.isFinite(audio.currentTime)) {
      setDisplaySec(audio.currentTime);
    }
  };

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
  const recentDanmaku = danmakuEnabled ? chatMessages.slice(-3) : [];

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
        onTimeUpdate={handleAudioTimeUpdate}
        onEnded={handleEnded}
      />

      {/* Lightweight floating danmaku overlay above player bar */}
      {recentDanmaku.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-36 z-30 flex flex-col items-end gap-1.5 px-4 sm:px-6 lg:bottom-24"
        >
          {recentDanmaku.map((msg) => (
            <div
              key={msg.id}
              className="max-w-xs truncate rounded-full border border-emerald-500/25 bg-slate-900/85 px-3 py-1 text-xs text-slate-100 shadow-lg backdrop-blur-md sm:max-w-md"
            >
              <span className="mr-1.5 font-semibold text-emerald-400">{msg.nickname}:</span>
              <span>{msg.text}</span>
            </div>
          ))}
        </div>
      )}

      {/* Mobile autoplay unlock overlay/banner */}
      {autoplayBlocked && playback.status === 'playing' && currentItem && (
        <div className="fixed inset-x-0 bottom-36 z-40 flex justify-center px-4 lg:bottom-28">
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
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-3 py-2.5 sm:px-6 lg:flex-row lg:items-center lg:gap-4 lg:py-3">
          {/* Track info */}
          <div className="flex min-w-0 items-center justify-between gap-3 lg:w-64 lg:shrink-0">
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
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="flex items-center gap-1.5 sm:gap-2">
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

            {/* Play mode, Auto Recommend, Quality & Audio EQ Controls */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                {onChangePlayMode && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangePlayMode(playMode === 'sequence' ? 'single_loop' : 'sequence')
                    }
                    title={playMode === 'single_loop' ? '当前：单曲循环' : '当前：顺序播放'}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-medium transition ${
                      playMode === 'single_loop'
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700/80 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {playMode === 'single_loop' ? (
                      <>
                        <Repeat1 className="h-3 w-3" />
                        单曲循环
                      </>
                    ) : (
                      <>
                        <Repeat className="h-3 w-3" />
                        顺序播放
                      </>
                    )}
                  </button>
                )}

                {onChangeAutoRecommend && (
                  <button
                    type="button"
                    onClick={() => onChangeAutoRecommend(!autoRecommend)}
                    aria-pressed={autoRecommend}
                    title="队列播完后自动推荐歌曲续播"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-medium transition ${
                      autoRecommend
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700/80 bg-slate-800/80 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    自动续播
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {/* Volume Control */}
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/80 px-2 py-0.5 text-slate-300">
                  <button
                    type="button"
                    onClick={() => setMuted((prev) => !prev)}
                    aria-label={muted || volume === 0 ? '取消静音' : '静音'}
                    title={muted || volume === 0 ? '取消静音' : '静音'}
                    className="text-slate-300 transition hover:text-emerald-300"
                  >
                    {muted || volume === 0 ? (
                      <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    aria-label="音量控制"
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      const nextVol = clampVolume(Number(e.target.value));
                      setVolume(nextVol);
                      if (nextVol > 0 && muted) {
                        setMuted(false);
                      } else if (nextVol === 0) {
                        setMuted(true);
                      }
                    }}
                    className="h-1 w-16 cursor-pointer appearance-none rounded-lg bg-slate-700 accent-emerald-500 sm:w-20"
                  />
                  <span className="w-7 text-right font-mono text-[10px] text-slate-400">
                    {muted ? 0 : Math.round(volume * 100)}%
                  </span>
                </div>

                {onChangeQuality && (
                  <label className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800/80 px-1.5 py-0.5 text-slate-300">
                    <span className="text-slate-400">音质</span>
                    <select
                      aria-label="音质选择"
                      value={audioQuality}
                      onChange={(e) => onChangeQuality(e.target.value as AudioQuality)}
                      className="bg-transparent text-slate-100 outline-none"
                    >
                      <option value="standard" className="bg-slate-900">
                        标准
                      </option>
                      <option value="hq" className="bg-slate-900">
                        高品质 HQ
                      </option>
                      <option value="sq" className="bg-slate-900">
                        无损 SQ
                      </option>
                    </select>
                  </label>
                )}

                {onChangeEffect && (
                  <label className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800/80 px-1.5 py-0.5 text-slate-300">
                    <Sliders className="h-3 w-3 text-emerald-400" />
                    <select
                      aria-label="音效预设"
                      value={audioEffect}
                      onChange={(e) => onChangeEffect(e.target.value as AudioEffectPreset)}
                      className="bg-transparent text-slate-100 outline-none"
                    >
                      {Object.values(AUDIO_EFFECT_PRESETS).map((preset) => (
                        <option key={preset.id} value={preset.id} className="bg-slate-900">
                          {preset.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {onToggleLyrics && (
                  <button
                    type="button"
                    onClick={onToggleLyrics}
                    aria-pressed={lyricsEnabled}
                    aria-label={lyricsEnabled ? '隐藏背景歌词' : '显示背景歌词'}
                    title={lyricsEnabled ? '隐藏背景歌词' : '显示背景歌词'}
                    className={`inline-flex items-center justify-center rounded-lg border px-2 py-0.5 font-semibold transition ${
                      lyricsEnabled
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700/80 bg-slate-800/80 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    词
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Desktop sync badge */}
          <div className="hidden shrink-0 items-center lg:flex">{renderSyncBadge()}</div>
        </div>
      </footer>
    </>
  );
};
