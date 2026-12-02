import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ChatMessage,
  PlaybackState,
  PlayMode,
  PlaylistDescriptor,
  PlaylistPlaybackMode,
  PlaylistQueueItem,
  QueueItem,
  RoomMember,
  RoomSnapshot,
  Track,
} from '../shared/types.js';

export const MAX_HISTORY_ITEMS = 200;
export const MAX_CHAT_MESSAGES = 50;
export const MAX_PLAYLIST_TRACKS = 5_000;
export const RECOMMEND_QUEUE_TARGET = 20;

export type RecommendProvider = (roomId: string, recentTracks: Track[]) => Promise<Track | null>;
export type RecommendBatchProvider = (
  roomId: string,
  recentTracks: Track[],
  neededCount: number
) => Promise<Track[]>;
export type RoomSnapshotListener = (roomId: string, snapshot: RoomSnapshot) => void;

interface InternalRoom {
  roomId: string;
  playback: PlaybackState;
  queue: QueueItem[];
  playlistQueue: PlaylistQueueItem[];
  activePlaylistQueueId: string | null;
  recommendQueue: QueueItem[];
  history: QueueItem[];
  playMode: PlayMode;
  autoRecommend: boolean;
  chatMessages: ChatMessage[];
  members: Map<string, RoomMember>;
}

interface PersistedRoomState {
  queue: QueueItem[];
  playlistQueue: PlaylistQueueItem[];
  activePlaylistQueueId: string | null;
  currentItem: QueueItem | null;
  playUrl: string | null;
  positionSec: number;
  playMode: PlayMode;
  autoRecommend: boolean;
}

export interface RoomManagerOptions {
  now?: () => number;
  resolvePlayUrl?: (track: Track) => string;
  recommendProvider?: RecommendProvider;
  recommendBatchProvider?: RecommendBatchProvider;
  historyPersistPath?: string | null;
  statePersistPath?: string | null;
}

export function normalizeRoomId(roomId?: string): string {
  const trimmed = (roomId ?? '').trim();
  return trimmed.length > 0 ? trimmed : 'main';
}

