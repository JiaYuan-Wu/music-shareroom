---
task_id: T20
title: 页面布局与组件视觉高级感美化（零重叠响应式排版）
wave: 1
status: READY
branch: feat/T20-premium-ui-polish
---

# [T20] 页面布局与组件视觉高级感美化（零重叠响应式排版）

## 1. 需求切片与防跑偏边界
- **核心目标**：全面升级前端视觉质感与空间布局：1) 引入动态封面氛围光晕、黑胶旋转唱片动效、毛玻璃卡片层级与自定义渐变滑块；2) 采用严格的 Flexbox/Grid 空间分配（`h-dvh flex flex-col` + `min-h-0` 独立滚动区），确保顶栏、主内容双栏/三区、聊天框、底部歌词背景与 `PlayerBar` **在桌面端与手机端均严禁任何组件重叠或遮挡**。
- **严禁事项**：严禁修改任何业务逻辑、API 路径、WebSocket 事件或 `src/server/`、`src/shared/`、`tests/`、`context/`；严禁破坏现有导出函数签名（`buildStreamUrl`、`clampVolume`、`parseLrc`、`findActiveLyricIndex`）。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "index.html",
    "src/client/index.css",
    "src/client/App.tsx",
    "src/client/components/PlayerBar.tsx",
    "src/client/components/QueuePanel.tsx",
    "src/client/components/SearchAndPlaylistPanel.tsx",
    "src/client/components/ChatPanel.tsx",
    "src/client/components/LyricsBackground.tsx"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client && npx.cmd vitest run`
- **测试案例**：
  - `TC-01`（正常主路径）：生产构建成功，桌面端双栏与移动端 Tab 布局清晰、卡片间距分明、黑胶封面动效与渐变控件正常渲染
  - `TC-02`（边界/空值）：无封面/无歌词/小屏手机宽度（375px）下组件不溢出、不重叠
  - `TC-03`（异常容错）：全量 75 条现有测试 100% 通过

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npm.cmd run build:client && npx.cmd vitest run && npx.cmd tsc --noEmit` 全部通过（0 failed）。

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
