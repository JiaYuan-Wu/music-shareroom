---
task_id: T18
title: 双平台实时歌词接口与底部半透明背景歌词
wave: 1
status: ARCHIVED
branch: feat/T18-realtime-lyrics-bg
---

# [T18] 双平台实时歌词接口与底部半透明背景歌词

## 1. 需求切片与防跑偏边界
- **核心目标**：1) 在 QQ 音乐与网易云适配层及路由新增 `GET /api/qq/lyric/:mid` 与 `GET /api/netease/lyric/:id`（含 Mock 支持）；2) 前端新增 LRC 解析与时间轴同步匹配，在程序底部渲染半透明、不遮挡点击（`pointer-events-none`）的实时歌词背景层，并在 `PlayerBar` 提供开关。
- **严禁事项**：严禁修改 `src/server/app.ts`、`src/server/roomManager.ts`、`src/server/wsHub.ts` 或 `context/`。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/server/qqmusic/types.ts",
    "src/server/qqmusic/adapter.ts",
    "src/server/qqmusic/mockAdapter.ts",
    "src/server/qqmusic/router.ts",
    "src/server/netease/types.ts",
    "src/server/netease/adapter.ts",
    "src/server/netease/mockAdapter.ts",
    "src/server/netease/router.ts",
    "src/client/components/LyricsBackground.tsx",
    "src/client/components/PlayerBar.tsx",
    "src/client/App.tsx",
    "tests/qqmusic.test.ts",
    "tests/netease.test.ts",
    "tests/clientSync.test.ts"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`GET /api/qq/lyric/:mid`、`GET /api/netease/lyric/:id`、`parseLrc`、`findActiveLyricIndex`
- **测试案例**：
  - `TC-01`（正常主路径）：QQ/网易云歌词接口返回标准 `{ ok: true, data: { lrc } }`；`parseLrc` 正确解析 `[mm:ss.xx]` 时间戳并排序，`findActiveLyricIndex` 精准匹配当前播放行
  - `TC-02`（边界/空值）：无歌词或纯音乐时安全返回空数组，不报错不遮挡界面
  - `TC-03`（异常容错）：上游歌词接口异常时优雅降级返回 `{ ok: true, data: { lrc: '' } }`，不影响播放

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npm.cmd run build:client && npx.cmd vitest run` 全部通过（0 failed）。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/server/qqmusic/types.ts",
    "src/server/qqmusic/adapter.ts",
    "src/server/qqmusic/mockAdapter.ts",
    "src/server/qqmusic/router.ts",
    "src/server/netease/types.ts",
    "src/server/netease/adapter.ts",
    "src/server/netease/mockAdapter.ts",
    "src/server/netease/router.ts",
    "src/client/components/LyricsBackground.tsx",
    "src/client/components/PlayerBar.tsx",
    "src/client/App.tsx",
    "tests/qqmusic.test.ts",
    "tests/netease.test.ts",
    "tests/clientSync.test.ts"
  ],
  "public_interface": "GET /api/qq/lyric/:mid, GET /api/netease/lyric/:id, parseLrc(lrcText), findActiveLyricIndex(lines, currentSec), LyricsBackground",
  "mve_evidence": "npm.cmd run build:client && npx.cmd vitest run && npx.cmd tsc --noEmit 全部通过：5 个测试文件共 71 个用例全部通过（0 failed），客户端构建与 TypeScript 类型检查均通过。",
  "blockers": "",
  "next_action": "主会话执行 orchestrate.ps1 collect T18 完成校验与合入 main 分支。",
  "context_notes": "QQ 与网易云歌词接口在上游异常时均优雅降级返回空字符串，前端通过 localStorage key shareroom_lyrics_enabled 持久化歌词开关状态（默认开启）。"
}
```
<!-- HANDOVER-END -->