export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly now: () => number;
  private readonly resolvePlayUrl: (track: Track) => string;
  private recommendProvider: RecommendProvider | null;
  private recommendBatchProvider: RecommendBatchProvider | null;
  private readonly snapshotListeners = new Set<RoomSnapshotListener>();
  private readonly pendingRecommendRooms = new Set<string>();
  private readonly pendingBatchRecommendRooms = new Set<string>();
  private readonly historyPersistPath: string | null;
  private readonly persistedHistories = new Map<string, QueueItem[]>();
  private readonly statePersistPath: string | null;
  private readonly persistedStates = new Map<string, PersistedRoomState>();

  constructor(options: RoomManagerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.resolvePlayUrl =
      options.resolvePlayUrl ??
      ((track) =>
        track.source === 'netease'
          ? `/api/netease/stream/${encodeURIComponent(track.mid)}`
          : `/api/qq/stream/${encodeURIComponent(track.mid)}`);
    this.recommendProvider = options.recommendProvider ?? null;
    this.recommendBatchProvider = options.recommendBatchProvider ?? null;
    this.historyPersistPath = this.resolvePersistPath(
      options.historyPersistPath,
      '.data/room_history.json'
    );
    this.statePersistPath = this.resolvePersistPath(
      options.statePersistPath,
      '.data/room_state.json'
    );
    this.loadPersistedHistories();
    this.loadPersistedStates();
  }

  private resolvePersistPath(
    optionPath: string | null | undefined,
    defaultRelativePath: string
  ): string | null {
    if (optionPath !== undefined) {
      return typeof optionPath === 'string' && optionPath.trim().length > 0 ? optionPath : null;
    }
    return process.env.NODE_ENV !== 'test'
      ? path.resolve(process.cwd(), defaultRelativePath)
      : null;
  }

  private isValidQueueItem(item: unknown): item is QueueItem {
    return (
      typeof item === 'object' &&
      item !== null &&
      typeof (item as QueueItem).queueId === 'string' &&
      typeof (item as QueueItem).track === 'object' &&
      (item as QueueItem).track !== null &&
      typeof (item as QueueItem).track.mid === 'string'
    );
  }

  private isValidTrack(track: unknown): track is Track {
    if (!track || typeof track !== 'object' || Array.isArray(track)) {
      return false;
    }
    const value = track as Record<string, unknown>;
    return (
      typeof value.mid === 'string' &&
      value.mid.trim().length > 0 &&
      typeof value.title === 'string' &&
      value.title.trim().length > 0 &&
      typeof value.artist === 'string' &&
      value.artist.trim().length > 0 &&
      typeof value.durationSec === 'number' &&
      Number.isFinite(value.durationSec) &&
      value.durationSec >= 0 &&
      (value.source === 'qq' || value.source === 'netease' || value.source === 'mock') &&
      (value.id === undefined || (typeof value.id === 'number' && Number.isFinite(value.id))) &&
      (value.album === undefined || typeof value.album === 'string') &&
      (value.coverUrl === undefined || typeof value.coverUrl === 'string')
    );
  }

  private isValidPlaylistQueueItem(item: unknown): item is PlaylistQueueItem {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return false;
    }
    const value = item as Record<string, unknown>;
    if (
      typeof value.playlistQueueId !== 'string' ||
      value.playlistQueueId.trim().length === 0 ||
      typeof value.playlistId !== 'string' ||
      value.playlistId.trim().length === 0 ||
      typeof value.playlistTitle !== 'string' ||
      value.playlistTitle.trim().length === 0 ||
      (value.playlistSource !== 'qq' && value.playlistSource !== 'netease') ||
      (value.coverUrl !== undefined && typeof value.coverUrl !== 'string') ||
      !Array.isArray(value.tracks) ||
      value.tracks.length === 0 ||
      value.tracks.length > MAX_PLAYLIST_TRACKS ||
      !value.tracks.every((track) => this.isValidTrack(track)) ||
      (value.playbackMode !== 'sequence' && value.playbackMode !== 'shuffle') ||
      !Array.isArray(value.playbackOrder) ||
      value.playbackOrder.length !== value.tracks.length ||
      !Number.isInteger(value.nextTrackIndex) ||
      (value.nextTrackIndex as number) < 0 ||
      (value.nextTrackIndex as number) > value.tracks.length ||
      typeof value.addedBy !== 'string' ||
      typeof value.addedAt !== 'number' ||
      !Number.isFinite(value.addedAt)
    ) {
      return false;
    }

    const order = value.playbackOrder as unknown[];
    const trackCount = (value.tracks as unknown[]).length;
    return (
      order.every(
        (index) =>
          Number.isInteger(index) &&
          (index as number) >= 0 &&
          (index as number) < trackCount
      ) && new Set(order).size === order.length
    );
  }

  private clonePlaylistQueueItem(item: PlaylistQueueItem): PlaylistQueueItem {
    return {
      ...item,
      tracks: item.tracks.map((track) => ({ ...track })),
      playbackOrder: [...item.playbackOrder],
    };
  }

  private loadPersistedHistories(): void {
    if (!this.historyPersistPath) {
      return;
    }
    try {
      if (!fs.existsSync(this.historyPersistPath)) {
        return;
      }
      const raw = fs.readFileSync(this.historyPersistPath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return;
      }
      for (const [roomId, items] of Object.entries(parsed as Record<string, unknown>)) {
        if (!Array.isArray(items)) {
          continue;
        }
        const validItems = items
          .filter((item): item is QueueItem => this.isValidQueueItem(item))
          .slice(0, MAX_HISTORY_ITEMS);
        if (validItems.length > 0) {
          this.persistedHistories.set(normalizeRoomId(roomId), validItems);
        }
      }
    } catch {
      // 文件不存在或损坏时静默忽略
    }
  }

  private persistHistories(): void {
    if (!this.historyPersistPath) {
      return;
    }
    try {
      const data: Record<string, QueueItem[]> = {};
      for (const [roomId, items] of this.persistedHistories.entries()) {
        if (items.length > 0) {
          data[roomId] = items.slice(0, MAX_HISTORY_ITEMS);
        }
      }
      for (const [roomId, room] of this.rooms.entries()) {
        if (room.history.length > 0) {
          data[roomId] = room.history.slice(0, MAX_HISTORY_ITEMS);
        } else {
          delete data[roomId];
        }
      }
      fs.mkdirSync(path.dirname(this.historyPersistPath), { recursive: true });
      fs.writeFileSync(this.historyPersistPath, JSON.stringify(data, null, 2), 'utf8');
    } catch {
      // 持久化异常不影响主流程
    }
  }

  private loadPersistedStates(): void {
    if (!this.statePersistPath) {
      return;
    }
    try {
      if (!fs.existsSync(this.statePersistPath)) {
        return;
      }
      const raw = fs.readFileSync(this.statePersistPath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return;
      }
      for (const [roomId, state] of Object.entries(parsed as Record<string, unknown>)) {
        if (!state || typeof state !== 'object' || Array.isArray(state)) {
          continue;
        }
        const rawObj = state as Record<string, unknown>;
        const queue = Array.isArray(rawObj.queue)
          ? rawObj.queue.filter((item): item is QueueItem => this.isValidQueueItem(item))
          : [];
        const currentItem = this.isValidQueueItem(rawObj.currentItem) ? rawObj.currentItem : null;
        const playUrl = currentItem
          ? typeof rawObj.playUrl === 'string' && rawObj.playUrl.length > 0
            ? rawObj.playUrl
            : this.resolvePlayUrl(currentItem.track)
          : null;
        const positionSec =
          currentItem && typeof rawObj.positionSec === 'number' && Number.isFinite(rawObj.positionSec)
            ? Math.max(0, rawObj.positionSec)
            : 0;
        const playMode: PlayMode =
          rawObj.playMode === 'single_loop' || rawObj.playMode === 'sequence'
            ? rawObj.playMode
            : 'sequence';
        const autoRecommend =
          typeof rawObj.autoRecommend === 'boolean' ? rawObj.autoRecommend : true;
        const playlistQueue = Array.isArray(rawObj.playlistQueue)
          ? rawObj.playlistQueue
              .filter((item): item is PlaylistQueueItem => this.isValidPlaylistQueueItem(item))
              .map((item) => this.clonePlaylistQueueItem(item))
          : [];
        const activePlaylistQueueId =
          typeof rawObj.activePlaylistQueueId === 'string' &&
          playlistQueue.some((item) => item.playlistQueueId === rawObj.activePlaylistQueueId)
            ? rawObj.activePlaylistQueueId
            : null;

        this.persistedStates.set(normalizeRoomId(roomId), {
          queue,
          playlistQueue,
          activePlaylistQueueId,
          currentItem,
          playUrl,
          positionSec,
          playMode,
          autoRecommend,
        });
      }
    } catch {
      // 文件不存在或损坏时静默忽略
    }
  }

  private persistStates(): void {
    if (!this.statePersistPath) {
      return;
    }
    try {
      const data: Record<string, PersistedRoomState> = {};
      for (const [roomId, state] of this.persistedStates.entries()) {
        data[roomId] = {
          queue: [...state.queue],
          playlistQueue: state.playlistQueue.map((item) => this.clonePlaylistQueueItem(item)),
          activePlaylistQueueId: state.activePlaylistQueueId,
          currentItem: state.currentItem,
          playUrl: state.playUrl,
          positionSec: state.positionSec,
          playMode: state.playMode,
          autoRecommend: state.autoRecommend,
        };
      }
      for (const [roomId, room] of this.rooms.entries()) {
        const currentItem = room.playback.currentItem;
        data[roomId] = {
          queue: [...room.queue],
          playlistQueue: room.playlistQueue.map((item) => this.clonePlaylistQueueItem(item)),
          activePlaylistQueueId: room.activePlaylistQueueId,
          currentItem,
          playUrl: currentItem ? room.playback.playUrl : null,
          positionSec: currentItem ? Math.max(0, room.playback.positionSec) : 0,
          playMode: room.playMode,
          autoRecommend: room.autoRecommend,
        };
      }
      fs.mkdirSync(path.dirname(this.statePersistPath), { recursive: true });
      fs.writeFileSync(this.statePersistPath, JSON.stringify(data, null, 2), 'utf8');
    } catch {
      // 持久化异常不影响主流程
    }
  }

  setRecommendProvider(provider: RecommendProvider | null): void {
    this.recommendProvider = provider;
  }

  setRecommendBatchProvider(provider: RecommendBatchProvider | null): void {
    this.recommendBatchProvider = provider;
  }

  onSnapshot(listener: RoomSnapshotListener): () => void {
    this.snapshotListeners.add(listener);
    return () => {
      this.snapshotListeners.delete(listener);
    };
  }

  private emitSnapshot(roomId: string, snapshot: RoomSnapshot): void {
    for (const listener of this.snapshotListeners) {
      listener(roomId, snapshot);
    }
  }

  private ensureRoom(roomId?: string): InternalRoom {
    const id = normalizeRoomId(roomId);
    let room = this.rooms.get(id);
    if (!room) {
      const restoredHistory = this.persistedHistories.get(id);
      const restoredState = this.persistedStates.get(id);
      const currentItem = restoredState?.currentItem ?? null;
      room = {
        roomId: id,
        playback: {
          status: currentItem ? 'paused' : 'idle',
          currentItem,
          playUrl: currentItem
            ? (restoredState?.playUrl ?? this.resolvePlayUrl(currentItem.track))
            : null,
          positionSec: currentItem ? (restoredState?.positionSec ?? 0) : 0,
          updatedAt: this.now(),
        },
        queue: restoredState ? [...restoredState.queue] : [],
        playlistQueue: restoredState
          ? restoredState.playlistQueue.map((item) => this.clonePlaylistQueueItem(item))
          : [],
        activePlaylistQueueId: restoredState?.activePlaylistQueueId ?? null,
        recommendQueue: [],
        history: restoredHistory ? [...restoredHistory] : [],
        playMode: restoredState?.playMode ?? 'sequence',
        autoRecommend: restoredState?.autoRecommend ?? true,
        chatMessages: [],
        members: new Map(),
      };
      this.rooms.set(id, room);
    }
    return room;
  }

  private computeCurrentPosition(playback: PlaybackState, nowMs: number): number {
    if (playback.status === 'playing') {
      const elapsedSec = Math.max(0, (nowMs - playback.updatedAt) / 1000);
      return Math.max(0, playback.positionSec + elapsedSec);
    }
    return Math.max(0, playback.positionSec);
  }

  private takeNextPlaylistTrack(room: InternalRoom, nowMs: number): QueueItem | null {
    while (true) {
      let group = room.activePlaylistQueueId
        ? room.playlistQueue.find(
            (item) => item.playlistQueueId === room.activePlaylistQueueId
          ) ?? null
        : null;

      if (!group) {
        room.activePlaylistQueueId = null;
        group = room.playlistQueue[0] ?? null;
        if (!group) {
          return null;
        }
        room.activePlaylistQueueId = group.playlistQueueId;
      }

      if (group.nextTrackIndex >= group.playbackOrder.length) {
        room.playlistQueue = room.playlistQueue.filter(
          (item) => item.playlistQueueId !== group!.playlistQueueId
        );
        room.activePlaylistQueueId = null;
        continue;
      }

      const trackIndex = group.playbackOrder[group.nextTrackIndex]!;
      group.nextTrackIndex += 1;
      const track = group.tracks[trackIndex]!;
      return {
        queueId: randomUUID(),
        track: { ...track },
        addedBy: group.addedBy,
        addedAt: group.addedAt,
      };
    }
  }

  private buildSnapshot(room: InternalRoom, nowMs: number): RoomSnapshot {
    return {
      roomId: room.roomId,
      playback: { ...room.playback },
      queue: [...room.queue],
      playlistQueue: room.playlistQueue.map((item) => this.clonePlaylistQueueItem(item)),
      activePlaylistQueueId: room.activePlaylistQueueId,
      recommendQueue: [...room.recommendQueue],
      history: [...room.history],
      playMode: room.playMode,
      autoRecommend: room.autoRecommend,
      chatMessages: [...room.chatMessages],
      members: Array.from(room.members.values()),
      serverTime: nowMs,
    };
  }

  getSnapshot(roomId?: string): RoomSnapshot {
    const room = this.ensureRoom(roomId);
    return this.buildSnapshot(room, this.now());
  }

  joinRoom(
    roomId: string | undefined,
    clientId: string,
    nickname: string
  ): { snapshot: RoomSnapshot; members: RoomMember[] } {
    const room = this.ensureRoom(roomId);
    const nowMs = this.now();
    const safeNickname = nickname.trim() || `Guest-${clientId.slice(0, 4)}`;
    room.members.set(clientId, {
      clientId,
      nickname: safeNickname,
      joinedAt: nowMs,
    });
    const snapshot = this.buildSnapshot(room, nowMs);
    return { snapshot, members: snapshot.members };
  }

  leaveRoom(roomId: string | undefined, clientId: string): { members: RoomMember[] } | null {
    const id = normalizeRoomId(roomId);
    const room = this.rooms.get(id);
    if (!room) {
      return null;
    }
    room.members.delete(clientId);
    return { members: Array.from(room.members.values()) };
  }

  enqueue(
    roomId: string | undefined,
    track: Track,
    addedBy: string,
    playNext = false
  ): { snapshot: RoomSnapshot; startedImmediately: boolean } {
    const room = this.ensureRoom(roomId);
    const nowMs = this.now();
    const item: QueueItem = {
      queueId: randomUUID(),
      track,
      addedBy: addedBy.trim() || 'Guest',
      addedAt: nowMs,
    };

    let startedImmediately = false;
    if (room.playback.status === 'idle' && !room.playback.currentItem) {
      room.playback = {
        status: 'playing',
        currentItem: item,
        playUrl: this.resolvePlayUrl(track),
        positionSec: 0,
        updatedAt: nowMs,
      };
      startedImmediately = true;
    } else if (playNext) {
      room.queue.unshift(item);
    } else {
      room.queue.push(item);
    }

    this.persistStates();

    return {
      snapshot: this.buildSnapshot(room, nowMs),
      startedImmediately,
    };
  }

  enqueuePlaylistGroup(
    roomId: string | undefined,
    playlist: PlaylistDescriptor,
    tracks: Track[],
    addedBy: string,
    playbackMode: PlaylistPlaybackMode
  ): RoomSnapshot {
    if (
      !playlist ||
      typeof playlist.playlistId !== 'string' ||
      playlist.playlistId.trim().length === 0 ||
      typeof playlist.playlistTitle !== 'string' ||
      playlist.playlistTitle.trim().length === 0 ||
      (playlist.playlistSource !== 'qq' && playlist.playlistSource !== 'netease') ||
      (playlist.coverUrl !== undefined && typeof playlist.coverUrl !== 'string') ||
      !Array.isArray(tracks) ||
      tracks.length === 0 ||
      tracks.length > MAX_PLAYLIST_TRACKS ||
      !tracks.every((track) => this.isValidTrack(track)) ||
      (playbackMode !== 'sequence' && playbackMode !== 'shuffle')
    ) {
      throw new Error('Invalid playlist group payload');
    }

    const room = this.ensureRoom(roomId);
    const nowMs = this.now();
    const playbackOrder = tracks.map((_track, index) => index);
    if (playbackMode === 'shuffle') {
      for (let i = playbackOrder.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [playbackOrder[i], playbackOrder[j]] = [playbackOrder[j]!, playbackOrder[i]!];
      }
    }

    const group: PlaylistQueueItem = {
      playlistQueueId: randomUUID(),
      playlistId: playlist.playlistId.trim(),
      playlistTitle: playlist.playlistTitle.trim(),
      playlistSource: playlist.playlistSource,
      ...(playlist.coverUrl === undefined ? {} : { coverUrl: playlist.coverUrl }),
      tracks: tracks.map((track) => ({ ...track })),
      playbackMode,
      playbackOrder,
      nextTrackIndex: 0,
      addedBy: addedBy.trim() || 'Guest',
      addedAt: nowMs,
    };
    room.playlistQueue.push(group);

    if (room.playback.status === 'idle' && !room.playback.currentItem && room.queue.length === 0) {
      const firstItem = this.takeNextPlaylistTrack(room, nowMs);
      if (firstItem) {
        room.playback = {
          status: 'playing',
          currentItem: firstItem,
          playUrl: this.resolvePlayUrl(firstItem.track),
          positionSec: 0,
          updatedAt: nowMs,
        };
      }
    }

    this.persistStates();
    return this.buildSnapshot(room, nowMs);
  }

  play(roomId?: string): { playback: PlaybackState; serverTime: number } {
    const room = this.ensureRoom(roomId);
    const nowMs = this.now();

    if (room.playback.status === 'paused' && room.playback.currentItem) {
      room.playback = {
        ...room.playback,
        status: 'playing',
        updatedAt: nowMs,
      };
    } else if (room.playback.status === 'idle' && !room.playback.currentItem) {
      const nextItem = room.queue.shift() ?? this.takeNextPlaylistTrack(room, nowMs);
      if (nextItem) {
        room.playback = {
          status: 'playing',
          currentItem: nextItem,
          playUrl: this.resolvePlayUrl(nextItem.track),
          positionSec: 0,
          updatedAt: nowMs,
        };
      }
    }

    this.persistStates();

    return { playback: { ...room.playback }, serverTime: nowMs };
  }

  pause(roomId?: string): { playback: PlaybackState; serverTime: number } {
    const room = this.ensureRoom(roomId);
    const nowMs = this.now();

    if (room.playback.status === 'playing') {
      const currentPos = this.computeCurrentPosition(room.playback, nowMs);
      room.playback = {
        ...room.playback,
        status: 'paused',
        positionSec: currentPos,
        updatedAt: nowMs,
      };
    }

    this.persistStates();

    return { playback: { ...room.playback }, serverTime: nowMs };
  }

  seek(roomId: string | undefined, positionSec: number): { playback: PlaybackState; serverTime: number } {
    const room = this.ensureRoom(roomId);
    const nowMs = this.now();
    const clampedPos = Number.isFinite(positionSec) ? Math.max(0, positionSec) : 0;

    if (room.playback.currentItem) {
      room.playback = {
        ...room.playback,
        positionSec: clampedPos,
        updatedAt: nowMs,
      };
      this.persistStates();
    }

    return { playback: { ...room.playback }, serverTime: nowMs };
  }

  private pushHistory(room: InternalRoom, item: QueueItem | null): void {
    if (!item) {
      return;
    }
    room.history.unshift(item);
    if (room.history.length > MAX_HISTORY_ITEMS) {
      room.history.length = MAX_HISTORY_ITEMS;
    }
    this.persistedHistories.set(room.roomId, [...room.history]);
    this.persistHistories();
  }

  private triggerAutoRecommend(room: InternalRoom): void {
    if (
      !room.autoRecommend ||
      !this.recommendProvider ||
      room.queue.length > 0 ||
      room.playlistQueue.length > 0
    ) {
      return;
    }
    if (this.pendingRecommendRooms.has(room.roomId)) {
      return;
    }

    const provider = this.recommendProvider;
    const recentTracks = room.history.slice(0, 10).map((item) => item.track);
    this.pendingRecommendRooms.add(room.roomId);

    void Promise.resolve()
      .then(() => provider(room.roomId, recentTracks))
      .then((track) => {
        if (!track) {
          return;
        }
        const latestRoom = this.rooms.get(room.roomId);
        if (!latestRoom || !latestRoom.autoRecommend) {
          return;
        }
        if (
          latestRoom.playback.status === 'idle' &&
          !latestRoom.playback.currentItem &&
          latestRoom.queue.length === 0 &&
          latestRoom.playlistQueue.length === 0
        ) {
          const { snapshot } = this.enqueue(room.roomId, track, '自动推荐', false);
          this.emitSnapshot(room.roomId, snapshot);
        }
      })
      .catch(() => {
        // Auto-recommend failure should leave room safely in idle state
      })
      .finally(() => {
        this.pendingRecommendRooms.delete(room.roomId);
      });
  }

  async ensureRecommendQueue(roomId?: string): Promise<void> {
    const room = this.ensureRoom(roomId);
    if (!room.autoRecommend || !this.recommendBatchProvider) {
      return;
    }
    if (this.pendingBatchRecommendRooms.has(room.roomId)) {
      return;
    }
    const neededCount = RECOMMEND_QUEUE_TARGET - room.recommendQueue.length;
    if (neededCount <= 0) {
      return;
    }

    const provider = this.recommendBatchProvider;
    const recentTracks: Track[] = [];
    if (room.playback.currentItem) {
      recentTracks.push(room.playback.currentItem.track);
    }
    for (const item of room.history.slice(0, 10)) {
      recentTracks.push(item.track);
    }

    this.pendingBatchRecommendRooms.add(room.roomId);
    try {
      const tracks = await provider(room.roomId, recentTracks, neededCount);
      const latestRoom = this.rooms.get(room.roomId);
      if (!latestRoom || !latestRoom.autoRecommend || !Array.isArray(tracks) || tracks.length === 0) {
        return;
      }

      const existingMids = new Set<string>();
      if (latestRoom.playback.currentItem) {
        existingMids.add(latestRoom.playback.currentItem.track.mid);
      }
      for (const item of latestRoom.queue) {
        existingMids.add(item.track.mid);
      }
      for (const item of latestRoom.recommendQueue) {
        existingMids.add(item.track.mid);
      }
      for (const item of latestRoom.history.slice(0, 30)) {
        existingMids.add(item.track.mid);
      }

      const nowMs = this.now();
      let added = 0;
      for (const track of tracks) {
        if (latestRoom.recommendQueue.length >= RECOMMEND_QUEUE_TARGET) {
          break;
        }
        if (!track || !track.mid || existingMids.has(track.mid)) {
          continue;
        }
        existingMids.add(track.mid);
        latestRoom.recommendQueue.push({
          queueId: randomUUID(),
          track,
          addedBy: '猜你喜欢推荐',
          addedAt: nowMs,
          isRecommended: true,
        });
        added++;
      }

      if (added > 0) {
        this.emitSnapshot(latestRoom.roomId, this.buildSnapshot(latestRoom, this.now()));
      }
    } catch {
      // Recommend batch provider failure should not crash room manager
    } finally {
      this.pendingBatchRecommendRooms.delete(room.roomId);
    }
  }

  next(roomId?: string): RoomSnapshot {
    const room = this.ensureRoom(roomId);
    const nowMs = this.now();
    this.pushHistory(room, room.playback.currentItem);

    // User-enqueued tracks take priority, followed by the active/FIFO playlist group.
    let nextItem = room.queue.shift() ?? this.takeNextPlaylistTrack(room, nowMs);
    if (!nextItem && room.autoRecommend && room.recommendQueue.length > 0) {
      nextItem = room.recommendQueue.shift() ?? null;
      void this.ensureRecommendQueue(room.roomId);
    }

    if (nextItem) {
      room.playback = {
        status: 'playing',
        currentItem: nextItem,
        playUrl: this.resolvePlayUrl(nextItem.track),
        positionSec: 0,
        updatedAt: nowMs,
      };
    } else {
      room.playback = {
        status: 'idle',
        currentItem: null,
        playUrl: null,
        positionSec: 0,
        updatedAt: nowMs,
      };
      this.triggerAutoRecommend(room);
    }

    this.persistStates();

    return this.buildSnapshot(room, nowMs);
  }

  trackEnded(
    roomId: string | undefined,
    queueId: string
  ): { advanced: boolean; snapshot: RoomSnapshot } {
    const room = this.ensureRoom(roomId);
    if (room.playback.currentItem?.queueId === queueId) {
      if (room.playMode === 'single_loop') {
        const nowMs = this.now();
        room.playback = {
          ...room.playback,
          status: 'playing',
          positionSec: 0,
          updatedAt: nowMs,
        };
        this.persistStates();
        return {
          advanced: true,
          snapshot: this.buildSnapshot(room, nowMs),
        };
      }
      return {
        advanced: true,
        snapshot: this.next(roomId),
      };
    }
    return {
      advanced: false,
      snapshot: this.buildSnapshot(room, this.now()),
    };
  }

  removeQueueItem(roomId: string | undefined, queueId: string): { queue: QueueItem[] } {
    const room = this.ensureRoom(roomId);
    room.queue = room.queue.filter((item) => item.queueId !== queueId);
    this.persistStates();
    return { queue: [...room.queue] };
  }

  removePlaylistGroup(roomId: string | undefined, playlistQueueId: string): RoomSnapshot {
    const room = this.ensureRoom(roomId);
    room.playlistQueue = room.playlistQueue.filter(
      (item) => item.playlistQueueId !== playlistQueueId
    );
    if (room.activePlaylistQueueId === playlistQueueId) {
      // The current audio item remains untouched; only its unplayed group tracks are discarded.
      room.activePlaylistQueueId = null;
    }
    this.persistStates();
    return this.buildSnapshot(room, this.now());
  }

  playRecommendItem(
    roomId: string | undefined,
    queueId: string
  ): { found: boolean; snapshot: RoomSnapshot } {
    const room = this.ensureRoom(roomId);
    const idx = room.recommendQueue.findIndex((item) => item.queueId === queueId);
    if (idx === -1) {
      return {
        found: false,
        snapshot: this.buildSnapshot(room, this.now()),
      };
    }

    const [item] = room.recommendQueue.splice(idx, 1);
    this.pushHistory(room, room.playback.currentItem);

    const nowMs = this.now();
    room.playback = {
      status: 'playing',
      currentItem: item,
      playUrl: this.resolvePlayUrl(item.track),
      positionSec: 0,
      updatedAt: nowMs,
    };

    void this.ensureRecommendQueue(room.roomId);

    this.persistStates();

    return {
      found: true,
      snapshot: this.buildSnapshot(room, nowMs),
    };
  }

  removeRecommendItem(
    roomId: string | undefined,
    queueId: string
  ): { removed: boolean; snapshot: RoomSnapshot } {
    const room = this.ensureRoom(roomId);
    const prevLen = room.recommendQueue.length;
    room.recommendQueue = room.recommendQueue.filter((item) => item.queueId !== queueId);
    const removed = room.recommendQueue.length < prevLen;
    if (removed) {
      void this.ensureRecommendQueue(room.roomId);
    }
    return {
      removed,
      snapshot: this.buildSnapshot(room, this.now()),
    };
  }

  refreshRecommendQueue(roomId?: string): RoomSnapshot {
    const room = this.ensureRoom(roomId);
    room.recommendQueue = [];
    if (room.autoRecommend) {
      void this.ensureRecommendQueue(room.roomId);
    }
    return this.buildSnapshot(room, this.now());
  }

  requeueHistory(
    roomId: string | undefined,
    queueId: string,
    addedBy: string,
    playNext = false
  ): { found: boolean; snapshot: RoomSnapshot; startedImmediately: boolean } {
    const room = this.ensureRoom(roomId);
    const historyItem = room.history.find((item) => item.queueId === queueId);
    if (!historyItem) {
      return {
        found: false,
        snapshot: this.buildSnapshot(room, this.now()),
        startedImmediately: false,
      };
    }
    const { snapshot, startedImmediately } = this.enqueue(
      roomId,
      historyItem.track,
      addedBy,
      playNext
    );
    return { found: true, snapshot, startedImmediately };
  }

  setPlayMode(roomId: string | undefined, playMode: PlayMode): RoomSnapshot {
    const room = this.ensureRoom(roomId);
    room.playMode = playMode;
    this.persistStates();
    return this.buildSnapshot(room, this.now());
  }

  setAutoRecommend(roomId: string | undefined, enabled: boolean): RoomSnapshot {
    const room = this.ensureRoom(roomId);
    room.autoRecommend = enabled;
    this.persistStates();
    return this.buildSnapshot(room, this.now());
  }

  addChatMessage(
    roomId: string | undefined,
    clientId: string,
    nickname: string,
    text: string
  ): { ok: true; message: ChatMessage; snapshot: RoomSnapshot } | { ok: false; error: string } {
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > 200) {
      return {
        ok: false,
        error: 'Chat message must be 1 to 200 characters',
      };
    }

    const room = this.ensureRoom(roomId);
    const nowMs = this.now();
    const message: ChatMessage = {
      id: randomUUID(),
      clientId,
      nickname: nickname.trim() || 'Guest',
      text: trimmed,
      sentAt: nowMs,
    };

    room.chatMessages.push(message);
    if (room.chatMessages.length > MAX_CHAT_MESSAGES) {
      room.chatMessages.splice(0, room.chatMessages.length - MAX_CHAT_MESSAGES);
    }

    return {
      ok: true,
      message,
      snapshot: this.buildSnapshot(room, nowMs),
    };
  }
}
