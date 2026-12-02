import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/server/app.js';
import { attachWsHub } from '../src/server/wsHub.js';
import type { Track, WsServerMessage } from '../src/shared/types.js';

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
    timeoutMs = 3000,
  ): Promise<Extract<WsServerMessage, { type: T }>> => {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Timed out waiting for WS message type ${type}`);
      }
      const msg = await nextMessage(remaining);
      if (msg.type === type) {
        return msg as Extract<WsServerMessage, { type: T }>;
      }
    }
  };

  const waitForSnapshot = async (
    predicate: (
      payload: Extract<WsServerMessage, { type: 'ROOM_SNAPSHOT' }>['payload'],
    ) => boolean,
    timeoutMs = 3000,
  ): Promise<Extract<WsServerMessage, { type: 'ROOM_SNAPSHOT' }>> => {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error('Timed out waiting for matching ROOM_SNAPSHOT');
      }
      const msg = await waitForType('ROOM_SNAPSHOT', remaining);
      if (predicate(msg.payload)) {
        return msg;
      }
    }
  };

  return { nextMessage, waitForType, waitForSnapshot };
}

function connectWs(url: string): Promise<{
  ws: WebSocket;
  queue: ReturnType<typeof createWsQueue>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = createWsQueue(ws);
    ws.once('open', () => resolve({ ws, queue }));
    ws.once('error', reject);
  });
}

describe('Full-stack Integration & E2E (T04)', () => {
  let server: http.Server;
  let baseUrl: string;
  let wsBaseUrl: string;
  const openSockets: WebSocket[] = [];

  beforeEach(async () => {
    const { app, roomManager } = createApp({
      qqMusicOptions: { mockMode: true },
      neteaseOptions: { mockMode: true },
    });
    server = http.createServer(app);
    attachWsHub(server, roomManager);

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    for (const ws of openSockets.splice(0)) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('TC-01: 客户端 A/B 同房连接 /ws?roomId=main，A 搜索并点歌入队，B 收到队列与播放同步推送', async () => {
    const clientA = await connectWs(`${wsBaseUrl}/ws?roomId=main&nickname=Alice`);
    openSockets.push(clientA.ws);
    const snapA = await clientA.queue.waitForType('ROOM_SNAPSHOT');
    expect(snapA.payload.roomId).toBe('main');
    expect(snapA.payload.members).toHaveLength(1);

    const clientB = await connectWs(`${wsBaseUrl}/ws?roomId=main&nickname=Bob`);
    openSockets.push(clientB.ws);
    const snapB = await clientB.queue.waitForType('ROOM_SNAPSHOT');
    expect(snapB.payload.roomId).toBe('main');
    expect(snapB.payload.members).toHaveLength(2);

    // 客户端 A 通过 HTTP 搜索歌曲
    const searchRes = await request(baseUrl)
      .get('/api/qq/search')
      .query({ q: '周杰伦', limit: 3 });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.ok).toBe(true);
    const tracks = searchRes.body.data.tracks as Track[];
    expect(tracks.length).toBeGreaterThan(0);

    const selectedTrack = tracks[0];
    const secondTrack = tracks[1] ?? tracks[0];

    // 客户端 A 点第一首歌入队（房间从 idle 立即开播，广播 ROOM_SNAPSHOT）
    clientA.ws.send(
      JSON.stringify({
        type: 'ENQUEUE',
        payload: { track: selectedTrack },
      }),
    );

    const snapshotAfterEnqueue = await clientB.queue.waitForSnapshot(
      (p) => p.playback.status === 'playing' && p.playback.currentItem?.track.mid === selectedTrack.mid,
    );
    expect(snapshotAfterEnqueue.payload.queue).toHaveLength(0);
    expect(snapshotAfterEnqueue.payload.playback.status).toBe('playing');
    expect(snapshotAfterEnqueue.payload.playback.currentItem?.track.mid).toBe(
      selectedTrack.mid,
    );
    expect(snapshotAfterEnqueue.payload.playback.currentItem?.addedBy).toBe('Alice');
    expect(snapshotAfterEnqueue.payload.playback.playUrl).toBe(
      `/api/qq/stream/${encodeURIComponent(selectedTrack.mid)}`,
    );

    // 客户端 A 点第二首歌入队，B 收到 QUEUE_UPDATED
    clientA.ws.send(
      JSON.stringify({
        type: 'ENQUEUE',
        payload: { track: secondTrack },
      }),
    );
    const queueMsgB = await clientB.queue.waitForType('QUEUE_UPDATED');
    expect(queueMsgB.payload.queue).toHaveLength(1);
    expect(queueMsgB.payload.queue[0].track.mid).toBe(secondTrack.mid);
    expect(queueMsgB.payload.queue[0].addedBy).toBe('Alice');

    // 客户端 A 暂停播放，B 收到 PLAYBACK_SYNC
    clientA.ws.send(JSON.stringify({ type: 'PAUSE' }));
    const playbackMsgB = await clientB.queue.waitForType('PLAYBACK_SYNC');
    expect(playbackMsgB.payload.playback.status).toBe('paused');
  });

  it('TC-02: / 与 /room/custom-123 返回前端 SPA 页面，未授权 /api/qq/playlists 返回 401 ERR_QQ_AUTH_REQUIRED', async () => {
    const homeRes = await request(baseUrl).get('/');
    expect(homeRes.status).toBe(200);
    expect(homeRes.headers['content-type']).toContain('text/html');
    expect(homeRes.text).toContain('<div id="root"></div>');

    const roomRes = await request(baseUrl).get('/room/custom-123');
    expect(roomRes.status).toBe(200);
    expect(roomRes.headers['content-type']).toContain('text/html');
    expect(roomRes.text).toContain('<div id="root"></div>');

    // /api 前缀的未知路径不应被 SPA 回退吞掉
    const missingApiRes = await request(baseUrl).get('/api/unknown-endpoint');
    expect(missingApiRes.status).toBe(404);

    // 未授权访问歌单接口
    const playlistRes = await request(baseUrl).get('/api/qq/playlists');
    expect(playlistRes.status).toBe(401);
    expect(playlistRes.body).toEqual({
      ok: false,
      error: {
        code: 'ERR_QQ_AUTH_REQUIRED',
        message: expect.any(String),
      },
    });
  });

  it('TC-03: Cookie 登录 -> 拉取歌单 -> /api/qq/stream/:mid 音频流代理及 ERR_SONG_UNAVAILABLE 容错不中断房间', async () => {
    // 1. Cookie 登录
    const loginRes = await request(baseUrl)
      .post('/api/qq/auth/cookie')
      .send({ cookie: 'uin=o123456789; qqmusic_key=mock_vip_key_999;' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.ok).toBe(true);
    const sessionToken = loginRes.body.data.sessionToken as string;
    expect(sessionToken).toBeTruthy();
    expect(loginRes.body.data.auth.authenticated).toBe(true);

    // 2. 拉取歌单与歌单内曲目
    const playlistsRes = await request(baseUrl)
      .get('/api/qq/playlists')
      .set('X-QQ-Session', sessionToken);
    expect(playlistsRes.status).toBe(200);
    expect(playlistsRes.body.ok).toBe(true);
    const playlists = playlistsRes.body.data.playlists as Array<{ id: string; title: string }>;
    expect(playlists.length).toBeGreaterThan(0);

    const tracksRes = await request(baseUrl)
      .get(`/api/qq/playlists/${playlists[0].id}/tracks`)
      .set('X-QQ-Session', sessionToken);
    expect(tracksRes.status).toBe(200);
    expect(tracksRes.body.ok).toBe(true);
    const tracks = tracksRes.body.data.tracks as Track[];
    expect(tracks.length).toBeGreaterThan(0);

    // 3. 音频流代理正常返回（含 Range 请求）
    const streamRes = await request(baseUrl)
      .get(`/api/qq/stream/${tracks[0].mid}`)
      .query({ session: sessionToken });
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers['content-type']).toContain('audio/wav');
    expect(streamRes.headers['accept-ranges']).toBe('bytes');

    const rangeRes = await request(baseUrl)
      .get(`/api/qq/stream/${tracks[0].mid}`)
      .set('Range', 'bytes=0-43');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-43\/\d+$/);

    // 4. 不可播曲目返回 ERR_SONG_UNAVAILABLE
    const unavailRes = await request(baseUrl).get('/api/qq/stream/mock_unavailable');
    expect(unavailRes.status).toBe(404);
    expect(unavailRes.body).toEqual({
      ok: false,
      error: {
        code: 'ERR_SONG_UNAVAILABLE',
        message: expect.any(String),
      },
    });

    // 5. 房间 WS 服务仍保持正常可用
    const client = await connectWs(`${wsBaseUrl}/ws?roomId=main&nickname=Tester`);
    openSockets.push(client.ws);
    await client.queue.waitForType('ROOM_SNAPSHOT');

    const clientTime = Date.now();
    client.ws.send(JSON.stringify({ type: 'PING', payload: { clientTime } }));
    const pong = await client.queue.waitForType('PONG');
    expect(pong.payload.clientTime).toBe(clientTime);
    expect(typeof pong.payload.serverTime).toBe('number');
  });

  it('TC-04 (Netease TC-02): 未授权访问 /api/netease/playlists 返回 401 ERR_NETEASE_AUTH_REQUIRED', async () => {
    const playlistRes = await request(baseUrl).get('/api/netease/playlists');
    expect(playlistRes.status).toBe(401);
    expect(playlistRes.body).toEqual({
      ok: false,
      error: {
        code: 'ERR_NETEASE_AUTH_REQUIRED',
        message: expect.any(String),
      },
    });
  });

  it('TC-05 (Netease TC-01): 网易云 Cookie 登录 -> 拉取歌单与曲目 -> WS ENQUEUE 双端同步 -> /api/netease/stream/:id 返回 200 音频流', async () => {
    // 1. Cookie 登录
    const loginRes = await request(baseUrl)
      .post('/api/netease/auth/cookie')
      .send({ cookie: 'MUSIC_U=mock_netease_token_12345; __csrf=mock_csrf;' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.ok).toBe(true);
    const sessionToken = loginRes.body.data.sessionToken as string;
    expect(sessionToken).toBeTruthy();
    expect(loginRes.body.data.auth.authenticated).toBe(true);

    // 2. 拉取歌单与曲目
    const playlistsRes = await request(baseUrl)
      .get('/api/netease/playlists')
      .set('X-Netease-Session', sessionToken);
    expect(playlistsRes.status).toBe(200);
    expect(playlistsRes.body.ok).toBe(true);
    const playlists = playlistsRes.body.data.playlists as Array<{ id: string; title: string }>;
    expect(playlists.length).toBeGreaterThan(0);

    const tracksRes = await request(baseUrl)
      .get(`/api/netease/playlists/${playlists[0].id}/tracks`)
      .set('X-Netease-Session', sessionToken);
    expect(tracksRes.status).toBe(200);
    expect(tracksRes.body.ok).toBe(true);
    const tracks = tracksRes.body.data.tracks as Track[];
    expect(tracks.length).toBeGreaterThan(0);

    const neteaseTrack = tracks[0];
    expect(neteaseTrack.source).toBe('netease');

    // 3. 双端连接 WS 房间并点歌入队同步
    const clientA = await connectWs(`${wsBaseUrl}/ws?roomId=netease-e2e&nickname=Alice`);
    openSockets.push(clientA.ws);
    await clientA.queue.waitForType('ROOM_SNAPSHOT');

    const clientB = await connectWs(`${wsBaseUrl}/ws?roomId=netease-e2e&nickname=Bob`);
    openSockets.push(clientB.ws);
    await clientB.queue.waitForType('ROOM_SNAPSHOT');

    clientA.ws.send(
      JSON.stringify({
        type: 'ENQUEUE',
        payload: { track: neteaseTrack },
      }),
    );

    const [snapA, snapB] = await Promise.all([
      clientA.queue.waitForSnapshot(
        (p) => p.playback.status === 'playing' && p.playback.currentItem?.track.mid === neteaseTrack.mid,
      ),
      clientB.queue.waitForSnapshot(
        (p) => p.playback.status === 'playing' && p.playback.currentItem?.track.mid === neteaseTrack.mid,
      ),
    ]);

    const expectedPlayUrl = `/api/netease/stream/${encodeURIComponent(neteaseTrack.mid)}`;
    for (const snap of [snapA, snapB]) {
      expect(snap.payload.playback.status).toBe('playing');
      expect(snap.payload.playback.currentItem?.track.mid).toBe(neteaseTrack.mid);
      expect(snap.payload.playback.currentItem?.track.source).toBe('netease');
      expect(snap.payload.playback.playUrl).toBe(expectedPlayUrl);
    }

    // 4. 网易云音频流代理返回 200
    const streamRes = await request(baseUrl)
      .get(expectedPlayUrl)
      .query({ session: sessionToken });
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers['content-type']).toContain('audio/wav');
    expect(streamRes.headers['accept-ranges']).toBe('bytes');
  });

  it('TC-06: 开启 autoRecommend 播完自动推荐续播，history 支持 REQUEUE_HISTORY，SEND_CHAT 双端实时收到', async () => {
    const clientA = await connectWs(`${wsBaseUrl}/ws?roomId=phase3-main&nickname=Alice`);
    openSockets.push(clientA.ws);
    await clientA.queue.waitForType('ROOM_SNAPSHOT');

    const clientB = await connectWs(`${wsBaseUrl}/ws?roomId=phase3-main&nickname=Bob`);
    openSockets.push(clientB.ws);
    await clientB.queue.waitForType('ROOM_SNAPSHOT');

    const searchRes = await request(baseUrl)
      .get('/api/qq/search')
      .query({ q: '周杰伦', limit: 2 });
    expect(searchRes.status).toBe(200);
    const tracks = searchRes.body.data.tracks as Track[];
    expect(tracks.length).toBeGreaterThan(0);
    const firstTrack: Track = { ...tracks[0], mid: 'tc06_playing_track' };

    // 确保开启 autoRecommend 并点播第一首歌
    clientA.ws.send(
      JSON.stringify({
        type: 'SET_AUTO_RECOMMEND',
        payload: { enabled: true },
      }),
    );
    await Promise.all([
      clientA.queue.waitForSnapshot((p) => p.autoRecommend === true),
      clientB.queue.waitForSnapshot((p) => p.autoRecommend === true),
    ]);

    clientA.ws.send(
      JSON.stringify({
        type: 'ENQUEUE',
        payload: { track: firstTrack },
      }),
    );
    const [playingSnapA, playingSnapB] = await Promise.all([
      clientA.queue.waitForSnapshot(
        (p) => p.playback.status === 'playing' && p.playback.currentItem?.track.mid === firstTrack.mid,
      ),
      clientB.queue.waitForSnapshot(
        (p) => p.playback.status === 'playing' && p.playback.currentItem?.track.mid === firstTrack.mid,
      ),
    ]);
    expect(playingSnapA.payload.playback.status).toBe('playing');
    expect(playingSnapB.payload.playback.status).toBe('playing');
    const endedQueueId = playingSnapA.payload.playback.currentItem!.queueId;

    // 曲目播完触发 TRACK_ENDED -> 先进入 idle 并记录 history，随后自动推荐续播并广播 ROOM_SNAPSHOT
    clientA.ws.send(
      JSON.stringify({
        type: 'TRACK_ENDED',
        payload: { queueId: endedQueueId },
      }),
    );

    const waitForAutoRecommendSnapshot = async (
      queue: ReturnType<typeof createWsQueue>,
    ) => {
      return queue.waitForSnapshot(
        (p) =>
          p.playback.status === 'playing' &&
          (p.playback.currentItem?.isRecommended === true ||
            p.playback.currentItem?.addedBy === '自动推荐'),
      );
    };

    const [recSnapA, recSnapB] = await Promise.all([
      waitForAutoRecommendSnapshot(clientA.queue),
      waitForAutoRecommendSnapshot(clientB.queue),
    ]);

    for (const snap of [recSnapA, recSnapB]) {
      expect(snap.payload.playback.status).toBe('playing');
      expect(
        snap.payload.playback.currentItem?.isRecommended === true ||
          snap.payload.playback.currentItem?.addedBy === '自动推荐',
      ).toBe(true);
      expect(snap.payload.playback.currentItem?.track.mid).not.toBe(firstTrack.mid);
      expect(snap.payload.history.length).toBeGreaterThanOrEqual(1);
      expect(snap.payload.history[0].queueId).toBe(endedQueueId);
      expect(snap.payload.history[0].track.mid).toBe(firstTrack.mid);
    }

    // 通过 REQUEUE_HISTORY 重新点歌入队
    clientA.ws.send(
      JSON.stringify({
        type: 'REQUEUE_HISTORY',
        payload: { queueId: endedQueueId },
      }),
    );
    const [requeueMsgA, requeueMsgB] = await Promise.all([
      clientA.queue.waitForType('QUEUE_UPDATED'),
      clientB.queue.waitForType('QUEUE_UPDATED'),
    ]);
    expect(requeueMsgA.payload.queue).toHaveLength(1);
    expect(requeueMsgA.payload.queue[0].track.mid).toBe(firstTrack.mid);
    expect(requeueMsgA.payload.queue[0].addedBy).toBe('Alice');
    expect(requeueMsgB.payload.queue).toHaveLength(1);
    expect(requeueMsgB.payload.queue[0].track.mid).toBe(firstTrack.mid);

    // SEND_CHAT 消息双端实时收到 CHAT_MESSAGE
    clientA.ws.send(
      JSON.stringify({
        type: 'SEND_CHAT',
        payload: { text: '大家一起听歌' },
      }),
    );
    const [chatA, chatB] = await Promise.all([
      clientA.queue.waitForType('CHAT_MESSAGE'),
      clientB.queue.waitForType('CHAT_MESSAGE'),
    ]);
    expect(chatA.payload.text).toBe('大家一起听歌');
    expect(chatA.payload.nickname).toBe('Alice');
    expect(chatB.payload.text).toBe('大家一起听歌');
    expect(chatB.payload.nickname).toBe('Alice');
  });

  it('TC-07: 关闭 autoRecommend 时播完安全进入 idle，GET /api/qq/recommend 返回有效推荐曲目', async () => {
    const recommendRes = await request(baseUrl).get('/api/qq/recommend');
    expect(recommendRes.status).toBe(200);
    expect(recommendRes.body.ok).toBe(true);
    const recTracks = recommendRes.body.data.tracks as Track[];
    expect(Array.isArray(recTracks)).toBe(true);
    expect(recTracks.length).toBeGreaterThan(0);
    expect(recTracks[0].mid).toBeTruthy();

    const clientA = await connectWs(`${wsBaseUrl}/ws?roomId=phase3-idle&nickname=Alice`);
    openSockets.push(clientA.ws);
    await clientA.queue.waitForType('ROOM_SNAPSHOT');

    clientA.ws.send(
      JSON.stringify({
        type: 'SET_AUTO_RECOMMEND',
        payload: { enabled: false },
      }),
    );
    const disabledSnap = await clientA.queue.waitForSnapshot((p) => p.autoRecommend === false);
    expect(disabledSnap.payload.autoRecommend).toBe(false);

    clientA.ws.send(
      JSON.stringify({
        type: 'ENQUEUE',
        payload: { track: recTracks[0] },
      }),
    );
    const playingSnap = await clientA.queue.waitForSnapshot(
      (p) => p.playback.status === 'playing' && p.playback.currentItem?.track.mid === recTracks[0].mid,
    );
    expect(playingSnap.payload.playback.status).toBe('playing');
    const queueId = playingSnap.payload.playback.currentItem!.queueId;

    clientA.ws.send(
      JSON.stringify({
        type: 'TRACK_ENDED',
        payload: { queueId },
      }),
    );
    const idleSnap = await clientA.queue.waitForSnapshot(
      (p) => p.playback.status === 'idle' && p.history.length > 0,
    );
    expect(idleSnap.payload.playback.status).toBe('idle');
    expect(idleSnap.payload.playback.currentItem).toBeNull();
    expect(idleSnap.payload.autoRecommend).toBe(false);
    expect(idleSnap.payload.history).toHaveLength(1);
    expect(idleSnap.payload.history[0].queueId).toBe(queueId);

    // 稍作等待确认不会触发异步推荐续播
    await new Promise((resolve) => setTimeout(resolve, 100));
    const roomRes = await request(baseUrl).get('/api/rooms/phase3-idle');
    expect(roomRes.status).toBe(200);
    expect(roomRes.body.data.playback.status).toBe('idle');
    expect(roomRes.body.data.playback.currentItem).toBeNull();
  });

  it('TC-08: 进房自动补齐推荐队列、NEXT 顺延消费、用户 ENQUEUE 优先播放、REMOVE_RECOMMEND_ITEM 与 REFRESH_RECOMMEND 正常更新', async () => {
    const clientA = await connectWs(`${wsBaseUrl}/ws?roomId=phase4-rec&nickname=Alice`);
    openSockets.push(clientA.ws);
    await clientA.queue.waitForType('ROOM_SNAPSHOT');

    // 1. 进房后异步自动补齐 recommendQueue
    const recFilledSnap = await clientA.queue.waitForSnapshot(
      (p) => p.recommendQueue.length > 0,
    );
    const initialRecQueue = recFilledSnap.payload.recommendQueue;
    expect(initialRecQueue.length).toBeGreaterThanOrEqual(2);
    expect(initialRecQueue[0].isRecommended).toBe(true);
    const firstRecItem = initialRecQueue[0];

    // 2. 用户队列为空时，NEXT 切歌顺延消费推荐曲目并触发自动补齐
    clientA.ws.send(JSON.stringify({ type: 'NEXT' }));
    const afterNextRecSnap = await clientA.queue.waitForSnapshot(
      (p) =>
        p.playback.status === 'playing' &&
        p.playback.currentItem?.queueId === firstRecItem.queueId,
    );
    expect(afterNextRecSnap.payload.playback.currentItem?.track.mid).toBe(
      firstRecItem.track.mid,
    );
    expect(afterNextRecSnap.payload.playback.currentItem?.isRecommended).toBe(true);
    expect(
      afterNextRecSnap.payload.recommendQueue.some(
        (item) => item.queueId === firstRecItem.queueId,
      ),
    ).toBe(false);

    // 3. 用户 ENQUEUE 点歌后，NEXT 优先播放用户点歌而非推荐曲目
    const userTrack: Track = {
      mid: 'user_priority_track_001',
      id: 99001,
      title: '用户优先点播曲目',
      artist: '测试歌手',
      album: '测试专辑',
      durationSec: 210,
      source: 'mock',
    };
    clientA.ws.send(
      JSON.stringify({
        type: 'ENQUEUE',
        payload: { track: userTrack },
      }),
    );
    const queueUpdated = await clientA.queue.waitForType('QUEUE_UPDATED');
    expect(queueUpdated.payload.queue).toHaveLength(1);
    expect(queueUpdated.payload.queue[0].track.mid).toBe(userTrack.mid);

    clientA.ws.send(JSON.stringify({ type: 'NEXT' }));
    const afterNextUserSnap = await clientA.queue.waitForSnapshot(
      (p) =>
        p.playback.status === 'playing' &&
        p.playback.currentItem?.track.mid === userTrack.mid,
    );
    expect(afterNextUserSnap.payload.playback.currentItem?.addedBy).toBe('Alice');
    expect(afterNextUserSnap.payload.queue).toHaveLength(0);
    expect(afterNextUserSnap.payload.recommendQueue.length).toBeGreaterThan(0);

    // 4. REMOVE_RECOMMEND_ITEM 从推荐列表移除指定曲目
    const itemToRemove = afterNextUserSnap.payload.recommendQueue[0];
    clientA.ws.send(
      JSON.stringify({
        type: 'REMOVE_RECOMMEND_ITEM',
        payload: { queueId: itemToRemove.queueId },
      }),
    );
    const afterRemoveSnap = await clientA.queue.waitForSnapshot(
      (p) =>
        !p.recommendQueue.some((item) => item.queueId === itemToRemove.queueId),
    );
    expect(
      afterRemoveSnap.payload.recommendQueue.some(
        (item) => item.queueId === itemToRemove.queueId,
      ),
    ).toBe(false);

    // 5. REFRESH_RECOMMEND 清空并重新补齐推荐列表
    clientA.ws.send(JSON.stringify({ type: 'REFRESH_RECOMMEND' }));
    const clearedSnap = await clientA.queue.waitForSnapshot(
      (p) => p.recommendQueue.length === 0,
    );
    expect(clearedSnap.payload.recommendQueue).toHaveLength(0);

    const refreshedSnap = await clientA.queue.waitForSnapshot(
      (p) => p.recommendQueue.length > 0,
    );
    expect(refreshedSnap.payload.recommendQueue.length).toBeGreaterThan(0);
    expect(refreshedSnap.payload.recommendQueue[0].isRecommended).toBe(true);
  });
});
