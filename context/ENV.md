# ENV — 环境配置与高频命令速查

> 供所有 Agent 直接复用，禁止猜路径或重复试探环境。

## 1. 基本环境信息
- **仓库根目录**：`F:\antigravity-workspace\music-shareroom`
- **默认主分支**：`main`（`core.hooksPath = .ai/hooks`）
- **PowerShell 约束**：本机策略禁止直接运行 `.ps1`，统一使用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File ...`
- **Node.js 运行时**：`node v26.13.1`、`npm.cmd 11.20.0`（在 PowerShell 中请用 `npm.cmd` / `npx.cmd` 避免触发 `npm.ps1` 执行策略拦截）

## 2. 调度引擎常用命令（在仓库根目录执行）
```powershell
# 查看帮助
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 help

# 一键环境体检（钩子/换行/BOM/忽略规则/上下文/入口）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 doctor

# 刷新全局看板 docs/STATE.md
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 sync

# 派发所有 READY 任务到独立 Worktree 沙盒
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 dispatch

# 硬校验并合并归档指定任务（如 T01）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 collect T01

# 卸载映射并销毁指定任务沙盒与分支
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 drop T01
```

## 3. Worktree 自动环境配置（`orchestrate.ps1` 顶部可调）
- **零拷贝映射依赖目录（`$SharedDepDirs`）**：`node_modules`、`.venv`、`venv`
- **自动复制测试环境文件（`$CopyEnvFiles`）**：`.env.test`、`.env.example`（严禁加入生产密钥 `.env`）
- **合并前主干冒烟命令（`$SmokeTestCmd`）**：按项目技术栈填写（如 `pytest` / `npm test`）
- **无头子会话命令（`$HeadlessAgentCmd`）**：留空表示只建沙盒并打印一键口令
- **停滞告警阈值（`$StallMinutes`）**：`10` 分钟
