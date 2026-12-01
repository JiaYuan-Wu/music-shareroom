import { randomUUID } from 'node:crypto';
import type {
  ChatMessage,
  PlaybackState,
  PlayMode,
  QueueItem,
  RoomMember,
  RoomSnapshot,
  Track,
} from '../shared/types.js';

export const MAX_HISTORY_ITEMS = 200;
export const MAX_CHAT_MESSAGES = 50;

export type RecommendProvider = (roomId: string, recentTracks: Track[]) => Promise<Track | null>;
export type RoomSnapshotListener = (roomId: string, snapshot: RoomSnapshot) => void;

interface InternalRoom {
  roomId: string;
  playback: PlaybackState;
  queue: QueueItem[];
  history: QueueItem[];
  playMode: PlayMode;
  autoRecommend: boolean;
  chatMessages: ChatMessage[];
  members: Map<string, RoomMember>;
}

export interface RoomManagerOptions {
  now?: () => number;
  resolvePlayUrl?: (track: Track) => string;
  recommendProvider?: RecommendProvider;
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
  private readonly snapshotListeners = new Set<RoomSnapshotListener>();
  private readonly pendingRecommendRooms = new Set<string>();

  constructor(options: RoomManagerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.resolvePlayUrl =
      options.resolvePlayUrl ??
      ((track) =>
        track.source === 'netease'
          ? `/api/netease/stream/${encodeURIComponent(track.mid)}`
          : `/api/qq/stream/${encodeURIComponent(track.mid)}`);
    this.recommendProvider = options.recommendProvider ?? null;
  }

  setRecommendProvider(provider: RecommendProvider | null): void {
    this.recommendProvider = provider;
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
      room = {
        roomId: id,
        playback: {
          status: 'idle',
          currentItem: null,
          playUrl: null,
          positionSec: 0,
          updatedAt: this.now(),
        },
        queue: [],
        history: [],
        playMode: 'sequence',
        autoRecommend: true,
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

  private buildSnapshot(room: InternalRoom, nowMs: number): RoomSnapshot {
    return {
      roomId: room.roomId,
      playback: { ...room.playback },
      queue: [...room.queue],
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

    return {
      snapshot: this.buildSnapshot(room, nowMs),
      startedImmediately,
    };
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
    } else if (room.playback.status === 'idle' && room.queue.length > 0) {
      const nextItem = room.queue.shift()!;
      room.playback = {
        status: 'playing',
        currentItem: nextItem,
        playUrl: this.resolvePlayUrl(nextItem.track),
        positionSec: 0,
        updatedAt: nowMs,
      };
    }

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
  }

  private triggerAutoRecommend(room: InternalRoom): void {
    if (!room.autoRecommend || !this.recommendProvider) {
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
        if (latestRoom.playback.status === 'idle' && !latestRoom.playback.currentItem) {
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

  next(roomId?: string): RoomSnapshot {
    const room = this.ensureRoom(roomId);
    const nowMs = this.now();
    this.pushHistory(room, room.playback.currentItem);
    const nextItem = room.queue.shift() ?? null;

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
    return { queue: [...room.queue] };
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
    return this.buildSnapshot(room, this.now());
  }

  setAutoRecommend(roomId: string | undefined, enabled: boolean): RoomSnapshot {
    const room = this.ensureRoom(roomId);
    room.autoRecommend = enabled;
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
