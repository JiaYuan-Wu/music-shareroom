---
task_id: T05
title: 修复 QQ 音乐真实搜索接口返回空列表
wave: 4
status: ARCHIVED
branch: fix/T05-qq-search
---

# [T05] 修复 QQ 音乐真实搜索接口返回空列表

## 1. 需求切片与防跑偏边界
- **核心目标**：将 `QQMusicAdapter.search` 切换为可用的 `https://c.y.qq.com/soso/fcgi-bin/client_search_cp`（`format=json&new_json=1`）并在 `tests/qqmusic.test.ts` 补充对应单测。
- **严禁事项**：严禁修改白名单外的文件。

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/server/qqmusic/adapter.ts",
    "tests/qqmusic.test.ts"
  ],
  "verify_cmd": "npx.cmd vitest run tests/qqmusic.test.ts"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`QQMusicAdapter.search(keyword, limit)`
- **测试案例**：
  - `TC-01`（正常主路径）：`client_search_cp` 返回歌曲列表时正确映射为 `Track[]`
  - `TC-02`（边界/空值）：空搜索词仍抛 `ERR_INVALID_PAYLOAD`
  - `TC-03`（异常容错）：上游异常抛出 `ERR_UPSTREAM_FAILED`

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run tests/qqmusic.test.ts` 全绿，且真实调用 `/api/qq/search?q=周杰伦` 能返回真实歌曲列表。

---

## 5. 交付回执与主进程交接指令（子会话完成后严格填写下方 JSON）
<!-- HANDOVER-START -->
```json
{
  "status": "READY_FOR_MERGE",
  "mve_passed": true,
  "delivered_files": [
    "src/server/qqmusic/adapter.ts",
    "tests/qqmusic.test.ts"
  ],
  "public_interface": "QQMusicAdapter.search(keyword: string, limit?: number): Promise<Track[]>",
  "mve_evidence": "npx.cmd vitest run tests/qqmusic.test.ts 13/13 passed (包含 TC-01 client_search_cp 映射、TC-02 空关键词 ERR_INVALID_PAYLOAD、TC-03 上游异常 ERR_UPSTREAM_FAILED)",
  "blockers": "",
  "next_action": "主会话运行 orchestrate.ps1 collect T05 完成硬校验合并与归档",
  "context_notes": "QQMusicAdapter.search 已切换为 GET https://c.y.qq.com/soso/fcgi-bin/client_search_cp (format=json&new_json=1)，从 resp.data?.data?.song?.list 读取歌曲列表。"
}
```
<!-- HANDOVER-END -->
