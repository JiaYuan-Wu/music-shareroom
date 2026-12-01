---
task_id: T14
title: 三期集成挂载、空闲推荐续播联调与全量端到端测试
wave: 3
status: ARCHIVED
branch: feat/T14-phase3-integration-e2e
---

# [T14] 三期集成挂载、空闲推荐续播联调与全量端到端测试

## 1. 需求切片与防跑偏边界
- **核心目标**：在 `src/server/app.ts` 中将 QQ 音乐推荐曲目能力接入 `RoomManager.setRecommendProvider`（实现队列播空自动推荐续播），并在 `tests/e2e.test.ts` 补充已播历史重播、单曲循环、WS 聊天与空闲自动推荐续播的端到端测试。
- **严禁事项**：严禁修改 `T11`~`T13` 内部模块实现。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [
    "T12",
    "T13"
  ],
  "whitelist": [
    "src/server/app.ts",
    "tests/e2e.test.ts"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client && npx.cmd vitest run`
- **测试案例**：
  - `TC-01`（正常主路径）：队列播完后开启 `autoRecommend` 自动拉取推荐曲目并广播续播；`history` 记录可重新点歌；聊天消息双端实时收到
  - `TC-02`（边界/空值）：关闭 `autoRecommend` 时播完后房间安全进入 `idle`
  - `TC-03`（异常容错）：原有 QQ + 网易云 E2E 用例全部通过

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
    "tests/e2e.test.ts"
  ],
  "public_interface": "createApp() 共享 qqAdapter/qqSessionStore 并挂载 roomManager.setRecommendProvider；tests/e2e.test.ts 覆盖 TC-01~TC-07",
  "mve_evidence": "npm.cmd run build:client && npx.cmd vitest run && npx.cmd tsc --noEmit 全部通过（5 个测试文件，61 个用例 100% 通过）",
  "blockers": "",
  "next_action": "主会话执行 collect T14 校验合并并归档",
  "context_notes": "createApp 中共享实例化 qqAdapter 与 qqSessionStore 并传给 createQQMusicRouter，确保 recommendProvider 能复用当前最新活跃 QQ 会话并避开 recentTracks。"
}
```
<!-- HANDOVER-END -->

