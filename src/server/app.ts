import cors from 'cors';
import express, { type Express, type Router } from 'express';
import { RoomManager } from './roomManager.js';

export interface CreateAppOptions {
  roomManager?: RoomManager;
  extraRouter?: Router;
  registerRoutes?: (app: Express, roomManager: RoomManager) => void;
}

export function createApp(options: CreateAppOptions = {}): {
  app: Express;
  roomManager: RoomManager;
} {
  const app = express();
  const roomManager = options.roomManager ?? new RoomManager();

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

  return { app, roomManager };
}
