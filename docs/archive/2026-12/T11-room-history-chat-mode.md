---
task_id: T11
title: 房间状态机扩展（200首已播历史、循环模式、聊天弹幕、推荐续播钩子）
wave: 1
status: ARCHIVED
branch: feat/T11-room-history-chat-mode
---

# [T11] 房间状态机扩展（200首已播历史、循环模式、聊天弹幕、推荐续播钩子）

## 1. 需求切片与防跑偏边界
- **核心目标**：扩展 `src/shared/types.ts`、`src/server/roomManager.ts` 与 `src/server/wsHub.ts`，支持 200 首已播历史记录（含重新点歌）、`sequence` / `single_loop` 播放模式、房间聊天/弹幕消息（保留最近 50 条）、`autoRecommend` 开关及空闲自动推荐续播回调。
- **严禁事项**：严禁修改 `src/server/app.ts`、`src/server/qqmusic/`、`src/server/netease/` 或 `src/client/`；严禁修改 `context/`。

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
- **对外接口/命令**：`RoomManager` 新方法（`requeueHistory`, `setPlayMode`, `setAutoRecommend`, `addChatMessage`, `setRecommendProvider`）及 `npx.cmd vitest run tests/roomManager.test.ts`
- **测试案例**：
  - `TC-01`（正常主路径）：歌曲播完或切歌进入 `history`（最多保留 200 首），`requeueHistory` 重新入队；`single_loop` 模式下 `TRACK_ENDED` 从 0 秒重播当前曲目；`SEND_CHAT` 广播 `CHAT_MESSAGE`
  - `TC-02`（边界/空值）：超过 200 首历史时自动截断保留最新 200 条；空聊天内容返回 `ERR_INVALID_PAYLOAD`
  - `TC-03`（异常容错）：队列播空且开启 `autoRecommend` 时触发推荐回调自动续播；推荐回调失败不崩溃，安全回到 `idle`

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
  "public_interface": "PlayMode, AudioQuality, AudioEffectPreset, ChatMessage; RoomManager.requeueHistory/setPlayMode/setAutoRecommend/addChatMessage/setRecommendProvider/onSnapshot; WS SEND_CHAT/SET_PLAY_MODE/SET_AUTO_RECOMMEND/REQUEUE_HISTORY/CHAT_MESSAGE",
  "mve_evidence": "npx.cmd vitest run tests/roomManager.test.ts (8 passed, 0 failed) & npx.cmd tsc --noEmit (exit code 0)",
  "blockers": "",
  "next_action": "Run orchestrate.ps1 collect T11",
  "context_notes": "RoomManager emits snapshot updates via onSnapshot listener when async recommendProvider resolves, allowing wsHub to broadcast ROOM_SNAPSHOT without tight coupling."
}
```
<!-- HANDOVER-END -->
