---
task_id: T10
title: 挂载网易云路由与双平台全量端到端回归测试
wave: 3
status: ARCHIVED
branch: feat/T10-netease-e2e
---

# [T10] 挂载网易云路由与双平台全量端到端回归测试

## 1. 需求切片与防跑偏边界
- **核心目标**：在 `src/server/app.ts` 挂载 `/api/netease` 路由（`createNeteaseRouter`），并在 `tests/e2e.test.ts` 补充网易云登录、拉取歌单、点歌入队同步与 `/api/netease/stream/:id` 端到端测试。
- **严禁事项**：严禁修改 `T08`/`T09` 内部实现。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [
    "T08",
    "T09"
  ],
  "whitelist": [
    "src/server/app.ts",
    "src/server/wsHub.ts",
    "src/server/roomManager.ts",
    "tests/e2e.test.ts"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client && npx.cmd vitest run`
- **测试案例**：
  - `TC-01`（正常主路径）：网易云 Cookie 登录 → 拉取歌单与曲目 → 通过 WS `ENQUEUE` 点歌入队 → 双端同步收到且 `/api/netease/stream/:id` 返回 200 音频流
  - `TC-02`（边界/空值）：未授权 `/api/netease/playlists` 返回 `401 ERR_NETEASE_AUTH_REQUIRED`
  - `TC-03`（异常容错）：原有 QQ 音乐与房间同步 E2E 用例全部通过

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npm.cmd run build:client && npx.cmd vitest run` 全量测试 100% 通过。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/server/app.ts",
    "src/server/wsHub.ts",
    "src/server/roomManager.ts",
    "tests/e2e.test.ts"
  ],
  "public_interface": "CreateAppOptions.neteaseOptions?: NeteaseRouterOptions；app.use('/api/netease', createNeteaseRouter(options.neteaseOptions))；wsHub.isValidTrack 支持 source='netease'；RoomManager 默认 resolvePlayUrl 根据 track.source 路由至 /api/netease/stream/:mid 或 /api/qq/stream/:mid。",
  "mve_evidence": "npm.cmd run build:client && npx.cmd vitest run && npx.cmd tsc --noEmit 全量通过（5 个测试文件、47 个测试用例 100% 通过，包含 qqmusic 20、netease 11、e2e 5、clientSync 6、roomManager 5）。",
  "blockers": "",
  "next_action": "主会话执行 orchestrate.ps1 collect T10 完成硬校验合并与归档。",
  "context_notes": "1) src/server/netease/router.ts 导出的选项类型名为 NeteaseRouterOptions；2) worktree 初始缺少 @neteasecloudmusicapienhanced/api，已按 package-lock.json 补齐依赖（未改动 package.json/package-lock.json）；3) wsHub.ts isValidTrack 与 roomManager.ts 默认 resolvePlayUrl 已补充对 source='netease' 的支持。"
}
```
<!-- HANDOVER-END -->

