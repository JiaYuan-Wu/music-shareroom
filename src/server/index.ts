import http from 'node:http';
import { createApp } from './app.js';
import { attachWsHub } from './wsHub.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const { app, roomManager } = createApp();
const server = http.createServer(app);
attachWsHub(server, roomManager);

server.listen(PORT, HOST, () => {
  console.log(`[music-shareroom] server listening on http://${HOST}:${PORT}`);
});
