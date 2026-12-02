---
task_id: T28
title: 实现房间级歌单分组队列与断点续播
wave: 1
status: ARCHIVED
branch: feat/T28-playlist-group-server
---

# [T28] 实现房间级歌单分组队列与断点续播

## 1. 需求切片与防跑偏边界
- **核心目标**：按 `docs/02_SPEC.md` 实现共享房间歌单组数据模型、WebSocket 协议、服务端播放优先级与持久化。整张歌单只作为一个 `playlistQueue` 分组，不得拆入普通 `queue`。
- **严禁事项**：严禁修改客户端组件、音源 API、登录态或 `.data/` 实际数据文件；不引入第三方依赖；不得破坏普通单曲、单曲循环、推荐和历史既有行为。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/shared/types.ts",
    "src/server/roomManager.ts",
    "src/server/wsHub.ts",
    "tests/roomManager.test.ts",
    "tests/e2e.test.ts"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run && npx.cmd tsc --noEmit"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`PlaylistQueueItem`、`RoomSnapshot.playlistQueue/activePlaylistQueueId`、`ENQUEUE_PLAYLIST_GROUP`、`REMOVE_PLAYLIST_GROUP`、`RoomManager.enqueuePlaylistGroup()`、`RoomManager.removePlaylistGroup()`；移除 `ENQUEUE_BATCH` 与 `RoomManager.enqueueBatch()`。
- **测试案例**：
  - `TC-01`：加入数百/数千首的歌单后只创建一个歌单组，普通单曲队列数量不变；顺序/随机游标正确。
  - `TC-02`：普通单曲先于活动/待播歌单组，活动组可在单曲播完后从原游标续播，所有歌单组先于自动推荐。
  - `TC-03`：服务端拒绝空曲目/无效字段/超过 5,000 首；歌单状态重启恢复为暂停且游标正确；播完自动移除；移除活动组不强制中断当前音轨。

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`verify_cmd` 全绿；测试证明一张大型歌单只占一个分组，单曲优先级、组内续播、历史、重启恢复和错误输入边界符合冻结契约。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/shared/types.ts",
    "src/server/roomManager.ts",
    "src/server/wsHub.ts",
    "tests/roomManager.test.ts",
    "docs/tasks/T28-playlist-group-server.md"
  ],
  "public_interface": "新增 PlaylistQueueItem、RoomSnapshot.playlistQueue/activePlaylistQueueId、ENQUEUE_PLAYLIST_GROUP/REMOVE_PLAYLIST_GROUP、RoomManager.enqueuePlaylistGroup()/removePlaylistGroup()；移除服务端 ENQUEUE_BATCH/enqueueBatch。",
  "mve_evidence": "cmd.exe /d /s /c \"npm.cmd run build:client && npx.cmd vitest run && npx.cmd tsc --noEmit\"：build:client 成功；Vitest 5/5 文件、84/84 测试通过；tsc --noEmit 退出码 0。",
  "blockers": "",
  "next_action": "在主分支运行 orchestrate.ps1 collect T28；通过后解锁并派发 T29 客户端改造。",
  "context_notes": "T28 按要求移除了服务端旧批量入队协议；现有客户端要等 T29 更新后才能发送新歌单组协议。未新增依赖，未修改 .data/ 或 context/。"
}
```
<!-- HANDOVER-END -->
