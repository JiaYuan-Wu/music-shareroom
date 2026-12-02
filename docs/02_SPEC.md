# 02_SPEC — 开源复用调研与冻结接口契约（阶段 2）

> 本文件在主会话完成开源调研、获得用户确认后写入。契约一旦冻结，子会话不得擅自变更。
> 安全红线：安装任何第三方依赖前，必须先在本文档调研并获用户明确确认。

## 一、现有模块复用排查

> 先查 `docs/PROJECT_MAP.md`，确认项目内是否已有可复用实现。

| 候选模块 | 路径 | 是否可复用 | 说明 |
| --- | --- | --- | --- |
| 工程骨架与门禁 | `.ai/scripts/orchestrate.ps1` | 复用调度流程 | 仅用于任务调度与校验，非业务运行时代码 |
| 业务源码目录 | `src/`（尚未创建） | 无 | 全新项目，暂无历史业务模块 |

## 二、社区开源方案调研

> 针对核心难点检索对比 1～2 个成熟方案，给出「复用某库」或「标准库自写」建议。

| 方案 | 来源（GitHub/npm） | 许可 | 成熟度 | 结论 |
| --- | --- | --- | --- | --- |
| Node.js Web 服务与实时同步 | `express` + `ws` + `tsx` + `typescript` | MIT | 极高 | **采用**：单端口同时托管静态前端、REST API 与 WebSocket 房间广播，适配 Windows / Linux 与局域网手机访问 |
| QQ 音乐接口与扫码登录模式 | 参考 `Suxiaoqinx/QQMusicapi` / `jsososo/QQMusicApi`（底层基于 `axios` + `qrcode`） | MIT | 高 | **参考封装为内置 Adapter**：借鉴其 `qrsig` 扫码轮询与 `uin`/`qqmusic_key` Cookie 机制，封装为可切换真实/Mock 的统一 `QQMusicAdapter`，避免强依赖外部独立进程 |
| 前端响应式 UI | `react` + `vite` + `tailwindcss` | MIT | 极高 | **采用**：移动端/PC 端一套响应式页面，构建产物由后端统一托管在 `/` 与 `/room/:id` |
| 测试框架 | `vitest` + `supertest` | MIT | 极高 | **采用**：TypeScript 原生支持，单测与接口集成测试统一运行 |
| 网易云音乐接口库 | `@neteasecloudmusicapienhanced/api` (`4.41.1`) vs 手写 `axios` | MIT | 高 | **采用 `@neteasecloudmusicapienhanced/api`**：免去手写 `weapi`/`eapi` 加密，内置扫码登录、歌单与音频直链能力，封装为可切换 Mock 的 `NeteaseMusicAdapter` |

### 调研结论

- **建议**：采用 **Node.js + TypeScript 全栈单端口架构**（Express + `ws` + React/Vite），内置可测试的 QQ 音乐接口适配层（支持真实扫码/Cookie 请求与离线 Mock 兜底）。
- **是否引入新依赖**：是（后端 `express`、`ws`、`axios`、`qrcode`、`cors`；前端 `react`、`react-dom`、`lucide-react`；开发与测试 `typescript`、`tsx`、`vite`、`@vitejs/plugin-react`、`tailwindcss`、`vitest`、`supertest` 及对应 `@types/*`）。
- **用户确认**：已于 `2026-12-01` 获得用户明确确认（`A 同意安装依赖`）。

---

## 三、冻结的数据模型（`src/shared/types.ts`）

```ts
export interface Track {
  mid: string;          // QQ音乐歌曲 songmid（或唯一标识）
  id?: number;          // 数字 songid（可选）
  title: string;        // 歌名
  artist: string;       // 歌手（多个以 " / " 拼接）
  album?: string;       // 专辑名
  coverUrl?: string;    // 封面图 URL
  durationSec: number;  // 时长（秒），未知时为 0
  source: 'qq' | 'netease' | 'mock';
}

export interface QueueItem {
  queueId: string;      // 队列项唯一 ID（UUID/nanoid）
  track: Track;
  addedBy: string;      // 点歌人昵称
  addedAt: number;      // Unix ms
}

export interface PlaybackState {
  status: 'playing' | 'paused' | 'idle';
  currentItem: QueueItem | null;
  playUrl: string | null;       // 当前可播放音频直链（或后端代理路径）
  positionSec: number;          // 上次状态变更时的基准播放位置（秒）
  updatedAt: number;            // 基准时间戳（服务端 Date.now() ms）
}

export interface RoomMember {
  clientId: string;
  nickname: string;
  joinedAt: number;
}

export interface RoomSnapshot {
  roomId: string;               // 默认主房间为 "main"
  playback: PlaybackState;
  queue: QueueItem[];
  members: RoomMember[];
  serverTime: number;           // 服务端当前时间 Date.now()，用于客户端时钟对齐
}

export interface PlaylistSummary {
  id: string;                   // 歌单 disstid / dirid
  title: string;
  coverUrl?: string;
  songCount: number;
}

export interface QQAuthStatus {
  authenticated: boolean;
  uin?: string;                 // 脱敏或展示用 QQ 号
  nickname?: string;
  authMode?: 'qrcode' | 'cookie' | 'mock';
  expiresHint?: string;
}

export type ErrorCode =
  | 'ERR_ROOM_NOT_FOUND'
  | 'ERR_SONG_UNAVAILABLE'
  | 'ERR_QQ_AUTH_EXPIRED'
  | 'ERR_QQ_AUTH_REQUIRED'
  | 'ERR_INVALID_PAYLOAD'
  | 'ERR_UPSTREAM_FAILED';
```

