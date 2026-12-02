# DECISIONS — 关键技术决策与踩坑账本

> 只记录已实测验证的架构决策、不可违背的边界约束与历史踩坑根因，禁止粘贴大段实现代码。新增决策按时间倒序或编号追加。

## D-01：Windows PowerShell 5.1 编码与外部命令错误处理
- **结论**：`.ai/scripts/orchestrate.ps1` 必须保存为 **UTF-8 with BOM**；本机禁止直接运行 `.ps1`，统一使用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File ...` 调用。
- **原因**：PowerShell 5.1 会把无 BOM 的 UTF-8 脚本按 ANSI 解析导致中文语法错乱；且在 `$ErrorActionPreference = "Stop"` 下，外部命令输出到 stderr（即使带 `2>$null`）也会被升级为终止异常，因此外部命令必须通过 `Invoke-QuietNative` 临时降级 `Continue` 执行。

## D-02：`docs/STATE.md` 与 `.workbuddy/` 不纳入 Git，跨 Agent 数据统一放 `context/`
- **结论**：`docs/STATE.md`（已通过 `git rm --cached` 解除跟踪）与 `.workbuddy/` 保留在 `.gitignore` 中；所有需要跨 Agent 共享的状态、决策、交接日志与环境速查统一放入受 Git 跟踪的 `context/`。
- **原因**：`sync` 每次刷新都会改写 `STATE.md` 时间戳，若纳入 Git 会导致 `collect` 门禁 0/1 因工作区不干净而自锁；`.workbuddy/` 则是特定工具私有目录，其他 Agent 无法读取。

## D-03：`pre-commit` 与 `collect` Squash 合并的双向契约
- **结论**：`main` 分支默认拦截所有业务代码提交；仅当 `AI_SQUASH_MERGE=1` 且 `.ai/logs/.squash_allowlist` 同时存在、且暂存路径逐行严格匹配时才放行。`.ai/hooks/pre-commit` 在 `.gitattributes` 中锁定 `eol=lf`。
- **细节约束**：
  - `orchestrate.ps1` 写 `.squash_allowlist` 时必须使用纯 LF（`WriteAllText` + `` `n ``），来源必须是门禁 3 核验过的 `git -c core.quotepath=false diff --name-only --no-renames` 真实路径（`pre-commit` 侧用 `tr -d '\r'` 兜底）。
  - 钩子用 `-z` NUL 分隔与 `--no-renames` 读取暂存区，防止空格/中文/百分号路径或重命名绕过检查；删除误提交密钥走独立放行分支，新增/修改密钥全分支拦截。

## D-04：`collect` 信任边界与任务卡交接防呆
- **结论**：`branch`、`whitelist`、`verify_cmd`、`title` 一律以 `main` 上冻结的任务卡为准，Worktree 沙盒任务卡仅允许提供 `HANDOVER` JSON。
- **细节约束**：
  - 子会话遇阻（连续 3 次失败或契约矛盾）走分支 B：`status` 设 `BLOCKED`、`mve_passed` 保持 `false`、`delivered_files` 保持数组 `[]`，**保存文件后直接退出，严禁 `git commit`**。
  - `Format-MarkdownCell` 转义竖线只能写单反斜杠 `\|`，不能写双反斜杠。

## D-05：多 Worktree 并发防冲突：`context/` 仅允许主会话或 `collect` 在 `main` 写入
- **结论**：子会话（`feat/Txx-*`）**严禁直接修改 `context/` 文件**，必须把要沉淀的经验/注意事项填在任务卡 `HANDOVER` JSON 的 `"context_notes"` 字段中；由 `orchestrate.ps1 collect` 在 `main` 合并归档时自动追加到 `context/SESSION_LOG.md`，再由主会话同步刷新 `context/CURRENT.md`。
- **原因**：若多个并行 Worktree 同时修改 `context/CURRENT.md` 或 `SESSION_LOG.md`，`collect` 合并必然冲突且会触犯文件白名单拦截。

## D-06：`AGENTS.md` 规则瘦身、归档防篡改与 `fix/*` 通道统一
- **结论**：`AGENTS.md` 精简保留核心红线/输出规范/角色流程（控制在 10 KB 内，远离 Antigravity `24,000` 字节单文件截断线），详细模板与调度表拆至 `docs/WORKFLOW_REF.md`；`collect` 归档任务卡始终取 `main` 冻结正文 + 沙盒 `HANDOVER` 回执；2 文件以内小 Bug 跳过 `01_INTENT`/`02_SPEC` 后仍走极简 `Txx` 任务卡与 `collect` 门禁。
- **原因**：避免主规则触及 24 KB 截断线导致底部模板失效，修复 `merge --squash` 覆盖任务卡正文导致的归档污染，同时消除 `fix/*` 分支与 `pre-commit` 之间的合入矛盾。

## D-07：公网发布走 WorkBuddy「发布应用」，前端产物需临时随源码上传
- **结论**：公网部署使用 WorkBuddy 内置的 `workbuddy_sites_deploy`（`http-service`），不改业务代码；每次重新发布前必须执行「本地 `npm run build:client` → 复制 `dist/client/*` 到 `webassets/` → 部署完成即删除 `webassets/`」。
- **原因**：发布工具上传源码时固定排除 `dist/`（构建产物），而服务端 `createApp` 只从 `process.cwd()/dist/client` 提供静态页面；若只传源码，沙箱内没有前端页面会直接 404。把产物放到非标准目录 `webassets/` 可绕过排除规则，同时用 `cp` 在启动前还原到 `dist/client`，避免在沙箱里跑 86 秒的 Vite 构建导致启动超时。
- **约束**：`webassets/` 用完必须删除，避免 `collect` 门禁把未跟踪目录判定为副产物；沙箱 `.data/` 是上传快照，登录态不跨重建保留；公网实例与本地开发实例数据不互通。
