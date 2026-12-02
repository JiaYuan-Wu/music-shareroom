import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Heart,
  History,
  ListMusic,
  Music2,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { PlaylistQueueItem, QueueItem, Track } from '../../shared/types';

export interface QueuePanelProps {
  queue: QueueItem[];
  playlistQueue?: PlaylistQueueItem[];
  activePlaylistQueueId?: string | null;
  recommendQueue?: QueueItem[];
  history?: QueueItem[];
  currentItem: QueueItem | null;
  autoRecommend?: boolean;
  onRemove: (queueId: string) => void;
  onRemovePlaylistGroup?: (playlistQueueId: string) => void;
  onNext: () => void;
  onRequeueHistory?: (queueId: string, playNext?: boolean) => void;
  onAddToPlaylist?: (track: Track) => void;
  onPlayRecommendItem?: (queueId: string) => void;
  onRemoveRecommendItem?: (queueId: string) => void;
  onRefreshRecommend?: () => void;
}

type QueueTab = 'queue' | 'history';

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '--:--';
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const QueuePanel: React.FC<QueuePanelProps> = ({
  queue,
  playlistQueue = [],
  activePlaylistQueueId = null,
  recommendQueue = [],
  history = [],
  currentItem,
  autoRecommend = false,
  onRemove,
  onRemovePlaylistGroup,
  onNext,
  onRequeueHistory,
  onAddToPlaylist,
  onPlayRecommendItem,
  onRemoveRecommendItem,
  onRefreshRecommend,
}) => {
  const [activeTab, setActiveTab] = useState<QueueTab>('queue');
  const [expandedPlaylistIds, setExpandedPlaylistIds] = useState<Set<string>>(
    () => new Set(),
  );

  const togglePlaylistExpanded = (playlistQueueId: string) => {
    setExpandedPlaylistIds((current) => {
      const next = new Set(current);
      if (next.has(playlistQueueId)) {
        next.delete(playlistQueueId);
      } else {
        next.add(playlistQueueId);
      }
      return next;
    });
  };

  return (
    <section className="flex h-full min-h-0 flex-col rounded-2xl border border-white/10 bg-slate-900/65 p-4 shadow-xl shadow-black/30 backdrop-blur-xl">
      <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-slate-950/70 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              activeTab === 'queue'
                ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30'
                : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <ListMusic className="h-3.5 w-3.5" />
            待播队列 ({queue.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              activeTab === 'history'
                ? 'bg-emerald-500 text-slate-950 shadow-sm shadow-emerald-500/30'
                : 'text-slate-300 hover:bg-white/10'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            已播历史 ({history.length})
          </button>
        </div>

        {currentItem && (
          <button
            type="button"
            onClick={onNext}
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:bg-white/15"
          >
            <SkipForward className="h-3.5 w-3.5" />
            切歌
          </button>
        )}
      </div>

      {/* Currently playing card */}
      {currentItem && (
        <div className="mb-3 shrink-0 rounded-xl border border-emerald-400/30 bg-gradient-to-r from-emerald-500/15 via-teal-500/10 to-transparent p-3">
          <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-emerald-300">
            <span className="inline-flex h-3.5 items-end gap-0.5" aria-hidden="true">
              <span className="eq-bar eq-bar-delay-1 h-3 w-0.5 rounded-full bg-emerald-400" />
              <span className="eq-bar eq-bar-delay-2 h-3.5 w-0.5 rounded-full bg-emerald-300" />
              <span className="eq-bar eq-bar-delay-3 h-2.5 w-0.5 rounded-full bg-teal-300" />
            </span>
            <Radio className="h-3.5 w-3.5 animate-pulse" />
            正在播放
          </div>
          <div className="flex items-center gap-3">
            {currentItem.track.coverUrl ? (
              <img
                src={currentItem.track.coverUrl}
                alt={currentItem.track.title}
                className="h-11 w-11 shrink-0 rounded-xl object-cover ring-1 ring-white/15"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-800/90 text-emerald-400 ring-1 ring-white/10">
                <Music2 className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-100">
                {currentItem.track.title}
              </p>
              <p className="truncate text-xs text-slate-300">
                {currentItem.track.artist} · 点歌人: {currentItem.addedBy}
              </p>
            </div>
            <span className="shrink-0 font-mono text-xs text-emerald-300">
              {formatDuration(currentItem.track.durationSec)}
            </span>
            {onAddToPlaylist && (
              <button
                type="button"
                onClick={() => onAddToPlaylist(currentItem.track)}
                aria-label={`收藏 ${currentItem.track.title} 到歌单`}
                title="收藏到歌单"
                className="shrink-0 rounded-xl p-1.5 text-slate-300 transition hover:bg-rose-500/15 hover:text-rose-400"
              >
                <Heart className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {activeTab === 'queue' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          {/* User Queue Section */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-300">
                待播队列（用户点歌优先）
              </h3>
              <span className="font-mono text-[11px] text-slate-500">
                {queue.length} 首
              </span>
            </div>

            {queue.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 bg-slate-950/35 py-6 text-center text-slate-500">
                <ListMusic className="mb-1.5 h-6 w-6 opacity-50" />
                <p className="text-xs">队列空空如也</p>
                <p className="mt-0.5 text-[11px] text-slate-500">去搜索或歌单里点一首歌加入播放吧</p>
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {queue.map((item, idx) => (
                  <li
                    key={item.queueId}
                    className="group flex items-center gap-3 rounded-xl border border-white/10 bg-slate-950/45 p-2.5 transition hover:border-white/20 hover:bg-white/[0.06]"
                  >
                    <span className="w-5 shrink-0 text-center font-mono text-xs text-slate-500">
                      {idx + 1}
                    </span>

                    {item.track.coverUrl ? (
                      <img
                        src={item.track.coverUrl}
                        alt={item.track.title}
                        className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 text-slate-400">
                        <Music2 className="h-4 w-4" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-100">{item.track.title}</p>
                      <p className="truncate text-xs text-slate-400">
                        {item.track.artist} · 点歌人: {item.addedBy}
                      </p>
                    </div>

                    <span className="hidden shrink-0 font-mono text-xs text-slate-500 sm:inline">
                      {formatDuration(item.track.durationSec)}
                    </span>

                    <div className="flex shrink-0 items-center gap-1">
                      {onAddToPlaylist && (
                        <button
                          type="button"
                          onClick={() => onAddToPlaylist(item.track)}
                          aria-label={`收藏 ${item.track.title} 到歌单`}
                          title="收藏到歌单"
                          className="rounded-xl p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Heart className="h-4 w-4" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onRemove(item.queueId)}
                        aria-label={`移除 ${item.track.title}`}
                        className="rounded-xl p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Shared playlist groups sit between manual singles and recommendations. */}
          {playlistQueue.length > 0 && (
            <div className="border-t border-white/10 pt-3">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-300">房间共享歌单组</h3>
                <span className="font-mono text-[11px] text-slate-500">
                  {playlistQueue.length} 组
                </span>
              </div>
              <ul className="flex flex-col gap-2">
                {playlistQueue.map((playlist, idx) => {
                  const expanded = expandedPlaylistIds.has(playlist.playlistQueueId);
                  const active = activePlaylistQueueId === playlist.playlistQueueId;
                  return (
                    <li
                      key={playlist.playlistQueueId}
                      className="overflow-hidden rounded-xl border border-violet-400/20 bg-slate-950/45"
                    >
                      <div className="flex items-center gap-2 p-2.5">
                        <span className="w-5 shrink-0 text-center font-mono text-xs text-violet-300/80">
                          {idx + 1}
                        </span>
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => togglePlaylistExpanded(playlist.playlistQueueId)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          {playlist.coverUrl ? (
                            <img
                              src={playlist.coverUrl}
                              alt={playlist.playlistTitle}
                              className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-300">
                              <ListMusic className="h-4 w-4" />
                            </div>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-medium text-slate-100">
                                {playlist.playlistTitle}
                              </span>
                              {active && (
                                <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                  播放中
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-slate-400">
                              {playlist.playlistSource === 'netease' ? '网易云' : 'QQ'} ·{' '}
                              {playlist.tracks.length} 首 ·{' '}
                              {playlist.playbackMode === 'shuffle' ? '随机' : '顺序'} ·{' '}
                              {playlist.addedBy}
                            </span>
                          </span>
                          {expanded ? (
                            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                          ) : (
                            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                          )}
                        </button>
                        {onRemovePlaylistGroup && (
                          <button
                            type="button"
                            onClick={() => onRemovePlaylistGroup(playlist.playlistQueueId)}
                            aria-label={`移除歌单组 ${playlist.playlistTitle}`}
                            title="移除歌单组"
                            className="shrink-0 rounded-xl p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      {expanded && (
                        <ul className="mx-2 mb-2 flex max-h-48 flex-col gap-1 overflow-y-auto rounded-lg border border-white/5 bg-black/15 p-1.5">
                          {playlist.tracks.map((track, trackIndex) => (
                            <li
                              key={`${track.source}-${track.mid}-${trackIndex}`}
                              className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-xs"
                            >
                              <span className="w-5 shrink-0 text-right font-mono text-slate-500">
                                {trackIndex + 1}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-slate-200">
                                {track.title}
                              </span>
                              <span className="max-w-[40%] shrink-0 truncate text-slate-500">
                                {track.artist}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Recommend Queue Section */}
          {(autoRecommend || recommendQueue.length > 0) && (
            <div className="border-t border-white/10 pt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">推荐续播列表（即将自动播放 · {recommendQueue.length} 首）</span>
                </div>
                {onRefreshRecommend && (
                  <button
                    type="button"
                    onClick={onRefreshRecommend}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/15"
                  >
                    <RefreshCw className="h-3 w-3" />
                    换一批
                  </button>
                )}
              </div>

              {recommendQueue.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-slate-950/35 py-4 text-center text-xs text-slate-500">
                  暂无推荐曲目，点击「换一批」获取推荐
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {recommendQueue.map((item, idx) => (
                    <li
                      key={item.queueId}
                      className="group flex items-center gap-3 rounded-xl border border-emerald-400/15 bg-slate-950/40 p-2.5 transition hover:border-emerald-400/35 hover:bg-white/[0.06]"
                    >
                      <span className="w-5 shrink-0 text-center font-mono text-xs text-emerald-400/80">
                        {idx + 1}
                      </span>

                      {item.track.coverUrl ? (
                        <img
                          src={item.track.coverUrl}
                          alt={item.track.title}
                          className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                        />
                      ) : (
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 text-emerald-400/80">
                          <Music2 className="h-4 w-4" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-100">{item.track.title}</p>
                        <p className="truncate text-xs text-slate-400">
                          {item.track.artist}
                        </p>
                      </div>

                      <span className="hidden shrink-0 font-mono text-xs text-slate-500 sm:inline">
                        {formatDuration(item.track.durationSec)}
                      </span>

                      <div className="flex shrink-0 items-center gap-1">
                        {onPlayRecommendItem && (
                          <button
                            type="button"
                            onClick={() => onPlayRecommendItem(item.queueId)}
                            aria-label={`立即播放 ${item.track.title}`}
                            title="立即播放"
                            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500 hover:text-slate-950"
                          >
                            <Play className="h-3 w-3 fill-current" />
                            立即播放
                          </button>
                        )}

                        {onRemoveRecommendItem && (
                          <button
                            type="button"
                            onClick={() => onRemoveRecommendItem(item.queueId)}
                            aria-label={`移除推荐 ${item.track.title}`}
                            title="移除"
                            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      ) : history.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center py-10 text-center text-slate-500">
          <History className="mb-2 h-8 w-8 opacity-50" />
          <p className="text-sm">暂无已播历史</p>
          <p className="mt-1 text-xs text-slate-500">播完的歌曲会自动记录在这里（最多保留 200 首）</p>
        </div>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
          {history.map((item, idx) => (
            <li
              key={`${item.queueId}-${idx}`}
              className="group flex items-center gap-3 rounded-xl border border-white/10 bg-slate-950/45 p-2.5 transition hover:border-white/20 hover:bg-white/[0.06]"
            >
              <span className="w-5 shrink-0 text-center font-mono text-xs text-slate-500">
                {idx + 1}
              </span>

              {item.track.coverUrl ? (
                <img
                  src={item.track.coverUrl}
                  alt={item.track.title}
                  className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                />
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 text-slate-400">
                  <Music2 className="h-4 w-4" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-100">{item.track.title}</p>
                <p className="truncate text-xs text-slate-400">
                  {item.track.artist} · 点歌人: {item.addedBy}
                </p>
              </div>

              <span className="hidden shrink-0 font-mono text-xs text-slate-500 sm:inline">
                {formatDuration(item.track.durationSec)}
              </span>

              <div className="flex shrink-0 items-center gap-1">
                {onAddToPlaylist && (
                  <button
                    type="button"
                    onClick={() => onAddToPlaylist(item.track)}
                    aria-label={`收藏 ${item.track.title} 到歌单`}
                    title="收藏到歌单"
                    className="rounded-xl p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    <Heart className="h-4 w-4" />
                  </button>
                )}

                {onRequeueHistory && (
                  <button
                    type="button"
                    onClick={() => onRequeueHistory(item.queueId)}
                    aria-label={`重新点歌 ${item.track.title}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500 hover:text-slate-950"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    重新点歌
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
