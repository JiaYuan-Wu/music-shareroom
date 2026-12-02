---
task_id: T17
title: 批量推荐续播集成与四期端到端测试
wave: 3
status: ARCHIVED
branch: feat/T17-recommend-e2e
---

# [T17] 批量推荐续播集成与四期端到端测试

## 1. 需求切片与防跑偏边界
- **核心目标**：在 `src/server/app.ts` 中接入 `roomManager.setRecommendBatchProvider`（每次从 QQ 推荐拉取足够曲目补齐 20 首并去重），并在 `tests/e2e.test.ts` 补充推荐队列展示、切歌、自动补齐与用户点歌优先播放的端到端测试。
- **严禁事项**：严禁修改 `T15`/`T16` 内部模块。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [
    "T15",
    "T16"
  ],
  "whitelist": [
    "src/server/app.ts",
    "tests/e2e.test.ts",
    "tests/roomManager.test.ts"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`npm.cmd run build:client && npx.cmd vitest run`
- **测试案例**：
  - `TC-01`（正常主路径）：进房后 `recommendQueue` 自动补齐；`NEXT` 切换推荐曲目并补齐；用户 `ENQUEUE` 点歌后 `NEXT` 优先播放用户点歌
  - `TC-02`（边界/空值）：`REMOVE_RECOMMEND_ITEM` 与 `REFRESH_RECOMMEND` 正常更新推荐列表
  - `TC-03`（异常容错）：原有 E2E 用例全部通过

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
    "tests/e2e.test.ts",
    "tests/roomManager.test.ts"
  ],
  "public_interface": "src/server/app.ts 中 roomManager.setRecommendBatchProvider",
  "mve_evidence": "npm.cmd run build:client 构建成功；npx.cmd vitest run 全量 5 个测试文件 67/67 用例全部通过（含新增 E2E TC-08）；npx.cmd tsc --noEmit 类型检查 0 报错",
  "blockers": "",
  "next_action": "主会话执行 orchestrate.ps1 collect T17 合并归档到 main",
  "context_notes": "createApp() 默认挂载 setRecommendBatchProvider 后，wsHub 进房会异步调用 ensureRecommendQueue 并广播 ROOM_SNAPSHOT；WS 测试需注意过滤异步快照，若测试旧版单曲 recommendProvider 回退需显式 setRecommendBatchProvider(null)。"
}
```
<!-- HANDOVER-END -->

