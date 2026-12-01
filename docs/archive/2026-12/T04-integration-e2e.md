---
task_id: T04
title: 前后端集成挂载、端到端联调测试与启动说明
wave: 3
status: ARCHIVED
branch: feat/T04-integration-e2e
---

# [T04] 前后端集成挂载、端到端联调测试与启动说明

## 1. 需求切片与防跑偏边界
- **核心目标**：将 `T02` 的 QQ 音乐路由与 `T03` 的 `dist/client` 静态前端（含 `/` 和 `/room/:id` SPA 回退）挂载到 `src/server/app.ts` / `src/server/index.ts`，编写端到端联调测试与使用文档。
- **严禁事项**：严禁修改 `T02` / `T03` 内部业务模块实现，如发现接口问题仅通过适配挂载或提报卡点处理。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [
    "T02",
    "T03"
  ],
  "whitelist": [
    "src/server/app.ts",
    "src/server/index.ts",
    "tests/e2e.test.ts",
    "README.md",
    ".env.example"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client && npx.cmd vitest run`（全量测试）及 `npm.cmd start`（单端口启动服务）
- **测试案例**：
  - `TC-01`（正常主路径）：启动完整 Express + WS 服务，客户端 A/B 同时连接 `/ws?roomId=main`，A 搜索并点歌入队，B 收到队列与播放同步推送
  - `TC-02`（边界/空值）：访问 `/room/custom-123` 返回前端页面，访问 `/api/qq/playlists` 未授权返回 `401 ERR_QQ_AUTH_REQUIRED`
  - `TC-03`（异常容错）：Cookie 登录与歌单拉取全链路在 Mock 模式下跑通，且 `ERR_SONG_UNAVAILABLE` 不中断房间服务

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npm.cmd run build:client && npx.cmd vitest run` 全量测试 100% 通过，本地启动后手机与电脑访问同一网址即可同步听歌、点歌与导入歌单。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/server/app.ts",
    "src/server/index.ts",
    "tests/e2e.test.ts",
    "README.md",
    ".env.example"
  ],
  "public_interface": "createApp(options?: CreateAppOptions) 默认挂载 /api/qq 与 dist/client SPA 回退；server 入口监听 HOST:PORT 并输出局域网访问地址",
  "mve_evidence": "npm.cmd run build:client && npx.cmd vitest run: 4 test files passed, 22 tests passed (tests/roomManager.test.ts 5, tests/e2e.test.ts 3, tests/qqmusic.test.ts 10, tests/clientSync.test.ts 4); npx.cmd tsc --noEmit exited 0.",
  "blockers": "",
  "next_action": "主会话在 main 执行 collect T04 完成硬校验合并与归档，随后生成 docs/04_REVIEW.md 收尾。",
  "context_notes": "createApp 中将默认 /api/qq 挂载置于 extraRouter 与 registerRoutes 之后，既支持单端口开箱即用，又兼容测试中通过 registerRoutes 注入自定义 /api/qq mock；wsHub 对 idle 房间首曲 ENQUEUE 广播 ROOM_SNAPSHOT（歌曲进入 playback.currentItem，待播队列 queue 为空），后续 ENQUEUE 才广播 QUEUE_UPDATED。"
}
```
<!-- HANDOVER-END -->

