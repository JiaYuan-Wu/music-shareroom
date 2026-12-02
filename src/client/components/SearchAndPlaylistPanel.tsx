import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Disc,
  Heart,
  ListPlus,
  Loader2,
  LogIn,
  Music2,
  Play,
  Plus,
  Search,
  Shuffle,
} from 'lucide-react';
import type {
  ApiResponse,
  NeteaseAuthStatus,
  PlaylistSummary,
  QQAuthStatus,
  Track,
} from '../../shared/types';

export type SearchPlaylistTab = 'search' | 'playlists' | 'netease';

export interface SearchAndPlaylistPanelProps {
  sessionToken: string | null;
  authStatus: QQAuthStatus | null;
  neteaseSessionToken: string | null;
  neteaseAuthStatus: NeteaseAuthStatus | null;
  activeTab?: SearchPlaylistTab;
  onTabChange?: (tab: SearchPlaylistTab) => void;
  onEnqueue: (track: Track, playNext?: boolean) => void;
  onEnqueueBatch?: (tracks: Track[], options?: { shuffle?: boolean; replaceQueue?: boolean }) => void;
  onOpenAuthModal: () => void;
  onOpenNeteaseAuthModal: () => void;
  hideTabHeader?: boolean;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '--:--';
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const SearchAndPlaylistPanel: React.FC<SearchAndPlaylistPanelProps> = ({
  sessionToken,
  authStatus,
  neteaseSessionToken,
  neteaseAuthStatus,
  activeTab: controlledTab,
  onTabChange,
  onEnqueue,
  onEnqueueBatch,
  onOpenAuthModal,
  onOpenNeteaseAuthModal,
  hideTabHeader = false,
}) => {
  const [internalTab, setInternalTab] = useState<SearchPlaylistTab>('search');
  const activeTab = controlledTab ?? internalTab;

  const setTab = (tab: SearchPlaylistTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setInternalTab(tab);
    }
  };

  // Search state
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // QQ Playlist state
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [playlistsError, setPlaylistsError] = useState<string | null>(null);
  const [selectedPlaylist, setSelectedPlaylist] = useState<PlaylistSummary | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [playlistTracksLoading, setPlaylistTracksLoading] = useState(false);

  // Netease Playlist state
  const [neteasePlaylists, setNeteasePlaylists] = useState<PlaylistSummary[]>([]);
  const [neteasePlaylistsLoading, setNeteasePlaylistsLoading] = useState(false);
  const [neteasePlaylistsError, setNeteasePlaylistsError] = useState<string | null>(null);
  const [selectedNeteasePlaylist, setSelectedNeteasePlaylist] = useState<PlaylistSummary | null>(null);
  const [neteasePlaylistTracks, setNeteasePlaylistTracks] = useState<Track[]>([]);
  const [neteasePlaylistTracksLoading, setNeteasePlaylistTracksLoading] = useState(false);

