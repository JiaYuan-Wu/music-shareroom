import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Disc,
  Edit3,
  Headphones,
  Heart,
  ListMusic,
  Loader2,
  LogIn,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import type {
  ApiResponse,
  AudioEffectPreset,
  AudioQuality,
  NeteaseAuthStatus,
  PlaylistSummary,
  QQAuthStatus,
  Track,
} from '../shared/types';
import { ChatPanel } from './components/ChatPanel';
import {
  LyricsBackground,
  parseLrc,
  type LyricLine,
} from './components/LyricsBackground';
import { NeteaseAuthModal } from './components/NeteaseAuthModal';
import { PlayerBar } from './components/PlayerBar';
import { QQAuthModal } from './components/QQAuthModal';
import { QueuePanel } from './components/QueuePanel';
import {
  SearchAndPlaylistPanel,
  type SearchPlaylistTab,
} from './components/SearchAndPlaylistPanel';
import { AUDIO_EFFECT_PRESETS } from './hooks/useAudioEffects';
import {
  NICKNAME_STORAGE_KEY,
  parseRoomIdFromPath,
  useRoomSync,
} from './hooks/useRoomSync';

const SESSION_TOKEN_KEY = 'qq_session_token';
const NETEASE_SESSION_TOKEN_KEY = 'netease_session_token';
const AUDIO_QUALITY_KEY = 'shareroom_audio_quality';
const AUDIO_EFFECT_KEY = 'shareroom_audio_effect';
const DANMAKU_ENABLED_KEY = 'shareroom_danmaku_enabled';
const LYRICS_ENABLED_KEY = 'shareroom_lyrics_enabled';

type MobileTab = 'queue' | 'chat' | 'search' | 'playlists' | 'netease';

