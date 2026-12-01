---
task_id: T07
title: 支持已登录用户将喜欢的歌曲加入个人歌单
wave: 6
status: READY
branch: feat/T07-add-to-playlist
---

# [T07] 支持已登录用户将喜欢的歌曲加入个人歌单

## 1. 需求切片与防跑偏边界
- **核心目标**：新增 `POST /api/qq/playlists/:playlistId/tracks` 接口与前端“收藏到歌单”交互，让已登录 QQ 音乐的用户可以把当前正在听或队列中喜欢的歌曲加入自己的收藏/自建歌单，并可在“我的 QQ 收藏歌单”列表中查看与点歌。
- **严禁事项**：严禁修改白名单外文件；严禁在未登录时伪造成功响应；严禁修改 `context/`。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/shared/types.ts",
    "src/server/qqmusic/types.ts",
    "src/server/qqmusic/adapter.ts",
    "src/server/qqmusic/mockAdapter.ts",
    "src/server/qqmusic/router.ts",
    "src/client/components/PlayerBar.tsx",
    "src/client/components/QueuePanel.tsx",
    "src/client/App.tsx",
    "tests/qqmusic.test.ts"
  ],
  "verify_cmd": "npm.cmd run build:client; if ($LASTEXITCODE -eq 0) { npx.cmd vitest run }"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`POST /api/qq/playlists/:playlistId/tracks` + 前端播放栏/队列“收藏到歌单”弹窗
- **测试案例**：
  - `TC-01`（正常主路径）：已登录用户调用 `POST /api/qq/playlists/:playlistId/tracks` 传入 `{ mid }` 返回 `200 { ok: true, data: { added: true } }`，且 Mock 歌单内可查到新加入的歌曲
  - `TC-02`（边界/空值）：缺少 `mid` 返回 `400 ERR_INVALID_PAYLOAD`
  - `TC-03`（异常容错）：未传有效 `X-QQ-Session` 返回 `401 ERR_QQ_AUTH_REQUIRED`

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npm.cmd run build:client` 与 `npx.cmd vitest run` 全部通过（0 failed）。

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
