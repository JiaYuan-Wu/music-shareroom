---
task_id: T19
title: 修复 QQ 动态推荐换一批重复与已播历史持久化
wave: 1
status: ARCHIVED
branch: fix/T19-dynamic-recommend-and-history-persist
---

# [T19] 修复 QQ 动态推荐换一批重复与已播历史持久化

## 1. 需求切片与防跑偏边界
- **核心目标**：1) 修复 `QQMusicAdapter.getRecommendTracks` 总是落回固定歌单 `3778678` 导致“换一批一直同一批”的问题，改为调用 QQ 音乐动态推荐歌单（`playlist.HotRecommendServer.get_new_hot_recommend` 随机选取推荐歌单）与动态榜单（`musicToplist.ToplistInfoServer.GetDetail`）并洗牌返回；2) 在 `RoomManager` 中增加已播历史 `.data/room_history.json` 持久化（测试环境不落盘除非显式传 `historyPersistPath`），重启服务不丢失播放记录。
- **严禁事项**：严禁修改 `src/client/` 或 `context/`；严禁将 `.data/` 提交到 Git。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/server/qqmusic/adapter.ts",
    "src/server/roomManager.ts",
    "tests/qqmusic.test.ts",
    "tests/roomManager.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`QQMusicAdapter.getRecommendTracks(session?)`、`RoomManager(options?: { historyPersistPath?: string | null })`
- **测试案例**：
  - `TC-01`（正常主路径）：`getRecommendTracks` 优先从 `HotRecommendServer.get_new_hot_recommend` 选取推荐歌单拉取曲目并洗牌；`RoomManager` 写入历史后，新建 `RoomManager` 实例传入同一 `historyPersistPath` 可完整恢复历史记录
  - `TC-02`（边界/空值）：`HotRecommendServer` 返回空时回落 `ToplistInfoServer.GetDetail` 动态榜单；历史文件不存在或损坏时安全初始化为空数组
  - `TC-03`（异常容错）：全部上游失败时抛出 `ERR_UPSTREAM_FAILED`；现有全量测试 100% 通过

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run && npx.cmd tsc --noEmit` 全部通过（0 failed）。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/server/qqmusic/adapter.ts",
    "src/server/roomManager.ts",
    "tests/qqmusic.test.ts",
    "tests/roomManager.test.ts"
  ],
  "public_interface": "shuffleTracks(tracks: Track[]): Track[]; QQMusicAdapter.getRecommendTracks(session?); RoomManager(options?: { historyPersistPath?: string | null })",
  "mve_evidence": "npx.cmd vitest run: 5 test files passed (75 passed / 75 total); npx.cmd tsc --noEmit: exited with code 0",
  "blockers": "",
  "next_action": "orchestrate.ps1 collect T19",
  "context_notes": "QQMusicAdapter.getRecommendTracks 已升级为 HotRecommendServer 动态推荐歌单 -> ToplistInfoServer.GetDetail 动态榜单 -> 公开歌单兜底三级策略并做 Fisher-Yates 洗牌；RoomManager 在非测试环境默认持久化已播历史至 .data/room_history.json，测试环境默认不落盘（支持传 historyPersistPath 覆盖）。"
}
```
<!-- HANDOVER-END -->
