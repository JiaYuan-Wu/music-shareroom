import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AxiosInstance } from 'axios';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/server/app.js';
import { QQMusicAdapter } from '../src/server/qqmusic/adapter.js';
import { MockQQMusicAdapter } from '../src/server/qqmusic/mockAdapter.js';
import { createQQMusicRouter } from '../src/server/qqmusic/router.js';
import { SessionStore } from '../src/server/qqmusic/sessionStore.js';
import { QQMusicError, type QQSessionData } from '../src/server/qqmusic/types.js';

describe('QQ Music Adapter & Router (T02)', () => {
  let sessionStore: SessionStore;
  let mockAdapter: MockQQMusicAdapter;
  let app: ReturnType<typeof createApp>['app'];

  beforeEach(() => {
    sessionStore = new SessionStore();
    mockAdapter = new MockQQMusicAdapter();
    ({ app } = createApp({
      registerRoutes: (expressApp) => {
        expressApp.use(
          '/api/qq',
          createQQMusicRouter({
            adapter: mockAdapter,
            sessionStore,
            mockMode: true,
          }),
        );
      },
    }));
  });

  describe('TC-01: 正常主路径（搜索 / 扫码与 Cookie 登录脱敏 / 歌单与曲目）', () => {
    it('搜索歌曲返回标准 Track[] 结构', async () => {
      const res = await request(app).get('/api/qq/search').query({ q: '周杰伦', limit: 2 });

      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(Array.isArray(res.body.data.tracks)).toBe(true);
      expect(res.body.data.tracks).toHaveLength(2);
      expect(res.body.data.tracks[0]).toMatchObject({
        mid: expect.any(String),
        title: expect.any(String),
        artist: '周杰伦',
        durationSec: expect.any(Number),
        source: 'mock',
      });
    });

    it('扫码登录完整状态流转 PENDING -> SCANNED -> CONFIRMED 并生成脱敏会话', async () => {
      const initRes = await request(app).post('/api/qq/auth/qrcode');
      expect(initRes.status).toBe(200);
      expect(initRes.body.ok).toBe(true);
      const { qrKey, qrImageDataUrl, expiresInSec } = initRes.body.data;
      expect(qrKey).toMatch(/^mock_qr_/);
      expect(qrImageDataUrl).toMatch(/^data:image\/png;base64,/);
      expect(expiresInSec).toBeGreaterThan(0);

      const poll1 = await request(app)
        .get('/api/qq/auth/qrcode/status')
        .query({ qrKey });
      expect(poll1.status).toBe(200);
      expect(poll1.body.data.status).toBe('PENDING');

      const poll2 = await request(app)
        .get('/api/qq/auth/qrcode/status')
        .query({ qrKey });
      expect(poll2.status).toBe(200);
      expect(poll2.body.data.status).toBe('SCANNED');

      const poll3 = await request(app)
        .get('/api/qq/auth/qrcode/status')
        .query({ qrKey });
      expect(poll3.status).toBe(200);
      expect(poll3.body.data.status).toBe('CONFIRMED');
      expect(poll3.body.data.sessionToken).toBeTruthy();
      expect(poll3.body.data.auth).toEqual({
        authenticated: true,
        uin: '10****86',
        nickname: 'Mock扫码VIP',
        authMode: 'mock',
        expiresHint: '会话有效',
      });
      expect(JSON.stringify(poll3.body)).not.toContain('mock_qr_secret_key');
    });

    it('支持 EXPIRED 与 REFUSED 扫码状态映射', async () => {
      const initRes = await request(app).post('/api/qq/auth/qrcode');
      const { qrKey } = initRes.body.data;
      mockAdapter.setQrState(qrKey, 'REFUSED');

      const refusedRes = await request(app)
        .get('/api/qq/auth/qrcode/status')
        .query({ qrKey });
      expect(refusedRes.status).toBe(200);
      expect(refusedRes.body.data.status).toBe('REFUSED');

      const expiredRes = await request(app)
        .get('/api/qq/auth/qrcode/status')
        .query({ qrKey: 'non_existent_qr' });
      expect(expiredRes.status).toBe(200);
      expect(expiredRes.body.data.status).toBe('EXPIRED');
    });

    it('Cookie 登录解析 uin 与 qqmusic_key/qm_keyst，严格脱敏且可拉取歌单与曲目', async () => {
      const secretKey = 'super_secret_qqmusic_key_value';
      const cookieRes = await request(app)
        .post('/api/qq/auth/cookie')
        .send({ cookie: `uin=o987654321; qm_keyst=${secretKey}; other=1` });

      expect(cookieRes.status).toBe(200);
      expect(cookieRes.body.ok).toBe(true);
      const { sessionToken, auth } = cookieRes.body.data;
      expect(sessionToken).toBeTruthy();
      expect(auth).toMatchObject({
        authenticated: true,
        uin: '98****21',
        authMode: 'cookie',
      });
      expect(JSON.stringify(cookieRes.body)).not.toContain(secretKey);
      expect(JSON.stringify(cookieRes.body)).not.toContain('987654321');

      const statusRes = await request(app)
        .get('/api/qq/auth/status')
        .set('X-QQ-Session', sessionToken);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.authenticated).toBe(true);
      expect(statusRes.body.data.uin).toBe('98****21');
      expect(JSON.stringify(statusRes.body)).not.toContain(secretKey);

      const playlistsRes = await request(app)
        .get('/api/qq/playlists')
        .set('X-QQ-Session', sessionToken);
      expect(playlistsRes.status).toBe(200);
      expect(playlistsRes.body.ok).toBe(true);
      expect(playlistsRes.body.data.playlists.length).toBeGreaterThan(0);

      const playlistId = playlistsRes.body.data.playlists[0].id;
      const tracksRes = await request(app)
        .get(`/api/qq/playlists/${playlistId}/tracks`)
        .set('X-QQ-Session', sessionToken);
      expect(tracksRes.status).toBe(200);
      expect(tracksRes.body.ok).toBe(true);
      expect(tracksRes.body.data.tracks.length).toBeGreaterThan(0);
    });
  });

  describe('TC-02: 边界与空值校验', () => {
    it('空搜索词返回 400 ERR_INVALID_PAYLOAD', async () => {
      const res = await request(app).get('/api/qq/search').query({ q: '   ' });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        ok: false,
        error: {
          code: 'ERR_INVALID_PAYLOAD',
          message: expect.any(String),
        },
      });
    });

    it('未传 X-QQ-Session 访问 /playlists 返回 401 ERR_QQ_AUTH_REQUIRED', async () => {
      const res = await request(app).get('/api/qq/playlists');
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        ok: false,
        error: {
          code: 'ERR_QQ_AUTH_REQUIRED',
          message: expect.any(String),
        },
      });
    });

    it('未登录访问 /auth/status 返回 authenticated: false', async () => {
      const res = await request(app).get('/api/qq/auth/status');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        ok: true,
        data: { authenticated: false },
      });
    });
  });

  describe('TC-03: 异常容错与音频流代理（含 ?session= 与同房回落）', () => {
    it('Cookie 缺少 uin 或 qqmusic_key 返回 400 ERR_INVALID_PAYLOAD', async () => {
      const missingKey = await request(app)
        .post('/api/qq/auth/cookie')
        .send({ cookie: 'uin=123456789; foo=bar' });
      expect(missingKey.status).toBe(400);
      expect(missingKey.body.ok).toBe(false);
      expect(missingKey.body.error.code).toBe('ERR_INVALID_PAYLOAD');

      const missingUin = await request(app)
        .post('/api/qq/auth/cookie')
        .send({ cookie: 'qqmusic_key=abc123' });
      expect(missingUin.status).toBe(400);
      expect(missingUin.body.ok).toBe(false);
      expect(missingUin.body.error.code).toBe('ERR_INVALID_PAYLOAD');
    });

    it('/stream/:mid 支持 ?session=、Range 分片请求以及无会话时自动回落最近有效会话', async () => {
      const seenSessions: Array<QQSessionData | undefined> = [];
      const origResolve = mockAdapter.resolvePlayUrl.bind(mockAdapter);
      mockAdapter.resolvePlayUrl = async (mid, session) => {
        seenSessions.push(session);
        return origResolve(mid, session);
      };

      const session = sessionStore.createSession({
        cookieString: 'uin=o555666777; qqmusic_key=vip_secret_token;',
        uin: '555666777',
        qqmusicKey: 'vip_secret_token',
        nickname: '房主VIP',
        authMode: 'cookie',
      });

      const streamRes = await request(app)
        .get('/api/qq/stream/mock_001')
        .query({ session: session.sessionToken });
      expect(streamRes.status).toBe(200);
      expect(streamRes.headers['content-type']).toContain('audio/wav');
      expect(streamRes.headers['accept-ranges']).toBe('bytes');
      expect(seenSessions[0]?.sessionToken).toBe(session.sessionToken);

      // 无 session 参数时应自动回落到最近活跃会话，且支持 Range 请求
      const rangeRes = await request(app)
        .get('/api/qq/stream/mock_001')
        .set('Range', 'bytes=0-43');
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-43\/\d+$/);
      expect(seenSessions[1]?.sessionToken).toBe(session.sessionToken);
    });

    it('不可播曲目返回 ERR_SONG_UNAVAILABLE 且不暴露敏感凭证', async () => {
      const secret = 'never_leak_this_key_999';
      sessionStore.createSession({
        cookieString: `uin=o123123123; qqmusic_key=${secret};`,
        uin: '123123123',
        qqmusicKey: secret,
        authMode: 'cookie',
      });

      const res = await request(app).get('/api/qq/stream/mock_unavailable');
      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        ok: false,
        error: {
          code: 'ERR_SONG_UNAVAILABLE',
          message: expect.any(String),
        },
      });
      expect(JSON.stringify(res.body)).not.toContain(secret);
    });
  });
});

