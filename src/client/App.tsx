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
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import type {
  ApiResponse,
  NeteaseAuthStatus,
  PlaylistSummary,
  QQAuthStatus,
  Track,
} from '../shared/types';
import { NeteaseAuthModal } from './components/NeteaseAuthModal';
import { PlayerBar } from './components/PlayerBar';
import { QQAuthModal } from './components/QQAuthModal';
import { QueuePanel } from './components/QueuePanel';
import {
  SearchAndPlaylistPanel,
  type SearchPlaylistTab,
} from './components/SearchAndPlaylistPanel';
import { parseRoomIdFromPath, useRoomSync } from './hooks/useRoomSync';

const SESSION_TOKEN_KEY = 'qq_session_token';
const NETEASE_SESSION_TOKEN_KEY = 'netease_session_token';
const NICKNAME_KEY = 'shareroom_nickname';

type MobileTab = 'queue' | 'search' | 'playlists' | 'netease';

function getInitialNickname(): string {
  try {
    const saved = window.localStorage.getItem(NICKNAME_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // Ignore storage errors
  }
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `听友_${randomSuffix}`;
}

function getInitialSessionToken(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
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
    members,
    serverTimeOffsetMs,
    connectionStatus,
    lastError,
    clearError,
    enqueue,
    play,
    pause,
    seek,
    next,
    trackEnded,
    removeQueueItem,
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
      window.localStorage.setItem(NICKNAME_KEY, cleaned);
    } catch {
      // Ignore
    }
  };

  const handleAuthSuccess = (token: string, auth: QQAuthStatus) => {
    setSessionToken(token);
    setAuthStatus(auth);
    try {
      window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    } catch {
      // Ignore
    }
  };

  const handleLogout = () => {
    setSessionToken(null);
    setAuthStatus(null);
    try {
      window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
    } catch {
      // Ignore
    }
  };

  const handleNeteaseAuthSuccess = (token: string, auth: NeteaseAuthStatus) => {
    setNeteaseSessionToken(token);
    setNeteaseAuth(auth);
    try {
      window.sessionStorage.setItem(NETEASE_SESSION_TOKEN_KEY, token);
    } catch {
      // Ignore
    }
  };

  const handleNeteaseLogout = () => {
    setNeteaseSessionToken(null);
    setNeteaseAuth(null);
    try {
      window.sessionStorage.removeItem(NETEASE_SESSION_TOKEN_KEY);
    } catch {
      // Ignore
    }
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

  return (
    <div className="min-h-screen bg-slate-950 pb-36 text-slate-100 lg:pb-24">
      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20">
              <Headphones className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-100 sm:text-lg">
                  共享听歌房
                </h1>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-xs text-emerald-300">
                  #{roomId}
                </span>
                <button
                  type="button"
                  onClick={handleCopyInviteLink}
                  title="复制房间链接"
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800/90 px-2 py-0.5 text-xs text-slate-300 transition hover:bg-slate-700"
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
                <span className="inline-flex items-center gap-1">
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

          {/* Right controls: Nickname + QQ Auth */}
          <div className="flex items-center gap-2">
            {editingNickname ? (
              <form onSubmit={handleSaveNickname} className="flex items-center gap-1">
                <input
                  type="text"
                  value={nicknameDraft}
                  onChange={(e) => setNicknameDraft(e.target.value)}
                  maxLength={20}
                  autoFocus
                  className="w-28 rounded-lg border border-emerald-500/60 bg-slate-900 px-2 py-1 text-xs text-slate-100 outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-500 px-2 py-1 text-xs font-semibold text-slate-950"
                >
                  保存
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingNickname(false);
                    setNicknameDraft(nickname);
                  }}
                  className="rounded-lg bg-slate-800 p-1 text-slate-400 hover:text-slate-200"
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
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-700 hover:bg-slate-800"
              >
                <Edit3 className="h-3.5 w-3.5 text-slate-400" />
                <span className="max-w-[90px] truncate">{nickname}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                authStatus?.authenticated
                  ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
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
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  neteaseAuth?.authenticated
                    ? 'border border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                    : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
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
                  className="inline-flex items-center justify-center rounded-xl border border-slate-800 bg-slate-900 p-1.5 text-slate-400 transition hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300"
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
        <div className="mx-auto mt-3 max-w-6xl px-4 sm:px-6">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-2.5 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>
                [{lastError.code}] {lastError.message}
              </span>
            </div>
            <button
              type="button"
              onClick={clearError}
              className="rounded p-1 text-rose-300 hover:bg-rose-500/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Tab Switcher */}
      <div className="mx-auto mt-3 max-w-6xl px-4 lg:hidden">
        <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1">
          <button
            type="button"
            onClick={() => setMobileTab('queue')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
              mobileTab === 'queue'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <ListMusic className="h-3.5 w-3.5" />
            队列 ({queue.length})
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('search')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
              mobileTab === 'search'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            点歌
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('playlists')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
              mobileTab === 'playlists'
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Heart className="h-3.5 w-3.5" />
            QQ歌单
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('netease')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold transition ${
              mobileTab === 'netease'
                ? 'bg-rose-500 text-white'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Disc className="h-3.5 w-3.5" />
            网易云
          </button>
        </div>
      </div>

      {/* Main Content: Desktop 2-Column / Mobile Tabbed */}
      <main className="mx-auto mt-4 max-w-6xl px-4 sm:px-6">
        {/* Desktop layout */}
        <div className="hidden lg:grid lg:grid-cols-12 lg:gap-6">
          <div className="lg:col-span-5">
            <QueuePanel
              queue={queue}
              currentItem={playback.currentItem}
              onRemove={removeQueueItem}
              onNext={next}
              onAddToPlaylist={handleRequestAddToPlaylist}
            />
          </div>
          <div className="lg:col-span-7">
            <SearchAndPlaylistPanel
              sessionToken={sessionToken}
              authStatus={authStatus}
              neteaseSessionToken={neteaseSessionToken}
              neteaseAuthStatus={neteaseAuth}
              onEnqueue={enqueue}
              onOpenAuthModal={() => setIsAuthModalOpen(true)}
              onOpenNeteaseAuthModal={() => setIsNeteaseAuthModalOpen(true)}
            />
          </div>
        </div>

        {/* Mobile layout */}
        <div className="lg:hidden">
          {mobileTab === 'queue' ? (
            <QueuePanel
              queue={queue}
              currentItem={playback.currentItem}
              onRemove={removeQueueItem}
              onNext={next}
              onAddToPlaylist={handleRequestAddToPlaylist}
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
              onOpenAuthModal={() => setIsAuthModalOpen(true)}
              onOpenNeteaseAuthModal={() => setIsNeteaseAuthModalOpen(true)}
              hideTabHeader
            />
          )}
        </div>
      </main>

      {/* Player Bar */}
      <PlayerBar
        playback={playback}
        serverTimeOffsetMs={serverTimeOffsetMs}
        sessionToken={sessionToken}
        neteaseSessionToken={neteaseSessionToken}
        connectionStatus={connectionStatus}
        onPlay={play}
        onPause={pause}
        onSeek={seek}
        onNext={next}
        onTrackEnded={trackEnded}
        onAddToPlaylist={handleRequestAddToPlaylist}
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
