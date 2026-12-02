---
task_id: T24
title: 修复正在播放无声与切换音质无声问题
wave: 1
status: ARCHIVED
branch: fix/T24-audio-no-sound
---

# [T24] 修复正在播放无声与切换音质无声问题

## 1. 需求切片与防跑偏边界
- **核心目标**：1) 修复 `useAudioEffects.ts` 在页面挂载且 `preset === 'flat'` 时提前调用 `createMediaElementSource` 劫持 `<audio>` 导致 `AudioContext` 处于 `suspended` 从而“正在播放却无声”的问题；2) 修复 `PlayerBar.tsx` 切换音质更换 `src` 时 `AbortError`、未等 `loadedmetadata` 即 Seek 失效以及高音质流失败无自动降级导致的无声问题。
- **严禁事项**：严禁破坏 `buildStreamUrl`、`clampVolume`、`AUDIO_EFFECT_PRESETS` 导出签名；严禁修改白名单外文件。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/client/hooks/useAudioEffects.ts",
    "src/client/components/PlayerBar.tsx"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client && npx.cmd vitest run`
- **测试案例**：
  - `TC-01`（正常主路径）：默认 `flat` 音效下不提前劫持 `<audio>`，`preset !== 'flat'` 时懒挂载并在 `play`/`playing`/`pointerdown` 自动恢复 `AudioContext`；切换音质时在 `loadedmetadata`/`canplay` 后准确续播与 Seek
  - `TC-02`（边界/空值）：高音质流加载失败时自动回落 `'standard'` 音质继续播放
  - `TC-03`（异常容错）：全量 79 条测试 100% 通过

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npm.cmd run build:client && npx.cmd vitest run && npx.cmd tsc --noEmit` 全部通过（0 failed）。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/client/hooks/useAudioEffects.ts",
    "src/client/components/PlayerBar.tsx"
  ],
  "public_interface": "useAudioEffects, PlayerBar (with quality fallback & AudioContext auto-resume)",
  "mve_evidence": "npm.cmd run build:client && npx.cmd vitest run (79/79 passed) && npx.cmd tsc --noEmit (0 errors)",
  "blockers": "",
  "next_action": "orchestrate.ps1 collect T24",
  "context_notes": "默认原声不提前挂载 AudioContext 避免未交互前挂起无声；切音质在 loadedmetadata/canplay 后定位续播，高音质失败自动降级 standard。"
}
```
<!-- HANDOVER-END -->
