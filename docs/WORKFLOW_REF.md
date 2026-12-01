# WORKFLOW_REF — 标准任务单模板与调度引擎 V3 详表

> 本文件为 `AGENTS.md` 的按需查阅手册（拆分放置以防主规则文件体积触及 24 KB 截断上限）。拆解任务卡或排查调度引擎细节时阅读本文件。

---

## 一、 标准任务单模板（`docs/tasks/Txx-<slug>.md` 严禁擅自删改标记）

外层围栏使用 4 个反引号，内部两个 JSON 块保持 3 个反引号，避免 Markdown 解析器提前截断。

````markdown
---
task_id: T01
title: <任务简明标题>
wave: 1
status: READY
branch: feat/T01-slug
---

# [T01] <任务名称>

## 1. 需求切片与防跑偏边界
- **核心目标**：<2 句话明确范围>
- **严禁事项**：<明确禁止顺手重构或改动的内容>

## 2. 机器可读配置锁（脚本硬校验依据，严禁破坏 JSON 格式）
<!-- TASK-CONFIG-START -->
```json
{
  "depends_on": [],
  "whitelist": [
    "src/example/module.py",
    "tests/test_module.py"
  ],
  "verify_cmd": "pytest tests/test_module.py"
}
```
<!-- TASK-CONFIG-END -->

## 3. 交付形式与必过测试案例
- **对外接口/命令**：`<精确签名或 CLI 用法>`
- **测试案例**：
  - `TC-01`（正常主路径）：输入 `<X>` -> 期望 `<Y>`
  - `TC-02`（边界/空值）：输入 `<边界值>` -> 期望 `<Z>`
  - `TC-03`（异常容错）：模拟 `<异常>` -> 不崩溃，返回明确错误提示

## 4. 最小可用期望 (MVE 人类 1 分钟验收底线)
- **验收标准**：<用大白话写清跑完 verify_cmd 后应看到什么结果>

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
````

---

## 二、 调度引擎 V3 接口规范（`orchestrate.ps1`）

**引擎共 6 个命令：`dispatch`、`sync`、`collect`、`drop`、`doctor`、`help`。**

### 1. 调用方式

