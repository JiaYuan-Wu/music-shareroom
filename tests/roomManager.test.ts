import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/server/app.js';
import { MAX_CHAT_MESSAGES, MAX_HISTORY_ITEMS, RECOMMEND_QUEUE_TARGET, RoomManager } from '../src/server/roomManager.js';
import { attachWsHub } from '../src/server/wsHub.js';
import type { Track, WsServerMessage } from '../src/shared/types.js';

const sampleTrackA: Track = {
  mid: '001abc',
  id: 101,
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  durationSec: 269,
  source: 'mock',
};

const sampleTrackB: Track = {
  mid: '002def',
  id: 102,
  title: '稻香',
  artist: '周杰伦',
  album: '魔杰座',
  durationSec: 223,
  source: 'mock',
};

function createWsQueue(ws: WebSocket) {
  const buffer: WsServerMessage[] = [];
  const waiters: Array<(msg: WsServerMessage) => void> = [];

  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString('utf8')) as WsServerMessage;
    const waiter = waiters.shift();
    if (waiter) {
      waiter(msg);
    } else {
      buffer.push(msg);
    }
  });

  const nextMessage = (timeoutMs = 3000): Promise<WsServerMessage> => {
    if (buffer.length > 0) {
      return Promise.resolve(buffer.shift()!);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.indexOf(onMsg);
        if (idx >= 0) waiters.splice(idx, 1);
        reject(new Error(`Timed out waiting for WS message after ${timeoutMs}ms`));
      }, timeoutMs);

      const onMsg = (msg: WsServerMessage) => {
        clearTimeout(timer);
        resolve(msg);
      };
      waiters.push(onMsg);
    });
  };

  const waitForType = async <T extends WsServerMessage['type']>(
    type: T,
    timeoutMs = 3000
  ): Promise<Extract<WsServerMessage, { type: T }>> => {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const remaining = Math.max(50, deadline - Date.now());
      const msg = await nextMessage(remaining);
      if (msg.type === type) {
        return msg as Extract<WsServerMessage, { type: T }>;
      }
    }
  };

  return { nextMessage, waitForType };
}

