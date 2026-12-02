# PROJECT_MAP — 项目模块与接口地图

> 本文件由 `orchestrate.ps1 collect` 在每次任务归档时自动局部刷新，主控与子会话无需翻阅历史聊天即可掌握全项目模块与接口。
> 只记录稳定的模块路径、对外接口与关键约定，禁止粘贴大段实现代码。

## 一、目录总览

| 路径 | 职责 | 状态 |
| --- | --- | --- |
| `AGENTS.md` / 多端入口指针 | 全局工程宪法与多 Agent 统一入口（国际+国内主流：`CLAUDE.md`、`GEMINI.md`、`WORKBUDDY.md`、`CODEBUDDY.md`、`QWEN.md`、`opencode.json`、`.cursor/rules/`、`.trae/rules/`、`.lingma/rules/`、`.comate/rules/`、`.dsh/rules/`） | 已建立 |
| `context/` | 跨 Agent 实时上下文（`CURRENT.md`、`DECISIONS.md`、`SESSION_LOG.md`、`ENV.md`） | 已建立 |
| `.ai/scripts/orchestrate.ps1` | 调度、巡检、硬校验、归档、体检一体化引擎 | 已建立 |
| `.ai/hooks/pre-commit` | 防止向 `main` 直接提交业务代码与密钥文件 | 已建立 |
| `.ai/logs/` | 并发子会话运行日志，已加入 `.gitignore` | 自动维护 |
| `docs/` | 项目需求、契约、按需参考与任务流转总线（Docs BlackBoard） | 自动维护 |

## 二、模块与接口登记表

