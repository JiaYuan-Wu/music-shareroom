---
task_id: T09
title: 前端接入网易云登录、个人歌单展示与点歌播放
wave: 2
status: ARCHIVED
branch: feat/T09-netease-web-ui
---

# [T09] 前端接入网易云登录、个人歌单展示与点歌播放

## 1. 需求切片与防跑偏边界
- **核心目标**：新增 `NeteaseAuthModal.tsx`（扫码 + Cookie 双模式），在 `App.tsx` 与 `SearchAndPlaylistPanel.tsx` 中增加独立的网易云登录态与“我的网易云歌单”Tab（与 QQ 音乐账号独立共存，互不覆盖），支持查看网易云歌单曲目并点歌入队；更新 `PlayerBar.tsx` 使 `track.source === 'netease'` 时从 `/api/netease/stream/:id` 拉流播放。
- **严禁事项**：严禁修改 `src/server/` 或 `src/shared/types.ts`；严禁破坏现有 QQ 音乐搜歌、歌单、收藏加歌交互。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [
    "T08"
  ],
  "whitelist": [
    "src/client/components/NeteaseAuthModal.tsx",
    "src/client/components/SearchAndPlaylistPanel.tsx",
    "src/client/components/PlayerBar.tsx",
    "src/client/App.tsx",
    "tests/clientSync.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run tests/clientSync.test.ts && npm.cmd run build:client"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client` 与 `npx.cmd vitest run tests/clientSync.test.ts`
- **测试案例**：
  - `TC-01`（正常主路径）：提取并测试音频流 URL 构建辅助函数，`source === 'qq'` 指向 `/api/qq/stream/:mid`，`source === 'netease'` 指向 `/api/netease/stream/:mid` 并附带对应平台 `session` 参数
  - `TC-02`（边界/空值）：无 `sessionToken` 或无 `currentItem` 时安全返回无 `?session=` 或 `null`
  - `TC-03`（异常容错）：原有 `computeTargetPositionSec` 与 `shouldSeekCorrection` 用例全部通过

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run tests/clientSync.test.ts` 与 `npm.cmd run build:client` 均成功退出（退出码 0）。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/client/components/NeteaseAuthModal.tsx",
    "src/client/components/SearchAndPlaylistPanel.tsx",
    "src/client/components/PlayerBar.tsx",
    "src/client/App.tsx",
    "tests/clientSync.test.ts"
  ],
  "public_interface": "NeteaseAuthModal 组件, SearchAndPlaylistPanel (新增 netease Tab), PlayerBar.buildStreamUrl(track, sessions)",
  "mve_evidence": "npx.cmd vitest run tests/clientSync.test.ts (6/6 passed); npm.cmd run build:client (vite build succeeded); npx.cmd tsc --noEmit (src/client 与 tests 无报错，仅 src/server/netease/adapter.ts 缺少 @neteasecloudmusicapienhanced/api 依赖)",
  "blockers": "",
  "next_action": "orchestrate.ps1 collect T09",
  "context_notes": "前端 QQ 与网易云登录态通过 qq_session_token / netease_session_token 分别存储在 sessionStorage 中独立共存；tsc --noEmit 仅报 src/server/netease/adapter.ts 缺少 @neteasecloudmusicapienhanced/api 类型声明（属服务端依赖，前端与测试零报错）。"
}
```
<!-- HANDOVER-END -->

