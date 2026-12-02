import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/server/app.js';
import {
  NeteaseMusicAdapter,
  type NeteaseApiClient,
} from '../src/server/netease/adapter.js';
import { MockNeteaseMusicAdapter } from '../src/server/netease/mockAdapter.js';
import { createNeteaseRouter } from '../src/server/netease/router.js';
import { NeteaseSessionStore } from '../src/server/netease/sessionStore.js';
import { NeteaseMusicError } from '../src/server/netease/types.js';

describe('Netease Music Adapter & Router (T08)', () => {
  let sessionStore: NeteaseSessionStore;
  let mockAdapter: MockNeteaseMusicAdapter;
  let app: ReturnType<typeof createApp>['app'];

  beforeEach(() => {
    sessionStore = new NeteaseSessionStore();
    mockAdapter = new MockNeteaseMusicAdapter();
    ({ app } = createApp({
      registerRoutes: (expressApp) => {
        expressApp.use(
          '/api/netease',
          createNeteaseRouter({
            adapter: mockAdapter,
            sessionStore,
            mockMode: true,
          }),
        );
      },
    }));
  });

  describe('TC-01: 正常主路径（扫码与 Cookie 登录脱敏 / 歌单与曲目 / 音频流）', () => {
    it('扫码登录完整状态流转 PENDING -> SCANNED -> CONFIRMED 并生成脱敏会话', async () => {
      const initRes = await request(app).post('/api/netease/auth/qrcode');
      expect(initRes.status).toBe(200);
      expect(initRes.body.ok).toBe(true);
      const { qrKey, qrImageDataUrl, expiresInSec } = initRes.body.data;
      expect(qrKey).toMatch(/^mock_ne_qr_/);
      expect(qrImageDataUrl).toMatch(/^data:image\/png;base64,/);
      expect(expiresInSec).toBe(120);

      const poll1 = await request(app)
        .get('/api/netease/auth/qrcode/status')
        .query({ qrKey });
      expect(poll1.status).toBe(200);
      expect(poll1.body.data.status).toBe('PENDING');

      const poll2 = await request(app)
        .get('/api/netease/auth/qrcode/status')
        .query({ qrKey });
      expect(poll2.status).toBe(200);
      expect(poll2.body.data.status).toBe('SCANNED');

      const poll3 = await request(app)
        .get('/api/netease/auth/qrcode/status')
        .query({ qrKey });
      expect(poll3.status).toBe(200);
      expect(poll3.body.data.status).toBe('CONFIRMED');
      expect(poll3.body.data.sessionToken).toBeTruthy();
      expect(poll3.body.data.auth).toEqual({
        authenticated: true,
        uid: '12****89',
        nickname: 'Mock网易云VIP',
        authMode: 'mock',
        expiresHint: '会话有效',
      });
      expect(JSON.stringify(poll3.body)).not.toContain(
        'mock_netease_qr_secret_token',
      );
      expect(JSON.stringify(poll3.body)).not.toContain('MUSIC_U');
    });

    it('Cookie 登录解析 MUSIC_U，严格脱敏且可拉取歌单与曲目（source: netease）', async () => {
      const secretMusicU = 'super_secret_music_u_token_value';
      const cookieRes = await request(app)
        .post('/api/netease/auth/cookie')
        .send({
          cookie: `MUSIC_U=${secretMusicU}; __uid=987654321; __csrf=abc`,
        });

      expect(cookieRes.status).toBe(200);
      expect(cookieRes.body.ok).toBe(true);
      const { sessionToken, auth } = cookieRes.body.data;
      expect(sessionToken).toBeTruthy();
      expect(auth).toMatchObject({
        authenticated: true,
        uid: '98****21',
        authMode: 'cookie',
      });
      expect(JSON.stringify(cookieRes.body)).not.toContain(secretMusicU);
      expect(JSON.stringify(cookieRes.body)).not.toContain('MUSIC_U');
      expect(JSON.stringify(cookieRes.body)).not.toContain('987654321');

      const statusRes = await request(app)
        .get('/api/netease/auth/status')
        .set('X-Netease-Session', sessionToken);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data).toMatchObject({
        authenticated: true,
        uid: '98****21',
      });
      expect(JSON.stringify(statusRes.body)).not.toContain(secretMusicU);

      const playlistsRes = await request(app)
        .get('/api/netease/playlists')
        .set('X-Netease-Session', sessionToken);
      expect(playlistsRes.status).toBe(200);
      expect(playlistsRes.body.ok).toBe(true);
      expect(playlistsRes.body.data.playlists.length).toBeGreaterThan(0);

      const playlistId = playlistsRes.body.data.playlists[0].id;
      const tracksRes = await request(app)
        .get(`/api/netease/playlists/${playlistId}/tracks`)
        .set('X-Netease-Session', sessionToken);
      expect(tracksRes.status).toBe(200);
      expect(tracksRes.body.ok).toBe(true);
      expect(tracksRes.body.data.tracks.length).toBeGreaterThan(0);
      expect(tracksRes.body.data.tracks[0]).toMatchObject({
        mid: expect.any(String),
        id: expect.any(Number),
        title: expect.any(String),
        artist: expect.any(String),
        durationSec: expect.any(Number),
        source: 'netease',
      });
    });

    it('/stream/:id 支持 200 完整音频流、206 Range 分片、?session= 及回落最新有效会话', async () => {
      const cookieRes = await request(app)
        .post('/api/netease/auth/cookie')
        .send({ cookie: 'MUSIC_U=stream_secret_u' });
      const { sessionToken } = cookieRes.body.data;

      // 1. ?session= 查询参数访问
      const fullRes = await request(app)
        .get('/api/netease/stream/186016')
        .query({ session: sessionToken });
      expect(fullRes.status).toBe(200);
      expect(fullRes.headers['content-type']).toContain('audio/wav');
      expect(fullRes.headers['accept-ranges']).toBe('bytes');
      expect(Buffer.isBuffer(fullRes.body)).toBe(true);
      expect(fullRes.body.subarray(0, 4).toString('ascii')).toBe('RIFF');

      // 2. 不传会话时回落至最新有效会话，并支持 Range 206
      const rangeRes = await request(app)
        .get('/api/netease/stream/186016')
        .set('Range', 'bytes=0-43');
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-43\/\d+$/);
      expect(rangeRes.body.length).toBe(44);
    });
  });

  describe('TC-02: 边界与空值校验', () => {
    it('未传 X-Netease-Session 访问 /playlists 返回 401 ERR_NETEASE_AUTH_REQUIRED', async () => {
      const res = await request(app).get('/api/netease/playlists');
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        ok: false,
        error: {
          code: 'ERR_NETEASE_AUTH_REQUIRED',
          message: expect.any(String),
        },
      });
    });

    it('未传会话访问 /auth/status 返回 authenticated: false', async () => {
      const res = await request(app).get('/api/netease/auth/status');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        ok: true,
        data: { authenticated: false },
      });
    });

    it('空歌单 ID 返回 400 ERR_INVALID_PAYLOAD', async () => {
      const res = await request(app).get('/api/netease/playlists/%20/tracks');
      expect(res.status).toBe(400);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('ERR_INVALID_PAYLOAD');
    });

    it('空 qrKey 或空 cookie 返回 400 ERR_INVALID_PAYLOAD', async () => {
      const qrRes = await request(app)
        .get('/api/netease/auth/qrcode/status')
        .query({ qrKey: '  ' });
      expect(qrRes.status).toBe(400);
      expect(qrRes.body.error.code).toBe('ERR_INVALID_PAYLOAD');

      const cookieRes = await request(app)
        .post('/api/netease/auth/cookie')
        .send({ cookie: '   ' });
      expect(cookieRes.status).toBe(400);
      expect(cookieRes.body.error.code).toBe('ERR_INVALID_PAYLOAD');
    });

    it('支持 EXPIRED 与 REFUSED 扫码状态映射', async () => {
      const initRes = await request(app).post('/api/netease/auth/qrcode');
      const { qrKey } = initRes.body.data;
      mockAdapter.setQrState(qrKey, 'REFUSED');

      const refusedRes = await request(app)
        .get('/api/netease/auth/qrcode/status')
        .query({ qrKey });
      expect(refusedRes.status).toBe(200);
      expect(refusedRes.body.data.status).toBe('REFUSED');

      const expiredRes = await request(app)
        .get('/api/netease/auth/qrcode/status')
        .query({ qrKey: 'non_existent_qr' });
      expect(expiredRes.status).toBe(200);
      expect(expiredRes.body.data.status).toBe('EXPIRED');
    });
  });

  describe('TC-03: 异常容错与真实 NeteaseMusicAdapter 契约映射', () => {
    it('Cookie 缺少 MUSIC_U 返回 400 ERR_INVALID_PAYLOAD', async () => {
      const res = await request(app)
        .post('/api/netease/auth/cookie')
        .send({ cookie: '__csrf=only_csrf_no_music_u' });
      expect(res.status).toBe(400);
      expect(res.body.ok).toBe(false);
      expect(res.body.error.code).toBe('ERR_INVALID_PAYLOAD');
    });

    it('不可播曲目返回 404 ERR_SONG_UNAVAILABLE', async () => {
      const res = await request(app).get('/api/netease/stream/999999');
      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        ok: false,
        error: {
          code: 'ERR_SONG_UNAVAILABLE',
          message: expect.any(String),
        },
      });
    });

    it('真实 NeteaseMusicAdapter 正确映射扫码、歌单、曲目、播放直链及错误码', async () => {
      const fakeApi: NeteaseApiClient = {
        login_qr_key: vi.fn().mockResolvedValue({
          status: 200,
          body: { code: 200, data: { unikey: 'real_qr_key_01' } },
        }),
        login_qr_create: vi.fn().mockResolvedValue({
          status: 200,
          body: {
            code: 200,
            data: { qrimg: 'data:image/png;base64,FAKEQRDATA' },
          },
        }),
        login_qr_check: vi
          .fn()
          .mockResolvedValueOnce({ status: 200, body: { code: 801 } })
          .mockResolvedValueOnce({ status: 200, body: { code: 802 } })
          .mockResolvedValueOnce({ status: 200, body: { code: 800 } })
          .mockResolvedValueOnce({
            status: 200,
            body: { code: 803, cookie: 'MUSIC_U=real_secret_u; __csrf=xyz' },
          }),
        login_status: vi.fn().mockResolvedValue({
          status: 200,
          body: {
            data: {
              code: 200,
              account: { id: 42424242 },
              profile: { userId: 42424242, nickname: '网易云测试号' },
            },
          },
        }),
        user_account: vi.fn(),
        user_playlist: vi.fn().mockResolvedValue({
          status: 200,
          body: {
            code: 200,
            playlist: [
              {
                id: 778899,
                name: '我的真实歌单',
                coverImgUrl: 'https://p2.music.126.net/cover.jpg',
                trackCount: 12,
              },
            ],
          },
        }),
        playlist_track_all: vi.fn().mockResolvedValue({
          status: 200,
          body: {
            code: 200,
            songs: [
              {
                id: 556677,
                name: '七里香',
                ar: [{ name: '周杰伦' }],
                al: {
                  name: '七里香',
                  picUrl: 'https://p2.music.126.net/song.jpg',
                },
                dt: 299000,
              },
            ],
          },
        }),
        song_url_v1: vi
          .fn()
          .mockResolvedValueOnce({
            status: 200,
            body: {
              code: 200,
              data: [{ url: 'https://m8.music.126.net/test.mp3', type: 'mp3' }],
            },
          })
          .mockResolvedValueOnce({
            status: 200,
            body: { code: 200, data: [{ url: null }] },
          }),
        lyric: vi.fn().mockResolvedValue({
          status: 200,
          body: { lrc: { lyric: '' } },
        }),
      };

      const adapter = new NeteaseMusicAdapter(fakeApi);

      const qr = await adapter.initQrLogin();
      expect(qr).toEqual({
        qrKey: 'real_qr_key_01',
        qrImageDataUrl: 'data:image/png;base64,FAKEQRDATA',
        expiresInSec: 120,
      });

      expect((await adapter.checkQrLogin('real_qr_key_01')).status).toBe(
        'PENDING',
      );
      expect((await adapter.checkQrLogin('real_qr_key_01')).status).toBe(
        'SCANNED',
      );
      expect((await adapter.checkQrLogin('real_qr_key_01')).status).toBe(
        'EXPIRED',
      );

      const confirmed = await adapter.checkQrLogin('real_qr_key_01');
      expect(confirmed.status).toBe('CONFIRMED');
      expect(confirmed.cookieData).toEqual({
        cookieString: 'MUSIC_U=real_secret_u; __csrf=xyz',
        uid: '42424242',
        nickname: '网易云测试号',
      });

      const session = sessionStore.createSession({
        cookieString: confirmed.cookieData!.cookieString,
        uid: confirmed.cookieData!.uid,
        nickname: confirmed.cookieData!.nickname,
        authMode: 'qrcode',
      });

      const playlists = await adapter.getUserPlaylists(session);
      expect(playlists).toEqual([
        {
          id: '778899',
          title: '我的真实歌单',
          coverUrl: 'https://p2.music.126.net/cover.jpg',
          songCount: 12,
        },
      ]);

      const tracks = await adapter.getPlaylistTracks('778899', session);
      expect(tracks).toEqual([
        {
          mid: '556677',
          id: 556677,
          title: '七里香',
          artist: '周杰伦',
          album: '七里香',
          coverUrl: 'https://p2.music.126.net/song.jpg',
          durationSec: 299,
          source: 'netease',
        },
      ]);

      const streamRes = await adapter.resolvePlayUrl(556677, session);
      expect(streamRes).toEqual({
        type: 'url',
        url: 'https://m8.music.126.net/test.mp3',
        contentType: 'audio/mpeg',
      });

      await expect(adapter.resolvePlayUrl(999999, session)).rejects.toThrow(
        NeteaseMusicError,
      );
    });
  });
});

