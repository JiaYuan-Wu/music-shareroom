---
task_id: T28
title: 实现房间级歌单分组队列与断点续播
wave: 1
status: READY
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
