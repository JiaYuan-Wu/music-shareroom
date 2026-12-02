---
task_id: T25
title: 修复高音质 NotSupportedError 误判为自动播放拦截导致无声
wave: 1
status: ARCHIVED
branch: fix/T25-notsupported-fallback
---

# [T25] 修复高音质 NotSupportedError 误判为自动播放拦截导致无声

## 1. 需求切片与防跑偏边界
- **核心目标**：在 `PlayerBar.tsx` 中，当 `audio.play()` 因高音质编码不被浏览器支持抛出 `NotSupportedError` 时，自动触发降级回落 `'standard'` 音质（而非误判为 `autoplayBlocked` 弹出“点击同步收听”死循环）；同时在 `handleUnlockAutoplay` 中补充 `audio.error` / 空源重载兜底。
- **严禁事项**：严禁修改白名单外文件或破坏 `buildStreamUrl` / `clampVolume` 签名。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/client/components/PlayerBar.tsx"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client && npx.cmd vitest run`
- **测试案例**：
  - `TC-01`（正常主路径）：`NotSupportedError` 时自动回落 `standard`；`NotAllowedError` 时显示解锁按钮并在点击后顺利出声
  - `TC-02`（边界/空值）：`handleUnlockAutoplay` 遇到 `audio.error` 时自动 `load()` 重试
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
    "src/client/components/PlayerBar.tsx"
  ],
  "public_interface": "PlayerBar (with NotSupportedError auto-fallback to standard quality)",
  "mve_evidence": "npm.cmd run build:client && npx.cmd vitest run (79/79 passed) && npx.cmd tsc --noEmit (0 errors)",
  "blockers": "",
  "next_action": "orchestrate.ps1 collect T25",
  "context_notes": "高音质返回 audio/x-ogg 等浏览器不支持格式抛出 NotSupportedError 时，不再误判为 autoplayBlocked，直接自动回落 standard 音质。"
}
```
<!-- HANDOVER-END -->
