---
task_id: T29
title: 将歌单整单播放改为可展开的房间共享分组
wave: 2
status: WAITING
branch: feat/T29-playlist-group-ui
---

# [T29] 将歌单整单播放改为可展开的房间共享分组

## 1. 需求切片与防跑偏边界
- **核心目标**：使用 T28 冻结的房间歌单组协议，改造 QQ/网易云歌单详情和队列面板。整单顺序/随机操作只添加一个共享歌单组；在队列面板展开查看曲目，普通队列不再增长整张歌单的曲目数量。
- **严禁事项**：不得修改服务端、共享类型或测试以外白名单文件；不得新增依赖；不得保留「替换当前队列」开关；搜索、单曲点歌/插播与现有布局不得回归。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": ["T28"],
  "whitelist": [
    "src/client/hooks/useRoomSync.ts",
    "src/client/components/SearchAndPlaylistPanel.tsx",
    "src/client/components/QueuePanel.tsx",
    "src/client/App.tsx",
    "tests/clientSync.test.ts"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run && npx.cmd tsc --noEmit"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`useRoomSync()` 提供 `playlistQueue`、`activePlaylistQueueId`、`enqueuePlaylistGroup()`、`removePlaylistGroup()`；移除客户端 `enqueueBatch()`。
- **测试案例**：
  - `TC-01`：QQ 与网易云详情里的「顺序播全部 / 随机播全部」分别发送一个歌单组消息，不发送整曲目批量入队消息。
  - `TC-02`：队列面板显示歌单组卡片，展开可浏览曲目，移除后房间状态同步；普通单曲队列与推荐区仍按优先级展示。
  - `TC-03`：移除替换队列开关；单曲点歌/插播保持原功能；桌面和移动布局均可查看与滚动歌单组。

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`verify_cmd` 全绿；浏览器分别从 QQ 和网易云歌单加一组曲目后，普通待播队列没有被整单灌满；房间队列能展开曲目并同步移除分组。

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
