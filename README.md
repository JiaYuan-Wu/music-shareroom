# Music ShareRoom · 共享听歌房

一个基于 **Node.js + Express + WebSocket (`ws`) + React/Vite** 的单端口多人实时同步听歌房应用。支持电脑与手机在同一局域网下同步点歌、切歌、暂停/进度对齐，并支持 QQ 音乐搜歌、扫码/Cookie 登录及导入个人歌单。

---

## 核心功能

- **实时同房同步**：基于 WebSocket 房间广播与服务端时间戳对齐，支持多人同时进入默认房间 `/`（`main`）或自定义房间 `/room/:id` 同步播放、暂停、拖拽进度、点歌与切歌。
- **QQ 音乐搜歌与音频代理**：内置 `/api/qq/search` 搜歌与 `/api/qq/stream/:mid` 音频流代理（支持 `Range` 分段加载及同房已登录 VIP 会话共享回落，解决跨域与 Referer 限制）。
- **扫码 / Cookie 登录与歌单导入**：支持在页面顶部打开 QQ 音乐授权面板，通过手机 QQ 扫码或粘贴浏览器 Cookie 导入个人收藏/自建歌单并一键点歌入队。
- **单端口前后端一体托管**：后端自动托管 `dist/client` 静态构建产物及 SPA 路由回退，手机端无需额外配置代理即可直接访问。

---

## 快速开始（一键启动）

> Windows PowerShell 环境下请使用 `npm.cmd` / `npx.cmd`。

```powershell
# 1. 安装依赖
npm.cmd install

# 2. 构建前端静态资源到 dist/client
npm.cmd run build:client

# 3. 启动单端口服务（默认监听 0.0.0.0:3000）
npm.cmd start
```

如需离线体验或无网络测试，可开启内置 Mock 模式：

```powershell
$env:QQ_MOCK_MODE = "1"
npm.cmd start
```

运行全量自动化测试：

```powershell
npm.cmd run build:client
npx.cmd vitest run
```

---

## 环境变量说明（参考 `.env.example`）

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | HTTP 与 WebSocket 共用的服务端口 |
| `HOST` | `0.0.0.0` | 监听地址，`0.0.0.0` 允许局域网设备访问 |
| `QQ_MOCK_MODE` | `0` | 设为 `1` 时启用内置 Mock 曲库、歌单与音频流 |

---

## 局域网手机访问方式

1. 确保电脑与手机连接在**同一个 Wi-Fi 局域网**下。
2. 在电脑端执行 `npm.cmd start`，终端会自动打印本机与局域网可访问地址，例如：
   ```text
   [music-shareroom] 服务已启动 (HOST=0.0.0.0, PORT=3000)
     本机访问: http://localhost:3000
     局域网(手机同Wi-Fi): http://192.168.1.100:3000
   ```
3. 手机浏览器直接打开终端显示的局域网地址 `http://<电脑局域网IP>:3000`（或访问特定房间 `http://<电脑局域网IP>:3000/room/party`）即可与电脑端实时同步听歌。
4. 若手机无法访问，请检查 Windows 防火墙是否放行了 Node.js / `3000` 端口的专用网络入站连接。

---

## QQ 音乐扫码 / Cookie 登录指南

1. **扫码登录（推荐）**：
   - 点击页面右上角 **「登录 QQ 音乐」** 按钮，选择 **扫码登录**。
   - 使用手机 QQ 音乐或手机 QQ 扫描二维码并在手机端确认，页面轮询确认后即可自动切换至「我的歌单」标签导入歌单。
2. **Cookie 登录（备选）**：
   - 在电脑浏览器打开并登录 `https://y.qq.com`，打开开发者工具（`F12`）→ Network 任意请求头中复制完整 `Cookie` 字符串（需包含 `uin` 与 `qqmusic_key` / `qm_keyst`）。
   - 在授权弹窗切换至 **Cookie 登录** 粘贴提交即可。
   - 登录凭证仅保存在服务端内存会话中，接口仅返回脱敏后的展示状态（绝不下发原始 Cookie）。
3. **同房共享出声**：
   - 房内任意成员登录有效 QQ 音乐账号后，服务端会在播放 `/api/qq/stream/:mid` 时自动回落复用最近一次有效的已登录会话，让同房其他成员也能同步收听。