---

## 四、冻结的接口签名

### 1. HTTP REST API（均挂载于同源端口，返回 `{ ok: true, data }` 或 `{ ok: false, error: { code, message } }`）

| 方法与路径 | 入参 | 出参 / 行为 |
| --- | --- | --- |
| `GET /api/health` | 无 | `{ ok: true, data: { status: "up", serverTime } }` |
| `GET /api/rooms/:roomId` | `roomId`（默认 `main`） | 返回 `RoomSnapshot`（若房间不存在则自动懒创建） |
| `GET /api/qq/search?q=<kw>&limit=20` | `q` 关键词、`limit` 条数 | 返回 `{ tracks: Track[] }` |
| `POST /api/qq/auth/qrcode` | 无 | 生成登录二维码：`{ qrKey, qrImageDataUrl, expiresInSec }` |
| `GET /api/qq/auth/qrcode/status?qrKey=<key>` | `qrKey` | 返回 `{ status: 'PENDING' | 'SCANNED' | 'CONFIRMED' | 'EXPIRED' | 'REFUSED', sessionToken?: string, auth?: QQAuthStatus }` |
| `POST /api/qq/auth/cookie` | `{ cookie: string }` | 解析并校验 QQ Cookie（含 `uin` + `qqmusic_key`/`qm_keyst`），返回 `{ sessionToken, auth: QQAuthStatus }` |
| `GET /api/qq/auth/status` | Header `X-QQ-Session` | 返回当前会话 `QQAuthStatus`（绝不返回原始 Cookie） |
| `GET /api/qq/playlists` | Header `X-QQ-Session` | 返回当前用户收藏/自建歌单 `{ playlists: PlaylistSummary[] }` |
| `GET /api/qq/playlists/:playlistId/tracks` | `playlistId` + 可选 `X-QQ-Session` | 返回歌单内歌曲 `{ tracks: Track[] }` |
| `POST /api/qq/playlists/:playlistId/tracks` | `playlistId` + `{ mid, dirId? }` + `X-QQ-Session` | 将指定歌曲加入当前登录用户的目标歌单，返回 `{ added: true, playlistId, mid }` |
| `GET /api/qq/stream/:mid` | `mid` + 可选 `X-QQ-Session` 或 `?session=` | 解析音频播放直链或代理音频流（带 Range 支持，解决跨域与 Referer 限制；若未传会话则自动回落使用服务端最近一次有效的已登录 VIP 会话，确保同房成员共享出声） |

### 2. WebSocket 同步协议（路径 `/ws?roomId=main&nickname=...`）

- **服务端 → 客户端 (`WsServerMessage`)**：
  - `{ type: "ROOM_SNAPSHOT", payload: RoomSnapshot }`（进房、重连、状态变更时广播）
  - `{ type: "PLAYBACK_SYNC", payload: { playback: PlaybackState, serverTime: number } }`
  - `{ type: "QUEUE_UPDATED", payload: { queue: QueueItem[] } }`
  - `{ type: "MEMBERS_UPDATED", payload: { members: RoomMember[] } }`
  - `{ type: "ERROR", payload: { code: ErrorCode, message: string } }`
  - `{ type: "PONG", payload: { clientTime: number, serverTime: number } }`

- **客户端 → 服务端 (`WsClientMessage`)**：
  - `{ type: "PING", payload: { clientTime: number } }`
  - `{ type: "ENQUEUE", payload: { track: Track, playNext?: boolean } }`
  - `{ type: "PLAY" }` / `{ type: "PAUSE" }` / `{ type: "SEEK", payload: { positionSec: number } }`
  - `{ type: "NEXT" }`（切到队列下一首；当前曲目播完由服务端定时器或客户端上报触发防抖推进）
  - `{ type: "TRACK_ENDED", payload: { queueId: string } }`（幂等处理：仅当 `currentItem.queueId === queueId` 时推进下一首）
  - `{ type: "REMOVE_QUEUE_ITEM", payload: { queueId: string } }`

