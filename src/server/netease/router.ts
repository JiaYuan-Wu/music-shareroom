import axios from 'axios';
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import type { AudioQuality } from '../../shared/types.js';
import { NeteaseMusicAdapter } from './adapter.js';
import { MockNeteaseMusicAdapter } from './mockAdapter.js';
import { NeteaseSessionStore } from './sessionStore.js';
import { NeteaseMusicError, type INeteaseMusicAdapter } from './types.js';

export interface NeteaseRouterOptions {
  adapter?: INeteaseMusicAdapter;
  sessionStore?: NeteaseSessionStore;
  mockMode?: boolean;
}

function sendError(res: Response, err: unknown): void {
  if (err instanceof NeteaseMusicError) {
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
      message: '网易云音乐服务请求失败',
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
  const headerToken = req.header('x-netease-session');
  if (headerToken && headerToken.trim()) {
    return headerToken.trim();
  }
  const queryToken = req.query.session;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return undefined;
}

export function createNeteaseRouter(
  options: NeteaseRouterOptions = {},
): Router {
  const router = Router();
  const useMock =
    options.mockMode ??
    (process.env.NODE_ENV === 'test' || process.env.QQ_MOCK_MODE === '1');
  const adapter =
    options.adapter ??
    (useMock ? new MockNeteaseMusicAdapter() : new NeteaseMusicAdapter());
  const sessionStore = options.sessionStore ?? new NeteaseSessionStore();

  const asyncHandler =
    (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction) => {
      fn(req, res, next).catch((err) => sendError(res, err));
    };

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
        throw new NeteaseMusicError(
          'ERR_INVALID_PAYLOAD',
          'qrKey 不能为空',
          400,
        );
      }

      const result = await adapter.checkQrLogin(qrKey);
      if (result.status === 'CONFIRMED' && result.cookieData) {
        const session = sessionStore.createSession({
          cookieString: result.cookieData.cookieString,
          uid: result.cookieData.uid,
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
        throw new NeteaseMusicError(
          'ERR_INVALID_PAYLOAD',
          'cookie 不能为空',
          400,
        );
      }

      const parsed = await adapter.parseCookie(cookie);
      const session = sessionStore.createSession({
        cookieString: parsed.cookieString,
        uid: parsed.uid,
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
        throw new NeteaseMusicError(
          'ERR_NETEASE_AUTH_REQUIRED',
          '请先登录网易云音乐后再查看个人歌单',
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
        throw new NeteaseMusicError(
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

  router.get(
    '/lyric/:id',
    asyncHandler(async (req, res) => {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!id) {
        throw new NeteaseMusicError(
          'ERR_INVALID_PAYLOAD',
          '歌曲 id 不能为空',
          400,
        );
      }
      const lrc = await adapter.getLyric(id);
      res.json({ ok: true, data: { lrc } });
    }),
  );

  router.get(
    '/stream/:id',
    asyncHandler(async (req, res) => {
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!id) {
        throw new NeteaseMusicError(
          'ERR_INVALID_PAYLOAD',
          '歌曲 id 不能为空',
          400,
        );
      }

      const token = getSessionTokenFromRequest(req);
      const explicitSession = token ? sessionStore.getSession(token) : null;
      const session =
        explicitSession ?? sessionStore.getLatestActiveSession() ?? undefined;
      const quality = normalizeAudioQuality(req.query.quality);

      const resolved = await adapter.resolvePlayUrl(id, session, quality);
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
