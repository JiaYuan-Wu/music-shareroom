---
task_id: T12
title: 服务端会话持久化、音质切换与 QQ 推荐歌单接口
wave: 2
status: WAITING
branch: feat/T12-session-persist-quality-recommend
---

# [T12] 服务端会话持久化、音质切换与 QQ 推荐歌单接口

## 1. 需求切片与防跑偏边界
- **核心目标**：为 QQ 音乐与网易云 `SessionStore` 增加本地 `.data/` 文件持久化（重启服务不掉登录态，测试环境隔离）；为 `/api/qq/stream/:mid` 与 `/api/netease/stream/:id` 增加 `?quality=standard|hq|sq` 音质选择与自动降级；新增 `GET /api/qq/recommend` 获取 QQ 音乐推荐/猜你喜欢曲目。
- **严禁事项**：严禁修改 `src/shared/types.ts`、`src/server/app.ts` 或 `src/client/`；严禁把真实会话文件写入非 `.data/` 目录。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [
    "T11"
  ],
  "whitelist": [
    "src/server/qqmusic/types.ts",
    "src/server/qqmusic/sessionStore.ts",
    "src/server/qqmusic/adapter.ts",
    "src/server/qqmusic/mockAdapter.ts",
    "src/server/qqmusic/router.ts",
    "src/server/netease/types.ts",
    "src/server/netease/sessionStore.ts",
    "src/server/netease/adapter.ts",
    "src/server/netease/mockAdapter.ts",
    "src/server/netease/router.ts",
    "tests/qqmusic.test.ts",
    "tests/netease.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run tests/qqmusic.test.ts tests/netease.test.ts"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`GET /api/qq/recommend`、`?quality=standard|hq|sq` 及 `SessionStore` 持久化构造参数
- **测试案例**：
  - `TC-01`（正常主路径）：`SessionStore` 写入临时文件后重建实例可恢复 `sessionToken` 与 `getLatestActiveSession()`；`GET /api/qq/recommend` 返回标准 `Track[]`；`/stream/:mid?quality=sq` 正常解析或优雅降级
  - `TC-02`（边界/空值）：非法 `quality` 参数安全回落到 `'standard'`
  - `TC-03`（异常容错）：推荐接口上游异常时优雅降级返回兜底推荐或明确错误而不崩溃

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run tests/qqmusic.test.ts tests/netease.test.ts` 与 `npx.cmd tsc --noEmit` 全部通过（0 failed）。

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