---

## 五、错误码约定

| 错误码 | 含义 | 处理方式 |
| --- | --- | --- |
| `ERR_ROOM_NOT_FOUND` | 房间不存在或已销毁 | 提示用户或自动重定向至主房间 `/room/main` |
| `ERR_SONG_UNAVAILABLE` | 歌曲无版权/VIP 受限/播放链接解析失败 | 房间广播提示不可播原因，自动跳过至队列下一首 |
| `ERR_QQ_AUTH_EXPIRED` | QQ 音乐登录态失效或过期 | 提示重新扫码或更新 Cookie，不影响公共听歌与搜索 |
| `ERR_QQ_AUTH_REQUIRED` | 访问个人收藏歌单但未提供有效会话 | 引导打开“登录 QQ 音乐 / 歌单授权”面板 |
| `ERR_INVALID_PAYLOAD` | 请求参数或 WS 消息格式非法 | 返回 400 / WS `ERROR`，忽略非法指令 |
| `ERR_UPSTREAM_FAILED` | 上游 QQ 音乐接口超时或网络异常 | 返回友好错误提示并记录服务端告警，不崩溃 |

---

## 六、契约变更记录

- `2026-12-01`：初版契约冻结（`T01`~`T04` 严格遵循本契约执行）。
- `2026-12-01`：细化 `/api/qq/stream/:mid` 支持 `?session=` 查询参数及服务端最近有效已登录 VIP 会话回落，确保同房无 VIP 成员也能同步收听。
- `2026-12-01`：新增 `POST /api/qq/playlists/:playlistId/tracks`（已登录用户将听到喜欢的歌曲加入自己的 QQ 歌单）。
- `2026-12-01`：二期扩展（用户确认 `1A 2A 3A 4A`）：引入 `@neteasecloudmusicapienhanced/api`（MIT），扩展 `Track.source` 支持 `'netease'`，新增 `NeteaseAuthStatus`、`ERR_NETEASE_AUTH_REQUIRED` / `ERR_NETEASE_AUTH_EXPIRED` 及 `/api/netease/*` 接口：
  - `POST /api/netease/auth/qrcode` & `GET /api/netease/auth/qrcode/status?qrKey=...`
  - `POST /api/netease/auth/cookie` & `GET /api/netease/auth/status`（Header `X-Netease-Session`）
  - `GET /api/netease/playlists` & `GET /api/netease/playlists/:playlistId/tracks`
  - `GET /api/netease/stream/:id`（支持 `X-Netease-Session`、`?session=` 与服务端最近有效网易云会话回落，支持 `Range` 转发）
- `2026-12-01`：三期扩展（用户确认 `全选 A，已播历史保留 200 首`）：
  - `RoomSnapshot` 新增 `history: QueueItem[]`（最多 200 首）、`playMode: 'sequence' | 'single_loop'`、`autoRecommend: boolean`、`chatMessages: ChatMessage[]`（最多 50 条）；
  - WS 新增 `SEND_CHAT`、`SET_PLAY_MODE`、`SET_AUTO_RECOMMEND`、`REQUEUE_HISTORY` 及服务端 `CHAT_MESSAGE`；
  - 新增 `GET /api/qq/recommend`（QQ 音乐推荐/猜你喜欢曲目，支持未登录降级）；`/api/qq/stream/:mid` 与 `/api/netease/stream/:id` 支持 `?quality=standard|hq|sq`（不支持时自动降级）；
  - 双平台 `SessionStore` 支持本地 `.data/` 文件持久化（测试环境默认关闭或隔离）；前端 `localStorage` 持久化昵称、`sessionToken`、音质与 Web Audio 音效预设。
- `2026-12-02`：四期扩展（用户确认 `1A 2A 20首自动补齐`）：
  - `QueueItem` 新增 `isRecommended?: boolean`；`RoomSnapshot` 新增 `recommendQueue: QueueItem[]`（目标维持 20 首，消耗后自动补齐）；
  - `WsClientMessage` 新增 `PLAY_RECOMMEND_ITEM`、`REMOVE_RECOMMEND_ITEM`、`REFRESH_RECOMMEND`；
  - `NEXT` / `TRACK_ENDED` 严格优先消费 `queue`，仅当 `queue` 为空且 `autoRecommend` 开启时从 `recommendQueue` 取歌并触发补齐；
  - 前端 `PlayerBar` 新增音量控制拖拽条与静音开关（`localStorage` 持久化）。
