---
task_id: T21
title: 修复实时歌词在文档流中被卡片遮挡无处展示的问题
wave: 1
status: READY
branch: fix/T21-lyrics-strip
---

# [T21] 修复实时歌词在文档流中被卡片遮挡无处展示的问题

## 1. 需求切片与防跑偏边界
- **核心目标**：将 `LyricsBackground` 从被 `z-10` 毛玻璃卡片完全遮住的 `fixed z-0` 底层，改为放在 `<main>` 与 `<footer>`（`PlayerBar`）之间的独立文档流歌词展示带（`shrink-0`、半透明微光质感、零重叠），无歌词或关闭“词”开关时自动折叠不占位。
- **严禁事项**：严禁破坏 `parseLrc` 与 `findActiveLyricIndex` 导出签名；严禁修改白名单外文件。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/client/App.tsx",
    "src/client/components/LyricsBackground.tsx"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client && npx.cmd vitest run`
- **测试案例**：
  - `TC-01`（正常主路径）：有歌词且开启显示时，歌词条独立展示在主内容区下方、播放栏上方，清晰可见且不与任何卡片/按钮重叠
  - `TC-02`（边界/空值）：无歌词或关闭开关时，安全返回 `null` 自动折叠
  - `TC-03`（异常容错）：全量 75 条测试 100% 通过

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npm.cmd run build:client && npx.cmd vitest run` 全部通过（0 failed）。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "PENDING",
  "mve_passed": false,
  "delivered_files": [],
  "public_interface": "",
  "mve_evidence": "",
  "blockers": "",
  "next_action": "",
  "context_notes": ""
}
```
<!-- HANDOVER-END -->