本机 PowerShell 执行策略会拦截直接运行的 `.ps1`，统一使用完整前缀调用：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 help
```

### 2. 命令清单

| 命令 | 可直接运行的完整命令 | 作用 | 前置条件 |
| --- | --- | --- | --- |
| `help` | `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 help` | 打印六个命令的简明用法 | 无 |
| `doctor` | `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 doctor` | 只读体检 6 项工程环境健康度（钩子路径、LF、BOM、`STATE.md` 忽略、入口与 `CURRENT.md`） | 无 |
| `dispatch` | `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 dispatch` | 扫描 `docs/tasks/` 中 `status: READY` 的任务，创建 `../<repo>-wt-<Txx>` 沙盒与分支，映射依赖与测试环境并打印一键口令 | 主仓库在 `main`，`docs/` 无未提交改动，任务卡写好 `task_id` 与 `branch` |
| `sync` | `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 sync` | 穿透各沙盒读取实时状态、统计提交数、检测日志停滞，局部刷新 `docs/STATE.md` 的 `AUTO-BOARD` | 无 |
| `collect` | `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 collect T01` | 执行六道硬门禁 -> Squash 合并 -> 冒烟 -> 归档任务卡 -> 追加 `PROJECT_MAP.md` 与 `context/SESSION_LOG.md` -> 解锁下游 -> 清理沙盒与分支 -> 重跑 `sync` | 主仓库在 `main` 且干净，沙盒无未提交改动 |
| `drop` | `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 drop T01` | 确认后解除 Junction 映射并销毁指定任务沙盒与临时分支，完成后自动 `sync` | 执行后需输入 `y` 确认 |

### 3. `collect` 的六道门禁

全部通过才会合并；源码注释用「门禁 0 到 4」标记前置校验，终端用 `[1/6]` 到 `[6/6]` 标记整体步骤：

1. **主仓库状态核验**（门禁 0）：必须在 `main` 分支且 `git status --porcelain` 为空。
2. **沙盒漏提交检查**（门禁 1）：沙盒有未提交改动则拒绝合并。
3. **交接回执完整性**（门禁 2）：`HANDOVER` JSON 缺失、`status` 不为 `READY_FOR_MERGE` 或 `mve_passed` 不为 `true` 则拒绝合并，且要求 `branch` 非空。
4. **文件白名单物理核查**（门禁 3，`[1/6]`）：校对沙盒当前分支与任务卡一致，比对 `git -c core.quotepath=false diff --name-only --no-renames main...<branch>` 与 `TASK-CONFIG.whitelist`，越界文件一律拦截。
5. **验收命令实测**（门禁 4，`[2/6]`）：在沙盒内亲自重跑 `verify_cmd`，退出码非 0 则拦截。
6. **主干集成冒烟与防篡改归档**（`[3/6]`~`[6/6]`）：Squash 合并后、Commit 前在 `main` 跑 `$SmokeTestCmd`；归档任务卡保留 `main` 冻结的规则/白名单区，仅拼入沙盒 `HANDOVER` 回执，防止归档文档被篡改。

合并方式为 `git merge --squash`，提交信息为 `feat(<Txx>): <标题> [门禁通过并已归档]`。

**提交与 `pre-commit` 钩子的协作机制**：脚本在 Commit 前设置 `AI_SQUASH_MERGE=1`，并将门禁 3 核验的真实 Git 路径以纯 LF 写入 `.ai/logs/.squash_allowlist`。钩子同时校验变量与白名单才放行。任何分支统一拦截新增/修改密钥文件（`.env`、`*.key`、`*.pem` 等），删除密钥清理予以放行；在 `main` 用 `--no-renames -z` NUL 分隔读取暂存路径，并在提交 `docs/` 或 Squash 合并未含 `context/CURRENT.md` 时打印黄色软提醒。

### 4. 引擎顶部可调配置（`orchestrate.ps1`）

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `$SharedDepDirs` | `@("node_modules", ".venv", "venv")` | 派发时通过 Windows Junction 零拷贝映射到沙盒的依赖目录 |
| `$CopyEnvFiles` | `@(".env.test", ".env.example")` | 派发时复制到沙盒的测试环境文件，严禁把 `.env` 生产密钥加入 |
| `$SmokeTestCmd` | `""` | Squash 合并后、Commit 提交前的主干冒烟命令，留空跳过 |
| `$HeadlessAgentCmd` | `""` | 无头子会话命令模板，留空只建沙盒打印口令 |
| `$StallMinutes` | `10` | `RUNNING` 日志超过该分钟数无更新则标记 `STALLED` |

### 5. `fix/*` 小 Bug 快速通道规则
2 文件以内小 Bug 可跳过 `01_INTENT.md` 与 `02_SPEC.md` 的拷问和调研流程，但**禁止绕过 `pre-commit` 钩子强行向 `main` 提交业务代码**：仍需建一张极简 `Txx` 任务卡（`branch: fix/Txx-slug`）走 `dispatch` → 修复并跑通 `verify_cmd` → `collect` 白名单与测试门禁合回 `main`。

### 6. 健壮性约定
- 归档区历史同号任务会被本轮 `docs/tasks/` 中仍活跃的同号任务剔除，防止跨迭代复用 `T01` 时提前解锁下游。
- `sync` 先用 `git show-ref` 校验分支存在；外部命令统一走 `Invoke-QuietNative` 防止 PowerShell 5.1 `Stop` 模式因 stderr 误炸停。
- `.gitattributes` 锁定 `.ai/hooks/pre-commit` 为 `eol=lf`。
- `Update-ProjectMap` 通过 `<!-- MAP-TABLE-START -->` / `<!-- MAP-TABLE-END -->` 锚点局部更新表格，单元格统一单反斜杠转义竖线并压平换行。
