import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Heart,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  SkipBack,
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
  const pendingSeekSecRef = useRef<number | null>(null);
  const autoSkippedQueueIdRef = useRef<string | null>(null);
  const [displaySec, setDisplaySec] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragSec, setDragSec] = useState<number>(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(getInitialVolume);
  const [muted, setMuted] = useState<boolean>(getInitialMuted);
  const [fallbackKey, setFallbackKey] = useState<string | null>(null);
  const [unavailableNotice, setUnavailableNotice] = useState<string | null>(null);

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
  const currentQualityKey = track ? `${track.mid}:${audioQuality}` : '';
  const effectiveQuality: AudioQuality =
    fallbackKey && fallbackKey === currentQualityKey ? 'standard' : audioQuality;

  const streamUrl = useMemo(
    () =>
      buildStreamUrl(
        track,
        {
          qqSessionToken: sessionToken,
          neteaseSessionToken,
        },
        effectiveQuality,
      ),
    [track, sessionToken, neteaseSessionToken, effectiveQuality],
  );

  // Sync audio element with server playback state
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentItem || playback.status === 'idle' || !streamUrl) {
      pendingSeekSecRef.current = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.removeAttribute('data-stream-url');
      audio.load();
      setDisplaySec(0);
      setAutoplayBlocked(false);
      return;
    }

    const targetSec = computeTargetPositionSec(playback, serverTimeOffsetMs, Date.now());
    if (!isDragging) {
      setDisplaySec(targetSec);
    }

    const sourceChanged = audio.getAttribute('data-stream-url') !== streamUrl;
    if (sourceChanged) {
      pendingSeekSecRef.current = targetSec;
      audio.setAttribute('data-stream-url', streamUrl);
      audio.src = streamUrl;
      audio.volume = clampVolume(volume);
      audio.muted = muted;
      audio.load();
    }

    const applySeek = () => {
      if (
        !sourceChanged &&
        durationSec > 0 &&
        shouldSeekCorrection(audio.currentTime || 0, targetSec, 2)
      ) {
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
            if (name === 'AbortError') {
              return;
            }
            if (
              name === 'NotSupportedError' &&
              track &&
              audioQuality !== 'standard' &&
              fallbackKey !== currentQualityKey
            ) {
              setFallbackKey(currentQualityKey);
              return;
            }
            setAutoplayBlocked(true);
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
    volume,
    muted,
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
    if (audio.error || !audio.currentSrc) {
      if (track && audioQuality !== 'standard' && fallbackKey !== currentQualityKey) {
        setFallbackKey(currentQualityKey);
        return;
      }
      audio.load();
    }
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
      .catch((err: unknown) => {
        const name = err instanceof Error ? err.name : '';
        if (
          name === 'NotSupportedError' &&
          track &&
          audioQuality !== 'standard' &&
          fallbackKey !== currentQualityKey
        ) {
          setFallbackKey(currentQualityKey);
          return;
        }
        setAutoplayBlocked(true);
      });
  };

  const handleLoadedMetadata = () => {
    const audio = audioRef.current;
    if (!audio || !currentItem) return;
    audio.volume = clampVolume(volume);
    audio.muted = muted;

    const targetSec =
      pendingSeekSecRef.current !== null
        ? pendingSeekSecRef.current
        : computeTargetPositionSec(playback, serverTimeOffsetMs, Date.now());
    pendingSeekSecRef.current = null;

    if (durationSec > 0 && shouldSeekCorrection(audio.currentTime, targetSec, 2)) {
      try {
        audio.currentTime = targetSec;
      } catch {
        // Ignore
      }
    }
  };

  const handleCanPlay = () => {
    const audio = audioRef.current;
    if (!audio || !currentItem) return;
    audio.volume = clampVolume(volume);
    audio.muted = muted;
    if (playback.status === 'playing' && audio.paused) {
      audio
        .play()
        .then(() => {
          setAutoplayBlocked(false);
        })
        .catch((err: unknown) => {
          const name = err instanceof Error ? err.name : '';
          if (name === 'AbortError') {
            return;
          }
          if (
            name === 'NotSupportedError' &&
            track &&
            audioQuality !== 'standard' &&
            fallbackKey !== currentQualityKey
          ) {
            setFallbackKey(currentQualityKey);
            return;
          }
          setAutoplayBlocked(true);
        });
    }
  };

  const handleAudioError = () => {
    if (track && audioQuality !== 'standard' && fallbackKey !== currentQualityKey) {
      setFallbackKey(currentQualityKey);
      return;
    }
    if (currentItem && autoSkippedQueueIdRef.current !== currentItem.queueId) {
      autoSkippedQueueIdRef.current = currentItem.queueId;
      setUnavailableNotice(`《${currentItem.track.title}》暂无版权或需 VIP，已自动跳过`);
      window.setTimeout(() => setUnavailableNotice(null), 4000);
      onTrackEnded(currentItem.queueId);
    }
  };

  const handleEnded = () => {
    if (currentItem) {
      onTrackEnded(currentItem.queueId);
    }
  };

  const currentSliderValue = isDragging ? dragSec : displaySec;
  const maxSliderValue = durationSec > 0 ? durationSec : 100;
  const progressPercent =
    maxSliderValue > 0
      ? Math.min(100, Math.max(0, (currentSliderValue / maxSliderValue) * 100))
      : 0;
  const recentDanmaku = danmakuEnabled ? chatMessages.slice(-3) : [];
  const isPlaying = playback.status === 'playing';

  const renderSyncBadge = () => {
    if (connectionStatus === 'connected') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
          <Wifi className="h-3 w-3" />
          已同步
        </span>
      );
    }
    if (connectionStatus === 'connecting' || connectionStatus === 'reconnecting') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300">
          <Loader2 className="h-3 w-3 animate-spin" />
          重连中
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-300">
        <WifiOff className="h-3 w-3" />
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
        onCanPlay={handleCanPlay}
        onError={handleAudioError}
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
              className="max-w-xs truncate rounded-full border border-emerald-400/25 bg-slate-900/80 px-3.5 py-1 text-xs text-slate-100 shadow-lg shadow-black/30 backdrop-blur-xl sm:max-w-md"
            >
              <span className="mr-1.5 font-semibold text-emerald-400">{msg.nickname}:</span>
              <span>{msg.text}</span>
            </div>
          ))}
        </div>
      )}

      {/* Unavailable track auto-skip banner */}
      {unavailableNotice && (
        <div className="pointer-events-none fixed inset-x-0 bottom-44 z-40 flex justify-center px-4 lg:bottom-32">
          <div className="rounded-full border border-amber-400/30 bg-slate-900/90 px-4 py-2 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-xl">
            {unavailableNotice}
          </div>
        </div>
      )}

      {/* Mobile autoplay unlock overlay/banner */}
      {autoplayBlocked && isPlaying && currentItem && (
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

      <footer className="relative z-20 shrink-0 border-t border-white/10 bg-[#060a13]/85 shadow-[0_-12px_36px_rgba(0,0,0,0.45)] backdrop-blur-2xl">
        <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-3 py-2.5 sm:px-6 lg:flex-row lg:items-center lg:gap-5 lg:py-3">
          {/* Left: Vinyl cover + track info + favorite + mobile sync */}
          <div className="flex min-w-0 items-center justify-between gap-3 lg:w-72 lg:shrink-0">
            <div className="flex min-w-0 items-center gap-3">
              {/* Vinyl disc */}
              <div
                className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-800 via-slate-950 to-slate-900 p-1 ring-1 ${
                  isPlaying
                    ? 'animate-spin-slow ring-emerald-400/40 shadow-[0_0_20px_rgba(16,185,129,0.28)]'
                    : 'ring-white/15'
                }`}
              >
                {track?.coverUrl ? (
                  <img
                    src={track.coverUrl}
                    alt={track.title}
                    className="h-full w-full rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-emerald-500/25 via-cyan-500/20 to-violet-500/25 text-emerald-300">
                    <Disc3 className="h-5 w-5" />
                  </div>
                )}
                <span className="pointer-events-none absolute h-2.5 w-2.5 rounded-full border border-white/30 bg-[#060a13] shadow-inner" />
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-100">
                  {track ? track.title : '暂无播放歌曲'}
                </p>
                <p className="truncate text-xs text-slate-400">
                  {track
                    ? `${track.artist}${currentItem?.addedBy ? ` · 点歌: ${currentItem.addedBy}` : ''}`
                    : '去搜索或歌单点一首歌吧'}
                </p>
              </div>

              {track && onAddToPlaylist && track.source === 'qq' && (
                <button
                  type="button"
                  onClick={() => onAddToPlaylist(track)}
                  aria-label={`收藏 ${track.title} 到 QQ 歌单`}
                  title="收藏到 QQ 歌单"
                  className="shrink-0 rounded-xl p-2 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-400"
                >
                  <Heart className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="shrink-0 lg:hidden">{renderSyncBadge()}</div>
          </div>

          {/* Center: Transport controls + gradient progress bar */}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled
                  title="共享房间暂不支持切回上一首"
                  aria-label="上一首（暂不可用）"
                  className="hidden h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-500 opacity-50 sm:flex"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  disabled={!currentItem}
                  onClick={isPlaying ? onPause : onPlay}
                  aria-label={isPlaying ? '暂停' : '播放'}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-r from-emerald-400 to-teal-400 text-slate-950 shadow-[0_0_18px_rgba(52,211,153,0.45)] transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500 disabled:shadow-none"
                >
                  {isPlaying ? (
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
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {onChangePlayMode && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangePlayMode(playMode === 'sequence' ? 'single_loop' : 'sequence')
                    }
                    title={playMode === 'single_loop' ? '当前：单曲循环' : '当前：顺序播放'}
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 font-medium transition ${
                      playMode === 'single_loop'
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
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
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 font-medium transition ${
                      autoRecommend
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    自动续播
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="w-10 shrink-0 text-right font-mono text-[11px] text-slate-400">
                {formatTime(currentSliderValue)}
              </span>

              <div className="relative flex flex-1 items-center">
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
                  style={{
                    background: `linear-gradient(to right, rgba(52, 211, 153, 0.85) ${progressPercent}%, rgba(148, 163, 184, 0.2) ${progressPercent}%)`,
                  }}
                  className="studio-range h-1 w-full rounded-full"
                />
              </div>

              <span className="w-10 shrink-0 font-mono text-[11px] text-slate-400">
                {formatTime(durationSec)}
              </span>
            </div>
          </div>

          {/* Right: Quality, EQ, Lyrics, Volume, Sync */}
          <div className="flex flex-wrap items-center justify-between gap-2 lg:shrink-0 lg:justify-end">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {onChangeQuality && (
                <label className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2 py-1 text-slate-300">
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
                <label className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2 py-1 text-slate-300">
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
                  className={`inline-flex items-center justify-center rounded-xl border px-2.5 py-1 font-semibold transition ${
                    lyricsEnabled
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  词
                </button>
              )}
            </div>

            {/* Volume Control */}
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300">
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
                className="studio-range h-1 w-16 sm:w-20"
              />
              <span className="w-7 text-right font-mono text-[10px] text-slate-400">
                {muted ? 0 : Math.round(volume * 100)}%
              </span>
            </div>

            {/* Desktop sync badge */}
            <div className="hidden shrink-0 items-center lg:flex">{renderSyncBadge()}</div>
          </div>
        </div>
      </footer>
    </>
  );
};
