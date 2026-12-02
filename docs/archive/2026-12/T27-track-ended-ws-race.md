---
task_id: T27
title: 修复播放错误发生在 WebSocket 连接前导致自动跳歌失效
wave: 1
status: ARCHIVED
branch: fix/T27-track-ended-ws-race
---

# [T27] 修复播放错误发生在 WebSocket 连接前导致自动跳歌失效

## 1. 需求切片与防跑偏边界
- **核心目标**：当当前歌曲音源加载失败、播放器触发 `TRACK_ENDED` 时，如果 WebSocket 仍在连接中，暂存该消息，并在当前房间连接建立后只发送一次，避免不可播歌曲一直卡在“播放中”。切换房间时不得把旧房间的跳歌消息发到新房间。
- **严禁事项**：严禁修改音源 API、用户登录态或 `.data/` 数据；不重写播放器、不调整音量/静音偏好；不引入第三方依赖。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/client/hooks/useRoomSync.ts",
    "tests/clientSync.test.ts"
  ],
  "verify_cmd": "npm.cmd run build:client && npx.cmd vitest run && npx.cmd tsc --noEmit"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：保持 `useRoomSync().trackEnded(queueId)` 签名不变。
- **测试案例**：
  - `TC-01`（正常主路径）：WebSocket 尚未打开时调用 `trackEnded`，连接打开后发送一次且仅一次 `TRACK_ENDED`。
  - `TC-02`（边界/空值）：断线重连可补发待处理消息；切换房间后丢弃旧房间的待处理消息。
  - `TC-03`（异常容错）：已连接时仍即时发送；现有全量测试保持通过。

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`verify_cmd` 全部通过；实机打开 `/room/main` 时，不可播歌曲不会因 WebSocket 尚未就绪而卡住，后续可播歌曲能继续播放。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/client/hooks/useRoomSync.ts",
    "tests/clientSync.test.ts"
  ],
  "public_interface": "useRoomSync.trackEnded(queueId) queues a TRACK_ENDED message until the current room WebSocket is open, then sends it once.",
  "mve_evidence": "Build, 82/82 Vitest tests, and tsc --noEmit passed. T27 browser smoke on isolated /room/t27-regression observed mock_unavailable return 404, then advanced to mock_001 with a 206 stream and continued playback. Live /room/main also skipped the unavailable We (404) and played 銀色飛行船 (206; audio readyState=4, paused=false, volume=1, muted=false, time advanced). Unit tests cover queue-before-open, one-time flush, reconnect retention, room-switch discard, and send race.",
  "blockers": "",
  "next_action": "orchestrate.ps1 collect T27",
  "context_notes": "TRACK_ENDED previously reused the generic sendMessage path that silently dropped messages while WebSocket was not OPEN. Progress can still advance from the room server clock while local audio is paused; verify the local audio element and stream request when diagnosing silence."
}
```
<!-- HANDOVER-END -->
