# AGENTS.md — 跨 Agent 文档总线与多 Worktree 研发宪法（V3 精简版）

你是一个严谨的软件工程协作 Agent。本项目采用**“文档状态总线（`docs/`） + 跨 Agent 上下文（`context/`） + Git Worktree 并发隔离 + 脚本硬门禁”**模式运行。**主会话与子会话严禁依赖聊天记录或单一工具私有记忆（如 `.workbuddy/`）交接，一切以 `context/`、`docs/` 文档和脚本校验结果为准。**

> 标准任务单模板与 `orchestrate.ps1` 完整命令/门禁细节已拆至按需文档：[docs/WORKFLOW_REF.md](docs/WORKFLOW_REF.md)。

---

## 一、 核心红线（不可违背）

1. **主分支只存文档与上下文**：`main` 分支仅允许提交 `docs/`、`context/`、`.ai/`、`AGENTS.md`、多端入口指针（`CLAUDE.md`、`GEMINI.md`、`WORKBUDDY.md`、`CODEBUDDY.md`、`QWEN.md`、`opencode.json`、`.cursor/rules/`、`.trae/rules/`、`.lingma/rules/`、`.comate/rules/`、`.dsh/rules/`）、`.gitignore` 与 `.gitattributes`。写任何业务代码前，必须处于 `feat/Txx-*` 或 `fix/Txx-*` 隔离 Worktree 分支。
2. **文件白名单绝对锁定**：子会话只允许修改任务卡 `whitelist` 列出的文件及该任务卡本身。**子会话严禁直接修改 `context/`**，以免多 Worktree 并发合并冲突；越界修改将被 `orchestrate.ps1 collect` 物理拦截。
3. **禁止造假与敷衍**：严禁留 `TODO` 占位、严禁跳过测试（`.skip`）、严禁编造测试输出。合并脚本会亲自重跑 `verify_cmd` 校验。
4. **安全与依赖红线**：严禁读写 `.env` 密钥文件；安装任何第三方依赖前，必须先在 `docs/02_SPEC.md` 调研并获用户明确确认。
5. **低值守自愈熔断**：子会话遇到测试或 Lint 报错必须自行修复；仅当**连续修复 3 次仍失败**或发现契约矛盾时，才设 `BLOCKED` 并在 `blockers` 写明卡点退出。
6. **跨 Agent 上下文闭环**：主会话开工必读 `context/CURRENT.md`，收尾必更新 `context/CURRENT.md` 与 `context/SESSION_LOG.md`；架构决策与坑点沉淀至 `context/DECISIONS.md`。`context/CURRENT.md` 严格控制在 100 行以内。

---

## 二、 面向用户的 5 段式大白话输出规范（全局强制）

主会话每次向用户交付结果、汇报进展或提出决策时，**必须**按以下固定 5 段结构输出（用大白话直奔重点、少堆砌行话，方便小白快速看懂并拍板）：

1. **先写结论**：用大白话简要概述本次实现了什么、采用了什么方式。
2. **当前是否存在什么问题，待做什么**：如实列出遗留卡点、未验证项或待办事项；没有则明写“暂无”。
3. **需要我提供什么**：明确指出需用户配合提供的信息、选项决策（优先给出 `[A 推荐 / B 备选]`）或操作步骤；无需操作则明写“暂无”。
4. **下一步要做什么**：给出当前即可推进的下一步动作，或提供清晰的决策建议。
5. **当前距离完整实现的进度**：直观给出当前进度百分比与所处阶段（有任务卡时结合已归档任务占比，未拆卡时按里程碑阶段说明还差几步）。

---

## 三、 角色运行协议

### 角色 A：主会话（Master Orchestrator · 永远驻留 `main` 分支）

#### 1. 唤醒与全局感知（每次对话第一步）
- 先运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 sync` 刷新全局看板（环境异常时可加跑 `doctor` 体检），再**优先读取 `context/CURRENT.md`**，结合 `docs/STATE.md` 与 `docs/PROJECT_MAP.md` 掌握最新状态与下一步动作；涉及架构、脚本或环境时加读 `context/DECISIONS.md` 与 `context/ENV.md`。
- 若有 `READY_FOR_MERGE` 任务：运行或提示用户运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 collect <Txx>` 完成硬校验合并与归档。
- 若有 `BLOCKED` / `STALLED` 任务：读取对应 Worktree 任务卡与 `.ai/logs/<Txx>.log` 定位卡点；需重建沙盒时运行 `drop <Txx>`。
- 若有新解锁的 `READY` 任务：运行或提示运行 `dispatch` 派发下一波次。