function getInitialNickname(): string {
  try {
    const saved = window.localStorage.getItem(NICKNAME_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // Ignore storage errors
  }
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const generated = `听友_${randomSuffix}`;
  try {
    window.localStorage.setItem(NICKNAME_STORAGE_KEY, generated);
  } catch {
    // Ignore storage errors
  }
  return generated;
}

function getInitialSessionToken(key: string): string | null {
  try {
    const fromLocal = window.localStorage.getItem(key);
    if (fromLocal) return fromLocal;
    const fromSession = window.sessionStorage.getItem(key);
    if (fromSession) {
      window.localStorage.setItem(key, fromSession);
      window.sessionStorage.removeItem(key);
      return fromSession;
    }
    return null;
  } catch {
    return null;
  }
}

function getInitialAudioQuality(): AudioQuality {
  try {
    const saved = window.localStorage.getItem(AUDIO_QUALITY_KEY);
    if (saved === 'standard' || saved === 'hq' || saved === 'sq') {
      return saved;
    }
  } catch {
    // Ignore
  }
  return 'standard';
}

function getInitialAudioEffect(): AudioEffectPreset {
  try {
    const saved = window.localStorage.getItem(AUDIO_EFFECT_KEY);
    if (saved && saved in AUDIO_EFFECT_PRESETS) {
      return saved as AudioEffectPreset;
    }
  } catch {
    // Ignore
  }
  return 'flat';
}

function getInitialDanmakuEnabled(): boolean {
  try {
    const saved = window.localStorage.getItem(DANMAKU_ENABLED_KEY);
    if (saved === 'false') return false;
  } catch {
    // Ignore
  }
  return true;
}

function getInitialLyricsEnabled(): boolean {
  try {
    const saved = window.localStorage.getItem(LYRICS_ENABLED_KEY);
    if (saved === 'false') return false;
  } catch {
    // Ignore
  }
  return true;
}

export default function App() {
  const [roomId, setRoomId] = useState<string>(() =>
    parseRoomIdFromPath(window.location.pathname),
  );
  const [nickname, setNickname] = useState<string>(getInitialNickname);
  const [editingNickname, setEditingNickname] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState(nickname);

  const [sessionToken, setSessionToken] = useState<string | null>(() =>
    getInitialSessionToken(SESSION_TOKEN_KEY),
  );
  const [authStatus, setAuthStatus] = useState<QQAuthStatus | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  const [neteaseSessionToken, setNeteaseSessionToken] = useState<string | null>(() =>
    getInitialSessionToken(NETEASE_SESSION_TOKEN_KEY),
  );
  const [neteaseAuth, setNeteaseAuth] = useState<NeteaseAuthStatus | null>(null);
  const [isNeteaseAuthModalOpen, setIsNeteaseAuthModalOpen] = useState(false);

  const [mobileTab, setMobileTab] = useState<MobileTab>('queue');
  const [copiedLink, setCopiedLink] = useState(false);

  const [audioQuality, setAudioQuality] = useState<AudioQuality>(getInitialAudioQuality);
  const [audioEffect, setAudioEffect] = useState<AudioEffectPreset>(getInitialAudioEffect);
  const [danmakuEnabled, setDanmakuEnabled] = useState<boolean>(getInitialDanmakuEnabled);
  const [lyricsEnabled, setLyricsEnabled] = useState<boolean>(getInitialLyricsEnabled);
  const [lyricLines, setLyricLines] = useState<LyricLine[]>([]);
  const [lyricTimeSec, setLyricTimeSec] = useState<number>(0);

  // Add-to-playlist modal state
  const [favoriteTargetTrack, setFavoriteTargetTrack] = useState<Track | null>(null);
  const [userPlaylists, setUserPlaylists] = useState<PlaylistSummary[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [playlistsError, setPlaylistsError] = useState<string | null>(null);
  const [addingPlaylistId, setAddingPlaylistId] = useState<string | null>(null);
  const [favoriteFeedback, setFavoriteFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const {
    playback,
    queue,
    playlistQueue,
    activePlaylistQueueId,
    recommendQueue,
    history,
    playMode,
    autoRecommend,
    chatMessages,
    members,
    serverTimeOffsetMs,
    connectionStatus,
    lastError,
    clearError,
    enqueue,
    enqueuePlaylistGroup,
    removePlaylistGroup,
    play,
    pause,
    seek,
    next,
    trackEnded,
    removeQueueItem,
    sendChat,
    setPlayMode,
    setAutoRecommend,
    requeueHistory,
    playRecommendItem,
    removeRecommendItem,
    refreshRecommend,
  } = useRoomSync({ roomId, nickname });

  // Handle browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      setRoomId(parseRoomIdFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Verify existing sessionToken on mount
  useEffect(() => {
    if (!sessionToken) {
      setAuthStatus(null);
      return;
    }

    let cancelled = false;
    fetch('/api/qq/auth/status', {
      headers: { 'X-QQ-Session': sessionToken },
    })
      .then((res) => res.json() as Promise<ApiResponse<QQAuthStatus>>)
      .then((json) => {
        if (cancelled) return;
        if (json.ok && json.data.authenticated) {
          setAuthStatus(json.data);
        } else {
          setAuthStatus(null);
          setSessionToken(null);
          try {
            window.localStorage.removeItem(SESSION_TOKEN_KEY);
            window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
          } catch {
            // Ignore
          }
        }
      })
      .catch(() => {
        // Ignore network errors on initial check
      });

    return () => {
      cancelled = true;
    };
  }, [sessionToken]);

  const currentTrackMid = playback.currentItem?.track.mid ?? '';
  const currentTrackSource = playback.currentItem?.track.source ?? 'qq';

  // Fetch lyrics when current track changes
  useEffect(() => {
    if (!currentTrackMid) {
      setLyricLines([]);
      setLyricTimeSec(0);
      return;
    }

    let cancelled = false;
    const endpoint =
      currentTrackSource === 'netease'
        ? `/api/netease/lyric/${encodeURIComponent(currentTrackMid)}`
        : `/api/qq/lyric/${encodeURIComponent(currentTrackMid)}`;

    const headers: Record<string, string> = {};
    if (currentTrackSource !== 'netease' && sessionToken) {
      headers['X-QQ-Session'] = sessionToken;
    }

    fetch(endpoint, { headers })
      .then((res) => res.json() as Promise<ApiResponse<{ lrc: string }>>)
      .then((json) => {
        if (cancelled) return;
        if (json.ok && json.data?.lrc) {
          setLyricLines(parseLrc(json.data.lrc));
        } else {
          setLyricLines([]);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyricLines([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentTrackMid, currentTrackSource, sessionToken]);

  // Verify existing Netease sessionToken on mount
  useEffect(() => {
    if (!neteaseSessionToken) {
      setNeteaseAuth(null);
      return;
    }

    let cancelled = false;
    fetch('/api/netease/auth/status', {
      headers: { 'X-Netease-Session': neteaseSessionToken },
    })
      .then((res) => res.json() as Promise<ApiResponse<NeteaseAuthStatus>>)
      .then((json) => {
        if (cancelled) return;
        if (json.ok && json.data.authenticated) {
          setNeteaseAuth(json.data);
        } else {
          setNeteaseAuth(null);
          setNeteaseSessionToken(null);
          try {
            window.localStorage.removeItem(NETEASE_SESSION_TOKEN_KEY);
            window.sessionStorage.removeItem(NETEASE_SESSION_TOKEN_KEY);
          } catch {
            // Ignore
          }
        }
      })
      .catch(() => {
        // Ignore network errors on initial check
      });

    return () => {
      cancelled = true;
    };
  }, [neteaseSessionToken]);

  const handleSaveNickname = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nicknameDraft.trim().slice(0, 20);
    if (!cleaned) return;
    setNickname(cleaned);
    setEditingNickname(false);
    try {
      window.localStorage.setItem(NICKNAME_STORAGE_KEY, cleaned);
    } catch {
      // Ignore
    }
  };

  const handleAuthSuccess = (token: string, auth: QQAuthStatus) => {
    setSessionToken(token);
    setAuthStatus(auth);
    try {
      window.localStorage.setItem(SESSION_TOKEN_KEY, token);
    } catch {
      // Ignore
    }
  };

  const handleLogout = () => {
    setSessionToken(null);
    setAuthStatus(null);
    try {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
      window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
    } catch {
      // Ignore
    }
  };

  const handleNeteaseAuthSuccess = (token: string, auth: NeteaseAuthStatus) => {
    setNeteaseSessionToken(token);
    setNeteaseAuth(auth);
    try {
      window.localStorage.setItem(NETEASE_SESSION_TOKEN_KEY, token);
    } catch {
      // Ignore
    }
  };

  const handleNeteaseLogout = () => {
    setNeteaseSessionToken(null);
    setNeteaseAuth(null);
    try {
      window.localStorage.removeItem(NETEASE_SESSION_TOKEN_KEY);
      window.sessionStorage.removeItem(NETEASE_SESSION_TOKEN_KEY);
    } catch {
      // Ignore
    }
  };

  const handleChangeQuality = (quality: AudioQuality) => {
    setAudioQuality(quality);
    try {
      window.localStorage.setItem(AUDIO_QUALITY_KEY, quality);
    } catch {
      // Ignore
    }
  };

  const handleChangeEffect = (effect: AudioEffectPreset) => {
    setAudioEffect(effect);
    try {
      window.localStorage.setItem(AUDIO_EFFECT_KEY, effect);
    } catch {
      // Ignore
    }
  };

  const handleToggleDanmaku = () => {
    setDanmakuEnabled((prev) => {
      const nextValue = !prev;
      try {
        window.localStorage.setItem(DANMAKU_ENABLED_KEY, String(nextValue));
      } catch {
        // Ignore
      }
      return nextValue;
    });
  };

  const handleToggleLyrics = () => {
    setLyricsEnabled((prev) => {
      const nextValue = !prev;
      try {
        window.localStorage.setItem(LYRICS_ENABLED_KEY, String(nextValue));
      } catch {
        // Ignore
      }
      return nextValue;
    });
  };

  const handleCopyInviteLink = async () => {
    const targetUrl =
      roomId === 'main'
        ? `${window.location.origin}/`
        : `${window.location.origin}/room/${encodeURIComponent(roomId)}`;
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard errors
    }
  };

  const fetchUserPlaylists = useCallback(async (token: string) => {
    setPlaylistsLoading(true);
    setPlaylistsError(null);
    try {
      const res = await fetch('/api/qq/playlists', {
        headers: { 'X-QQ-Session': token },
      });
      const json = (await res.json()) as ApiResponse<{
        playlists: PlaylistSummary[];
      }>;
      if (!json.ok) {
        setPlaylistsError(json.error.message || '获取歌单失败');
        setUserPlaylists([]);
      } else {
        setUserPlaylists(json.data.playlists);
      }
    } catch {
      setPlaylistsError('网络异常，无法读取歌单');
      setUserPlaylists([]);
    } finally {
      setPlaylistsLoading(false);
    }
  }, []);

  const handleRequestAddToPlaylist = (track: Track) => {
    if (!sessionToken || !authStatus?.authenticated) {
      setIsAuthModalOpen(true);
      return;
    }
    setFavoriteTargetTrack(track);
    setFavoriteFeedback(null);
    void fetchUserPlaylists(sessionToken);
  };

  const handleConfirmAddToPlaylist = async (playlist: PlaylistSummary) => {
    if (!favoriteTargetTrack || !sessionToken) return;
    setAddingPlaylistId(playlist.id);
    setFavoriteFeedback(null);
    try {
      const res = await fetch(
        `/api/qq/playlists/${encodeURIComponent(playlist.id)}/tracks`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-QQ-Session': sessionToken,
          },
          body: JSON.stringify({
            mid: favoriteTargetTrack.mid,
            dirId: playlist.dirId,
            id: favoriteTargetTrack.id,
            title: favoriteTargetTrack.title,
            artist: favoriteTargetTrack.artist,
            album: favoriteTargetTrack.album,
            coverUrl: favoriteTargetTrack.coverUrl,
            durationSec: favoriteTargetTrack.durationSec,
          }),
        },
      );
      const json = (await res.json()) as ApiResponse<{
        added: true;
        playlistId: string;
        mid: string;
      }>;
      if (!json.ok) {
        setFavoriteFeedback({
          type: 'error',
          message: json.error.message || '收藏失败',
        });
      } else {
        setFavoriteFeedback({
          type: 'success',
          message: `已将《${favoriteTargetTrack.title}》加入「${playlist.title}」`,
        });
        setUserPlaylists((prev) =>
          prev.map((pl) =>
            pl.id === playlist.id
              ? { ...pl, songCount: pl.songCount + 1 }
              : pl,
          ),
        );
      }
    } catch {
      setFavoriteFeedback({
        type: 'error',
        message: '网络异常，收藏歌曲失败',
      });
    } finally {
      setAddingPlaylistId(null);
    }
  };

  const searchTabForMobile: SearchPlaylistTab =
    mobileTab === 'playlists' || mobileTab === 'netease' ? mobileTab : 'search';
  const currentCoverUrl = playback.currentItem?.track.coverUrl;

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-hidden bg-[#060a13] text-slate-100 lg:h-dvh lg:overflow-hidden">
      {/* Ambient Background Aura Layer */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        {currentCoverUrl ? (
          <>
            <img
              src={currentCoverUrl}
              alt=""
              className="h-full w-full scale-125 object-cover opacity-25 blur-3xl saturate-150 transition-all duration-1000"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#060a13]/75 via-[#060a13]/85 to-[#060a13]/95" />
          </>
        ) : (
          <>
            <div className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-emerald-500/15 blur-3xl" />
            <div className="absolute right-[-6rem] top-1/4 h-[26rem] w-[26rem] rounded-full bg-cyan-500/12 blur-3xl" />
            <div className="absolute -bottom-24 left-1/3 h-96 w-96 rounded-full bg-violet-500/14 blur-3xl" />
          </>
        )}
      </div>

      {/* Top Header */}
      <header className="relative z-20 shrink-0 border-b border-white/10 bg-[#060a13]/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950 shadow-lg shadow-emerald-500/25">
              <Headphones className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-100 sm:text-lg">
                  共享听歌房
                </h1>
                <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-xs text-emerald-300">
                  #{roomId}
                </span>
                <button
                  type="button"
                  onClick={handleCopyInviteLink}
                  title="复制房间链接"
                  className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-xs text-slate-300 transition hover:bg-white/15"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span className="hidden sm:inline">已复制</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span className="hidden sm:inline">邀请</span>
                    </>
                  )}
                </button>
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                  </span>
                  <Users className="h-3.5 w-3.5 text-emerald-400" />
                  在线 {members.length} 人
                </span>
                {members.length > 0 && (
                  <span className="hidden max-w-xs truncate text-slate-500 sm:inline">
                    ({members.map((m) => m.nickname).join(', ')})
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right controls: Nickname + QQ Auth + Netease Auth */}
          <div className="flex flex-wrap items-center gap-2">
            {editingNickname ? (
              <form onSubmit={handleSaveNickname} className="flex items-center gap-1">
                <input
                  type="text"
                  value={nicknameDraft}
                  onChange={(e) => setNicknameDraft(e.target.value)}
                  maxLength={20}
                  autoFocus
                  className="w-28 rounded-xl border border-emerald-400/60 bg-slate-900/90 px-2.5 py-1 text-xs text-slate-100 outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-slate-950"
                >
                  保存
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingNickname(false);
                    setNicknameDraft(nickname);
                  }}
                  className="rounded-xl border border-white/10 bg-white/5 p-1 text-slate-400 hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setNicknameDraft(nickname);
                  setEditingNickname(true);
                }}
                title="修改临时昵称"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-white/20 hover:bg-white/10"
              >
                <Edit3 className="h-3.5 w-3.5 text-slate-400" />
                <span className="max-w-[90px] truncate">{nickname}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                authStatus?.authenticated
                  ? 'border border-emerald-400/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'border border-white/10 bg-white/5 text-slate-100 hover:bg-white/15'
              }`}
            >
              <LogIn className="h-3.5 w-3.5" />
              {authStatus?.authenticated
                ? authStatus.nickname || authStatus.uin || 'QQ 已登录'
                : 'QQ 授权'}
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setIsNeteaseAuthModalOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  neteaseAuth?.authenticated
                    ? 'border border-rose-400/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                    : 'border border-white/10 bg-white/5 text-slate-100 hover:bg-white/15'
                }`}
              >
                <Disc className="h-3.5 w-3.5" />
                {neteaseAuth?.authenticated
                  ? neteaseAuth.nickname || neteaseAuth.uid || '网易云已登录'
                  : '网易云登录'}
              </button>
              {neteaseAuth?.authenticated && (
                <button
                  type="button"
                  onClick={handleNeteaseLogout}
                  title="退出网易云登录"
                  aria-label="退出网易云登录"
                  className="inline-flex items-center justify-center rounded-full border border-white/10 bg-white/5 p-1.5 text-slate-400 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-rose-300"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Error Toast */}
      {lastError && (
        <div className="relative z-20 mx-auto mt-2.5 w-full max-w-7xl shrink-0 px-3 sm:px-6">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200 backdrop-blur-xl">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>
                [{lastError.code}] {lastError.message}
              </span>
            </div>
            <button
              type="button"
              onClick={clearError}
              className="rounded-lg p-1 text-rose-300 hover:bg-rose-500/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content: Desktop 2-Column / Mobile Tabbed */}
      <main className="relative z-10 mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col px-3 py-3 sm:px-6 lg:py-4">
        {/* Mobile Tab Switcher */}
        <div className="mb-3 shrink-0 lg:hidden">
          <div className="grid grid-cols-5 gap-1 rounded-2xl border border-white/10 bg-slate-900/75 p-1 backdrop-blur-xl">
            <button
              type="button"
              onClick={() => setMobileTab('queue')}
              className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold transition ${
                mobileTab === 'queue'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <ListMusic className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">队列 ({queue.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('chat')}
              className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold transition ${
                mobileTab === 'chat'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">聊天</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('search')}
              className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold transition ${
                mobileTab === 'search'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">点歌</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('playlists')}
              className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold transition ${
                mobileTab === 'playlists'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <Heart className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">QQ歌单</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('netease')}
              className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold transition ${
                mobileTab === 'netease'
                  ? 'bg-rose-500 text-white shadow-sm shadow-rose-500/30'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <Disc className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">网易云</span>
            </button>
          </div>
        </div>

        {/* Desktop layout: Left 7 cols Search & Playlists | Right 5 cols Queue + Chat */}
        <div className="hidden min-h-0 flex-1 lg:grid lg:grid-cols-12 lg:gap-5">
          <div className="flex min-h-0 flex-col lg:col-span-7">
            <SearchAndPlaylistPanel
              sessionToken={sessionToken}
              authStatus={authStatus}
              neteaseSessionToken={neteaseSessionToken}
              neteaseAuthStatus={neteaseAuth}
              onEnqueue={enqueue}
              onEnqueuePlaylistGroup={enqueuePlaylistGroup}
              onOpenAuthModal={() => setIsAuthModalOpen(true)}
              onOpenNeteaseAuthModal={() => setIsNeteaseAuthModalOpen(true)}
            />
          </div>
          <div className="flex min-h-0 flex-col gap-4 lg:col-span-5">
            <div className="flex min-h-0 flex-1 flex-col">
              <QueuePanel
                queue={queue}
                playlistQueue={playlistQueue}
                activePlaylistQueueId={activePlaylistQueueId}
                recommendQueue={recommendQueue}
                history={history}
                currentItem={playback.currentItem}
                autoRecommend={autoRecommend}
                onRemove={removeQueueItem}
                onRemovePlaylistGroup={removePlaylistGroup}
                onNext={next}
                onRequeueHistory={requeueHistory}
                onAddToPlaylist={handleRequestAddToPlaylist}
                onPlayRecommendItem={playRecommendItem}
                onRemoveRecommendItem={removeRecommendItem}
                onRefreshRecommend={refreshRecommend}
              />
            </div>
            <div className="h-60 shrink-0">
              <ChatPanel
                messages={chatMessages}
                currentNickname={nickname}
                danmakuEnabled={danmakuEnabled}
                onToggleDanmaku={handleToggleDanmaku}
                onSendChat={sendChat}
              />
            </div>
          </div>
        </div>

        {/* Mobile layout */}
        <div className="flex min-h-0 flex-1 flex-col pb-4 lg:hidden">
          {mobileTab === 'queue' ? (
            <QueuePanel
              queue={queue}
              playlistQueue={playlistQueue}
              activePlaylistQueueId={activePlaylistQueueId}
              recommendQueue={recommendQueue}
              history={history}
              currentItem={playback.currentItem}
              autoRecommend={autoRecommend}
              onRemove={removeQueueItem}
              onRemovePlaylistGroup={removePlaylistGroup}
              onNext={next}
              onRequeueHistory={requeueHistory}
              onAddToPlaylist={handleRequestAddToPlaylist}
              onPlayRecommendItem={playRecommendItem}
              onRemoveRecommendItem={removeRecommendItem}
              onRefreshRecommend={refreshRecommend}
            />
          ) : mobileTab === 'chat' ? (
            <ChatPanel
              messages={chatMessages}
              currentNickname={nickname}
              danmakuEnabled={danmakuEnabled}
              onToggleDanmaku={handleToggleDanmaku}
              onSendChat={sendChat}
            />
          ) : (
            <SearchAndPlaylistPanel
              sessionToken={sessionToken}
              authStatus={authStatus}
              neteaseSessionToken={neteaseSessionToken}
              neteaseAuthStatus={neteaseAuth}
              activeTab={searchTabForMobile}
              onTabChange={(t) => setMobileTab(t)}
              onEnqueue={enqueue}
              onEnqueuePlaylistGroup={enqueuePlaylistGroup}
              onOpenAuthModal={() => setIsAuthModalOpen(true)}
              onOpenNeteaseAuthModal={() => setIsNeteaseAuthModalOpen(true)}
              hideTabHeader
            />
          )}
        </div>
      </main>

      {/* Realtime Lyrics Strip */}
      <LyricsBackground
        lines={lyricLines}
        currentSec={lyricTimeSec}
        enabled={lyricsEnabled}
      />

      {/* Player Bar */}
      <PlayerBar
        playback={playback}
        serverTimeOffsetMs={serverTimeOffsetMs}
        sessionToken={sessionToken}
        neteaseSessionToken={neteaseSessionToken}
        connectionStatus={connectionStatus}
        playMode={playMode}
        autoRecommend={autoRecommend}
        audioQuality={audioQuality}
        audioEffect={audioEffect}
        chatMessages={chatMessages}
        danmakuEnabled={danmakuEnabled}
        lyricsEnabled={lyricsEnabled}
        onPlay={play}
        onPause={pause}
        onSeek={seek}
        onNext={next}
        onTrackEnded={trackEnded}
        onAddToPlaylist={handleRequestAddToPlaylist}
        onChangePlayMode={setPlayMode}
        onChangeAutoRecommend={setAutoRecommend}
        onChangeQuality={handleChangeQuality}
        onChangeEffect={handleChangeEffect}
        onToggleLyrics={handleToggleLyrics}
        onTimeUpdate={setLyricTimeSec}
      />

      {/* Add to Playlist Modal */}
      {favoriteTargetTrack && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700/80 bg-slate-900 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-100">
                  选择要加入的歌单
                </h3>
                <p className="mt-0.5 truncate text-xs text-slate-400">
                  {favoriteTargetTrack.title} · {favoriteTargetTrack.artist}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {sessionToken && (
                  <button
                    type="button"
                    disabled={playlistsLoading}
                    onClick={() => void fetchUserPlaylists(sessionToken)}
                    title="刷新歌单"
                    aria-label="刷新歌单"
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${playlistsLoading ? 'animate-spin' : ''}`}
                    />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFavoriteTargetTrack(null)}
                  aria-label="关闭收藏弹窗"
                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {favoriteFeedback && (
              <div
                className={`mb-3 rounded-xl border px-3 py-2 text-xs ${
                  favoriteFeedback.type === 'success'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                }`}
              >
                {favoriteFeedback.message}
              </div>
            )}

            {playlistsLoading ? (
              <div className="flex items-center justify-center py-10 text-slate-400">
                <Loader2 className="mr-2 h-5 w-5 animate-spin text-emerald-400" />
                <span className="text-sm">加载个人歌单中...</span>
              </div>
            ) : playlistsError ? (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-center">
                <p className="text-xs text-rose-200">{playlistsError}</p>
                {sessionToken && (
                  <button
                    type="button"
                    onClick={() => void fetchUserPlaylists(sessionToken)}
                    className="mt-2 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    重试
                  </button>
                )}
              </div>
            ) : userPlaylists.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">
                暂无可用个人歌单
              </div>
            ) : (
              <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
                {userPlaylists.map((pl) => {
                  const isAdding = addingPlaylistId === pl.id;
                  return (
                    <li key={pl.id}>
                      <button
                        type="button"
                        disabled={Boolean(addingPlaylistId)}
                        onClick={() => void handleConfirmAddToPlaylist(pl)}
                        className="flex w-full items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-left transition hover:border-emerald-500/50 hover:bg-slate-800/80 disabled:opacity-60"
                      >
                        {pl.coverUrl ? (
                          <img
                            src={pl.coverUrl}
                            alt={pl.title}
                            className="h-10 w-10 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-emerald-400">
                            <Disc className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-100">
                            {pl.title}
                          </p>
                          <p className="text-xs text-slate-400">
                            {pl.songCount} 首歌曲
                          </p>
                        </div>
                        {isAdding ? (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-400" />
                        ) : (
                          <Heart className="h-4 w-4 shrink-0 text-slate-400" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* QQ Auth Modal */}
      <QQAuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        authStatus={authStatus}
        onAuthSuccess={handleAuthSuccess}
        onLogout={handleLogout}
      />

      {/* Netease Auth Modal */}
      <NeteaseAuthModal
        isOpen={isNeteaseAuthModalOpen}
        onClose={() => setIsNeteaseAuthModalOpen(false)}
        authStatus={neteaseAuth}
        onAuthSuccess={handleNeteaseAuthSuccess}
        onLogout={handleNeteaseLogout}
      />
    </div>
  );
}
