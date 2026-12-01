---
task_id: T02
title: QQ音乐接口适配层（搜索/扫码Cookie登录/歌单/流代理）
wave: 2
status: ARCHIVED
branch: feat/T02-qqmusic-adapter
---

# [T02] QQ音乐接口适配层（搜索/扫码Cookie登录/歌单/流代理）

## 1. 需求切片与防跑偏边界
- **核心目标**：实现 `src/server/qqmusic/` 适配层，提供搜索、QQ 二维码扫码登录轮询、Cookie 授权解析、个人收藏歌单及歌单曲目拉取、音频流代理/解析能力，并内置可离线测试的 Mock 适配器和 Express Router。
- **严禁事项**：严禁修改 `src/server/app.ts`、`src/server/index.ts` 或 `src/shared/types.ts`（路由挂载由 `T04` 完成）；严禁将原始 Cookie 明文返回给前端或写入日志。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [
    "T01"
  ],
  "whitelist": [
    "src/server/qqmusic/types.ts",
    "src/server/qqmusic/sessionStore.ts",
    "src/server/qqmusic/adapter.ts",
    "src/server/qqmusic/mockAdapter.ts",
    "src/server/qqmusic/router.ts",
    "tests/qqmusic.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run tests/qqmusic.test.ts"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`createQQMusicRouter(adapter?)`, `QQMusicAdapter`, `MockQQMusicAdapter`, `SessionStore`
- **测试案例**：
  - `TC-01`（正常主路径）：搜索歌曲返回标准 `Track[]`；扫码/Cookie 登录生成 `sessionToken` 并脱敏返回 `QQAuthStatus`；拉取个人收藏歌单及歌单内曲目
  - `TC-02`（边界/空值）：空搜索词返回 `ERR_INVALID_PAYLOAD`；未传 `X-QQ-Session` 访问 `/playlists` 返回 `ERR_QQ_AUTH_REQUIRED`
  - `TC-03`（异常容错）：Cookie 缺少 `uin`/`qqmusic_key` 返回 `400 ERR_INVALID_PAYLOAD`；不可播曲目返回 `ERR_SONG_UNAVAILABLE` 且不暴露敏感凭证

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run tests/qqmusic.test.ts` 全绿通过，覆盖搜索、扫码状态流转、Cookie 解析脱敏、歌单拉取与异常错误码。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/server/qqmusic/types.ts",
    "src/server/qqmusic/sessionStore.ts",
    "src/server/qqmusic/adapter.ts",
    "src/server/qqmusic/mockAdapter.ts",
    "src/server/qqmusic/router.ts",
    "tests/qqmusic.test.ts"
  ],
  "public_interface": "createQQMusicRouter(options?), QQMusicAdapter, MockQQMusicAdapter, SessionStore, QQMusicError, IQQMusicAdapter",
  "mve_evidence": "npx.cmd vitest run tests/qqmusic.test.ts (10 passed) & npx.cmd tsc --noEmit (exit 0)",
  "blockers": "",
  "next_action": "主会话执行 collect T02 合并归档，随后解锁/推进 T04 挂载 /api/qq 路由",
  "context_notes": "createQQMusicRouter 默认在 NODE_ENV=test 或 QQ_MOCK_MODE=1 时启用 MockQQMusicAdapter；/stream/:mid 支持 X-QQ-Session 或 ?session= 并自动回落 sessionStore.getLatestActiveSession()；Express v5 中 req.params 字段类型为 string | string[]，需做 typeof === 'string' 校验。"
}
```
<!-- HANDOVER-END -->