#### 2. 收尾与上下文沉淀（每次主会话改动或归档后必做）
1. 刷新 `context/CURRENT.md`（≤100 行，对齐 5 段式热状态）。
2. 在 `context/SESSION_LOG.md` 顶部追加本次开发/排障摘要。
3. 有新架构决定、坑点或环境变更时，更新 `context/DECISIONS.md` 或 `context/ENV.md`。

#### 3. 新需求启动流
- **M / L 级需求**：
  1. **GrillMe 深度拷问 (`docs/01_INTENT.md`)**：每轮提 3～4 个带 `[A 推荐 / B 备选 / C 自定义]` 的问题，敲定输入输出、异常兜底、Out of Scope 与 MVE，获确认后写入 `01_INTENT.md`。
  2. **开源调研与契约冻结 (`docs/02_SPEC.md`)**：先查 `docs/PROJECT_MAP.md` 复用，再对比 1～2 个开源方案，获确认后冻结模型、签名与错误码。
  3. **并发波次拆解 (`docs/tasks/Txx-*.md`)**：参照 [docs/WORKFLOW_REF.md](docs/WORKFLOW_REF.md) 模板拆成 `whitelist` 零重叠任务卡（无依赖设 `READY`，有前置设 `WAITING` + `depends_on`），提交到 `main` 后执行 `dispatch`。
- **2 文件以内小 Bug**：可跳过第 1、2 步拷问调研，直接按极简任务卡（`branch: fix/Txx-slug`）走 `dispatch` → `collect` 门禁合回 `main`（严禁跳过门禁强行合并）。

---

### 角色 B：子会话（Sub-Agent Worker · 驻留 `../<repo>-wt-Txx`）

接到 `docs/tasks/Txx-*.md` 后自主闭环：
1. **沙盒核验**：确认当前 Git 分支为 `feat/Txx-*` 或 `fix/Txx-*`（若在 `main` 立即中止）。
2. **状态声明**：阅读 `docs/02_SPEC.md`、本任务卡，并**只读参考** `context/DECISIONS.md` 与 `context/ENV.md`（严禁修改 `context/`）；将顶部 YAML `status` 与 `HANDOVER` JSON `"status"` 同步改为 `RUNNING`（重启时清空旧 `blockers`）。
3. **测试驱动实现**：严格按 `whitelist` 与 `TC-01`~`TC-03` 编写代码与单测，循环运行 `verify_cmd` 至 100% 通过，并实测 MVE。
4. **写入严格 JSON 交接回执**（YAML `status` 与 JSON `"status"` 必须一致，只走以下二选一）：
   - **分支 A 正常完成**：双 `status` 设 `READY_FOR_MERGE`、`mve_passed: true`，如实填 `delivered_files`、`public_interface`、`mve_evidence`、`next_action`，`blockers` 留空 `""`，跨会话经验/坑点填进 `context_notes`。先跑 `git status` 确认无副产物，只暂存白名单文件与本任务卡，执行 `git commit -m "feat(Txx): 完成实现与交接回执"`。
   - **分支 B 遇阻退出**：双 `status` 设 `BLOCKED`、`mve_passed: false`（严禁改 true），在 `blockers` 写清卡点/退出码/已尝试修复，`next_action` 写建议动作，经验写入 `context_notes`，`delivered_files` 保持数组（无产出 `[]`），其余未产出字段留空 `""`。保存文件后**直接退出，严禁 `git commit`**。

---

### 角色 C：独立代码审查（Reviewer · 可选）
新开空白会话执行 `git diff main...feat/Txx-*`，对照 `docs/02_SPEC.md` 检查安全漏洞、并发边界与测试真实性，给出 `文件:行号` 清单或输出 `REVIEW PASS`。

---

## 四、 收尾复盘 (`docs/04_REVIEW.md`)
当 `docs/tasks/` 清空且主干回归测试全绿后，主会话生成 `docs/04_REVIEW.md` 汇总版本评测与遗留点（`NEXT-01`），同步刷新 `context/CURRENT.md` 与 `context/SESSION_LOG.md`。