describe('Netease Music T12 (SessionPersist & Quality)', () => {
  it('TC-01: NeteaseSessionStore 支持持久化写入与重建恢复，损坏文件安全忽略', () => {
    const dir = mkdtempSync(join(tmpdir(), 'netease-session-test-'));
    const persistFile = join(dir, 'nested', 'netease_sessions.json');
    try {
      const store1 = new NeteaseSessionStore(persistFile);
      const created = store1.createSession({
        cookieString: 'MUSIC_U=persist_ne_secret; __csrf=xyz',
        uid: '55667788',
        nickname: '网易云持久化用户',
        authMode: 'cookie',
      });

      const store2 = new NeteaseSessionStore(persistFile);
      const restored = store2.getSession(created.sessionToken);
      expect(restored).not.toBeNull();
      expect(restored?.uid).toBe('55667788');
      expect(store2.getLatestActiveSession()?.sessionToken).toBe(
        created.sessionToken,
      );
      expect(JSON.stringify(store2.toAuthStatus(restored))).not.toContain(
        'persist_ne_secret',
      );

      writeFileSync(persistFile, 'not-json', 'utf8');
      const store3 = new NeteaseSessionStore(persistFile);
      expect(store3.getLatestActiveSession()).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('TC-01 & TC-02: /stream/:id 支持 ?quality=sq 及非法 quality 回落到 standard，无损不可用自动降级', async () => {
    const sessionStore = new NeteaseSessionStore();
    const mockAdapter = new MockNeteaseMusicAdapter();
    const spy = vi.spyOn(mockAdapter, 'resolvePlayUrl');
    const { app } = createApp({
      registerRoutes: (expressApp) => {
        expressApp.use(
          '/api/netease',
          createNeteaseRouter({
            adapter: mockAdapter,
            sessionStore,
            mockMode: true,
          }),
        );
      },
    });

    const sqRes = await request(app)
      .get('/api/netease/stream/186016')
      .query({ quality: 'sq' });
    expect(sqRes.status).toBe(200);
    expect(spy).toHaveBeenNthCalledWith(1, '186016', undefined, 'sq');

    const badRes = await request(app)
      .get('/api/netease/stream/186016')
      .query({ quality: 'invalid_quality' });
    expect(badRes.status).toBe(200);
    expect(spy).toHaveBeenNthCalledWith(2, '186016', undefined, 'standard');

    // 验证 NeteaseMusicAdapter lossless 无 url 时自动降级 standard
    const songUrlMock = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        body: { code: 200, data: [{ url: null }] },
      })
      .mockResolvedValueOnce({
        status: 200,
        body: {
          code: 200,
          data: [{ url: 'https://m8.music.126.net/fallback.mp3', type: 'mp3' }],
        },
      });
    const realAdapter = new NeteaseMusicAdapter({
      song_url_v1: songUrlMock,
    } as unknown as NeteaseApiClient);

    const resolved = await realAdapter.resolvePlayUrl(186016, undefined, 'sq');
    expect(songUrlMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ id: 186016, level: 'lossless' }),
    );
    expect(songUrlMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ id: 186016, level: 'standard' }),
    );
    expect(resolved).toEqual({
      type: 'url',
      url: 'https://m8.music.126.net/fallback.mp3',
      contentType: 'audio/mpeg',
    });
  });

  it('TC-01 & TC-03: GET /api/netease/lyric/:id 返回标准 LRC，上游异常时优雅降级返回空字符串', async () => {
    const sessionStore = new NeteaseSessionStore();
    const mockAdapter = new MockNeteaseMusicAdapter();
    const { app } = createApp({
      registerRoutes: (expressApp) => {
        expressApp.use(
          '/api/netease',
          createNeteaseRouter({
            adapter: mockAdapter,
            sessionStore,
            mockMode: true,
          }),
        );
      },
    });

    const res = await request(app).get('/api/netease/lyric/186016');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.data.lrc).toBe('string');
    expect(res.body.data.lrc).toContain('[00:00.00]');

    const lyricMock = vi.fn().mockResolvedValueOnce({
      status: 200,
      body: { lrc: { lyric: '[00:02.50]网易云测试歌词' } },
    });
    const realAdapter = new NeteaseMusicAdapter({
      lyric: lyricMock,
    } as unknown as NeteaseApiClient);
    const lrc = await realAdapter.getLyric('186016');
    expect(lrc).toBe('[00:02.50]网易云测试歌词');
    expect(lyricMock).toHaveBeenCalledWith({ id: '186016' });

    const brokenAdapter = new NeteaseMusicAdapter({
      lyric: vi.fn().mockRejectedValue(new Error('netease lyric down')),
    } as unknown as NeteaseApiClient);
    await expect(brokenAdapter.getLyric('186016')).resolves.toBe('');
  });
});