describe('QQMusicAdapter.search (T05)', () => {
  it('TC-01: 调用 client_search_cp 并正确映射歌曲列表为 Track[]', async () => {
    const mockGet = vi.fn().mockResolvedValue({
      data: {
        data: {
          song: {
            list: [
              {
                id: 97773,
                mid: '0039MnYb0qxYhV',
                name: '晴天',
                singer: [{ name: '周杰伦' }],
                album: { name: '叶惠美', mid: '000MkMqm195j6Y' },
                interval: 269,
              },
              {
                songmid: '001ABC',
                songname: '七里香',
                singer: [{ name: '周杰伦' }],
                albumname: '七里香',
                albummid: '002XYZ',
                duration: 299,
              },
            ],
          },
        },
      },
    });
    const adapter = new QQMusicAdapter({ get: mockGet } as unknown as AxiosInstance);

    const tracks = await adapter.search(' 周杰伦 ', 10);

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenCalledWith(
      'https://c.y.qq.com/soso/fcgi-bin/client_search_cp',
      expect.objectContaining({
        params: {
          w: '周杰伦',
          p: 1,
          n: 10,
          format: 'json',
          new_json: 1,
        },
        headers: expect.objectContaining({
          Referer: 'https://y.qq.com/',
        }),
      }),
    );
    expect(tracks).toEqual([
      {
        mid: '0039MnYb0qxYhV',
        id: 97773,
        title: '晴天',
        artist: '周杰伦',
        album: '叶惠美',
        coverUrl: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000000MkMqm195j6Y.jpg',
        durationSec: 269,
        source: 'qq',
      },
      {
        mid: '001ABC',
        id: undefined,
        title: '七里香',
        artist: '周杰伦',
        album: '七里香',
        coverUrl: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000002XYZ.jpg',
        durationSec: 299,
        source: 'qq',
      },
    ]);
  });

  it('TC-02: 空关键词抛出 ERR_INVALID_PAYLOAD', async () => {
    const mockGet = vi.fn();
    const adapter = new QQMusicAdapter({ get: mockGet } as unknown as AxiosInstance);

    await expect(adapter.search('   ')).rejects.toMatchObject({
      name: 'QQMusicError',
      code: 'ERR_INVALID_PAYLOAD',
      statusCode: 400,
    });
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('TC-03: 上游请求异常抛出 ERR_UPSTREAM_FAILED', async () => {
    const mockGet = vi.fn().mockRejectedValue(new Error('network timeout'));
    const adapter = new QQMusicAdapter({ get: mockGet } as unknown as AxiosInstance);

    try {
      await adapter.search('周杰伦');
      expect.unreachable('应该抛出 QQMusicError');
    } catch (err) {
      expect(err).toBeInstanceOf(QQMusicError);
      expect((err as QQMusicError).code).toBe('ERR_UPSTREAM_FAILED');
      expect((err as QQMusicError).statusCode).toBe(502);
    }
  });
});

describe('QQMusicAdapter.checkQrLogin (T06)', () => {
  it('TC-01: 扫码确认后依次完成 check_sig、oauth2.0/authorize 与 QQLogin 换取 qqmusic_key', async () => {
    const mockGet = vi
      .fn()
      // 1. initQrLogin -> ptqrshow
      .mockResolvedValueOnce({
        data: Buffer.from('fake_png'),
        headers: {
          'set-cookie': ['qrsig=mock_qrsig_value; Path=/; Domain=qq.com'],
        },
      })
      // 2. checkQrLogin -> ptqrlogin (code=0)
      .mockResolvedValueOnce({
        data: "ptuiCB('0','0','https://ssl.ptlogin2.qq.com/check_sig?pttype=1','0','登录成功！','测试用户')",
        headers: {
          'set-cookie': ['uin=o123456789; Path=/', 'skey=@abc123; Path=/'],
        },
      })
      // 3. check_sig jumpUrl
      .mockResolvedValueOnce({
        data: '',
        headers: {
          'set-cookie': ['p_skey=mock_p_skey_val; Path=/; Domain=graph.qq.com'],
        },
      });

    const mockPost = vi
      .fn()
      // 4. oauth2.0/authorize
      .mockResolvedValueOnce({
        data: '',
        headers: {
          location: 'https://y.qq.com/portal/wx_redirect.html?code=OAUTH_CODE_999&state=state',
        },
      })
      // 5. u.y.qq.com/cgi-bin/musicu.fcg (QQConnectLogin.LoginServer.QQLogin)
      .mockResolvedValueOnce({
        data: {
          code: 0,
          req: {
            code: 0,
            data: {
              musickey: 'qqmusic_secret_key_888',
              musicid: 123456789,
            },
          },
        },
        headers: {},
      });

    const adapter = new QQMusicAdapter({
      get: mockGet,
      post: mockPost,
    } as unknown as AxiosInstance);

    const { qrKey } = await adapter.initQrLogin();
    const result = await adapter.checkQrLogin(qrKey);

    expect(result).toEqual({
      status: 'CONFIRMED',
      cookieData: {
        uin: '123456789',
        qqmusicKey: 'qqmusic_secret_key_888',
        cookieString: expect.stringContaining('qqmusic_key=qqmusic_secret_key_888'),
        nickname: '测试用户',
      },
    });

    expect(mockGet).toHaveBeenCalledTimes(3);
    expect(mockGet).toHaveBeenNthCalledWith(
      3,
      'https://ssl.ptlogin2.qq.com/check_sig?pttype=1',
      expect.objectContaining({
        maxRedirects: 0,
      }),
    );

    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockPost).toHaveBeenNthCalledWith(
      1,
      'https://graph.qq.com/oauth2.0/authorize',
      expect.any(URLSearchParams),
      expect.objectContaining({
        maxRedirects: 0,
        headers: expect.objectContaining({
          Referer: 'https://xui.ptlogin2.qq.com/',
          Cookie: expect.stringContaining('p_skey=mock_p_skey_val'),
        }),
      }),
    );
    const formArg = mockPost.mock.calls[0][1] as URLSearchParams;
    expect(formArg.get('client_id')).toBe('100497308');
    expect(formArg.get('g_tk')).toMatch(/^\d+$/);

    expect(mockPost).toHaveBeenNthCalledWith(
      2,
      'https://u.y.qq.com/cgi-bin/musicu.fcg',
      expect.objectContaining({
        req: {
          module: 'QQConnectLogin.LoginServer',
          method: 'QQLogin',
          param: { code: 'OAUTH_CODE_999' },
        },
      }),
      expect.any(Object),
    );

    // 成功后 qrKey 应被清理，再次查询返回 EXPIRED
    const afterSuccess = await adapter.checkQrLogin(qrKey);
    expect(afterSuccess.status).toBe('EXPIRED');
  });

  it('TC-02: 不存在的 qrKey 返回 EXPIRED', async () => {
    const mockGet = vi.fn();
    const adapter = new QQMusicAdapter({ get: mockGet } as unknown as AxiosInstance);

    const result = await adapter.checkQrLogin('non_existent_qr_key');
    expect(result).toEqual({
      status: 'EXPIRED',
      message: '二维码已失效或不存在',
    });
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('TC-03: 换取 qqmusic_key 失败抛出 ERR_UPSTREAM_FAILED 且不提前删除 qrKey', async () => {
    const mockGet = vi
      .fn()
      .mockResolvedValueOnce({
        data: Buffer.from('fake_png'),
        headers: { 'set-cookie': ['qrsig=mock_qrsig_value'] },
      })
      .mockResolvedValueOnce({
        data: "ptuiCB('0','0','https://ssl.ptlogin2.qq.com/check_sig','0','登录成功！','用户')",
        headers: { 'set-cookie': ['uin=o123456789', 'p_skey=mock_p_skey'] },
      })
      .mockResolvedValueOnce({
        data: '',
        headers: {},
      })
      // 第二次轮询验证 qrKey 未被提前删除
      .mockResolvedValueOnce({
        data: "ptuiCB('66','','','','','')",
        headers: {},
      });

    const mockPost = vi.fn().mockResolvedValueOnce({
      data: '',
      headers: {
        // 缺少 location / code，导致无法换取 qqmusic_key
      },
    });

    const adapter = new QQMusicAdapter({
      get: mockGet,
      post: mockPost,
    } as unknown as AxiosInstance);

    const { qrKey } = await adapter.initQrLogin();

    await expect(adapter.checkQrLogin(qrKey)).rejects.toMatchObject({
      name: 'QQMusicError',
      code: 'ERR_UPSTREAM_FAILED',
      statusCode: 502,
    });

    // qrKey 不应被提前删除，再次调用不应误报 EXPIRED
    const retryRes = await adapter.checkQrLogin(qrKey);
    expect(retryRes.status).toBe('PENDING');
  });
});

describe('POST /api/qq/playlists/:playlistId/tracks & QQMusicAdapter.addTrackToPlaylist (T07)', () => {
  let sessionStore: SessionStore;
  let mockAdapter: MockQQMusicAdapter;
  let app: ReturnType<typeof createApp>['app'];

  beforeEach(() => {
    sessionStore = new SessionStore();
    mockAdapter = new MockQQMusicAdapter();
    ({ app } = createApp({
      registerRoutes: (expressApp) => {
        expressApp.use(
          '/api/qq',
          createQQMusicRouter({
            adapter: mockAdapter,
            sessionStore,
            mockMode: true,
          }),
        );
      },
    }));
  });

  it('TC-01: 已登录用户将歌曲加入个人歌单后可在歌单曲目中查到', async () => {
    const session = sessionStore.createSession({
      cookieString: 'uin=o1008610086; qqmusic_key=mock_secret_key;',
      uin: '1008610086',
      qqmusicKey: 'mock_secret_key',
      nickname: '测试用户',
      authMode: 'cookie',
    });

    const addRes = await request(app)
      .post('/api/qq/playlists/mock_pl_favorites/tracks')
      .set('X-QQ-Session', session.sessionToken)
      .send({ mid: 'mock_004' });

    expect(addRes.status).toBe(200);
    expect(addRes.body).toEqual({
      ok: true,
      data: {
        added: true,
        playlistId: 'mock_pl_favorites',
        mid: 'mock_004',
      },
    });

    const tracksRes = await request(app)
      .get('/api/qq/playlists/mock_pl_favorites/tracks')
      .set('X-QQ-Session', session.sessionToken);
    expect(tracksRes.status).toBe(200);
    expect(
      tracksRes.body.data.tracks.some((t: { mid: string }) => t.mid === 'mock_004'),
    ).toBe(true);

    const playlistsRes = await request(app)
      .get('/api/qq/playlists')
      .set('X-QQ-Session', session.sessionToken);
    const favPlaylist = playlistsRes.body.data.playlists.find(
      (p: { id: string }) => p.id === 'mock_pl_favorites',
    );
    expect(favPlaylist?.songCount).toBe(4);
  });

  it('TC-02: 缺少 mid 返回 400 ERR_INVALID_PAYLOAD', async () => {
    const session = sessionStore.createSession({
      cookieString: 'uin=o1008610086; qqmusic_key=mock_secret_key;',
      uin: '1008610086',
      qqmusicKey: 'mock_secret_key',
      authMode: 'cookie',
    });

    const res = await request(app)
      .post('/api/qq/playlists/mock_pl_favorites/tracks')
      .set('X-QQ-Session', session.sessionToken)
      .send({ mid: '   ' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      ok: false,
      error: {
        code: 'ERR_INVALID_PAYLOAD',
        message: expect.any(String),
      },
    });
  });

  it('TC-03: 未登录（缺少有效 X-QQ-Session）返回 401 ERR_QQ_AUTH_REQUIRED', async () => {
    const res = await request(app)
      .post('/api/qq/playlists/mock_pl_favorites/tracks')
      .send({ mid: 'mock_004' });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      ok: false,
      error: {
        code: 'ERR_QQ_AUTH_REQUIRED',
        message: expect.any(String),
      },
    });
  });

  it('QQMusicAdapter.addTrackToPlaylist 正确提交表单并处理登录失效与上游异常', async () => {
    const mockPost = vi
      .fn()
      .mockResolvedValueOnce({ data: { code: 0 } })
      .mockResolvedValueOnce({ data: { code: 1000 } })
      .mockResolvedValueOnce({ data: { code: -1, msg: 'upstream err' } });

    const adapter = new QQMusicAdapter({
      post: mockPost,
    } as unknown as AxiosInstance);

    const session: QQSessionData = {
      sessionToken: 'tok_1',
      cookieString: 'uin=o123456; qqmusic_key=secret_key;',
      uin: '123456',
      qqmusicKey: 'secret_key',
      authMode: 'cookie',
      createdAt: Date.now(),
    };

    const okRes = await adapter.addTrackToPlaylist(
      'diss_999',
      { mid: '0039MnYb0qxYhV' },
      session,
      201,
    );
    expect(okRes).toEqual({
      added: true,
      playlistId: 'diss_999',
      mid: '0039MnYb0qxYhV',
    });

    expect(mockPost).toHaveBeenNthCalledWith(
      1,
      'https://c.y.qq.com/splcloud/fcgi-bin/fcg_music_add2songdir.fcg',
      expect.any(URLSearchParams),
      expect.objectContaining({
        headers: expect.objectContaining({
          Cookie: session.cookieString,
          Referer: 'https://y.qq.com/',
        }),
      }),
    );
    const form = mockPost.mock.calls[0][1] as URLSearchParams;
    expect(form.get('midlist')).toBe('0039MnYb0qxYhV');
    expect(form.get('dirid')).toBe('201');
    expect(form.get('uin')).toBe('123456');

    await expect(
      adapter.addTrackToPlaylist('diss_999', { mid: '0039MnYb0qxYhV' }, session),
    ).rejects.toMatchObject({
      name: 'QQMusicError',
      code: 'ERR_QQ_AUTH_EXPIRED',
      statusCode: 401,
    });

    await expect(
      adapter.addTrackToPlaylist('diss_999', { mid: '0039MnYb0qxYhV' }, session),
    ).rejects.toMatchObject({
      name: 'QQMusicError',
      code: 'ERR_UPSTREAM_FAILED',
      statusCode: 502,
    });
  });
});

describe('QQ Music T12 (SessionPersist / Quality / Recommend)', () => {
  it('TC-01: SessionStore 支持持久化写入与重建恢复，损坏文件安全忽略', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qq-session-test-'));
    const persistFile = join(dir, 'nested', 'qq_sessions.json');
    try {
      const store1 = new SessionStore(persistFile);
      const created = store1.createSession({
        cookieString: 'uin=o11223344; qqmusic_key=persist_secret_key;',
        uin: '11223344',
        qqmusicKey: 'persist_secret_key',
        nickname: '持久化用户',
        authMode: 'cookie',
      });

      const store2 = new SessionStore(persistFile);
      const restored = store2.getSession(created.sessionToken);
      expect(restored).not.toBeNull();
      expect(restored?.uin).toBe('11223344');
      expect(store2.getLatestActiveSession()?.sessionToken).toBe(
        created.sessionToken,
      );
      expect(JSON.stringify(store2.toAuthStatus(restored))).not.toContain(
        'persist_secret_key',
      );

      // 写入损坏 JSON 验证不崩溃
      writeFileSync(persistFile, '{invalid-json', 'utf8');
      const store3 = new SessionStore(persistFile);
      expect(store3.getLatestActiveSession()).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('TC-01 & TC-02: /stream/:mid 支持 ?quality=sq 及非法 quality 回落到 standard', async () => {
    const sessionStore = new SessionStore();
    const mockAdapter = new MockQQMusicAdapter();
    const spy = vi.spyOn(mockAdapter, 'resolvePlayUrl');
    const { app } = createApp({
      registerRoutes: (expressApp) => {
        expressApp.use(
          '/api/qq',
          createQQMusicRouter({
            adapter: mockAdapter,
            sessionStore,
            mockMode: true,
          }),
        );
      },
    });

    const sqRes = await request(app)
      .get('/api/qq/stream/mock_001')
      .query({ quality: 'sq' });
    expect(sqRes.status).toBe(200);
    expect(spy).toHaveBeenNthCalledWith(1, 'mock_001', undefined, 'sq');

    const badRes = await request(app)
      .get('/api/qq/stream/mock_001')
      .query({ quality: 'ultra_hd_999' });
    expect(badRes.status).toBe(200);
    expect(spy).toHaveBeenNthCalledWith(2, 'mock_001', undefined, 'standard');
  });

  it('QQMusicAdapter.resolvePlayUrl 按 sq 优先级取首个 purl 并支持回落默认 songmid', async () => {
    const mockPost = vi
      .fn()
      // 第一次：sq 传 filename 数组，F000 无 purl，M800 有 purl
      .mockResolvedValueOnce({
        data: {
          req: {
            data: {
              sip: ['https://ws.stream.qqmusic.qq.com/'],
              midurlinfo: [
                { purl: '' },
                { purl: 'M800testmid.mp3?vkey=hq' },
                { purl: 'M500testmid.mp3?vkey=std' },
              ],
            },
          },
        },
      })
      // 第二次：sq 传 filename 数组全无 purl -> 第三次：回落默认 songmid
      .mockResolvedValueOnce({
        data: {
          req: {
            data: {
              midurlinfo: [{ purl: '' }, { purl: '' }, { purl: '' }],
            },
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          req: {
            data: {
              sip: ['https://ws.stream.qqmusic.qq.com/'],
              midurlinfo: [{ purl: 'C400testmid.m4a?vkey=fallback' }],
            },
          },
        },
      });

    const adapter = new QQMusicAdapter({
      post: mockPost,
    } as unknown as AxiosInstance);

    const hqFallback = await adapter.resolvePlayUrl('testmid', undefined, 'sq');
    expect(hqFallback).toMatchObject({
      type: 'url',
      url: 'https://ws.stream.qqmusic.qq.com/M800testmid.mp3?vkey=hq',
      contentType: 'audio/mpeg',
    });

    const stdFallback = await adapter.resolvePlayUrl('testmid', undefined, 'sq');
    expect(stdFallback).toMatchObject({
      type: 'url',
      url: 'https://ws.stream.qqmusic.qq.com/C400testmid.m4a?vkey=fallback',
      contentType: 'audio/mp4',
    });
    expect(mockPost).toHaveBeenCalledTimes(3);
  });

  it('TC-01 & TC-03: GET /api/qq/recommend 返回标准 Track[]，上游失败优雅降级或返回 ERR_UPSTREAM_FAILED', async () => {
    const sessionStore = new SessionStore();
    const mockAdapter = new MockQQMusicAdapter();
    const { app } = createApp({
      registerRoutes: (expressApp) => {
        expressApp.use(
          '/api/qq',
          createQQMusicRouter({
            adapter: mockAdapter,
            sessionStore,
            mockMode: true,
          }),
        );
      },
    });

    const res = await request(app).get('/api/qq/recommend');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.tracks.length).toBeGreaterThan(0);
    expect(res.body.data.tracks[0]).toMatchObject({
      mid: expect.any(String),
      title: expect.any(String),
      artist: expect.any(String),
    });

    // 上游推荐主接口与动态榜单均失败时，走公开歌单兜底
    const mockPost = vi.fn().mockRejectedValue(new Error('recommend down'));
    const mockGet = vi
      .fn()
      .mockRejectedValueOnce(new Error('toplist down'))
      .mockResolvedValueOnce({
        data: {
          cdlist: [
            {
              songlist: [
                {
                  mid: '001122',
                  name: '兜底热歌',
                  singer: [{ name: '测试歌手' }],
                  interval: 210,
                },
              ],
            },
          ],
        },
      });
    const realAdapter = new QQMusicAdapter({
      post: mockPost,
      get: mockGet,
    } as unknown as AxiosInstance);

    const fallbackTracks = await realAdapter.getRecommendTracks();
    expect(fallbackTracks).toHaveLength(1);
    expect(fallbackTracks[0].title).toBe('兜底热歌');

    // 所有上游均失败时抛出 ERR_UPSTREAM_FAILED（不崩溃）
    const brokenAdapter = new QQMusicAdapter({
      post: vi.fn().mockRejectedValue(new Error('down')),
      get: vi.fn().mockRejectedValue(new Error('down')),
    } as unknown as AxiosInstance);
    await expect(brokenAdapter.getRecommendTracks()).rejects.toMatchObject({
      name: 'QQMusicError',
      code: 'ERR_UPSTREAM_FAILED',
      statusCode: 502,
    });
  });

  it('T19 TC-01: getRecommendTracks 优先调用 HotRecommendServer 返回 grids 并拉取对应歌单曲目', async () => {
    const mockPost = vi.fn().mockResolvedValueOnce({
      data: {
        recomPlaylist: {
          data: {
            grids: [{ id: 9001 }],
          },
        },
      },
    });
    const mockGet = vi.fn().mockResolvedValueOnce({
      data: {
        cdlist: [
          {
            songlist: [
              {
                mid: '00rec01',
                name: '动态推荐曲目',
                singer: [{ name: '推荐歌手' }],
                interval: 230,
              },
            ],
          },
        ],
      },
    });

    const adapter = new QQMusicAdapter({
      post: mockPost,
      get: mockGet,
    } as unknown as AxiosInstance);

    const tracks = await adapter.getRecommendTracks();
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toMatchObject({
      mid: '00rec01',
      title: '动态推荐曲目',
      artist: '推荐歌手',
      source: 'qq',
    });
    expect(mockPost).toHaveBeenCalledWith(
      'https://u.y.qq.com/cgi-bin/musicu.fcg',
      expect.objectContaining({
        recomPlaylist: expect.objectContaining({
          module: 'playlist.HotRecommendServer',
          method: 'get_new_hot_recommend',
        }),
      }),
      expect.any(Object),
    );
    expect(mockGet).toHaveBeenCalledWith(
      'https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg',
      expect.objectContaining({
        params: expect.objectContaining({ disstid: '9001' }),
      }),
    );
  });

  it('T19 TC-02: HotRecommendServer 返回空时回落 ToplistInfoServer.GetDetail 动态榜单', async () => {
    const mockPost = vi.fn().mockResolvedValueOnce({
      data: {
        recomPlaylist: {
          data: {
            grids: [],
          },
        },
      },
    });
    const mockGet = vi.fn().mockResolvedValueOnce({
      data: {
        detail: {
          data: {
            songInfoList: [
              {
                mid: '00top01',
                name: '榜单热歌',
                singer: [{ name: '榜单歌手' }],
                interval: 245,
              },
            ],
          },
        },
      },
    });

    const adapter = new QQMusicAdapter({
      post: mockPost,
      get: mockGet,
    } as unknown as AxiosInstance);

    const tracks = await adapter.getRecommendTracks();
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toMatchObject({
      mid: '00top01',
      title: '榜单热歌',
      artist: '榜单歌手',
      source: 'qq',
    });
    expect(mockGet).toHaveBeenCalledWith(
      'https://u.y.qq.com/cgi-bin/musicu.fcg',
      expect.objectContaining({
        params: {
          data: expect.stringContaining('musicToplist.ToplistInfoServer'),
        },
      }),
    );
  });

  it('TC-01 & TC-03: GET /api/qq/lyric/:mid 返回标准 LRC，上游异常时优雅降级返回空字符串', async () => {
    const sessionStore = new SessionStore();
    const mockAdapter = new MockQQMusicAdapter();
    const { app } = createApp({
      registerRoutes: (expressApp) => {
        expressApp.use(
          '/api/qq',
          createQQMusicRouter({
            adapter: mockAdapter,
            sessionStore,
            mockMode: true,
          }),
        );
      },
    });

    const res = await request(app).get('/api/qq/lyric/mock_001');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.data.lrc).toBe('string');
    expect(res.body.data.lrc).toContain('[00:00.00]');

    const mockGet = vi.fn().mockResolvedValueOnce({
      data: { lyric: '[00:01.00]测试歌词' },
    });
    const realAdapter = new QQMusicAdapter({
      get: mockGet,
    } as unknown as AxiosInstance);
    const lrc = await realAdapter.getLyric('0039MnYb0qxYhV');
    expect(lrc).toBe('[00:01.00]测试歌词');
    expect(mockGet).toHaveBeenCalledWith(
      'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg',
      expect.objectContaining({
        params: { songmid: '0039MnYb0qxYhV', format: 'json', nobase64: 1 },
      }),
    );

    const brokenAdapter = new QQMusicAdapter({
      get: vi.fn().mockRejectedValue(new Error('lyric upstream error')),
    } as unknown as AxiosInstance);
    await expect(brokenAdapter.getLyric('0039MnYb0qxYhV')).resolves.toBe('');
  });
});
