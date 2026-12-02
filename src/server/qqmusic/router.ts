import axios from 'axios';
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import type { AudioQuality } from '../../shared/types.js';
import { QQMusicAdapter } from './adapter.js';
import { MockQQMusicAdapter } from './mockAdapter.js';
import { SessionStore } from './sessionStore.js';
import { QQMusicError, type IQQMusicAdapter } from './types.js';

export interface QQMusicRouterOptions {
  adapter?: IQQMusicAdapter;
  sessionStore?: SessionStore;
  mockMode?: boolean;
}

function sendError(res: Response, err: unknown): void {
  if (err instanceof QQMusicError) {
    res.status(err.statusCode).json({
      ok: false,
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }
  res.status(502).json({
    ok: false,
    error: {
      code: 'ERR_UPSTREAM_FAILED',
      message: 'QQ 音乐服务请求失败',
    },
  });
}

function parseByteRange(
  rangeHeader: string,
  totalLength: number,
): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  let start = rawStart ? Number.parseInt(rawStart, 10) : 0;
  let end = rawEnd ? Number.parseInt(rawEnd, 10) : totalLength - 1;

  if (!rawStart && rawEnd) {
    const suffixLength = Number.parseInt(rawEnd, 10);
    start = Math.max(0, totalLength - suffixLength);
    end = totalLength - 1;
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end >= totalLength ||
    start > end
  ) {
    return null;
  }
  return { start, end };
}

function normalizeAudioQuality(raw: unknown): AudioQuality {
  if (raw === 'hq' || raw === 'sq' || raw === 'standard') {
    return raw;
  }
  return 'standard';
}

function getSessionTokenFromRequest(req: Request): string | undefined {
  const headerToken = req.header('x-qq-session');
  if (headerToken && headerToken.trim()) {
    return headerToken.trim();
  }
  const queryToken = req.query.session;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return undefined;
}

export function createQQMusicRouter(
  options: QQMusicRouterOptions = {},
): Router {
  const router = Router();
  const useMock =
    options.mockMode ??
    (process.env.NODE_ENV === 'test' || process.env.QQ_MOCK_MODE === '1');
  const adapter =
    options.adapter ??
    (useMock ? new MockQQMusicAdapter() : new QQMusicAdapter());
  const sessionStore = options.sessionStore ?? new SessionStore();

  const asyncHandler =
    (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction) => {
      fn(req, res, next).catch((err) => sendError(res, err));
    };

  router.get(
    '/search',
    asyncHandler(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!q) {
        throw new QQMusicError(
          'ERR_INVALID_PAYLOAD',
          '搜索关键词 q 不能为空',
          400,
        );
      }
      const rawLimit = Number(req.query.limit ?? 20);
      const limit = Number.isFinite(rawLimit) ? rawLimit : 20;
      const tracks = await adapter.search(q, limit);
      res.json({ ok: true, data: { tracks } });
    }),
  );

  router.post(
    '/auth/qrcode',
    asyncHandler(async (_req, res) => {
      const qr = await adapter.initQrLogin();
      res.json({ ok: true, data: qr });
    }),
  );

  router.get(
    '/auth/qrcode/status',
    asyncHandler(async (req, res) => {
      const qrKey =
        typeof req.query.qrKey === 'string' ? req.query.qrKey.trim() : '';
      if (!qrKey) {
        throw new QQMusicError(
          'ERR_INVALID_PAYLOAD',
          'qrKey 不能为空',
          400,
        );
      }
      const result = await adapter.checkQrLogin(qrKey);
      if (result.status === 'CONFIRMED' && result.cookieData) {
        const session = sessionStore.createSession({
          cookieString: result.cookieData.cookieString,
          uin: result.cookieData.uin,
          qqmusicKey: result.cookieData.qqmusicKey,
          nickname: result.cookieData.nickname,
          authMode: useMock ? 'mock' : 'qrcode',
        });
        res.json({
          ok: true,
          data: {
            status: 'CONFIRMED',
            sessionToken: session.sessionToken,
            auth: sessionStore.toAuthStatus(session),
          },
        });
        return;
      }

      res.json({
        ok: true,
        data: {
          status: result.status,
          ...(result.message ? { message: result.message } : {}),
        },
      });
    }),
  );

  router.post(
    '/auth/cookie',
    asyncHandler(async (req, res) => {
      const cookie =
        typeof req.body?.cookie === 'string' ? req.body.cookie : '';
      if (!cookie.trim()) {
        throw new QQMusicError(
          'ERR_INVALID_PAYLOAD',
          'cookie 不能为空',
          400,
        );
      }
      const parsed = await adapter.parseCookie(cookie);
      const session = sessionStore.createSession({
        cookieString: parsed.cookieString,
        uin: parsed.uin,
        qqmusicKey: parsed.qqmusicKey,
        nickname: parsed.nickname,
        authMode: 'cookie',
      });
      res.json({
        ok: true,
        data: {
          sessionToken: session.sessionToken,
          auth: sessionStore.toAuthStatus(session),
        },
      });
    }),
  );

  router.get('/auth/status', (req, res) => {
    const token = getSessionTokenFromRequest(req);
    const session = sessionStore.getSession(token);
    res.json({
      ok: true,
      data: sessionStore.toAuthStatus(session),
    });
  });

  router.get(
    '/playlists',
    asyncHandler(async (req, res) => {
      const token = getSessionTokenFromRequest(req);
      const session = sessionStore.getSession(token);
      if (!session) {
        throw new QQMusicError(
          'ERR_QQ_AUTH_REQUIRED',
          '请先登录 QQ 音乐后再查看个人歌单',
          401,
        );
      }
      const playlists = await adapter.getUserPlaylists(session);
      res.json({ ok: true, data: { playlists } });
    }),
  );

  router.get(
    '/playlists/:playlistId/tracks',
    asyncHandler(async (req, res) => {
      const playlistId =
        typeof req.params.playlistId === 'string'
          ? req.params.playlistId.trim()
          : '';
      if (!playlistId) {
        throw new QQMusicError(
          'ERR_INVALID_PAYLOAD',
          'playlistId 不能为空',
          400,
        );
      }
      const token = getSessionTokenFromRequest(req);
      const session = sessionStore.getSession(token) ?? undefined;
      const tracks = await adapter.getPlaylistTracks(playlistId, session);
      res.json({ ok: true, data: { tracks } });
    }),
  );

  router.post(
    '/playlists/:playlistId/tracks',
    asyncHandler(async (req, res) => {
      const token = getSessionTokenFromRequest(req);
      const session = sessionStore.getSession(token);
      if (!session) {
        throw new QQMusicError(
          'ERR_QQ_AUTH_REQUIRED',
          '请先登录 QQ 音乐后再收藏歌曲到歌单',
          401,
        );
      }

      const playlistId =
        typeof req.params.playlistId === 'string'
          ? req.params.playlistId.trim()
          : '';
      const mid =
        typeof req.body?.mid === 'string' ? req.body.mid.trim() : '';
      if (!playlistId || !mid) {
        throw new QQMusicError(
          'ERR_INVALID_PAYLOAD',
          'playlistId 与歌曲 mid 不能为空',
          400,
        );
      }

      const rawDirId = req.body?.dirId;
      const dirId =
        typeof rawDirId === 'number' && Number.isFinite(rawDirId)
          ? rawDirId
          : undefined;

      const result = await adapter.addTrackToPlaylist(
        playlistId,
        {
          mid,
          id: typeof req.body?.id === 'number' ? req.body.id : undefined,
          title:
            typeof req.body?.title === 'string' ? req.body.title : undefined,
          artist:
            typeof req.body?.artist === 'string' ? req.body.artist : undefined,
          album:
            typeof req.body?.album === 'string' ? req.body.album : undefined,
          coverUrl:
            typeof req.body?.coverUrl === 'string'
              ? req.body.coverUrl
              : undefined,
          durationSec:
            typeof req.body?.durationSec === 'number'
              ? req.body.durationSec
              : undefined,
        },
        session,
        dirId,
      );

      res.json({ ok: true, data: result });
    }),
  );

  router.get(
    '/recommend',
    asyncHandler(async (req, res) => {
      const token = getSessionTokenFromRequest(req);
      const explicitSession = token ? sessionStore.getSession(token) : null;
      const session =
        explicitSession ?? sessionStore.getLatestActiveSession() ?? undefined;
      const tracks = await adapter.getRecommendTracks(session);
      res.json({ ok: true, data: { tracks } });
    }),
  );

  router.get(
    '/lyric/:mid',
    asyncHandler(async (req, res) => {
      const mid =
        typeof req.params.mid === 'string' ? req.params.mid.trim() : '';
      if (!mid) {
        throw new QQMusicError(
          'ERR_INVALID_PAYLOAD',
          '歌曲 mid 不能为空',
          400,
        );
      }
      const token = getSessionTokenFromRequest(req);
      const explicitSession = token ? sessionStore.getSession(token) : null;
      const session =
        explicitSession ?? sessionStore.getLatestActiveSession() ?? undefined;
      const lrc = await adapter.getLyric(mid, session);
      res.json({ ok: true, data: { lrc } });
    }),
  );

  router.get(
    '/stream/:mid',
    asyncHandler(async (req, res) => {
      const mid =
        typeof req.params.mid === 'string' ? req.params.mid.trim() : '';
      if (!mid) {
        throw new QQMusicError(
          'ERR_INVALID_PAYLOAD',
          '歌曲 mid 不能为空',
          400,
        );
      }
      const token = getSessionTokenFromRequest(req);
      const explicitSession = token ? sessionStore.getSession(token) : null;
      const session =
        explicitSession ?? sessionStore.getLatestActiveSession() ?? undefined;
      const quality = normalizeAudioQuality(req.query.quality);

      const resolved = await adapter.resolvePlayUrl(mid, session, quality);
      if (resolved.type === 'buffer') {
        const total = resolved.buffer.length;
        const rangeHeader = req.headers.range;
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', resolved.contentType);

        if (rangeHeader) {
          const range = parseByteRange(rangeHeader, total);
          if (!range) {
            res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
            return;
          }
          const chunk = resolved.buffer.subarray(range.start, range.end + 1);
          res.status(206);
          res.setHeader(
            'Content-Range',
            `bytes ${range.start}-${range.end}/${total}`,
          );
          res.setHeader('Content-Length', chunk.length);
          res.end(chunk);
          return;
        }

        res.status(200);
        res.setHeader('Content-Length', total);
        res.end(resolved.buffer);
        return;
      }

      const upstreamResp = await axios.get(resolved.url, {
        responseType: 'stream',
        headers: {
          ...(resolved.headers ?? {}),
          ...(req.headers.range ? { Range: req.headers.range } : {}),
        },
        validateStatus: (status) => status >= 200 && status < 400,
      });

      res.status(upstreamResp.status);
      for (const headerName of [
        'content-type',
        'content-length',
        'content-range',
        'accept-ranges',
      ]) {
        const val = upstreamResp.headers[headerName];
        if (val) {
          res.setHeader(headerName, val);
        }
      }
      if (!upstreamResp.headers['content-type']) {
        res.setHeader('Content-Type', resolved.contentType ?? 'audio/mpeg');
      }
      upstreamResp.data.pipe(res);
    }),
  );

  return router;
}
