---
task_id: T08
title: 网易云音乐接口适配层（扫码/Cookie登录、歌单、音频流代理）
wave: 1
status: ARCHIVED
branch: feat/T08-netease-adapter
---

# [T08] 网易云音乐接口适配层（扫码/Cookie登录、歌单、音频流代理）

## 1. 需求切片与防跑偏边界
- **核心目标**：在 `package.json` 引入已获批依赖 `@neteasecloudmusicapienhanced/api`，扩展 `src/shared/types.ts`（`Track.source` 支持 `'netease'`、新增 `NeteaseAuthStatus` 与 `ERR_NETEASE_AUTH_REQUIRED`/`ERR_NETEASE_AUTH_EXPIRED`），并实现 `src/server/netease/` 适配层（真实适配器 + 离线 Mock 适配器 + 内存会话存储 + Express 路由）。
- **严禁事项**：严禁修改 `src/server/app.ts`、`src/server/qqmusic/` 或 `src/client/`；严禁将原始网易云 Cookie（如 `MUSIC_U`）明文返回前端或写入日志。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "package.json",
    "package-lock.json",
    "src/shared/types.ts",
    "src/server/netease/types.ts",
    "src/server/netease/sessionStore.ts",
    "src/server/netease/adapter.ts",
    "src/server/netease/mockAdapter.ts",
    "src/server/netease/router.ts",
    "tests/netease.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run tests/netease.test.ts"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`createNeteaseRouter(options?)`, `NeteaseMusicAdapter`, `MockNeteaseMusicAdapter`, `NeteaseSessionStore`
- **测试案例**：
  - `TC-01`（正常主路径）：扫码流转与 Cookie 登录生成 `sessionToken` 并脱敏返回 `NeteaseAuthStatus`；拉取个人歌单及歌单内曲目（`source: 'netease'`）；`/stream/:id` 返回音频流（支持 `?session=` 与回落会话）
  - `TC-02`（边界/空值）：未传 `X-Netease-Session` 访问 `/playlists` 返回 `401 ERR_NETEASE_AUTH_REQUIRED`；空歌单 ID 返回 `400 ERR_INVALID_PAYLOAD`
  - `TC-03`（异常容错）：Cookie 缺少 `MUSIC_U` 返回 `400 ERR_INVALID_PAYLOAD`；不可播曲目返回 `404 ERR_SONG_UNAVAILABLE`

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run tests/netease.test.ts` 与 `npx.cmd tsc --noEmit` 全部通过（0 failed）。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "package.json",
    "package-lock.json",
    "src/shared/types.ts",
    "src/server/netease/types.ts",
    "src/server/netease/sessionStore.ts",
    "src/server/netease/adapter.ts",
    "src/server/netease/mockAdapter.ts",
    "src/server/netease/router.ts",
    "tests/netease.test.ts"
  ],
  "public_interface": "createNeteaseRouter(options?), NeteaseMusicAdapter, MockNeteaseMusicAdapter, NeteaseSessionStore, NeteaseAuthStatus",
  "mve_evidence": "npx.cmd vitest run tests/netease.test.ts -> 11 passed (0 failed); npx.cmd tsc --noEmit -> exit 0",
  "blockers": "",
  "next_action": "执行 orchestrate.ps1 collect T08 校验合并并归档，随后推进 T09/T10 挂载 /api/netease 路由与前端切换",
  "context_notes": "@neteasecloudmusicapienhanced/api 的 interface.d.ts 中 SoundQualityType 为 const enum，在 isolatedModules: true 下通过局部 NeteaseApiClient 接口封装可避免跨模块 const enum 编译报错并便于单测注入。"
}
```
<!-- HANDOVER-END -->