- `2026-12-02`：五期扩展（实时歌词半透明背景）：
  - 新增 `GET /api/qq/lyric/:mid` 与 `GET /api/netease/lyric/:id` 返回 `{ ok: true, data: { lrc: string } }`；
  - 前端新增 LRC 解析与实时高亮匹配，在程序底部渲染半透明非遮挡（`pointer-events-none`）实时歌词背景，并在 `PlayerBar` 提供显示/隐藏开关。
- `2026-12-02`：六期扩展（歌单批量顺序/随机播放）：
  - `WsClientMessage` 新增 `ENQUEUE_BATCH`（`{ tracks: Track[], shuffle?: boolean, replaceQueue?: boolean }`）；
  - `RoomManager.enqueueBatch` 支持顺序/随机批量入队与可选替换当前队列，前端 QQ/网易云歌单详情顶部新增对应控制栏。

---

## 七、七期增量契约：房间级歌单分组队列（2026-12-02）

### 数据模型

```ts
export type PlaylistSource = 'qq' | 'netease';
export type PlaylistPlaybackMode = 'sequence' | 'shuffle';

export interface PlaylistQueueItem {
  playlistQueueId: string;
  playlistId: string;
  playlistTitle: string;
  playlistSource: PlaylistSource;
  coverUrl?: string;
  tracks: Track[];             // 入队时的曲目快照，保持原始展示顺序
  playbackMode: PlaylistPlaybackMode;
  playbackOrder: number[];     // 原曲目数组下标；随机顺序在入队时生成并持久化
  nextTrackIndex: number;      // playbackOrder 中下首待播的位置
  addedBy: string;
  addedAt: number;
}
```

- `RoomSnapshot` 新增 `playlistQueue: PlaylistQueueItem[]` 与 `activePlaylistQueueId: string | null`。被单曲队列暂时压后的活动歌单仍保留其 ID 与 `nextTrackIndex`，从而可继续播放。
- 服务端最多接受每组 `5,000` 首有效曲目；无曲目、字段非法或超限时通过 WS `ERROR/ERR_INVALID_PAYLOAD` 拒绝，不修改房间状态。
- `PlaylistQueueItem.tracks` 是共享曲目快照，不是普通待播歌曲；`queue` 只保留用户单曲点歌。歌单组入队后，所有房间成员可从同一快照查看和操作。

### WebSocket 与播放行为

- 新增客户端消息：
  - `{ type: "ENQUEUE_PLAYLIST_GROUP", payload: { playlistId, playlistTitle, playlistSource, coverUrl?, tracks, playbackMode } }`
  - `{ type: "REMOVE_PLAYLIST_GROUP", payload: { playlistQueueId } }`
- 移除 `ENQUEUE_BATCH` 与 `RoomManager.enqueueBatch`；整单按钮发送一次 `ENQUEUE_PLAYLIST_GROUP`，不再产生逐曲普通队列项。移除「替换当前队列」开关。
- `RoomManager.enqueuePlaylistGroup(roomId, playlist, tracks, addedBy, playbackMode): RoomSnapshot` 追加一个歌单组。房间空闲且无待播单曲时立即以首曲开播，否则按加入顺序等待。
- `NEXT` / `TRACK_ENDED` 的下一项优先级冻结为：普通单曲队列 → 当前活动歌单的剩余曲目 → 后续歌单组（FIFO）→ 开启自动推荐时的推荐队列。活动歌单遇到新单曲时，当前音轨自然结束后暂停推进，待普通单曲播完继续。
- 顺序模式使用 `playbackOrder = [0..n-1]`；随机模式由服务端生成一次随机排列并随组持久化，展开曲目仍按原始歌单顺序显示。
- 歌单所有曲目播放完后删除该组；已结束曲目照常进入历史。移除活动歌单组时仅丢弃未播曲目，当前正在播放的音轨不强制中断。
- 新增移除接口 `RoomManager.removePlaylistGroup(roomId, playlistQueueId): RoomSnapshot`。

### 持久化、前端与兼容边界

- `.data/room_state.json` 额外持久化 `playlistQueue` 与 `activePlaylistQueueId`；原有 `currentItem` 仍按既有规则在重启后暂停恢复。随机排列和游标一并保存，避免重启后重复或漏播。
- `QueuePanel` 在普通单曲区和推荐区之间显示共享歌单组；点击卡片展开可滚动浏览曲目，提供移除操作。QQ/网易云详情页的顺序/随机按钮各新增一个歌单组，不改变普通队列数量。
- 独立单曲点歌/插播、推荐队列、单曲循环及播放历史的既有行为保持不变；本期不新增第三方依赖，也不配置公网固定网址。
