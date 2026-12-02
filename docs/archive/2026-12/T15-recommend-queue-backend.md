---
task_id: T15
title: 后端 20 首推荐续播队列与点歌优先调度
wave: 1
status: ARCHIVED
branch: feat/T15-recommend-queue-backend
---

# [T15] 后端 20 首推荐续播队列与点歌优先调度

## 1. 需求切片与防跑偏边界
- **核心目标**：扩展 `src/shared/types.ts`、`src/server/roomManager.ts` 与 `src/server/wsHub.ts`，维护最多 20 首的 `recommendQueue` 并自动补齐；`NEXT` / `TRACK_ENDED` 严格优先播放用户点歌队列 `queue`，仅当 `queue` 为空时消费 `recommendQueue`；支持 `PLAY_RECOMMEND_ITEM`、`REMOVE_RECOMMEND_ITEM`、`REFRESH_RECOMMEND`。
- **严禁事项**：严禁修改 `src/server/app.ts` 或 `src/client/`；严禁修改 `context/`。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/shared/types.ts",
    "src/server/roomManager.ts",
    "src/server/wsHub.ts",
    "tests/roomManager.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run tests/roomManager.test.ts"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`RoomManager.setRecommendBatchProvider`、`ensureRecommendQueue`、`playRecommendItem`、`removeRecommendItem`、`refreshRecommendQueue`
- **测试案例**：
  - `TC-01`（正常主路径）：`ensureRecommendQueue` 自动补齐 `recommendQueue` 至 20 首；用户点歌入 `queue` 后，`NEXT` 优先播放 `queue` 而非 `recommendQueue`；`queue` 为空时 `NEXT` 顺延播放 `recommendQueue` 首曲并自动补齐回 20 首
  - `TC-02`（边界/空值）：`PLAY_RECOMMEND_ITEM` 立即播放指定推荐曲目；`REMOVE_RECOMMEND_ITEM` 移除后自动补齐
  - `TC-03`（异常容错）：推荐回调异常或返回空数组时不崩溃

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run tests/roomManager.test.ts` 与 `npx.cmd tsc --noEmit` 全部通过（0 failed）。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/shared/types.ts",
    "src/server/roomManager.ts",
    "src/server/wsHub.ts",
    "tests/roomManager.test.ts"
  ],
  "public_interface": "RECOMMEND_QUEUE_TARGET=20; RoomManager.setRecommendBatchProvider / ensureRecommendQueue / playRecommendItem / removeRecommendItem / refreshRecommendQueue; WsClientMessage PLAY_RECOMMEND_ITEM / REMOVE_RECOMMEND_ITEM / REFRESH_RECOMMEND; RoomSnapshot.recommendQueue; QueueItem.isRecommended",
  "mve_evidence": "npx.cmd vitest run tests/roomManager.test.ts (11 passed, 0 failed) & npx.cmd tsc --noEmit (exit code 0)",
  "blockers": "",
  "next_action": "主会话执行 orchestrate.ps1 collect T15 合并并归档",
  "context_notes": "RoomManager 保留了 setRecommendProvider 与 triggerAutoRecommend 以向后兼容既有单曲推荐测试，同时新增独立的 recommendBatchProvider 与 pendingBatchRecommendRooms 并发锁维护 20 首 recommendQueue。"
}
```
<!-- HANDOVER-END -->
