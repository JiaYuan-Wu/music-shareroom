---
task_id: T22
title: 服务端待播队列与当前曲目持久化（防重启丢失）
wave: 1
status: ARCHIVED
branch: fix/T22-queue-persist
---

# [T22] 服务端待播队列与当前曲目持久化（防重启丢失）

## 1. 需求切片与防跑偏边界
- **核心目标**：在 `RoomManager` 中扩展持久化能力，将各房间的 `queue`（待播队列）、`currentItem`（正在播放的曲目，恢复后置为 `paused` 或保留位置等待继续）以及 `playMode`、`autoRecommend` 一并安全持久化到 `.data/room_state.json`（或与 `history` 同目录/同文件，保留 `historyPersistPath` 向后兼容），防止服务重启后丢失待播队列。
- **严禁事项**：严禁修改 `src/client/`、`src/shared/types.ts`、`src/server/app.ts` 或 `context/`。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/server/roomManager.ts",
    "tests/roomManager.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run tests/roomManager.test.ts"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`RoomManager(options?: { historyPersistPath?: string | null; statePersistPath?: string | null })`
- **测试案例**：
  - `TC-01`（正常主路径）：入队多首歌曲、切换 `playMode` 后，新建 `RoomManager` 实例传入相同 `statePersistPath` 可完整恢复 `currentItem`、`queue`、`playMode`、`autoRecommend`
  - `TC-02`（边界/空值）：状态文件不存在或损坏时安全初始化为空队列
  - `TC-03`（异常容错）：原有 `tests/roomManager.test.ts` 13 条用例全部通过

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run tests/roomManager.test.ts && npx.cmd tsc --noEmit` 全部通过（0 failed）。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/server/roomManager.ts",
    "tests/roomManager.test.ts"
  ],
  "public_interface": "RoomManager(options?: { historyPersistPath?: string | null; statePersistPath?: string | null })",
  "mve_evidence": "npx.cmd vitest run tests/roomManager.test.ts (15/15 passed) && npx.cmd tsc --noEmit (exit code 0)",
  "blockers": "",
  "next_action": "主会话运行 orchestrate.ps1 collect T22 合并并归档",
  "context_notes": "RoomManager 新增 statePersistPath 持久化 queue/currentItem/playUrl/positionSec/playMode/autoRecommend（默认 .data/room_state.json，NODE_ENV=test 时默认 null），恢复非空 currentItem 时将 status 置为 paused 等待用户继续。"
}
```
<!-- HANDOVER-END -->