  // Batch play state
  const [replaceQueueOnBatch, setReplaceQueueOnBatch] = useState(false);
  const [batchFeedback, setBatchFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!batchFeedback) return;
    const timer = window.setTimeout(() => setBatchFeedback(null), 2500);
    return () => window.clearTimeout(timer);
  }, [batchFeedback]);

  const handleBatchPlay = useCallback(
    (tracks: Track[], shuffle: boolean) => {
      if (tracks.length === 0 || !onEnqueueBatch) return;
      onEnqueueBatch(tracks, { shuffle, replaceQueue: replaceQueueOnBatch });
      setBatchFeedback(
        `${replaceQueueOnBatch ? '已替换队列并' : '已批量'}加入 ${tracks.length} 首（${shuffle ? '随机' : '顺序'}）`,
      );
    },
    [onEnqueueBatch, replaceQueueOnBatch],
  );

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    setSearchLoading(true);
    setSearchError(null);
    setHasSearched(true);

    try {
      const headers: Record<string, string> = {};
      if (sessionToken) {
        headers['X-QQ-Session'] = sessionToken;
      }
      const res = await fetch(
        `/api/qq/search?q=${encodeURIComponent(trimmed)}&limit=20`,
        { headers },
      );
      const json = (await res.json()) as ApiResponse<{ tracks: Track[] }>;
      if (!json.ok) {
        setSearchError(json.error.message || '搜索失败');
        setSearchResults([]);
      } else {
        setSearchResults(json.data.tracks);
      }
    } catch {
      setSearchError('网络异常，搜索请求失败');
      setSearchResults([]);
    } finally {
      setSearchLoading(false);
    }
  };

  const loadPlaylists = useCallback(async () => {
    if (!sessionToken) return;
    setPlaylistsLoading(true);
    setPlaylistsError(null);
    try {
      const res = await fetch('/api/qq/playlists', {
        headers: { 'X-QQ-Session': sessionToken },
      });
      const json = (await res.json()) as ApiResponse<{ playlists: PlaylistSummary[] }>;
      if (!json.ok) {
        setPlaylistsError(json.error.message || '获取歌单失败');
        setPlaylists([]);
      } else {
        setPlaylists(json.data.playlists);
      }
    } catch {
      setPlaylistsError('网络异常，无法读取歌单');
      setPlaylists([]);
    } finally {
      setPlaylistsLoading(false);
    }
  }, [sessionToken]);

  useEffect(() => {
    if (activeTab === 'playlists' && sessionToken && authStatus?.authenticated) {
      void loadPlaylists();
    }
  }, [activeTab, sessionToken, authStatus?.authenticated, loadPlaylists]);

  const loadNeteasePlaylists = useCallback(async () => {
    if (!neteaseSessionToken) return;
    setNeteasePlaylistsLoading(true);
    setNeteasePlaylistsError(null);
    try {
      const res = await fetch('/api/netease/playlists', {
        headers: { 'X-Netease-Session': neteaseSessionToken },
      });
      const json = (await res.json()) as ApiResponse<{ playlists: PlaylistSummary[] }>;
      if (!json.ok) {
        setNeteasePlaylistsError(json.error.message || '获取网易云歌单失败');
        setNeteasePlaylists([]);
      } else {
        setNeteasePlaylists(json.data.playlists);
      }
    } catch {
      setNeteasePlaylistsError('网络异常，无法读取网易云歌单');
      setNeteasePlaylists([]);
    } finally {
      setNeteasePlaylistsLoading(false);
    }
  }, [neteaseSessionToken]);

  useEffect(() => {
    if (activeTab === 'netease' && neteaseSessionToken && neteaseAuthStatus?.authenticated) {
      void loadNeteasePlaylists();
    }
  }, [activeTab, neteaseSessionToken, neteaseAuthStatus?.authenticated, loadNeteasePlaylists]);

  const handleSelectPlaylist = async (playlist: PlaylistSummary) => {
    setSelectedPlaylist(playlist);
    setPlaylistTracksLoading(true);
    setPlaylistsError(null);

    try {
      const headers: Record<string, string> = {};
      if (sessionToken) {
        headers['X-QQ-Session'] = sessionToken;
      }
      const res = await fetch(
        `/api/qq/playlists/${encodeURIComponent(playlist.id)}/tracks`,
        { headers },
      );
      const json = (await res.json()) as ApiResponse<{ tracks: Track[] }>;
      if (!json.ok) {
        setPlaylistsError(json.error.message || '加载歌单歌曲失败');
        setPlaylistTracks([]);
      } else {
        setPlaylistTracks(json.data.tracks);
      }
    } catch {
      setPlaylistsError('网络异常，加载歌单歌曲失败');
      setPlaylistTracks([]);
    } finally {
      setPlaylistTracksLoading(false);
    }
  };

  const handleSelectNeteasePlaylist = async (playlist: PlaylistSummary) => {
    setSelectedNeteasePlaylist(playlist);
    setNeteasePlaylistTracksLoading(true);
    setNeteasePlaylistsError(null);

    try {
      const headers: Record<string, string> = {};
      if (neteaseSessionToken) {
        headers['X-Netease-Session'] = neteaseSessionToken;
      }
      const res = await fetch(
        `/api/netease/playlists/${encodeURIComponent(playlist.id)}/tracks`,
        { headers },
      );
      const json = (await res.json()) as ApiResponse<{ tracks: Track[] }>;
      if (!json.ok) {
        setNeteasePlaylistsError(json.error.message || '加载网易云歌单歌曲失败');
        setNeteasePlaylistTracks([]);
      } else {
        setNeteasePlaylistTracks(json.data.tracks);
      }
    } catch {
      setNeteasePlaylistsError('网络异常，加载网易云歌单歌曲失败');
      setNeteasePlaylistTracks([]);
    } finally {
      setNeteasePlaylistTracksLoading(false);
    }
  };

  const renderSourceBadge = (source: Track['source']) => {
    if (source === 'netease') {
      return (
        <span className="shrink-0 rounded-md border border-rose-400/25 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">
          网易云
        </span>
      );
    }
    if (source === 'qq') {
      return (
        <span className="shrink-0 rounded-md border border-emerald-400/25 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
          QQ
        </span>
      );
    }
    return null;
  };

  const renderTrackRow = (track: Track) => (
    <li
      key={`${track.source}-${track.mid}`}
      className="flex items-center gap-3 rounded-xl border border-white/10 bg-slate-950/45 p-2.5 transition hover:border-white/20 hover:bg-white/[0.06]"
    >
      {track.coverUrl ? (
        <img
          src={track.coverUrl}
          alt={track.title}
          className="h-11 w-11 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
        />
      ) : (
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 text-slate-400">
          <Music2 className="h-5 w-5" />
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-sm font-medium text-slate-100">{track.title}</p>
          {renderSourceBadge(track.source)}
        </div>
        <p className="truncate text-xs text-slate-400">
          {track.artist}
          {track.album ? ` · ${track.album}` : ''}
        </p>
      </div>

      <span className="hidden shrink-0 font-mono text-xs text-slate-500 sm:inline">
        {formatDuration(track.durationSec)}
      </span>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => onEnqueue(track, false)}
          title="加入播放队列"
          className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500 hover:text-slate-950"
        >
          <Plus className="h-3.5 w-3.5" />
          点歌
        </button>
        <button
          type="button"
          onClick={() => onEnqueue(track, true)}
          title="插播为下一首"
          className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-white/15 hover:text-white"
        >
          <ListPlus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">插播</span>
        </button>
      </div>
    </li>
  );

  const renderPlaylistView = ({
    isAuthenticated,
    emptyTitle,
    emptyDesc,
    loginLabel,
    onLoginClick,
    selected,
    onBack,
    tracks,
    tracksLoading,
    items,
    itemsLoading,
    error,
    onSelectItem,
    accentClass,
  }: {
    isAuthenticated: boolean;
    emptyTitle: string;
    emptyDesc: string;
    loginLabel: string;
    onLoginClick: () => void;
    selected: PlaylistSummary | null;
    onBack: () => void;
    tracks: Track[];
    tracksLoading: boolean;
    items: PlaylistSummary[];
    itemsLoading: boolean;
    error: string | null;
    onSelectItem: (playlist: PlaylistSummary) => void;
    accentClass: 'emerald' | 'rose';
  }) => {
    const isRose = accentClass === 'rose';
    if (!isAuthenticated) {
      return (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-slate-950/35 px-4 py-12 text-center">
          <Heart className={`mb-3 h-10 w-10 ${isRose ? 'text-rose-400/80' : 'text-emerald-400/80'}`} />
          <h3 className="text-sm font-semibold text-slate-100">{emptyTitle}</h3>
          <p className="mt-1 max-w-sm text-xs text-slate-400">{emptyDesc}</p>
          <button
            type="button"
            onClick={onLoginClick}
            className={`mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              isRose
                ? 'bg-rose-500 text-white shadow-lg shadow-rose-500/25 hover:bg-rose-400'
                : 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25 hover:bg-emerald-400'
            }`}
          >
            <LogIn className="h-4 w-4" />
            {loginLabel}
          </button>
        </div>
      );
    }

    if (selected) {
      return (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex shrink-0 items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/15"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回歌单列表
            </button>
            <span className="truncate text-sm font-semibold text-slate-200">{selected.title}</span>
          </div>

          {error && (
            <div className="shrink-0 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          {!tracksLoading && tracks.length > 0 && onEnqueueBatch && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/55 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleBatchPlay(tracks, false)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    isRose
                      ? 'bg-rose-500 text-white shadow-sm shadow-rose-500/25 hover:bg-rose-400'
                      : 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/25 hover:bg-emerald-400'
                  }`}
                >
                  <Play className="h-3.5 w-3.5" />
                  顺序播全部
                </button>
                <button
                  type="button"
                  onClick={() => handleBatchPlay(tracks, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/15 hover:text-white"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  随机播全部
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                {batchFeedback && (
                  <span className="text-xs font-medium text-emerald-300">{batchFeedback}</span>
                )}
                <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-xs text-slate-300 hover:text-white">
                  <input
                    type="checkbox"
                    checked={replaceQueueOnBatch}
                    onChange={(e) => setReplaceQueueOnBatch(e.target.checked)}
                    className={`h-3.5 w-3.5 rounded border-white/20 bg-slate-900 ${
                      isRose ? 'accent-rose-500' : 'accent-emerald-500'
                    }`}
                  />
                  替换当前队列
                </label>
              </div>
            </div>
          )}

          {tracksLoading ? (
            <div className="flex min-h-0 flex-1 items-center justify-center py-12 text-slate-400">
              <Loader2 className={`mr-2 h-5 w-5 animate-spin ${isRose ? 'text-rose-400' : 'text-emerald-400'}`} />
              加载歌单曲目中...
            </div>
          ) : (
            <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
              {tracks.map(renderTrackRow)}
            </ul>
          )}
        </div>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        {error && (
          <div className="flex shrink-0 items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            <span>{error}</span>
            <button type="button" onClick={onLoginClick} className="underline hover:text-white">
              重新登录
            </button>
          </div>
        )}

        {itemsLoading ? (
          <div className="flex min-h-0 flex-1 items-center justify-center py-12 text-slate-400">
            <Loader2 className={`mr-2 h-5 w-5 animate-spin ${isRose ? 'text-rose-400' : 'text-emerald-400'}`} />
            正在获取收藏歌单...
          </div>
        ) : items.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center py-10 text-center text-sm text-slate-500">暂无可用歌单</div>
        ) : (
          <ul className="grid min-h-0 flex-1 grid-cols-1 content-start gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
            {items.map((pl) => (
              <li key={pl.id}>
                <button
                  type="button"
                  onClick={() => onSelectItem(pl)}
                  className={`flex w-full items-center gap-3 rounded-xl border border-white/10 bg-slate-950/45 p-2.5 text-left transition hover:bg-white/[0.06] ${
                    isRose ? 'hover:border-rose-400/40' : 'hover:border-emerald-400/40'
                  }`}
                >
                  {pl.coverUrl ? (
                    <img
                      src={pl.coverUrl}
                      alt={pl.title}
                      className="h-12 w-12 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                    />
                  ) : (
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 ${
                        isRose ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      <Heart className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-100">{pl.title}</p>
                    <p className="text-xs text-slate-400">{pl.songCount} 首歌曲</p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <section className="flex h-full min-h-0 flex-col rounded-2xl border border-white/10 bg-slate-900/65 p-4 shadow-xl shadow-black/30 backdrop-blur-xl">
      {!hideTabHeader && (
        <div className="mb-4 flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 pb-3">
          <button
            type="button"
            onClick={() => setTab('search')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition ${
              activeTab === 'search'
                ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30'
                : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <Search className="h-4 w-4" />
            搜索点歌
          </button>
          <button
            type="button"
            onClick={() => setTab('playlists')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition ${
              activeTab === 'playlists'
                ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30'
                : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <Heart className="h-4 w-4" />
            QQ 收藏歌单
          </button>
          <button
            type="button"
            onClick={() => setTab('netease')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition ${
              activeTab === 'netease'
                ? 'bg-rose-500 text-white shadow-sm shadow-rose-500/30'
                : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <Disc className="h-4 w-4" />
            网易云歌单
          </button>
        </div>
      )}

      {activeTab === 'search' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <form onSubmit={handleSearch} className="flex shrink-0 gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="输入歌名、歌手搜索 QQ 音乐..."
                className="w-full rounded-xl border border-white/10 bg-slate-950/70 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-400/60"
              />
            </div>
            <button
              type="submit"
              disabled={searchLoading || !query.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {searchLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : '搜索'}
            </button>
          </form>

          {searchError && (
            <div className="shrink-0 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {searchError}
            </div>
          )}

          {searchLoading ? (
            <div className="flex min-h-0 flex-1 items-center justify-center py-12 text-slate-400">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-emerald-400" />
              正在搜索曲库...
            </div>
          ) : searchResults.length > 0 ? (
            <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
              {searchResults.map(renderTrackRow)}
            </ul>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center py-12 text-center text-slate-500">
              <Disc className="mb-2 h-8 w-8 opacity-40" />
              <p className="text-sm">
                {hasSearched ? '未找到匹配的歌曲，换个关键词试试' : '输入关键词即可搜索点歌'}
              </p>
            </div>
          )}
        </div>
      ) : activeTab === 'playlists' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          {renderPlaylistView({
            isAuthenticated: Boolean(sessionToken && authStatus?.authenticated),
            emptyTitle: '登录后即可一键点播你的 QQ 收藏歌单',
            emptyDesc: '支持 QQ 扫码登录或粘贴 Cookie 授权，仅保存临时会话凭证，不泄露隐私。',
            loginLabel: '登录 QQ 音乐',
            onLoginClick: onOpenAuthModal,
            selected: selectedPlaylist,
            onBack: () => {
              setSelectedPlaylist(null);
              setPlaylistTracks([]);
            },
            tracks: playlistTracks,
            tracksLoading: playlistTracksLoading,
            items: playlists,
            itemsLoading: playlistsLoading,
            error: playlistsError,
            onSelectItem: handleSelectPlaylist,
            accentClass: 'emerald',
          })}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          {renderPlaylistView({
            isAuthenticated: Boolean(neteaseSessionToken && neteaseAuthStatus?.authenticated),
            emptyTitle: '登录后即可一键点播你的网易云歌单',
            emptyDesc: '支持网易云扫码登录或粘贴 Cookie（含 MUSIC_U）授权，与 QQ 账号独立共存。',
            loginLabel: '登录网易云音乐',
            onLoginClick: onOpenNeteaseAuthModal,
            selected: selectedNeteasePlaylist,
            onBack: () => {
              setSelectedNeteasePlaylist(null);
              setNeteasePlaylistTracks([]);
            },
            tracks: neteasePlaylistTracks,
            tracksLoading: neteasePlaylistTracksLoading,
            items: neteasePlaylists,
            itemsLoading: neteasePlaylistsLoading,
            error: neteasePlaylistsError,
            onSelectItem: handleSelectNeteasePlaylist,
            accentClass: 'rose',
          })}
        </div>
      )}
    </section>
  );
};
