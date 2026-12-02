import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type Express, type Router } from 'express';
import {
  createNeteaseRouter,
  type NeteaseRouterOptions,
} from './netease/router.js';
import { QQMusicAdapter } from './qqmusic/adapter.js';
import { MockQQMusicAdapter } from './qqmusic/mockAdapter.js';
import {
  createQQMusicRouter,
  type QQMusicRouterOptions,
} from './qqmusic/router.js';
import { SessionStore } from './qqmusic/sessionStore.js';
import { RoomManager } from './roomManager.js';

export interface CreateAppOptions {
  roomManager?: RoomManager;
  extraRouter?: Router;
  registerRoutes?: (app: Express, roomManager: RoomManager) => void;
  qqMusicOptions?: QQMusicRouterOptions;
  neteaseOptions?: NeteaseRouterOptions;
  clientDistDir?: string;
}

export function createApp(options: CreateAppOptions = {}): {
  app: Express;
  roomManager: RoomManager;
} {
  const app = express();
  const roomManager = options.roomManager ?? new RoomManager();
  const useQQMock =
    options.qqMusicOptions?.mockMode ??
    (process.env.NODE_ENV === 'test' || process.env.QQ_MOCK_MODE === '1');
  const qqAdapter =
    options.qqMusicOptions?.adapter ??
    (useQQMock ? new MockQQMusicAdapter() : new QQMusicAdapter());
  const qqSessionStore =
    options.qqMusicOptions?.sessionStore ?? new SessionStore();

  roomManager.setRecommendBatchProvider(async (_roomId, recentTracks, neededCount) => {
    if (neededCount <= 0) {
      return [];
    }
    try {
      const session = qqSessionStore.getLatestActiveSession() ?? undefined;
      const tracks = await qqAdapter.getRecommendTracks(session);
      if (tracks.length === 0) {
        return [];
      }
      const recentMids = new Set(recentTracks.map((t) => t.mid));
      const filtered = tracks.filter((t) => !recentMids.has(t.mid));
      const candidates = filtered.length > 0 ? filtered : tracks;
      return candidates.slice(0, neededCount);
    } catch {
      return [];
    }
  });

  app.use(cors());
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      data: {
        status: 'up',
        serverTime: Date.now(),
      },
    });
  });

  app.get('/api/rooms/:roomId', (req, res) => {
    const snapshot = roomManager.getSnapshot(req.params.roomId);
    res.json({
      ok: true,
      data: snapshot,
    });
  });

  if (options.extraRouter) {
    app.use(options.extraRouter);
  }

  if (options.registerRoutes) {
    options.registerRoutes(app, roomManager);
  }

  app.use(
    '/api/qq',
    createQQMusicRouter({
      ...options.qqMusicOptions,
      adapter: qqAdapter,
      sessionStore: qqSessionStore,
    }),
  );
  app.use('/api/netease', createNeteaseRouter(options.neteaseOptions));

  const clientDistDir =
    options.clientDistDir ?? path.resolve(process.cwd(), 'dist', 'client');
  const indexHtmlPath = path.join(clientDistDir, 'index.html');

  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (
        req.path === '/api' ||
        req.path.startsWith('/api/') ||
        req.path === '/ws' ||
        req.path.startsWith('/ws/')
      ) {
        next();
        return;
      }
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
        return;
      }
      next();
    });
  }

  return { app, roomManager };
}
