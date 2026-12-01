import { randomUUID } from 'node:crypto';
import type {
  PlaybackState,
  QueueItem,
  RoomMember,
  RoomSnapshot,
  Track,
} from '../shared/types.js';

interface InternalRoom {
  roomId: string;
  playback: PlaybackState;
  queue: QueueItem[];
  members: Map<string, RoomMember>;
}

export interface RoomManagerOptions {
  now?: () => number;
  resolvePlayUrl?: (track: Track) => string;
}

export function normalizeRoomId(roomId?: string): string {
  const trimmed = (roomId ?? '').trim();
  return trimmed.length > 0 ? trimmed : 'main';
}

export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly now: () => number;
  private readonly resolvePlayUrl: (track: Track) => string;

  constructor(options: RoomManagerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.resolvePlayUrl =
      options.resolvePlayUrl ??
      ((track) =>
        track.source === 'netease'
          ? `/api/netease/stream/${encodeURIComponent(track.mid)}`
          : `/api/qq/stream/${encodeURIComponent(track.mid)}`);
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

  next(roomId?: string): RoomSnapshot {
    const room = this.ensureRoom(roomId);
    const nowMs = this.now();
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
    }

    return this.buildSnapshot(room, nowMs);
  }

  trackEnded(
    roomId: string | undefined,
    queueId: string
  ): { advanced: boolean; snapshot: RoomSnapshot } {
    const room = this.ensureRoom(roomId);
    if (room.playback.currentItem?.queueId === queueId) {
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
}
