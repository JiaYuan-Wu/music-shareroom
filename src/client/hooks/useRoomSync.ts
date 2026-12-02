import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChatMessage,
  ErrorCode,
  PlaylistDescriptor,
  PlaylistPlaybackMode,
  PlaylistQueueItem,
  PlaybackState,
  PlayMode,
  QueueItem,
  RoomMember,
  Track,
  WsClientMessage,
  WsServerMessage,
} from '../../shared/types';

export const NICKNAME_STORAGE_KEY = 'shareroom_nickname';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface RoomError {
  code: ErrorCode;
  message: string;
}

const DEFAULT_IDLE_PLAYBACK: PlaybackState = {
  status: 'idle',
  currentItem: null,
  playUrl: null,
  positionSec: 0,
  updatedAt: 0,
};

export interface PendingTrackEndedMessage {
  roomId: string;
  queueId: string;
}

export interface TrackEndedSocket {
  readyState: number;
  send(data: string): void;
}

interface PendingTrackEndedMessageRef {
  current: PendingTrackEndedMessage | null;
}

const WEBSOCKET_OPEN = 1;

export function flushPendingTrackEndedMessage(
  socket: TrackEndedSocket | null,
  roomId: string,
  pendingRef: PendingTrackEndedMessageRef,
): boolean {
  const pending = pendingRef.current;
  if (!pending) return false;
  if (pending.roomId !== roomId) {
    pendingRef.current = null;
    return false;
  }
  if (!socket || socket.readyState !== WEBSOCKET_OPEN) return false;

  try {
    socket.send(JSON.stringify({ type: 'TRACK_ENDED', payload: { queueId: pending.queueId } }));
    pendingRef.current = null;
    return true;
  } catch {
    // Keep it queued; a later WebSocket connection can retry it.
    return false;
  }
}

export function sendOrQueueTrackEndedMessage(
  socket: TrackEndedSocket | null,
  roomId: string,
  queueId: string,
  pendingRef: PendingTrackEndedMessageRef,
): void {
  const pending = pendingRef.current;
  if (pending?.roomId === roomId && pending.queueId === queueId) {
    if (socket?.readyState === WEBSOCKET_OPEN) {
      flushPendingTrackEndedMessage(socket, roomId, pendingRef);
    }
    return;
  }

  if (socket?.readyState === WEBSOCKET_OPEN) {
    flushPendingTrackEndedMessage(socket, roomId, pendingRef);
    try {
      socket.send(JSON.stringify({ type: 'TRACK_ENDED', payload: { queueId } }));
      return;
    } catch {
      // Keep the event for the next connection if the socket closed mid-send.
    }
  }

  pendingRef.current = { roomId, queueId };
}

/**
 * Parses roomId from browser pathname (`/` -> `main`, `/room/<id>` -> `<id>`).
 */
export function parseRoomIdFromPath(pathname: string): string {
  const match = /^\/room\/([^/]+)\/?$/.exec(pathname.trim());
  if (!match || !match[1]) {
    return 'main';
  }
  try {
    const decoded = decodeURIComponent(match[1]).trim();
    return decoded || 'main';
  } catch {
    return 'main';
  }
}

/**
 * Computes the expected playback position (in seconds) at `nowMs` given
 * the server's `PlaybackState` and estimated `serverTimeOffsetMs` (`serverTime - clientTime`).
 */
export function computeTargetPositionSec(
  playback: PlaybackState,
  serverTimeOffsetMs: number,
  nowMs: number = Date.now(),
): number {
  if (playback.status === 'idle' || !playback.currentItem) {
    return 0;
  }

  const durationSec = playback.currentItem.track.durationSec;
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return 0;
  }

  const basePos = Number.isFinite(playback.positionSec) ? Math.max(0, playback.positionSec) : 0;

  if (playback.status === 'paused') {
    return Math.min(durationSec, basePos);
  }

  const safeOffsetMs = Number.isFinite(serverTimeOffsetMs) ? serverTimeOffsetMs : 0;
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const safeUpdatedAt = Number.isFinite(playback.updatedAt) ? playback.updatedAt : safeNowMs + safeOffsetMs;

  const estimatedServerNowMs = safeNowMs + safeOffsetMs;
  const elapsedSec = Math.max(0, (estimatedServerNowMs - safeUpdatedAt) / 1000);
  const targetSec = basePos + elapsedSec;

  if (!Number.isFinite(targetSec)) {
    return 0;
  }

  return Math.min(durationSec, Math.max(0, targetSec));
}

/**
 * Determines whether the local audio element should seek to `targetSec`
 * when its current position deviates beyond `thresholdSec`.
 */
export function shouldSeekCorrection(
  currentAudioSec: number,
  targetSec: number,
  thresholdSec: number = 2,
): boolean {
  if (
    !Number.isFinite(currentAudioSec) ||
    !Number.isFinite(targetSec) ||
    !Number.isFinite(thresholdSec)
  ) {
    return false;
  }
  return Math.abs(currentAudioSec - targetSec) > thresholdSec;
}

