# GEMINI.md — Antigravity / Gemini 项目入口指针

本项目的唯一工程宪法为根目录的 `AGENTS.md`，跨 Agent 实时上下文位于 `context/`。

1. **开工必读**：开始任何操作前，先阅读 `AGENTS.md` 与 `context/CURRENT.md`（若涉及主控流程，同时执行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 sync` 并查看 `docs/STATE.md`）。
2. **上下文沉淀**：严禁仅依赖会话记忆交接。关键决策写入 `context/DECISIONS.md`，开发流水账追加到 `context/SESSION_LOG.md`，主会话收尾前必须刷新 `context/CURRENT.md`（子会话通过任务卡 `HANDOVER.context_notes` 上报，禁止直接修改 `context/`）。
3. **汇报格式**：主会话每次向用户输出总结或汇报时，必须严格遵守 `AGENTS.md` 中的「5 段式大白话输出规范」。
