---
task_id: T03
title: 响应式前端播放器与点歌歌单交互界面
wave: 2
status: WAITING
branch: feat/T03-responsive-web-ui
---

# [T03] 响应式前端播放器与点歌歌单交互界面

## 1. 需求切片与防跑偏边界
- **核心目标**：基于 React + Vite + Tailwind 实现手机端与电脑端自适应的共享听歌房界面，支持固定网址 `/` 与 `/room/:id` 路由、WebSocket 进度时钟对齐、移动端自动播放解锁浮层、搜索点歌、QQ 扫码/Cookie 登录与个人收藏歌单点歌。
- **严禁事项**：严禁修改 `src/server/` 或 `src/shared/types.ts`；严禁在前端持久化或明文打印用户敏感 Cookie。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [
    "T01"
  ],
  "whitelist": [
    "index.html",
    "vite.config.ts",
    "postcss.config.js",
    "tailwind.config.js",
    "src/client/main.tsx",
    "src/client/App.tsx",
    "src/client/index.css",
    "src/client/hooks/useRoomSync.ts",
    "src/client/components/PlayerBar.tsx",
    "src/client/components/QueuePanel.tsx",
    "src/client/components/SearchAndPlaylistPanel.tsx",
    "src/client/components/QQAuthModal.tsx",
    "tests/clientSync.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run tests/clientSync.test.ts && npm.cmd run build:client"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client`（构建产物至 `dist/client`）及 `npx.cmd vitest run tests/clientSync.test.ts`
- **测试案例**：
  - `TC-01`（正常主路径）：客户端时钟同步计算函数在播放/暂停状态下准确计算目标播放进度（含网络延迟补偿）
  - `TC-02`（边界/空值）：空闲状态（`currentItem === null`）或未知时长（`durationSec === 0`）下进度计算安全返回 `0` 不产生 `NaN`
  - `TC-03`（异常容错）：进度偏差超过 2 秒触发 Seek 校准判断，微小偏差（≤ 2 秒）保持平滑播放不频繁抖动

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run tests/clientSync.test.ts` 与 `npm.cmd run build:client` 均成功退出（退出码 0），生成 `dist/client/index.html`。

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
