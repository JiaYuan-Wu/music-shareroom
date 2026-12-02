---
task_id: T23
title: 歌单批量顺序/随机播放（支持追加与替换当前队列）
wave: 1
status: READY
branch: feat/T23-playlist-batch-play
---

# [T23] 歌单批量顺序/随机播放（支持追加与替换当前队列）

## 1. 需求切片与防跑偏边界
- **核心目标**：在 `RoomManager` / `wsHub` 新增 `ENQUEUE_BATCH` 批量点歌能力（支持 `shuffle` 随机打乱与 `replaceQueue` 替换当前队列），并在前端 `SearchAndPlaylistPanel` 的 QQ 歌单与网易云歌单详情顶部提供「顺序播全部」、「随机播全部」按钮与「替换当前队列」开关。
- **严禁事项**：严禁修改 `src/server/app.ts`、`src/server/qqmusic/`、`src/server/netease/` 或 `context/`。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/shared/types.ts",
    "src/server/roomManager.ts",
    "src/server/wsHub.ts",
    "src/client/hooks/useRoomSync.ts",
    "src/client/components/SearchAndPlaylistPanel.tsx",
    "src/client/App.tsx",
    "tests/roomManager.test.ts",
    "tests/clientSync.test.ts"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`RoomManager.enqueueBatch`、`WsClientMessage.ENQUEUE_BATCH`、`npm.cmd run build:client && npx.cmd vitest run`
- **测试案例**：
  - `TC-01`（正常主路径）：`enqueueBatch` 顺序追加多首曲目（空闲时首曲立即播放，其余入 `queue`）；`shuffle: true` 时保留全部曲目且支持乱序；`replaceQueue: true` 时清空旧队列并立即开播新歌单首曲
  - `TC-02`（边界/空值）：空曲目数组安全返回不崩溃；WS 非法 `ENQUEUE_BATCH` 负载返回 `ERR_INVALID_PAYLOAD`
  - `TC-03`（异常容错）：全量测试 100% 通过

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
