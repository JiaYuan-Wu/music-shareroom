---
task_id: T13
title: 前端已播历史、音质音效、聊天弹幕、循环与持久化交互
wave: 2
status: ARCHIVED
branch: feat/T13-ui-history-chat-eq-persist
---

# [T13] 前端已播历史、音质音效、聊天弹幕、循环与持久化交互

## 1. 需求切片与防跑偏边界
- **核心目标**：升级前端交互：1) `localStorage` 持久化昵称、QQ/网易云 `sessionToken`、音质与音效预设；2) 队列面板拆分「待播队列」与「已播历史(200首)」并支持一键重新点歌；3) 播放栏支持顺序/单曲循环切换、空闲推荐续播开关、音质选择与 Web Audio EQ 音效预设；4) 新增轻量 `ChatPanel` 聊天框与可开关飘屏弹幕。
- **严禁事项**：严禁修改 `src/server/` 或 `src/shared/types.ts`；严禁在前端存储原始 Cookie。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [
    "T11"
  ],
  "whitelist": [
    "src/client/hooks/useRoomSync.ts",
    "src/client/hooks/useAudioEffects.ts",
    "src/client/components/PlayerBar.tsx",
    "src/client/components/QueuePanel.tsx",
    "src/client/components/ChatPanel.tsx",
    "src/client/App.tsx",
    "tests/clientSync.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run tests/clientSync.test.ts && npm.cmd run build:client"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client` 及 `npx.cmd vitest run tests/clientSync.test.ts`
- **测试案例**：
  - `TC-01`（正常主路径）：`buildStreamUrl` 支持附带 `quality` 参数（如 `?session=...&quality=sq`）；Web Audio EQ 预设映射表覆盖全部 5 种预设
  - `TC-02`（边界/空值）：默认 `standard` 音质或无 `sessionToken` 时 URL 拼接正确无多余符号
  - `TC-03`（异常容错）：原有 `computeTargetPositionSec` 与 `shouldSeekCorrection` 全绿通过

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run tests/clientSync.test.ts && npm.cmd run build:client` 均成功退出（退出码 0）。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/client/hooks/useRoomSync.ts",
    "src/client/hooks/useAudioEffects.ts",
    "src/client/components/PlayerBar.tsx",
    "src/client/components/QueuePanel.tsx",
    "src/client/components/ChatPanel.tsx",
    "src/client/App.tsx",
    "tests/clientSync.test.ts"
  ],
  "public_interface": "useRoomSync (history, playMode, autoRecommend, chatMessages, sendChat, setPlayMode, setAutoRecommend, requeueHistory), AUDIO_EFFECT_PRESETS & useAudioEffects, buildStreamUrl(track, sessions, quality?), QueuePanel (待播队列/已播历史+重新点歌), ChatPanel",
  "mve_evidence": "npx.cmd vitest run tests/clientSync.test.ts (9/9 passed); npm.cmd run build:client (built in 3.80s); npx.cmd tsc --noEmit (exit 0)",
  "blockers": "",
  "next_action": "orchestrate.ps1 collect T13",
  "context_notes": "前端昵称、qq_session_token、netease_session_token、音质(shareroom_audio_quality)、音效(shareroom_audio_effect)与弹幕开关(shareroom_danmaku_enabled)均已持久化到 localStorage；Web Audio API 在无 AudioContext 环境下安全降级。"
}
```
<!-- HANDOVER-END -->