export interface UseRoomSyncOptions {
  roomId: string;
  nickname: string;
}

export interface UseRoomSyncResult {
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
  members: RoomMember[];
  serverTimeOffsetMs: number;
  connectionStatus: ConnectionStatus;
  lastError: RoomError | null;
  clearError: () => void;
  enqueue: (track: Track, playNext?: boolean) => void;
  enqueuePlaylistGroup: (
    playlist: PlaylistDescriptor,
    tracks: Track[],
    playbackMode: PlaylistPlaybackMode,
  ) => void;
  removePlaylistGroup: (playlistQueueId: string) => void;
  play: () => void;
  pause: () => void;
  seek: (positionSec: number) => void;
  next: () => void;
  trackEnded: (queueId: string) => void;
  removeQueueItem: (queueId: string) => void;
  sendChat: (text: string) => void;
  setPlayMode: (mode: PlayMode) => void;
  setAutoRecommend: (enabled: boolean) => void;
  requeueHistory: (queueId: string, playNext?: boolean) => void;
  playRecommendItem: (queueId: string) => void;
  removeRecommendItem: (queueId: string) => void;
  refreshRecommend: () => void;
}

export function useRoomSync({ roomId, nickname }: UseRoomSyncOptions): UseRoomSyncResult {
  const [playback, setPlayback] = useState<PlaybackState>(DEFAULT_IDLE_PLAYBACK);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [playlistQueue, setPlaylistQueue] = useState<PlaylistQueueItem[]>([]);
  const [activePlaylistQueueId, setActivePlaylistQueueId] = useState<string | null>(null);
  const [recommendQueue, setRecommendQueue] = useState<QueueItem[]>([]);
  const [history, setHistory] = useState<QueueItem[]>([]);
  const [playMode, setPlayModeState] = useState<PlayMode>('sequence');
  const [autoRecommend, setAutoRecommendState] = useState<boolean>(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState<number>(0);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [lastError, setLastError] = useState<RoomError | null>(null);

  useEffect(() => {
    const trimmed = nickname.trim();
    if (!trimmed) return;
    try {
      window.localStorage.setItem(NICKNAME_STORAGE_KEY, trimmed);
    } catch {
      // Ignore storage errors
    }
  }, [nickname]);

  const wsRef = useRef<WebSocket | null>(null);
  const wsRoomIdRef = useRef<string | null>(null);
  const pendingTrackEndedRef = useRef<PendingTrackEndedMessage | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);

  const sendMessage = useCallback((msg: WsClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const clearError = useCallback(() => {
    setLastError(null);
  }, []);

  useEffect(() => {
    unmountedRef.current = false;

    const clearTimers = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pingTimerRef.current !== null) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
    };

    const connect = (isReconnect: boolean) => {
      if (unmountedRef.current) return;

      clearTimers();
      setConnectionStatus(isReconnect ? 'reconnecting' : 'connecting');

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws?roomId=${encodeURIComponent(
        roomId || 'main',
      )}&nickname=${encodeURIComponent(nickname || 'Guest')}`;

      const ws = new WebSocket(url);
      wsRef.current = ws;
      wsRoomIdRef.current = roomId;

      ws.onopen = () => {
        if (unmountedRef.current || wsRef.current !== ws) return;
        reconnectAttemptRef.current = 0;
        setConnectionStatus('connected');
        flushPendingTrackEndedMessage(ws, roomId, pendingTrackEndedRef);

        const sendPing = () => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'PING', payload: { clientTime: Date.now() } }));
          }
        };
        sendPing();
        pingTimerRef.current = window.setInterval(sendPing, 10000);
      };

      ws.onmessage = (event) => {
        if (unmountedRef.current || wsRef.current !== ws) return;
        let msg: WsServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as WsServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'ROOM_SNAPSHOT': {
            const snap = msg.payload;
            setPlayback(snap.playback);
            setQueue(snap.queue);
            setPlaylistQueue(Array.isArray(snap.playlistQueue) ? snap.playlistQueue : []);
            setActivePlaylistQueueId(snap.activePlaylistQueueId ?? null);
            setRecommendQueue(Array.isArray(snap.recommendQueue) ? snap.recommendQueue : []);
            setHistory(Array.isArray(snap.history) ? snap.history : []);
            setPlayModeState(snap.playMode === 'single_loop' ? 'single_loop' : 'sequence');
            setAutoRecommendState(Boolean(snap.autoRecommend));
            setChatMessages(Array.isArray(snap.chatMessages) ? snap.chatMessages : []);
            setMembers(snap.members);
            if (Number.isFinite(snap.serverTime)) {
              setServerTimeOffsetMs(snap.serverTime - Date.now());
            }
            break;
          }
          case 'PLAYBACK_SYNC': {
            setPlayback(msg.payload.playback);
            if (Number.isFinite(msg.payload.serverTime)) {
              setServerTimeOffsetMs(msg.payload.serverTime - Date.now());
            }
            break;
          }
          case 'QUEUE_UPDATED': {
            setQueue(msg.payload.queue);
            break;
          }
          case 'MEMBERS_UPDATED': {
            setMembers(msg.payload.members);
            break;
          }
          case 'CHAT_MESSAGE': {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === msg.payload.id)) {
                return prev;
              }
              return [...prev, msg.payload].slice(-50);
            });
            break;
          }
          case 'PONG': {
            const now = Date.now();
            const rtt = Math.max(0, now - msg.payload.clientTime);
            const estimatedServerNow = msg.payload.serverTime + rtt / 2;
            setServerTimeOffsetMs(estimatedServerNow - now);
            break;
          }
          case 'ERROR': {
            setLastError(msg.payload);
            break;
          }
        }
      };

      ws.onclose = () => {
        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (unmountedRef.current || wsRef.current !== ws) return;

        setConnectionStatus('reconnecting');
        const attempt = reconnectAttemptRef.current;
        reconnectAttemptRef.current += 1;
        const delayMs = Math.min(10000, 1000 * Math.pow(2, attempt));
        reconnectTimerRef.current = window.setTimeout(() => {
          connect(true);
        }, delayMs);
      };

      ws.onerror = () => {
        // onclose will trigger reconnect
      };
    };

    connect(false);

    return () => {
      unmountedRef.current = true;
      clearTimers();
      if (wsRef.current) {
        const closing = wsRef.current;
        wsRef.current = null;
        wsRoomIdRef.current = null;
        closing.close();
      }
      setConnectionStatus('disconnected');
    };
  }, [roomId, nickname]);

  const enqueue = useCallback(
    (track: Track, playNext?: boolean) => {
      sendMessage({ type: 'ENQUEUE', payload: { track, playNext } });
    },
    [sendMessage],
  );

  const enqueuePlaylistGroup = useCallback(
    (
      playlist: PlaylistDescriptor,
      tracks: Track[],
      playbackMode: PlaylistPlaybackMode,
    ) => {
      if (tracks.length === 0) return;
      sendMessage({
        type: 'ENQUEUE_PLAYLIST_GROUP',
        payload: {
          ...playlist,
          tracks,
          playbackMode,
        },
      });
    },
    [sendMessage],
  );

  const removePlaylistGroup = useCallback(
    (playlistQueueId: string) => {
      sendMessage({ type: 'REMOVE_PLAYLIST_GROUP', payload: { playlistQueueId } });
    },
    [sendMessage],
  );

  const play = useCallback(() => {
    sendMessage({ type: 'PLAY' });
  }, [sendMessage]);

  const pause = useCallback(() => {
    sendMessage({ type: 'PAUSE' });
  }, [sendMessage]);

  const seek = useCallback(
    (positionSec: number) => {
      sendMessage({ type: 'SEEK', payload: { positionSec } });
    },
    [sendMessage],
  );

  const next = useCallback(() => {
    sendMessage({ type: 'NEXT' });
  }, [sendMessage]);

  const trackEnded = useCallback(
    (queueId: string) => {
      const socket = wsRoomIdRef.current === roomId ? wsRef.current : null;
      sendOrQueueTrackEndedMessage(socket, roomId, queueId, pendingTrackEndedRef);
    },
    [roomId],
  );

  const removeQueueItem = useCallback(
    (queueId: string) => {
      sendMessage({ type: 'REMOVE_QUEUE_ITEM', payload: { queueId } });
    },
    [sendMessage],
  );

  const sendChat = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      sendMessage({ type: 'SEND_CHAT', payload: { text: trimmed } });
    },
    [sendMessage],
  );

  const setPlayMode = useCallback(
    (mode: PlayMode) => {
      sendMessage({ type: 'SET_PLAY_MODE', payload: { playMode: mode } });
    },
    [sendMessage],
  );

  const setAutoRecommend = useCallback(
    (enabled: boolean) => {
      sendMessage({ type: 'SET_AUTO_RECOMMEND', payload: { enabled } });
    },
    [sendMessage],
  );

  const requeueHistory = useCallback(
    (queueId: string, playNext?: boolean) => {
      sendMessage({ type: 'REQUEUE_HISTORY', payload: { queueId, playNext } });
    },
    [sendMessage],
  );

  const playRecommendItem = useCallback(
    (queueId: string) => {
      sendMessage({ type: 'PLAY_RECOMMEND_ITEM', payload: { queueId } });
    },
    [sendMessage],
  );

  const removeRecommendItem = useCallback(
    (queueId: string) => {
      sendMessage({ type: 'REMOVE_RECOMMEND_ITEM', payload: { queueId } });
    },
    [sendMessage],
  );

  const refreshRecommend = useCallback(() => {
    sendMessage({ type: 'REFRESH_RECOMMEND' });
  }, [sendMessage]);

  return {
    roomId,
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
  };
}
