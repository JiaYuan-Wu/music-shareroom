---
task_id: T01
title: 后端工程骨架与房间 WebSocket 同步引擎
wave: 1
status: ARCHIVED
branch: feat/T01-core-room-sync
---

# [T01] 后端工程骨架与房间 WebSocket 同步引擎

## 1. 需求切片与防跑偏边界
- **核心目标**：初始化 Node.js + TypeScript 项目骨架与全部已获批 npm 依赖，实现 `src/shared/types.ts` 冻结模型及后端房间状态机、`ws` 实时同步引擎与基础 HTTP 服务（`/api/health`、`/api/rooms/:roomId`）。
- **严禁事项**：严禁在本任务中实现 QQ 音乐外部请求逻辑（留给 `T02`）或前端 React 页面（留给 `T03`）；严禁修改 `context/` 目录。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "vitest.config.ts",
    "src/shared/types.ts",
    "src/server/app.ts",
    "src/server/index.ts",
    "src/server/roomManager.ts",
    "src/server/wsHub.ts",
    "tests/roomManager.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run tests/roomManager.test.ts"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`createApp()`, `RoomManager`, `attachWsHub(server, roomManager)`，及 `npx.cmd vitest run tests/roomManager.test.ts`
- **测试案例**：
  - `TC-01`（正常主路径）：创建/获取房间 `main`，多端入队歌曲、播放/暂停/Seek/切歌，所有成员收到 `ROOM_SNAPSHOT` / `PLAYBACK_SYNC` / `QUEUE_UPDATED` 广播且基准时钟一致
  - `TC-02`（边界/空值）：空队列切歌、重复 `TRACK_ENDED`（幂等校验）、负数 Seek 位置自动钳位到 `0`
  - `TC-03`（异常容错）：非法 WS JSON 消息或未知指令返回 `ERROR`（`ERR_INVALID_PAYLOAD`），服务不崩溃

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：在沙盒内执行 `npm.cmd install` 与 `npx.cmd vitest run tests/roomManager.test.ts` 全部通过（0 failed），`GET /api/health` 返回 `200 { ok: true }`。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "vitest.config.ts",
    "src/shared/types.ts",
    "src/server/app.ts",
    "src/server/index.ts",
    "src/server/roomManager.ts",
    "src/server/wsHub.ts",
    "tests/roomManager.test.ts"
  ],
  "public_interface": "createApp(options?), RoomManager, normalizeRoomId, attachWsHub(server, roomManager), and frozen types in src/shared/types.ts",
  "mve_evidence": "npm.cmd install succeeded; npx.cmd tsc --noEmit exited 0; npx.cmd vitest run tests/roomManager.test.ts passed (5/5 tests: TC-01, TC-02, TC-03, HTTP /api/health & /api/rooms/:roomId, WS multi-client sync & error handling).",
  "blockers": "",
  "next_action": "Run orchestrate.ps1 collect T01 on main to verify and merge feat/T01-core-room-sync, then unlock downstream wave tasks.",
  "context_notes": "createApp(options?) supports optional extraRouter and registerRoutes(app, roomManager) for T04 mounting. Note that .gitignore does not yet ignore node_modules/ (kept untouched per T01 whitelist)."
}
```
<!-- HANDOVER-END -->