<!-- MAP-TABLE-START -->
| 归档日期 | 任务号 | 核心模块与交付文件 | 对外暴露接口 / 能力摘要 |
| :--- | :--- | :--- | :--- |
| 2026-12-01 | `T01` | `package.json, package-lock.json, tsconfig.json, vitest.config.ts, src/shared/types.ts, src/server/app.ts, src/server/index.ts, src/server/roomManager.ts, src/server/wsHub.ts, tests/roomManager.test.ts` | createApp(options?), RoomManager, normalizeRoomId, attachWsHub(server, roomManager), and frozen types in src/shared/types.ts |
| 2026-12-01 | `T03` | `index.html, vite.config.ts, postcss.config.js, tailwind.config.js, src/client/main.tsx, src/client/App.tsx, src/client/index.css, src/client/hooks/useRoomSync.ts, src/client/components/PlayerBar.tsx, src/client/components/QueuePanel.tsx, src/client/components/SearchAndPlaylistPanel.tsx, src/client/components/QQAuthModal.tsx, tests/clientSync.test.ts` | dist/client/index.html; useRoomSync(), computeTargetPositionSec(), shouldSeekCorrection(), parseRoomIdFromPath(), PlayerBar, QueuePanel, SearchAndPlaylistPanel, QQAuthModal, App |
| 2026-12-01 | `T02` | `src/server/qqmusic/types.ts, src/server/qqmusic/sessionStore.ts, src/server/qqmusic/adapter.ts, src/server/qqmusic/mockAdapter.ts, src/server/qqmusic/router.ts, tests/qqmusic.test.ts` | createQQMusicRouter(options?), QQMusicAdapter, MockQQMusicAdapter, SessionStore, QQMusicError, IQQMusicAdapter |
| 2026-12-01 | `T04` | `src/server/app.ts, src/server/index.ts, tests/e2e.test.ts, README.md, .env.example` | createApp(options?: CreateAppOptions) 默认挂载 /api/qq 与 dist/client SPA 回退；server 入口监听 HOST:PORT 并输出局域网访问地址 |
| 2026-12-01 | `T05` | `src/server/qqmusic/adapter.ts, tests/qqmusic.test.ts` | QQMusicAdapter.search(keyword: string, limit?: number): Promise<Track[]> |
| 2026-12-01 | `T06` | `src/server/qqmusic/adapter.ts, tests/qqmusic.test.ts` | QQMusicAdapter.checkQrLogin(qrKey: string): Promise<QRLoginStatusResult> |
| 2026-12-01 | `T07` | `src/shared/types.ts, src/server/qqmusic/types.ts, src/server/qqmusic/adapter.ts, src/server/qqmusic/mockAdapter.ts, src/server/qqmusic/router.ts, src/client/components/PlayerBar.tsx, src/client/components/QueuePanel.tsx, src/client/App.tsx, tests/qqmusic.test.ts` | POST /api/qq/playlists/:playlistId/tracks + IQQMusicAdapter.addTrackToPlaylist + PlaylistSummary.dirId + PlayerBar/QueuePanel 收藏到歌单交互弹窗 |
| 2026-12-01 | `T08` | `package.json, package-lock.json, src/shared/types.ts, src/server/netease/types.ts, src/server/netease/sessionStore.ts, src/server/netease/adapter.ts, src/server/netease/mockAdapter.ts, src/server/netease/router.ts, tests/netease.test.ts` | createNeteaseRouter(options?), NeteaseMusicAdapter, MockNeteaseMusicAdapter, NeteaseSessionStore, NeteaseAuthStatus |
| 2026-12-01 | `T09` | `src/client/components/NeteaseAuthModal.tsx, src/client/components/SearchAndPlaylistPanel.tsx, src/client/components/PlayerBar.tsx, src/client/App.tsx, tests/clientSync.test.ts` | NeteaseAuthModal 组件, SearchAndPlaylistPanel (新增 netease Tab), PlayerBar.buildStreamUrl(track, sessions) |
| 2026-12-01 | `T10` | `src/server/app.ts, src/server/wsHub.ts, src/server/roomManager.ts, tests/e2e.test.ts` | CreateAppOptions.neteaseOptions?: NeteaseRouterOptions；app.use('/api/netease', createNeteaseRouter(options.neteaseOptions))；wsHub.isValidTrack 支持 source='netease'；RoomManager 默认 resolvePlayUrl 根据 track.source 路由至 /api/netease/stream/:mid 或 /api/qq/stream/:mid。 |
| 2026-12-01 | `T11` | `src/shared/types.ts, src/server/roomManager.ts, src/server/wsHub.ts, tests/roomManager.test.ts` | PlayMode, AudioQuality, AudioEffectPreset, ChatMessage; RoomManager.requeueHistory/setPlayMode/setAutoRecommend/addChatMessage/setRecommendProvider/onSnapshot; WS SEND_CHAT/SET_PLAY_MODE/SET_AUTO_RECOMMEND/REQUEUE_HISTORY/CHAT_MESSAGE |
| 2026-12-01 | `T13` | `src/client/hooks/useRoomSync.ts, src/client/hooks/useAudioEffects.ts, src/client/components/PlayerBar.tsx, src/client/components/QueuePanel.tsx, src/client/components/ChatPanel.tsx, src/client/App.tsx, tests/clientSync.test.ts` | useRoomSync (history, playMode, autoRecommend, chatMessages, sendChat, setPlayMode, setAutoRecommend, requeueHistory), AUDIO_EFFECT_PRESETS & useAudioEffects, buildStreamUrl(track, sessions, quality?), QueuePanel (待播队列/已播历史+重新点歌), ChatPanel |
| 2026-12-01 | `T12` | `src/server/qqmusic/types.ts, src/server/qqmusic/sessionStore.ts, src/server/qqmusic/adapter.ts, src/server/qqmusic/mockAdapter.ts, src/server/qqmusic/router.ts, src/server/netease/types.ts, src/server/netease/sessionStore.ts, src/server/netease/adapter.ts, src/server/netease/mockAdapter.ts, src/server/netease/router.ts, tests/qqmusic.test.ts, tests/netease.test.ts` | SessionStore(persistPath?) / NeteaseSessionStore(persistPath?); GET /api/qq/stream/:mid?quality=standard\|hq\|sq & GET /api/netease/stream/:id?quality=standard\|hq\|sq; GET /api/qq/recommend |
| 2026-12-01 | `T14` | `src/server/app.ts, tests/e2e.test.ts` | createApp() 共享 qqAdapter/qqSessionStore 并挂载 roomManager.setRecommendProvider；tests/e2e.test.ts 覆盖 TC-01~TC-07 |
| 2026-12-02 | `T15` | `src/shared/types.ts, src/server/roomManager.ts, src/server/wsHub.ts, tests/roomManager.test.ts` | RECOMMEND_QUEUE_TARGET=20; RoomManager.setRecommendBatchProvider / ensureRecommendQueue / playRecommendItem / removeRecommendItem / refreshRecommendQueue; WsClientMessage PLAY_RECOMMEND_ITEM / REMOVE_RECOMMEND_ITEM / REFRESH_RECOMMEND; RoomSnapshot.recommendQueue; QueueItem.isRecommended |
| 2026-12-02 | `T16` | `src/client/hooks/useRoomSync.ts, src/client/components/QueuePanel.tsx, src/client/components/PlayerBar.tsx, src/client/App.tsx, tests/clientSync.test.ts` | useRoomSync 导出 recommendQueue/playRecommendItem/removeRecommendItem/refreshRecommend；QueuePanel 展示待播队列与推荐续播列表（换一批/立即播放/移除）；PlayerBar 导出 clampVolume 并提供音量拖拽条、静音按钮与 localStorage 持久化（shareroom_volume, shareroom_muted） |
| 2026-12-02 | `T17` | `src/server/app.ts, tests/e2e.test.ts, tests/roomManager.test.ts` | src/server/app.ts 中 roomManager.setRecommendBatchProvider |
| 2026-12-02 | `T18` | `src/server/qqmusic/types.ts, src/server/qqmusic/adapter.ts, src/server/qqmusic/mockAdapter.ts, src/server/qqmusic/router.ts, src/server/netease/types.ts, src/server/netease/adapter.ts, src/server/netease/mockAdapter.ts, src/server/netease/router.ts, src/client/components/LyricsBackground.tsx, src/client/components/PlayerBar.tsx, src/client/App.tsx, tests/qqmusic.test.ts, tests/netease.test.ts, tests/clientSync.test.ts` | GET /api/qq/lyric/:mid, GET /api/netease/lyric/:id, parseLrc(lrcText), findActiveLyricIndex(lines, currentSec), LyricsBackground |
| 2026-12-02 | `T19` | `src/server/qqmusic/adapter.ts, src/server/roomManager.ts, tests/qqmusic.test.ts, tests/roomManager.test.ts` | shuffleTracks(tracks: Track[]): Track[]; QQMusicAdapter.getRecommendTracks(session?); RoomManager(options?: { historyPersistPath?: string \| null }) |
| 2026-12-02 | `T20` | `index.html, src/client/index.css, src/client/App.tsx, src/client/components/PlayerBar.tsx, src/client/components/QueuePanel.tsx, src/client/components/SearchAndPlaylistPanel.tsx, src/client/components/ChatPanel.tsx, src/client/components/LyricsBackground.tsx` | 保留 buildStreamUrl、clampVolume、parseLrc、findActiveLyricIndex 原有导出签名不变；重构 App.tsx、PlayerBar.tsx、QueuePanel.tsx、SearchAndPlaylistPanel.tsx、ChatPanel.tsx、LyricsBackground.tsx、index.css、index.html 的零重叠响应式排版与黑胶毛玻璃视觉。 |
| 2026-12-02 | `T21` | `src/client/App.tsx, src/client/components/LyricsBackground.tsx` | LyricsBackground (文档流独立半透明歌词带，保留 parseLrc 与 findActiveLyricIndex 签名) |
| 2026-12-02 | `T22` | `src/server/roomManager.ts, tests/roomManager.test.ts` | RoomManager(options?: { historyPersistPath?: string \| null; statePersistPath?: string \| null }) |
| 2026-12-02 | `T23` | `src/shared/types.ts, src/server/roomManager.ts, src/server/wsHub.ts, src/client/hooks/useRoomSync.ts, src/client/components/SearchAndPlaylistPanel.tsx, src/client/App.tsx, tests/roomManager.test.ts` | RoomManager.enqueueBatch, WsClientMessage.ENQUEUE_BATCH, useRoomSync.enqueueBatch, SearchAndPlaylistPanelProps.onEnqueueBatch |
| 2026-12-02 | `T24` | `src/client/hooks/useAudioEffects.ts, src/client/components/PlayerBar.tsx` | useAudioEffects, PlayerBar (with quality fallback & AudioContext auto-resume) |
| 2026-12-02 | `T25` | `src/client/components/PlayerBar.tsx` | PlayerBar (with NotSupportedError auto-fallback to standard quality) |
| 2026-12-02 | `T26` | `src/client/components/PlayerBar.tsx` | PlayerBar (auto-skip unplayable 404 tracks with banner notice) |
| 2026-12-02 | `T27` | `src/client/hooks/useRoomSync.ts, tests/clientSync.test.ts` | useRoomSync.trackEnded(queueId) queues a TRACK_ENDED message until the current room WebSocket is open, then sends it once. |
| 2026-12-02 | `T28` | `src/shared/types.ts, src/server/roomManager.ts, src/server/wsHub.ts, tests/roomManager.test.ts, docs/tasks/T28-playlist-group-server.md` | 新增 PlaylistQueueItem、RoomSnapshot.playlistQueue/activePlaylistQueueId、ENQUEUE_PLAYLIST_GROUP/REMOVE_PLAYLIST_GROUP、RoomManager.enqueuePlaylistGroup()/removePlaylistGroup()；移除服务端 ENQUEUE_BATCH/enqueueBatch。 |
| 2026-12-02 | `T29` | `src/client/hooks/useRoomSync.ts, src/client/components/SearchAndPlaylistPanel.tsx, src/client/components/QueuePanel.tsx, src/client/App.tsx, tests/clientSync.test.ts` | useRoomSync 暴露 playlistQueue、activePlaylistQueueId、enqueuePlaylistGroup(playlist, tracks, playbackMode) 与 removePlaylistGroup(playlistQueueId)，移除 enqueueBatch；歌单详情用一次 ENQUEUE_PLAYLIST_GROUP 添加 QQ/网易云整单，QueuePanel 在单曲与推荐之间展示可展开歌单组并支持同步移除，桌面和移动路径均已接线。 |
<!-- MAP-TABLE-END -->

## 三、关键约定

- 主分支 `main` 只存 `docs/`、`context/`、`.ai/`、`AGENTS.md` 与入口指针，业务代码必须走隔离 Worktree 分支经 `collect` 合并。
- 任务的白名单、校验命令以 `main` 上冻结的 `docs/tasks/Txx-*.md` 中 `TASK-CONFIG` JSON 为准。
- 交接状态以 `HANDOVER` JSON 为准，脚本直接反序列化，禁止破坏其 JSON 语法。
