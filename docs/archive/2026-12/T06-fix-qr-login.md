---
task_id: T06
title: 修复 QQ 扫码登录换取 qqmusic_key 链路
wave: 5
status: ARCHIVED
branch: fix/T06-qr-login
---

# [T06] 修复 QQ 扫码登录换取 qqmusic_key 链路

## 1. 需求切片与防跑偏边界
- **核心目标**：修复 `QQMusicAdapter.checkQrLogin` 在扫码确认（`code === '0'`）后未执行 `graph.qq.com/oauth2.0/authorize` 与 `QQConnectLogin.LoginServer.QQLogin` 换取 `qqmusic_key`、且提前删除 `qrKey` 导致误报“二维码已过期”的问题，并在 `tests/qqmusic.test.ts` 补充对应单测。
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
- **对外接口/命令**：`QQMusicAdapter.checkQrLogin(qrKey)`
- **测试案例**：
  - `TC-01`（正常主路径）：扫码返回 `code=0` 后依次完成 `check_sig`、`oauth2.0/authorize` 获取 `code`、`QQConnectLogin.LoginServer.QQLogin` 换取 `qqmusic_key`，最终返回 `CONFIRMED` 且含脱敏 `cookieData`
  - `TC-02`（边界/空值）：`qrKey` 不存在时返回 `EXPIRED`
  - `TC-03`（异常容错）：若换取 `qqmusic_key` 失败，抛出明确 `ERR_UPSTREAM_FAILED` 提示而不提前删掉 `qrKey` 误报过期

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：`npx.cmd vitest run tests/qqmusic.test.ts` 全部通过。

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
  "public_interface": "QQMusicAdapter.checkQrLogin(qrKey: string): Promise<QRLoginStatusResult>",
  "mve_evidence": "npx.cmd vitest run tests/qqmusic.test.ts 16/16 tests passed (exit code 0)",
  "blockers": "",
  "next_action": "主会话运行 orchestrate.ps1 collect T06 完成门禁校验与合入 main",
  "context_notes": "QQ 扫码确认 code=0 后，check_sig 仅下发 p_skey/skey，需使用 calcGtk(p_skey||skey) 向 graph.qq.com/oauth2.0/authorize 申请 code，再调用 u.y.qq.com/cgi-bin/musicu.fcg 的 QQConnectLogin.LoginServer.QQLogin 换取 qqmusic_key/qm_keyst；且 qrKey 必须在换取成功后才删除，避免失败后误报过期。"
}
```
<!-- HANDOVER-END -->