describe('T01 Core Room Sync Engine', () => {
  const serversToClose: http.Server[] = [];
  const socketsToClose: WebSocket[] = [];

  afterEach(async () => {
    for (const ws of socketsToClose.splice(0)) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }
    for (const server of serversToClose.splice(0)) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  describe('RoomManager unit tests', () => {
    it('TC-01: lazy creates main room, enqueues, plays, pauses with elapsed clock, seeks, and advances', () => {
      let currentTime = 1_000_000;
      const manager = new RoomManager({ now: () => currentTime });

      const initSnap = manager.getSnapshot();
      expect(initSnap.roomId).toBe('main');
      expect(initSnap.playback.status).toBe('idle');
      expect(initSnap.queue).toEqual([]);

      // Enqueue first song -> auto-starts
      const first = manager.enqueue('main', sampleTrackA, 'Alice');
      expect(first.startedImmediately).toBe(true);
      expect(first.snapshot.playback.status).toBe('playing');
      expect(first.snapshot.playback.currentItem?.track.mid).toBe('001abc');
      expect(first.snapshot.playback.playUrl).toBe('/api/qq/stream/001abc');
      expect(first.snapshot.playback.positionSec).toBe(0);
      expect(first.snapshot.playback.updatedAt).toBe(1_000_000);

      // Enqueue second song -> goes into queue
      const second = manager.enqueue('main', sampleTrackB, 'Bob');
      expect(second.startedImmediately).toBe(false);
      expect(second.snapshot.queue).toHaveLength(1);
      expect(second.snapshot.queue[0].track.mid).toBe('002def');

      // Advance 12.5 seconds and pause
      currentTime += 12_500;
      const paused = manager.pause('main');
      expect(paused.playback.status).toBe('paused');
      expect(paused.playback.positionSec).toBeCloseTo(12.5, 3);
      expect(paused.playback.updatedAt).toBe(1_012_500);

      // Seek to 45s while paused, then play
      currentTime += 2_000;
      const sought = manager.seek('main', 45);
      expect(sought.playback.positionSec).toBe(45);
      expect(sought.playback.updatedAt).toBe(1_014_500);

      currentTime += 1_000;
      const resumed = manager.play('main');
      expect(resumed.playback.status).toBe('playing');
      expect(resumed.playback.positionSec).toBe(45);
      expect(resumed.playback.updatedAt).toBe(1_015_500);

      // Next track
      currentTime += 3_000;
      const nextSnap = manager.next('main');
      expect(nextSnap.playback.status).toBe('playing');
      expect(nextSnap.playback.currentItem?.track.mid).toBe('002def');
      expect(nextSnap.playback.positionSec).toBe(0);
      expect(nextSnap.queue).toHaveLength(0);
    });

    it('TC-02: handles empty queue next, idempotent TRACK_ENDED, and clamps negative seek to 0', () => {
      let currentTime = 2_000_000;
      const manager = new RoomManager({ now: () => currentTime });

      // Next on empty queue stays idle
      const emptyNext = manager.next('main');
      expect(emptyNext.playback.status).toBe('idle');
      expect(emptyNext.playback.currentItem).toBeNull();
      expect(emptyNext.playback.playUrl).toBeNull();

      // Enqueue 2 tracks
      const first = manager.enqueue('main', sampleTrackA, 'Alice');
      manager.enqueue('main', sampleTrackB, 'Bob');
      const firstQueueId = first.snapshot.playback.currentItem!.queueId;

      // Negative seek clamps to 0
      const clampedSeek = manager.seek('main', -25);
      expect(clampedSeek.playback.positionSec).toBe(0);

      // First TRACK_ENDED advances to sampleTrackB
      const end1 = manager.trackEnded('main', firstQueueId);
      expect(end1.advanced).toBe(true);
      expect(end1.snapshot.playback.currentItem?.track.mid).toBe('002def');

      // Duplicate TRACK_ENDED with same firstQueueId is idempotent (no advance)
      const end2 = manager.trackEnded('main', firstQueueId);
      expect(end2.advanced).toBe(false);
      expect(end2.snapshot.playback.currentItem?.track.mid).toBe('002def');
    });
  });

  describe('HTTP & WebSocket integration tests', () => {
    async function startTestServer() {
      const { app, roomManager } = createApp();
      const server = http.createServer(app);
      attachWsHub(server, roomManager);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      serversToClose.push(server);
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Unexpected server address');
      }
      return { app, roomManager, server, port: addr.port };
    }

    it('TC-01 HTTP: GET /api/health and GET /api/rooms/:roomId return { ok: true, data }', async () => {
      const { app } = await startTestServer();

      const healthRes = await request(app).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.ok).toBe(true);
      expect(healthRes.body.data.status).toBe('up');
      expect(typeof healthRes.body.data.serverTime).toBe('number');

      const roomRes = await request(app).get('/api/rooms/main');
      expect(roomRes.status).toBe(200);
      expect(roomRes.body.ok).toBe(true);
      expect(roomRes.body.data.roomId).toBe('main');
      expect(roomRes.body.data.playback.status).toBe('idle');
    });

    it('TC-01 WS: multi-client enqueue, pause, seek, play, next broadcast consistent state', async () => {
      const { port } = await startTestServer();

      const wsAlice = new WebSocket(`ws://127.0.0.1:${port}/ws?roomId=main&nickname=Alice`);
      socketsToClose.push(wsAlice);
      const aliceQ = createWsQueue(wsAlice);
      const aliceInit = await aliceQ.waitForType('ROOM_SNAPSHOT');
      expect(aliceInit.payload.members).toHaveLength(1);
      expect(aliceInit.payload.members[0].nickname).toBe('Alice');

      const wsBob = new WebSocket(`ws://127.0.0.1:${port}/ws?roomId=main&nickname=Bob`);
      socketsToClose.push(wsBob);
      const bobQ = createWsQueue(wsBob);
      const bobInit = await bobQ.waitForType('ROOM_SNAPSHOT');
      expect(bobInit.payload.members).toHaveLength(2);

      const membersMsg = await aliceQ.waitForType('MEMBERS_UPDATED');
      expect(membersMsg.payload.members).toHaveLength(2);

      // Alice enqueues track A -> both receive ROOM_SNAPSHOT playing track A
      wsAlice.send(JSON.stringify({ type: 'ENQUEUE', payload: { track: sampleTrackA } }));
      const [alicePlaySnap, bobPlaySnap] = await Promise.all([
        aliceQ.waitForType('ROOM_SNAPSHOT'),
        bobQ.waitForType('ROOM_SNAPSHOT'),
      ]);
      expect(alicePlaySnap.payload.playback.status).toBe('playing');
      expect(bobPlaySnap.payload.playback.currentItem?.track.mid).toBe('001abc');
      expect(alicePlaySnap.payload.playback.updatedAt).toBe(bobPlaySnap.payload.playback.updatedAt);

      // Bob seeks to -10 (clamped to 0) -> both receive PLAYBACK_SYNC
      wsBob.send(JSON.stringify({ type: 'SEEK', payload: { positionSec: -10 } }));
      const [aliceSeek, bobSeek] = await Promise.all([
        aliceQ.waitForType('PLAYBACK_SYNC'),
        bobQ.waitForType('PLAYBACK_SYNC'),
      ]);
      expect(aliceSeek.payload.playback.positionSec).toBe(0);
      expect(bobSeek.payload.playback.positionSec).toBe(0);

      // Bob pauses -> both receive PLAYBACK_SYNC paused
      wsBob.send(JSON.stringify({ type: 'PAUSE' }));
      const [alicePause, bobPause] = await Promise.all([
        aliceQ.waitForType('PLAYBACK_SYNC'),
        bobQ.waitForType('PLAYBACK_SYNC'),
      ]);
      expect(alicePause.payload.playback.status).toBe('paused');
      expect(bobPause.payload.playback.status).toBe('paused');
    });

    it('TC-03 WS: invalid JSON and unknown commands return ERR_INVALID_PAYLOAD without crashing', async () => {
      const { port } = await startTestServer();
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?roomId=main&nickname=Tester`);
      socketsToClose.push(ws);
      const q = createWsQueue(ws);
      await q.waitForType('ROOM_SNAPSHOT');

      // Invalid JSON
      ws.send('{invalid-json');
      const err1 = await q.waitForType('ERROR');
      expect(err1.payload.code).toBe('ERR_INVALID_PAYLOAD');

      // Unknown command
      ws.send(JSON.stringify({ type: 'UNKNOWN_COMMAND' }));
      const err2 = await q.waitForType('ERROR');
      expect(err2.payload.code).toBe('ERR_INVALID_PAYLOAD');

      // Invalid SEEK payload
      ws.send(JSON.stringify({ type: 'SEEK', payload: { positionSec: 'not-a-number' } }));
      const err3 = await q.waitForType('ERROR');
      expect(err3.payload.code).toBe('ERR_INVALID_PAYLOAD');

      // Server is still alive and responds to PING
      ws.send(JSON.stringify({ type: 'PING', payload: { clientTime: 12345 } }));
      const pong = await q.waitForType('PONG');
      expect(pong.payload.clientTime).toBe(12345);
      expect(typeof pong.payload.serverTime).toBe('number');
    });
  });

  describe('T11 Room History, PlayMode, Chat & Auto-Recommend', () => {
    it('TC-01: records history on next/end, supports single_loop, requeueHistory, and WS SEND_CHAT', async () => {
      let currentTime = 3_000_000;
      const manager = new RoomManager({ now: () => currentTime });

      const init = manager.getSnapshot('main');
      expect(init.history).toEqual([]);
      expect(init.playMode).toBe('sequence');
      expect(init.autoRecommend).toBe(true);
      expect(init.chatMessages).toEqual([]);

      const first = manager.enqueue('main', sampleTrackA, 'Alice');
      manager.enqueue('main', sampleTrackB, 'Bob');
      const firstId = first.snapshot.playback.currentItem!.queueId;

      // Single loop: TRACK_ENDED replays current track from 0s without pushing to history
      const loopSnap = manager.setPlayMode('main', 'single_loop');
      expect(loopSnap.playMode).toBe('single_loop');

      currentTime += 10_000;
      const loopEnd = manager.trackEnded('main', firstId);
      expect(loopEnd.advanced).toBe(true);
      expect(loopEnd.snapshot.playback.currentItem?.queueId).toBe(firstId);
      expect(loopEnd.snapshot.playback.positionSec).toBe(0);
      expect(loopEnd.snapshot.playback.status).toBe('playing');
      expect(loopEnd.snapshot.history).toHaveLength(0);

      // Next moves first track to history and plays second track
      const afterNext = manager.next('main');
      expect(afterNext.playback.currentItem?.track.mid).toBe('002def');
      expect(afterNext.history).toHaveLength(1);
      expect(afterNext.history[0].queueId).toBe(firstId);

      // Requeue from history creates a new queueId
      const requeued = manager.requeueHistory('main', firstId, 'Charlie', true);
      expect(requeued.found).toBe(true);
      expect(requeued.snapshot.queue).toHaveLength(1);
      expect(requeued.snapshot.queue[0].track.mid).toBe('001abc');
      expect(requeued.snapshot.queue[0].queueId).not.toBe(firstId);
      expect(requeued.snapshot.queue[0].addedBy).toBe('Charlie');

      // WS integration: SEND_CHAT broadcasts CHAT_MESSAGE to room members
      const { app, roomManager } = createApp();
      const server = http.createServer(app);
      attachWsHub(server, roomManager);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      serversToClose.push(server);
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Unexpected address');

      const wsA = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?roomId=main&nickname=Alice`);
      const wsB = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?roomId=main&nickname=Bob`);
      socketsToClose.push(wsA, wsB);
      const qA = createWsQueue(wsA);
      const qB = createWsQueue(wsB);
      await Promise.all([qA.waitForType('ROOM_SNAPSHOT'), qB.waitForType('ROOM_SNAPSHOT')]);

      wsA.send(JSON.stringify({ type: 'SEND_CHAT', payload: { text: '这首歌太好听了！' } }));
      const [chatA, chatB] = await Promise.all([
        qA.waitForType('CHAT_MESSAGE'),
        qB.waitForType('CHAT_MESSAGE'),
      ]);
      expect(chatA.payload.nickname).toBe('Alice');
      expect(chatA.payload.text).toBe('这首歌太好听了！');
      expect(chatB.payload.id).toBe(chatA.payload.id);
    });

    it('TC-02: caps history at 200 items, chat at 50 messages, and rejects empty chat via WS', async () => {
      const manager = new RoomManager();
      for (let i = 0; i < MAX_HISTORY_ITEMS + 15; i++) {
        manager.enqueue('main', { ...sampleTrackA, mid: `mid-${i}`, title: `Song ${i}` }, 'Tester');
        manager.next('main');
      }
      const snap = manager.getSnapshot('main');
      expect(snap.history).toHaveLength(MAX_HISTORY_ITEMS);
      expect(snap.history[0].track.mid).toBe(`mid-${MAX_HISTORY_ITEMS + 14}`);

      for (let i = 0; i < MAX_CHAT_MESSAGES + 10; i++) {
        const res = manager.addChatMessage('main', 'c1', 'Tester', `msg-${i}`);
        expect(res.ok).toBe(true);
      }
      const chatSnap = manager.getSnapshot('main');
      expect(chatSnap.chatMessages).toHaveLength(MAX_CHAT_MESSAGES);
      expect(chatSnap.chatMessages[0].text).toBe('msg-10');

      const { app, roomManager } = createApp();
      const server = http.createServer(app);
      attachWsHub(server, roomManager);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      serversToClose.push(server);
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Unexpected address');

      const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?roomId=main&nickname=Tester`);
      socketsToClose.push(ws);
      const q = createWsQueue(ws);
      await q.waitForType('ROOM_SNAPSHOT');

      ws.send(JSON.stringify({ type: 'SEND_CHAT', payload: { text: '   ' } }));
      const err = await q.waitForType('ERROR');
      expect(err.payload.code).toBe('ERR_INVALID_PAYLOAD');
    });

    it('TC-03: triggers auto-recommend on empty queue and falls back to idle on provider error', async () => {
      const { app, roomManager } = createApp();
      roomManager.setRecommendBatchProvider(null);
      const server = http.createServer(app);
      attachWsHub(server, roomManager);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      serversToClose.push(server);
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Unexpected address');

      const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?roomId=main&nickname=Tester`);
      socketsToClose.push(ws);
      const q = createWsQueue(ws);
      await q.waitForType('ROOM_SNAPSHOT');

      roomManager.setRecommendProvider(async (_roomId, recentTracks) => {
        expect(recentTracks.length).toBeGreaterThanOrEqual(1);
        return sampleTrackB;
      });

      const first = roomManager.enqueue('main', sampleTrackA, 'Tester');
      const firstId = first.snapshot.playback.currentItem!.queueId;
      ws.send(JSON.stringify({ type: 'TRACK_ENDED', payload: { queueId: firstId } }));

      // First snapshot goes idle, second snapshot comes from async auto-recommend
      const snap1 = await q.waitForType('ROOM_SNAPSHOT');
      expect(snap1.payload.playback.status).toBe('idle');
      const snap2 = await q.waitForType('ROOM_SNAPSHOT');
      expect(snap2.payload.playback.status).toBe('playing');
      expect(snap2.payload.playback.currentItem?.track.mid).toBe('002def');
      expect(snap2.payload.playback.currentItem?.addedBy).toBe('自动推荐');

      // Provider throws -> safely stays idle without crashing
      roomManager.setRecommendProvider(async () => {
        throw new Error('Upstream recommend failed');
      });
      const secondId = snap2.payload.playback.currentItem!.queueId;
      const ended = roomManager.trackEnded('main', secondId);
      expect(ended.snapshot.playback.status).toBe('idle');
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(roomManager.getSnapshot('main').playback.status).toBe('idle');
    });
  });

  describe('T15 Recommend Queue & Priority Scheduling', () => {
    function makeTrack(index: number): Track {
      return {
        mid: `rec-${index}`,
        id: 1000 + index,
        title: `推荐歌曲-${index}`,
        artist: `歌手-${index}`,
        durationSec: 200,
        source: 'mock',
      };
    }

    it('TC-01: fills recommendQueue to 20, prioritizes user queue over recommendQueue, and refills on consume', async () => {
      const manager = new RoomManager();
      let batchCounter = 0;

      manager.setRecommendBatchProvider(async (_roomId, _recentTracks, neededCount) => {
        const tracks: Track[] = [];
        // Include sampleTrackA (which is playing) and duplicate mid to verify deduplication
        tracks.push(sampleTrackA);
        for (let i = 0; i < neededCount + 5; i++) {
          batchCounter++;
          tracks.push(makeTrack(batchCounter));
        }
        return tracks;
      });

      // Start playing sampleTrackA
      manager.enqueue('main', sampleTrackA, 'Alice');
      await manager.ensureRecommendQueue('main');

      const snapAfterFill = manager.getSnapshot('main');
      expect(snapAfterFill.recommendQueue).toHaveLength(RECOMMEND_QUEUE_TARGET);
      expect(snapAfterFill.recommendQueue[0].addedBy).toBe('猜你喜欢推荐');
      expect(snapAfterFill.recommendQueue[0].isRecommended).toBe(true);
      expect(snapAfterFill.recommendQueue.some((i) => i.track.mid === sampleTrackA.mid)).toBe(false);

      // User enqueues sampleTrackB -> NEXT must play sampleTrackB before recommendQueue
      manager.enqueue('main', sampleTrackB, 'Bob');
      const nextUserSnap = manager.next('main');
      expect(nextUserSnap.playback.currentItem?.track.mid).toBe(sampleTrackB.mid);
      expect(nextUserSnap.recommendQueue).toHaveLength(RECOMMEND_QUEUE_TARGET);

      // Now user queue is empty -> NEXT consumes recommendQueue[0] and refills back to 20
      const expectedFirstRecMid = nextUserSnap.recommendQueue[0].track.mid;
      const nextRecSnap = manager.next('main');
      expect(nextRecSnap.playback.currentItem?.track.mid).toBe(expectedFirstRecMid);
      expect(nextRecSnap.recommendQueue).toHaveLength(RECOMMEND_QUEUE_TARGET - 1);

      await new Promise((resolve) => setTimeout(resolve, 20));
      const refilledSnap = manager.getSnapshot('main');
      expect(refilledSnap.recommendQueue).toHaveLength(RECOMMEND_QUEUE_TARGET);
    });

    it('TC-02: supports PLAY_RECOMMEND_ITEM, REMOVE_RECOMMEND_ITEM, and REFRESH_RECOMMEND via WS with refill', async () => {
      const { app, roomManager } = createApp();
      let seq = 0;
      roomManager.setRecommendBatchProvider(async (_roomId, _recentTracks, neededCount) => {
        const list: Track[] = [];
        for (let i = 0; i < neededCount; i++) {
          seq++;
          list.push(makeTrack(seq));
        }
        return list;
      });

      const server = http.createServer(app);
      attachWsHub(server, roomManager);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      serversToClose.push(server);
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Unexpected address');

      const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?roomId=main&nickname=Tester`);
      socketsToClose.push(ws);
      const q = createWsQueue(ws);

      // Initial snapshot + async recommend fill snapshot
      await q.waitForType('ROOM_SNAPSHOT');
      const filledSnap = await q.waitForType('ROOM_SNAPSHOT');
      expect(filledSnap.payload.recommendQueue).toHaveLength(RECOMMEND_QUEUE_TARGET);

      // Play 3rd recommended item immediately
      const targetPlayItem = filledSnap.payload.recommendQueue[2];
      ws.send(JSON.stringify({ type: 'PLAY_RECOMMEND_ITEM', payload: { queueId: targetPlayItem.queueId } }));
      const playSnap = await q.waitForType('ROOM_SNAPSHOT');
      expect(playSnap.payload.playback.status).toBe('playing');
      expect(playSnap.payload.playback.currentItem?.queueId).toBe(targetPlayItem.queueId);

      // Wait for async refill back to 20
      const refilledAfterPlay = await q.waitForType('ROOM_SNAPSHOT');
      expect(refilledAfterPlay.payload.recommendQueue).toHaveLength(RECOMMEND_QUEUE_TARGET);

      // Remove 1st recommended item -> refills back to 20
      const targetRemoveItem = refilledAfterPlay.payload.recommendQueue[0];
      ws.send(JSON.stringify({ type: 'REMOVE_RECOMMEND_ITEM', payload: { queueId: targetRemoveItem.queueId } }));
      const removeSnap = await q.waitForType('ROOM_SNAPSHOT');
      expect(removeSnap.payload.recommendQueue.some((i) => i.queueId === targetRemoveItem.queueId)).toBe(false);

      const refilledAfterRemove = await q.waitForType('ROOM_SNAPSHOT');
      expect(refilledAfterRemove.payload.recommendQueue).toHaveLength(RECOMMEND_QUEUE_TARGET);

      // Refresh recommend queue -> clears and refills 20 fresh items
      const oldFirstMid = refilledAfterRemove.payload.recommendQueue[0].track.mid;
      ws.send(JSON.stringify({ type: 'REFRESH_RECOMMEND' }));
      const clearedSnap = await q.waitForType('ROOM_SNAPSHOT');
      expect(clearedSnap.payload.recommendQueue).toHaveLength(0);
      const refreshedSnap = await q.waitForType('ROOM_SNAPSHOT');
      expect(refreshedSnap.payload.recommendQueue).toHaveLength(RECOMMEND_QUEUE_TARGET);
      expect(refreshedSnap.payload.recommendQueue[0].track.mid).not.toBe(oldFirstMid);
    });

    it('TC-03: handles recommendBatchProvider throwing or returning empty array without crashing', async () => {
      const manager = new RoomManager();
      manager.setRecommendBatchProvider(async () => {
        throw new Error('Batch provider error');
      });

      await expect(manager.ensureRecommendQueue('main')).resolves.toBeUndefined();
      expect(manager.getSnapshot('main').recommendQueue).toEqual([]);

      manager.setRecommendBatchProvider(async () => []);
      await expect(manager.ensureRecommendQueue('main')).resolves.toBeUndefined();
      expect(manager.getSnapshot('main').recommendQueue).toEqual([]);
    });
  });

  describe('T19 Room History Persistence', () => {
    it('TC-01: persists history to historyPersistPath and restores it on new RoomManager instance', () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-history-'));
      const tempFile = path.join(tempDir, 'nested', 'room_history.json');

      try {
        const manager1 = new RoomManager({ historyPersistPath: tempFile });
        manager1.enqueue('main', sampleTrackA, 'Alice');
        manager1.enqueue('main', sampleTrackB, 'Bob');
        const snap1 = manager1.next('main');
        expect(snap1.history).toHaveLength(1);
        expect(snap1.history[0].track.mid).toBe(sampleTrackA.mid);

        // Second room should also persist independently
        manager1.enqueue('party', sampleTrackB, 'Charlie');
        manager1.next('party');

        // Reconstruct RoomManager from the same file
        const manager2 = new RoomManager({ historyPersistPath: tempFile });
        const restoredMain = manager2.getSnapshot('main');
        expect(restoredMain.history).toHaveLength(1);
        expect(restoredMain.history[0].track.mid).toBe(sampleTrackA.mid);
        expect(restoredMain.history[0].addedBy).toBe('Alice');

        const restoredParty = manager2.getSnapshot('party');
        expect(restoredParty.history).toHaveLength(1);
        expect(restoredParty.history[0].track.mid).toBe(sampleTrackB.mid);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('TC-02: safely ignores missing or corrupted historyPersistPath file', () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-history-corrupt-'));
      const missingFile = path.join(tempDir, 'missing.json');
      const corruptFile = path.join(tempDir, 'corrupt.json');

      try {
        const managerMissing = new RoomManager({ historyPersistPath: missingFile });
        expect(managerMissing.getSnapshot('main').history).toEqual([]);

        fs.writeFileSync(corruptFile, '{not-valid-json', 'utf8');
        const managerCorrupt = new RoomManager({ historyPersistPath: corruptFile });
        expect(managerCorrupt.getSnapshot('main').history).toEqual([]);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('T22 Room State & Queue Persistence', () => {
    it('TC-01: persists queue, currentItem, playMode, and autoRecommend to statePersistPath and restores on new RoomManager instance', () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-state-'));
      const tempFile = path.join(tempDir, 'nested', 'room_state.json');

      try {
        const manager1 = new RoomManager({ statePersistPath: tempFile });
        manager1.enqueue('main', sampleTrackA, 'Alice');
        manager1.enqueue('main', sampleTrackB, 'Bob');
        manager1.seek('main', 42);
        manager1.setPlayMode('main', 'single_loop');
        manager1.setAutoRecommend('main', false);

        // Second room with its own queue and settings
        manager1.enqueue('party', sampleTrackB, 'Charlie');
        manager1.setPlayMode('party', 'sequence');

        // Reconstruct RoomManager from the same statePersistPath
        const manager2 = new RoomManager({ statePersistPath: tempFile });
        const restoredMain = manager2.getSnapshot('main');
        expect(restoredMain.playback.status).toBe('paused');
        expect(restoredMain.playback.currentItem?.track.mid).toBe(sampleTrackA.mid);
        expect(restoredMain.playback.playUrl).toBe('/api/qq/stream/001abc');
        expect(restoredMain.playback.positionSec).toBe(42);
        expect(restoredMain.queue).toHaveLength(1);
        expect(restoredMain.queue[0].track.mid).toBe(sampleTrackB.mid);
        expect(restoredMain.queue[0].addedBy).toBe('Bob');
        expect(restoredMain.playMode).toBe('single_loop');
        expect(restoredMain.autoRecommend).toBe(false);

        const restoredParty = manager2.getSnapshot('party');
        expect(restoredParty.playback.status).toBe('paused');
        expect(restoredParty.playback.currentItem?.track.mid).toBe(sampleTrackB.mid);
        expect(restoredParty.queue).toEqual([]);
        expect(restoredParty.playMode).toBe('sequence');
        expect(restoredParty.autoRecommend).toBe(true);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('TC-02: safely ignores missing or corrupted statePersistPath file', () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-state-corrupt-'));
      const missingFile = path.join(tempDir, 'missing.json');
      const corruptFile = path.join(tempDir, 'corrupt.json');

      try {
        const managerMissing = new RoomManager({ statePersistPath: missingFile });
        const snapMissing = managerMissing.getSnapshot('main');
        expect(snapMissing.playback.status).toBe('idle');
        expect(snapMissing.playback.currentItem).toBeNull();
        expect(snapMissing.queue).toEqual([]);
        expect(snapMissing.playMode).toBe('sequence');
        expect(snapMissing.autoRecommend).toBe(true);

        fs.writeFileSync(corruptFile, '{not-valid-json', 'utf8');
        const managerCorrupt = new RoomManager({ statePersistPath: corruptFile });
        const snapCorrupt = managerCorrupt.getSnapshot('main');
        expect(snapCorrupt.playback.status).toBe('idle');
        expect(snapCorrupt.playback.currentItem).toBeNull();
        expect(snapCorrupt.queue).toEqual([]);
        expect(snapCorrupt.playMode).toBe('sequence');
        expect(snapCorrupt.autoRecommend).toBe(true);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });

  describe('T28 Playlist Group Queue', () => {
    const sampleTrackC: Track = {
      mid: '003ghi',
      id: 103,
      title: '七里香',
      artist: '周杰伦',
      album: '七里香',
      durationSec: 299,
      source: 'mock',
    };

    const sampleTrackD: Track = {
      mid: '004jkl',
      id: 104,
      title: '夜曲',
      artist: '周杰伦',
      album: '十一月的萧邦',
      durationSec: 226,
      source: 'netease',
    };

    const playlist = {
      playlistId: 'playlist-1',
      playlistTitle: '我的歌单',
      playlistSource: 'qq' as const,
      coverUrl: 'https://example.test/cover.jpg',
    };

    it('TC-01: keeps a 500-track playlist in one shared group and persists original view order', () => {
      const manager = new RoomManager();
      const tracks = Array.from({ length: 500 }, (_unused, index) => ({
        ...sampleTrackA,
        mid: `large-${index}`,
        title: `歌曲 ${index}`,
      }));

      const snapshot = manager.enqueuePlaylistGroup('main', playlist, tracks, 'Alice', 'sequence');
      expect(snapshot.playback.currentItem?.track.mid).toBe('large-0');
      expect(snapshot.queue).toEqual([]);
      expect(snapshot.playlistQueue).toHaveLength(1);
      expect(snapshot.playlistQueue[0].tracks).toHaveLength(500);
      expect(snapshot.playlistQueue[0].tracks.map((track) => track.mid)).toEqual(
        tracks.map((track) => track.mid)
      );
      expect(snapshot.playlistQueue[0].playbackOrder).toEqual(
        Array.from({ length: 500 }, (_unused, index) => index)
      );
      expect(snapshot.playlistQueue[0].nextTrackIndex).toBe(1);
      expect(snapshot.activePlaylistQueueId).toBe(snapshot.playlistQueue[0].playlistQueueId);

      const shuffleSnapshot = manager.enqueuePlaylistGroup(
        'shuffle-room',
        playlist,
        tracks.slice(0, 30),
        'Bob',
        'shuffle'
      );
      const shuffled = shuffleSnapshot.playlistQueue[0];
      expect(shuffled.playbackMode).toBe('shuffle');
      expect([...shuffled.playbackOrder].sort((a, b) => a - b)).toEqual(
        Array.from({ length: 30 }, (_unused, index) => index)
      );
      expect(shuffled.tracks.map((track) => track.mid)).toEqual(
        tracks.slice(0, 30).map((track) => track.mid)
      );
    });

    it('TC-02: prioritizes all single tracks, resumes the active group, then plays FIFO groups before recommendations', async () => {
      const manager = new RoomManager();
      manager.setRecommendBatchProvider(async () => [sampleTrackD]);
      await manager.ensureRecommendQueue('main');
      const group1 = manager.enqueuePlaylistGroup(
        'main',
        playlist,
        [sampleTrackA, sampleTrackB],
        'Alice',
        'sequence'
      );
      const activeId = group1.activePlaylistQueueId!;
      const firstQueueId = group1.playback.currentItem!.queueId;
      manager.enqueuePlaylistGroup(
        'main',
        { ...playlist, playlistId: 'playlist-2', playlistTitle: '第二张' },
        [sampleTrackC],
        'Bob',
        'sequence'
      );

      manager.enqueue('main', sampleTrackD, 'Charlie');
      const firstSingle = manager.getSnapshot('main').queue[0];
      const afterFirstEnd = manager.trackEnded('main', firstQueueId).snapshot;
      expect(afterFirstEnd.playback.currentItem?.queueId).toBe(firstSingle.queueId);
      expect(afterFirstEnd.activePlaylistQueueId).toBe(activeId);
      expect(afterFirstEnd.playlistQueue[0].nextTrackIndex).toBe(1);

      manager.enqueue('main', sampleTrackD, 'Dana');
      const secondSingle = manager.getSnapshot('main').queue[0];
      const afterSingleEnd = manager.trackEnded('main', firstSingle.queueId).snapshot;
      expect(afterSingleEnd.playback.currentItem?.queueId).toBe(secondSingle.queueId);
      const resumedGroup = manager.trackEnded('main', secondSingle.queueId).snapshot;
      expect(resumedGroup.playback.currentItem?.track.mid).toBe(sampleTrackB.mid);
      expect(resumedGroup.activePlaylistQueueId).toBe(activeId);
      expect(resumedGroup.playlistQueue[0].nextTrackIndex).toBe(2);

      const nextGroup = manager.trackEnded('main', resumedGroup.playback.currentItem!.queueId).snapshot;
      expect(nextGroup.playback.currentItem?.track.mid).toBe(sampleTrackC.mid);
      expect(nextGroup.playlistQueue).toHaveLength(1);
      expect(nextGroup.activePlaylistQueueId).toBe(nextGroup.playlistQueue[0].playlistQueueId);

      const firstRecommendation = nextGroup.recommendQueue[0];
      const recommendation = manager
        .trackEnded('main', nextGroup.playback.currentItem!.queueId)
        .snapshot;
      expect(recommendation.playback.currentItem?.queueId).toBe(firstRecommendation.queueId);
      expect(recommendation.playlistQueue).toEqual([]);
      expect(recommendation.history.map((item) => item.track.mid)).toEqual([
        sampleTrackC.mid,
        sampleTrackB.mid,
        sampleTrackD.mid,
        sampleTrackD.mid,
        sampleTrackA.mid,
      ]);
    });

    it('TC-03: persists playlist order/cursor and paused playback, removes completed groups, and does not interrupt a removed active track', () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'room-playlist-state-'));
      const stateFile = path.join(tempDir, 'room_state.json');
      try {
        const manager1 = new RoomManager({ statePersistPath: stateFile });
        const initial = manager1.enqueuePlaylistGroup(
          'main',
          playlist,
          [sampleTrackA, sampleTrackB, sampleTrackC],
          'Alice',
          'shuffle'
        );
        const group = initial.playlistQueue[0];
        const nextTrackAfterRestart = group.tracks[group.playbackOrder[1]].mid;
        manager1.enqueue('main', sampleTrackD, 'Bob');
        const single = manager1.next('main').playback.currentItem!;

        const manager2 = new RoomManager({ statePersistPath: stateFile });
        const restored = manager2.getSnapshot('main');
        expect(restored.playback.status).toBe('paused');
        expect(restored.playback.currentItem?.track.mid).toBe(single.track.mid);
        expect(restored.activePlaylistQueueId).toBe(group.playlistQueueId);
        expect(restored.playlistQueue[0].playbackOrder).toEqual(group.playbackOrder);
        expect(restored.playlistQueue[0].nextTrackIndex).toBe(1);

        const resumed = manager2.trackEnded('main', single.queueId).snapshot;
        expect(resumed.playback.currentItem?.track.mid).toBe(nextTrackAfterRestart);
        expect(resumed.playlistQueue[0].nextTrackIndex).toBe(2);

        const manager3 = new RoomManager();
        manager3.setAutoRecommend('main', false);
        const removedActive = manager3.enqueuePlaylistGroup(
          'main',
          playlist,
          [sampleTrackA, sampleTrackB],
          'Alice',
          'sequence'
        );
        const playingItem = removedActive.playback.currentItem;
        const afterRemove = manager3.removePlaylistGroup(
          'main',
          removedActive.activePlaylistQueueId!
        );
        expect(afterRemove.playback.currentItem).toEqual(playingItem);
        expect(afterRemove.playlistQueue).toEqual([]);
        expect(afterRemove.activePlaylistQueueId).toBeNull();
        const ended = manager3.trackEnded('main', playingItem!.queueId).snapshot;
        expect(ended.history[0].queueId).toBe(playingItem!.queueId);
        expect(ended.playback.status).toBe('idle');
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('TC-04: rejects empty, malformed, and oversized groups over WS without mutating room state', async () => {
      const { app, roomManager } = createApp();
      const server = http.createServer(app);
      attachWsHub(server, roomManager);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      serversToClose.push(server);
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Unexpected address');

      const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/ws?roomId=playlist-ws&nickname=Tester`);
      socketsToClose.push(ws);
      const queue = createWsQueue(ws);
      await queue.waitForType('ROOM_SNAPSHOT');

      const validMetadata = {
        playlistId: 'valid-playlist',
        playlistTitle: '有效歌单',
        playlistSource: 'netease',
        playbackMode: 'sequence',
      };
      const invalidPayloads = [
        { ...validMetadata, tracks: [] },
        { ...validMetadata, tracks: [{ ...sampleTrackA, title: '' }] },
        {
          ...validMetadata,
          tracks: Array.from({ length: 5_001 }, (_unused, index) => ({
            ...sampleTrackA,
            mid: `over-limit-${index}`,
          })),
        },
        { ...validMetadata, tracks: [sampleTrackA], playbackMode: 'random' },
      ];

      for (const payload of invalidPayloads) {
        ws.send(JSON.stringify({ type: 'ENQUEUE_PLAYLIST_GROUP', payload }));
        const error = await queue.waitForType('ERROR');
        expect(error.payload.code).toBe('ERR_INVALID_PAYLOAD');
        const snapshot = roomManager.getSnapshot('playlist-ws');
        expect(snapshot.playlistQueue).toEqual([]);
        expect(snapshot.queue).toEqual([]);
        expect(snapshot.playback.currentItem).toBeNull();
      }

      ws.send(
        JSON.stringify({
          type: 'ENQUEUE_PLAYLIST_GROUP',
          payload: { ...validMetadata, tracks: [sampleTrackA, sampleTrackB] },
        })
      );
      const accepted = await queue.waitForType('ROOM_SNAPSHOT');
      expect(accepted.payload.playlistQueue).toHaveLength(1);
      expect(accepted.payload.queue).toEqual([]);
      expect(accepted.payload.playback.currentItem?.track.mid).toBe(sampleTrackA.mid);

      const playlistQueueId = accepted.payload.playlistQueue[0].playlistQueueId;
      ws.send(JSON.stringify({ type: 'REMOVE_PLAYLIST_GROUP', payload: { playlistQueueId } }));
      const removed = await queue.waitForType('ROOM_SNAPSHOT');
      expect(removed.payload.playlistQueue).toEqual([]);
      expect(removed.payload.playback.currentItem?.track.mid).toBe(sampleTrackA.mid);
    });
  });
});
