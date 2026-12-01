import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from './app.js';
import { attachWsHub } from './wsHub.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

function getLanAddresses(): string[] {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        ips.push(entry.address);
      }
    }
  }
  return ips;
}

const { app, roomManager } = createApp();
const server = http.createServer(app);
attachWsHub(server, roomManager);

server.listen(PORT, HOST, () => {
  console.log(`[music-shareroom] 服务已启动 (HOST=${HOST}, PORT=${PORT})`);
  console.log(`  本机访问: http://localhost:${PORT}`);
  if (HOST !== '0.0.0.0' && HOST !== '::' && HOST !== 'localhost' && HOST !== '127.0.0.1') {
    console.log(`  绑定地址: http://${HOST}:${PORT}`);
  }
  const lanIps = getLanAddresses();
  if (lanIps.length > 0 && (HOST === '0.0.0.0' || HOST === '::')) {
    for (const ip of lanIps) {
      console.log(`  局域网(手机同Wi-Fi): http://${ip}:${PORT}`);
    }
  }
  const indexHtmlPath = path.resolve(process.cwd(), 'dist', 'client', 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    console.warn(
      '[music-shareroom] 未检测到 dist/client/index.html，请先运行 npm.cmd run build:client 构建前端页面。',
    );
  }
});
