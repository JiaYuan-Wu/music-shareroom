---
task_id: T16
title: 前端推荐续播列表展示与音量控制拖拽条
wave: 2
status: ARCHIVED
branch: feat/T16-recommend-list-and-volume-ui
---

# [T16] 前端推荐续播列表展示与音量控制拖拽条

## 1. 需求切片与防跑偏边界
- **核心目标**：1) 在 `QueuePanel.tsx` 的「待播队列（用户点歌优先）」下方展示「推荐续播列表（20首）」，支持立即播放、移除与换一批；2) 在 `PlayerBar.tsx` 新增音量控制拖拽条（0%~100% + 静音按钮，`localStorage` 持久化）；3) 在 `useRoomSync.ts` 与 `App.tsx` 打通对应状态与事件。
- **严禁事项**：严禁修改 `src/server/` 或 `src/shared/types.ts`。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [
    "T15"
  ],
  "whitelist": [
    "src/client/hooks/useRoomSync.ts",
    "src/client/components/QueuePanel.tsx",
    "src/client/components/PlayerBar.tsx",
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
  - `TC-01`（正常主路径）：音量钳位辅助函数 `clampVolume` 正确限制在 `[0, 1]` 范围
  - `TC-02`（边界/空值）：NaN 或负数/超 1 值安全回落
  - `TC-03`（异常容错）：原有同步与流 URL 测试全绿通过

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
    "src/client/components/QueuePanel.tsx",
    "src/client/components/PlayerBar.tsx",
    "src/client/App.tsx",
    "tests/clientSync.test.ts"
  ],
  "public_interface": "useRoomSync 导出 recommendQueue/playRecommendItem/removeRecommendItem/refreshRecommend；QueuePanel 展示待播队列与推荐续播列表（换一批/立即播放/移除）；PlayerBar 导出 clampVolume 并提供音量拖拽条、静音按钮与 localStorage 持久化（shareroom_volume, shareroom_muted）",
  "mve_evidence": "npx.cmd vitest run tests/clientSync.test.ts (11/11 passed) && npm.cmd run build:client (vite build succeeded) && npx.cmd tsc --noEmit (exit 0)",
  "blockers": "",
  "next_action": "主会话执行 orchestrate.ps1 collect T16 校验并合回 main",
  "context_notes": "PlayerBar 音量控制同步到 audio.volume 与 audio.muted，并在拖至 0 时自动静音、从静音拖大时自动取消静音"
}
```
<!-- HANDOVER-END -->

