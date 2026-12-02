import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { Track, WsClientMessage, WsServerMessage } from '../shared/types.js';
import { normalizeRoomId, RoomManager } from './roomManager.js';

interface RoomClient {
  clientId: string;
  nickname: string;
  ws: WebSocket;
}

function sendJson(ws: WebSocket, message: WsServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function isValidTrack(value: unknown): value is Track {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const t = value as Record<string, unknown>;
  return (
    typeof t.mid === 'string' &&
    t.mid.trim().length > 0 &&
    typeof t.title === 'string' &&
    typeof t.artist === 'string' &&
    typeof t.durationSec === 'number' &&
    Number.isFinite(t.durationSec) &&
    (t.source === 'qq' || t.source === 'netease' || t.source === 'mock')
  );
}

export function attachWsHub(server: HttpServer, roomManager: RoomManager): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const roomClients = new Map<string, Set<RoomClient>>();

  const broadcast = (roomId: string, message: WsServerMessage, excludeClientId?: string): void => {
    const clients = roomClients.get(roomId);
    if (!clients) {
      return;
    }
    const serialized = JSON.stringify(message);
    for (const client of clients) {
      if (excludeClientId && client.clientId === excludeClientId) {
        continue;
      }
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  };

  const unsubscribeSnapshot = roomManager.onSnapshot((targetRoomId, snapshot) => {
    broadcast(targetRoomId, { type: 'ROOM_SNAPSHOT', payload: snapshot });
  });

  wss.on('close', () => {
    unsubscribeSnapshot();
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '/ws', 'http://localhost');
    const roomId = normalizeRoomId(url.searchParams.get('roomId') ?? undefined);
    const rawNickname = url.searchParams.get('nickname') ?? '';
    const clientId = randomUUID();

    const { snapshot, members } = roomManager.joinRoom(roomId, clientId, rawNickname);
    const joinedMember = snapshot.members.find((m) => m.clientId === clientId);
    const client: RoomClient = {
      clientId,
      nickname: joinedMember?.nickname ?? (rawNickname.trim() || 'Guest'),
      ws,
    };

    let clients = roomClients.get(roomId);
    if (!clients) {
      clients = new Set();
      roomClients.set(roomId, clients);
    }
    clients.add(client);

    sendJson(ws, { type: 'ROOM_SNAPSHOT', payload: snapshot });
    broadcast(roomId, { type: 'MEMBERS_UPDATED', payload: { members } }, clientId);
    void roomManager.ensureRecommendQueue(roomId);

    ws.on('message', (raw) => {
      let parsed: unknown;
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf8');
        parsed = JSON.parse(text);
      } catch {
        sendJson(ws, {
          type: 'ERROR',
          payload: { code: 'ERR_INVALID_PAYLOAD', message: 'Invalid JSON payload' },
        });
        return;
      }

      if (!parsed || typeof parsed !== 'object' || typeof (parsed as { type?: unknown }).type !== 'string') {
        sendJson(ws, {
          type: 'ERROR',
          payload: { code: 'ERR_INVALID_PAYLOAD', message: 'Missing or invalid message type' },
        });
        return;
      }

      const msg = parsed as WsClientMessage;
      switch (msg.type) {
        case 'PING': {
          const clientTime = (msg.payload as { clientTime?: unknown } | undefined)?.clientTime;
          if (typeof clientTime !== 'number' || !Number.isFinite(clientTime)) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'PING requires numeric clientTime' },
            });
            return;
          }
          sendJson(ws, {
            type: 'PONG',
            payload: { clientTime, serverTime: Date.now() },
          });
          break;
        }

        case 'ENQUEUE': {
          const payload = msg.payload as { track?: unknown; playNext?: unknown } | undefined;
          if (!payload || !isValidTrack(payload.track)) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'ENQUEUE requires a valid track' },
            });
            return;
          }
          const { snapshot: nextSnap, startedImmediately } = roomManager.enqueue(
            roomId,
            payload.track,
            client.nickname,
            Boolean(payload.playNext)
          );
          if (startedImmediately) {
            broadcast(roomId, { type: 'ROOM_SNAPSHOT', payload: nextSnap });
          } else {
            broadcast(roomId, { type: 'QUEUE_UPDATED', payload: { queue: nextSnap.queue } });
          }
          break;
        }

        case 'ENQUEUE_BATCH': {
          const payload = msg.payload as
            | { tracks?: unknown; shuffle?: unknown; replaceQueue?: unknown }
            | undefined;
          if (
            !payload ||
            !Array.isArray(payload.tracks) ||
            !payload.tracks.every((t) => isValidTrack(t))
          ) {
            sendJson(ws, {
              type: 'ERROR',
              payload: {
                code: 'ERR_INVALID_PAYLOAD',
                message: 'ENQUEUE_BATCH requires a valid tracks array',
              },
            });
            return;
          }
          const nextSnap = roomManager.enqueueBatch(roomId, payload.tracks, client.nickname, {
            shuffle: Boolean(payload.shuffle),
            replaceQueue: Boolean(payload.replaceQueue),
          });
          broadcast(roomId, { type: 'ROOM_SNAPSHOT', payload: nextSnap });
          break;
        }

        case 'PLAY': {
          const syncPayload = roomManager.play(roomId);
          broadcast(roomId, { type: 'PLAYBACK_SYNC', payload: syncPayload });
          break;
        }

        case 'PAUSE': {
          const syncPayload = roomManager.pause(roomId);
          broadcast(roomId, { type: 'PLAYBACK_SYNC', payload: syncPayload });
          break;
        }

        case 'SEEK': {
          const positionSec = (msg.payload as { positionSec?: unknown } | undefined)?.positionSec;
          if (typeof positionSec !== 'number' || !Number.isFinite(positionSec)) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'SEEK requires numeric positionSec' },
            });
            return;
          }
          const syncPayload = roomManager.seek(roomId, positionSec);
          broadcast(roomId, { type: 'PLAYBACK_SYNC', payload: syncPayload });
          break;
        }

        case 'NEXT': {
          const nextSnap = roomManager.next(roomId);
          broadcast(roomId, { type: 'ROOM_SNAPSHOT', payload: nextSnap });
          break;
        }

        case 'TRACK_ENDED': {
          const queueId = (msg.payload as { queueId?: unknown } | undefined)?.queueId;
          if (typeof queueId !== 'string' || queueId.trim().length === 0) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'TRACK_ENDED requires queueId' },
            });
            return;
          }
          const { advanced, snapshot: nextSnap } = roomManager.trackEnded(roomId, queueId);
          if (advanced) {
            broadcast(roomId, { type: 'ROOM_SNAPSHOT', payload: nextSnap });
          }
          break;
        }

        case 'REMOVE_QUEUE_ITEM': {
          const queueId = (msg.payload as { queueId?: unknown } | undefined)?.queueId;
          if (typeof queueId !== 'string' || queueId.trim().length === 0) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'REMOVE_QUEUE_ITEM requires queueId' },
            });
            return;
          }
          const { queue } = roomManager.removeQueueItem(roomId, queueId);
          broadcast(roomId, { type: 'QUEUE_UPDATED', payload: { queue } });
          break;
        }

        case 'SEND_CHAT': {
          const text = (msg.payload as { text?: unknown } | undefined)?.text;
          if (typeof text !== 'string') {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'SEND_CHAT requires text string' },
            });
            return;
          }
          const result = roomManager.addChatMessage(roomId, client.clientId, client.nickname, text);
          if (!result.ok) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: result.error },
            });
            return;
          }
          broadcast(roomId, { type: 'CHAT_MESSAGE', payload: result.message });
          break;
        }

        case 'SET_PLAY_MODE': {
          const playMode = (msg.payload as { playMode?: unknown } | undefined)?.playMode;
          if (playMode !== 'sequence' && playMode !== 'single_loop') {
            sendJson(ws, {
              type: 'ERROR',
              payload: {
                code: 'ERR_INVALID_PAYLOAD',
                message: 'SET_PLAY_MODE requires sequence or single_loop',
              },
            });
            return;
          }
          const nextSnap = roomManager.setPlayMode(roomId, playMode);
          broadcast(roomId, { type: 'ROOM_SNAPSHOT', payload: nextSnap });
          break;
        }

        case 'SET_AUTO_RECOMMEND': {
          const enabled = (msg.payload as { enabled?: unknown } | undefined)?.enabled;
          if (typeof enabled !== 'boolean') {
            sendJson(ws, {
              type: 'ERROR',
              payload: {
                code: 'ERR_INVALID_PAYLOAD',
                message: 'SET_AUTO_RECOMMEND requires boolean enabled',
              },
            });
            return;
          }
          const nextSnap = roomManager.setAutoRecommend(roomId, enabled);
          broadcast(roomId, { type: 'ROOM_SNAPSHOT', payload: nextSnap });
          if (enabled) {
            void roomManager.ensureRecommendQueue(roomId);
          }
          break;
        }

        case 'PLAY_RECOMMEND_ITEM': {
          const queueId = (msg.payload as { queueId?: unknown } | undefined)?.queueId;
          if (typeof queueId !== 'string' || queueId.trim().length === 0) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'PLAY_RECOMMEND_ITEM requires queueId' },
            });
            return;
          }
          const res = roomManager.playRecommendItem(roomId, queueId);
          if (!res.found) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'Recommend item not found' },
            });
            return;
          }
          broadcast(roomId, { type: 'ROOM_SNAPSHOT', payload: res.snapshot });
          break;
        }

        case 'REMOVE_RECOMMEND_ITEM': {
          const queueId = (msg.payload as { queueId?: unknown } | undefined)?.queueId;
          if (typeof queueId !== 'string' || queueId.trim().length === 0) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'REMOVE_RECOMMEND_ITEM requires queueId' },
            });
            return;
          }
          const res = roomManager.removeRecommendItem(roomId, queueId);
          broadcast(roomId, { type: 'ROOM_SNAPSHOT', payload: res.snapshot });
          break;
        }

        case 'REFRESH_RECOMMEND': {
          const nextSnap = roomManager.refreshRecommendQueue(roomId);
          broadcast(roomId, { type: 'ROOM_SNAPSHOT', payload: nextSnap });
          break;
        }

        case 'REQUEUE_HISTORY': {
          const payload = msg.payload as { queueId?: unknown; playNext?: unknown } | undefined;
          const queueId = payload?.queueId;
          if (typeof queueId !== 'string' || queueId.trim().length === 0) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'REQUEUE_HISTORY requires queueId' },
            });
            return;
          }
          const res = roomManager.requeueHistory(
            roomId,
            queueId,
            client.nickname,
            Boolean(payload?.playNext)
          );
          if (!res.found) {
            sendJson(ws, {
              type: 'ERROR',
              payload: { code: 'ERR_INVALID_PAYLOAD', message: 'History item not found' },
            });
            return;
          }
          if (res.startedImmediately) {
            broadcast(roomId, { type: 'ROOM_SNAPSHOT', payload: res.snapshot });
          } else {
            broadcast(roomId, { type: 'QUEUE_UPDATED', payload: { queue: res.snapshot.queue } });
          }
          break;
        }

        default: {
          sendJson(ws, {
            type: 'ERROR',
            payload: { code: 'ERR_INVALID_PAYLOAD', message: 'Unknown message type' },
          });
        }
      }
    });

    ws.on('close', () => {
      const set = roomClients.get(roomId);
      if (set) {
        set.delete(client);
        if (set.size === 0) {
          roomClients.delete(roomId);
        }
      }
      const left = roomManager.leaveRoom(roomId, clientId);
      if (left) {
        broadcast(roomId, { type: 'MEMBERS_UPDATED', payload: { members: left.members } });
      }
    });
  });

  return wss;
}
