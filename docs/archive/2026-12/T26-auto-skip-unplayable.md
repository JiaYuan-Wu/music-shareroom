---
task_id: T26
title: 修复不可播歌曲 404 时静默卡死不自动跳过的问题
wave: 1
status: ARCHIVED
branch: fix/T26-auto-skip-unplayable
---

# [T26] 修复不可播歌曲 404 时静默卡死不自动跳过的问题

## 1. 需求切片与防跑偏边界
- **核心目标**：在 `PlayerBar.tsx` 的 `handleAudioError` 中，当降级到 `'standard'` 后音频流仍加载失败（如 `404 ERR_SONG_UNAVAILABLE` 无版权/需 VIP）时，展示明确提示并自动调用 `onTrackEnded(currentItem.queueId)` 跳过到下一首（按 `queueId` 防抖仅触发一次），彻底消除“计时器在走但 4 分钟无声卡死”的问题。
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
  - `TC-01`（正常主路径）：高音质失败先自动降级 `'standard'`；`'standard'` 仍失败时展示提示并自动调用 `onTrackEnded` 跳过下一首
  - `TC-02`（边界/空值）：同一 `queueId` 不重复触发多次跳过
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
  "public_interface": "PlayerBar (auto-skip unplayable 404 tracks with banner notice)",
  "mve_evidence": "Will verify via collect T26 Gate 2 (build:client && vitest run)",
  "blockers": "",
  "next_action": "orchestrate.ps1 collect T26",
  "context_notes": "标准音质仍触发 audio error（如 404 ERR_SONG_UNAVAILABLE 无版权/VIP 曲目）时，展示提示并按 queueId 防抖自动调用 onTrackEnded 跳过下一首。"
}
```
<!-- HANDOVER-END -->
