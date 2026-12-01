<#
.SYNOPSIS
    V3 最终版：文档状态总线 + 多 Worktree 并发调度 + 硬门禁校验 + 自动解锁归档引擎
.EXAMPLE
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 doctor
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 dispatch
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 sync
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 collect T01
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\.ai\scripts\orchestrate.ps1 drop T01
#>

param(
    [Parameter(Position = 0)]
    [ValidateSet("dispatch", "sync", "collect", "drop", "doctor", "help")]
    [string]$Command = "help",

    [Parameter(Position = 1)]
    [string]$TargetTaskId
)

$ErrorActionPreference = "Stop"

# PowerShell 5.1 中，外部命令写 stderr 即使 2>$null 也会在 Stop 模式下升级为终止异常。
# 所有可能写 stderr 的外部命令统一走此函数，临时降级为 Continue，避免误炸停。
function Invoke-QuietNative {
    param([scriptblock]$ScriptBlock)
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        return & $ScriptBlock 2>$null
    } finally {
        $ErrorActionPreference = $previous
    }
}

# ======================== 用户项目个性化配置区 ========================
# 1. Worktree 启动时自动通过 Windows 目录联接秒复用的依赖目录（免重复 install）
$SharedDepDirs = @("node_modules", ".venv", "venv")

# 2. Worktree 启动时自动复制的测试环境变量文件（严禁放生产密钥 .env）
$CopyEnvFiles = @(".env.test", ".env.example")

# 3. 合并回 main 提交前自动执行的全量冒烟/回归命令（留空 "" 则跳过；如 "pytest" 或 "python evals/run.py"）
$SmokeTestCmd = ""

# 4. 可选：无头并发 CLI Agent 命令模板（留空 "" 则只建沙盒并打印一键口令）
#    示例（Claude Code 熔断限 25 步）：
#    $HeadlessAgentCmd = 'claude -p "{PROMPT}" --max-turns 25 --allowedTools "Edit,Write,Bash,Read"'
$HeadlessAgentCmd = ""

# 5. 日志无响应判定为 STALLED（疑似卡死）的超时分钟数
$StallMinutes = 10
# ======================================================================

$RepoRoot = (Invoke-QuietNative { git rev-parse --show-toplevel })
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($RepoRoot)) {
    Write-Host "[ERROR] 当前目录不在 Git 仓库内。" -ForegroundColor Red
    exit 1
}
$RepoRoot = (Resolve-Path $RepoRoot).Path
if (Test-Path (Join-Path $RepoRoot ".git") -PathType Leaf) {
    Write-Host "[ERROR] 请切回主仓库根目录执行此脚本，勿在子 Worktree 内运行。" -ForegroundColor Red
    exit 1
}

$RepoName   = Split-Path $RepoRoot -Leaf
$ParentDir  = Split-Path $RepoRoot -Parent
$TasksDir   = Join-Path $RepoRoot "docs\tasks"
$ArchiveDir = Join-Path $RepoRoot "docs\archive"
$StateFile  = Join-Path $RepoRoot "docs\STATE.md"
$MapFile    = Join-Path $RepoRoot "docs\PROJECT_MAP.md"
$SessionLogFile = Join-Path $RepoRoot "context\SESSION_LOG.md"
$LogsDir    = Join-Path $RepoRoot ".ai\logs"
# 所有终端提示与 STATE.md 下一步指令统一使用可直接复制的完整命令
$RunPrefix  = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$RepoRoot\.ai\scripts\orchestrate.ps1`""

# Markdown 表格单元格防呆：竖线转义，换行压成空格，避免撑坏表格列数
function Format-MarkdownCell {
    param([string]$Text)
    if ([string]::IsNullOrWhiteSpace($Text)) { return "" }
    $safe = $Text -replace '[\r\n]+', ' '
    $safe = $safe -replace '\|', '\|'
    return $safe
}

function Extract-JsonSection {
    param([string]$Content, [string]$StartTag, [string]$EndTag)
    $pattern = "(?s)$([regex]::Escape($StartTag)).*?```json\s*(.*?)\s*```.*?$([regex]::Escape($EndTag))"
    if ($Content -match $pattern) {
        try {
            return ($Matches[1] | ConvertFrom-Json)
        } catch {
            Write-Host "[WARN] 解析 $StartTag JSON 失败: $_" -ForegroundColor Yellow
            return $null
        }
    }
    return $null
}

function Parse-TaskDoc {
    param([string]$FilePath)
    $raw = Get-Content $FilePath -Raw -Encoding UTF8
    $info = [ordered]@{
        file_path = $FilePath
        file_name = (Split-Path $FilePath -Leaf)
        task_id   = ""
        title     = ""
        wave      = "1"
        status    = "UNKNOWN"
        branch    = ""
        config    = $null
        handover  = $null
    }

    if ($raw -match '(?s)^---\r?\n(.*?)\r?\n---') {
        foreach ($line in ($Matches[1] -split '\r?\n')) {
            if ($line -match '^([a-z_]+):\s*(.+)$') {
                $k = $Matches[1].Trim()
                $v = ($Matches[2] -replace '\s+#.*$', '').Trim()
                if ($info.Contains($k)) { $info[$k] = $v }
            }
        }
    }
    $info.config   = Extract-JsonSection -Content $raw -StartTag "<!-- TASK-CONFIG-START -->" -EndTag "<!-- TASK-CONFIG-END -->"
    $info.handover = Extract-JsonSection -Content $raw -StartTag "<!-- HANDOVER-START -->"    -EndTag "<!-- HANDOVER-END -->"
    return [PSCustomObject]$info
}

function Init-WorktreeEnv {
    param([string]$WtPath)
    # 1. 创建目录联接（Junction），零拷贝、免管理员权限复用依赖目录
    foreach ($dir in $SharedDepDirs) {
        $src = Join-Path $RepoRoot $dir
        $dst = Join-Path $WtPath $dir
        if ((Test-Path $src -PathType Container) -and (-not (Test-Path $dst))) {
            Invoke-QuietNative { cmd /c mklink /J "`"$dst`"" "`"$src`"" } | Out-Null
            if ($LASTEXITCODE -eq 0) {
                Write-Host "  [ENV] 已零拷贝映射依赖目录: $dir" -ForegroundColor DarkCyan
            }
        }
    }
    # 2. 复制测试环境文件
    foreach ($ef in $CopyEnvFiles) {
        $src = Join-Path $RepoRoot $ef
        $dst = Join-Path $WtPath $ef
        if ((Test-Path $src -PathType Leaf) -and (-not (Test-Path $dst))) {
            Copy-Item -Path $src -Destination $dst -Force
            Write-Host "  [ENV] 已复制测试配置文件: $ef" -ForegroundColor DarkCyan
        }
    }
}

function Remove-WorktreeSafely {
    param([string]$WtPath)
    if (-not (Test-Path $WtPath)) { return }
    # 关键安全动作：先用 rmdir 解除 Junction 映射，防止删除 Worktree 时误伤主仓库依赖
    foreach ($dir in $SharedDepDirs) {
        $dst = Join-Path $WtPath $dir
        if (Test-Path $dst) {
            $item = Get-Item $dst -Force
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                Invoke-QuietNative { cmd /c rmdir "`"$dst`"" } | Out-Null
            }
        }
    }
    git worktree remove --force $WtPath
}

function Get-ArchivedTaskIds {
    $ids = New-Object System.Collections.Generic.HashSet[string]
    if (Test-Path $ArchiveDir) {
        Get-ChildItem -Path $ArchiveDir -Filter "T*.md" -Recurse | ForEach-Object {
            if ($_.BaseName -match '^(T\d+)') { [void]$ids.Add($Matches[1].ToUpper()) }
        }
    }
    if (Test-Path $TasksDir) {
        Get-ChildItem -Path $TasksDir -Filter "T*.md" | ForEach-Object {
            $d = Parse-TaskDoc -FilePath $_.FullName
            if ($d.status -eq "ARCHIVED" -and $d.task_id) { [void]$ids.Add($d.task_id.ToUpper()) }
        }
    }
    # 跨迭代复用 Txx 编号时，归档区旧任务号不得误判本轮同号任务已完成
    if (Test-Path $TasksDir) {
        Get-ChildItem -Path $TasksDir -Filter "T*.md" | ForEach-Object {
            $d = Parse-TaskDoc -FilePath $_.FullName
            if ($d.task_id -and $d.status -ne "ARCHIVED") { [void]$ids.Remove($d.task_id.ToUpper()) }
        }
    }
    return $ids
}

function Unlock-DependentTasks {
    if (-not (Test-Path $TasksDir)) { return @() }
    # PowerShell 会把集合返回值按管道枚举，单元素会退化为字符串，必须显式收成数组
    $archived = @(Get-ArchivedTaskIds)
    $unlocked = @()

    Get-ChildItem -Path $TasksDir -Filter "T*.md" | Sort-Object Name | ForEach-Object {
        $doc = Parse-TaskDoc -FilePath $_.FullName
        if ($doc.status -ne "WAITING") { return }

        $deps = @()
        if ($doc.config -and $doc.config.depends_on) { $deps = @($doc.config.depends_on) }
        $allMet = $true
        foreach ($dep in $deps) {
            if (-not $archived.Contains($dep.ToString().ToUpper())) {
                $allMet = $false
                break
            }
        }

        if ($allMet) {
            $raw = Get-Content $_.FullName -Raw -Encoding UTF8
            $updated = $raw -replace '(?m)^status:\s*WAITING\b', 'status: READY'
            Set-Content -Path $_.FullName -Value $updated -Encoding UTF8
            $unlocked += $doc.task_id
            Write-Host "  [UNLOCKED] $($doc.task_id) 前置依赖已全部归档，自动解锁为 READY！" -ForegroundColor Green
        }
    }
    return $unlocked
}

function Update-ProjectMap {
    param($Doc)
    $utf8NoBom = New-Object Text.UTF8Encoding($false)
    if (-not (Test-Path $MapFile)) {
        $header = "# PROJECT_MAP — 项目模块与接口地图`n`n<!-- MAP-TABLE-START -->`n| 归档日期 | 任务号 | 核心模块与交付文件 | 对外暴露接口 / 能力摘要 |`n| :--- | :--- | :--- | :--- |`n<!-- MAP-TABLE-END -->`n"
        [IO.File]::WriteAllText($MapFile, $header, $utf8NoBom)
    }
    $files = if ($Doc.handover -and $Doc.handover.delivered_files) { ($Doc.handover.delivered_files -join ", ") } else { "见归档文档" }
    $iface = if ($Doc.handover -and $Doc.handover.public_interface) { $Doc.handover.public_interface } else { $Doc.title }
    $filesCell = Format-MarkdownCell $files
    $ifaceCell = Format-MarkdownCell $iface
    $row = "| $(Get-Date -Format 'yyyy-MM-dd') | ``$($Doc.task_id)`` | ``$filesCell`` | $ifaceCell |"

    $existing = Get-Content $MapFile -Raw -Encoding UTF8
    if ($existing -match '(?s)(<!-- MAP-TABLE-START -->)(.*?)(<!-- MAP-TABLE-END -->)') {
        $startTag = $Matches[1]
        $innerRaw = $Matches[2]
        $endTag   = $Matches[3]
        $innerLines = ($innerRaw -split '\r?\n') | Where-Object {
            -not [string]::IsNullOrWhiteSpace($_) -and ($_ -notmatch '暂无业务模块')
        }
        $updatedInner = ($innerLines + $row) -join "`n"
        $replacement = "$startTag`n$updatedInner`n$endTag"
        $updated = [regex]::Replace($existing, '(?s)<!-- MAP-TABLE-START -->.*?<!-- MAP-TABLE-END -->', { param($m) $replacement })
        [IO.File]::WriteAllText($MapFile, $updated, $utf8NoBom)
    } else {
        Add-Content -Path $MapFile -Value $row -Encoding UTF8
    }
    Write-Host "  [MAP] 已自动更新项目现状地图: docs/PROJECT_MAP.md" -ForegroundColor DarkCyan
}

function Update-SessionLog {
    param($Doc)
    $utf8NoBom = New-Object Text.UTF8Encoding($false)
    $contextDir = Split-Path $SessionLogFile -Parent
    if (-not (Test-Path $contextDir)) {
        New-Item -ItemType Directory -Force -Path $contextDir | Out-Null
    }
    if (-not (Test-Path $SessionLogFile)) {
        $header = "# SESSION_LOG — 跨 Agent 开发与交接流水账`n`n> 按时间倒序记录。每次有效开发、排障或 collect 归档收尾时追加一条。`n"
        [IO.File]::WriteAllText($SessionLogFile, $header, $utf8NoBom)
    }

    $files = if ($Doc.handover -and $Doc.handover.delivered_files) { ($Doc.handover.delivered_files -join ", ") } else { "见归档文档" }
    $iface = if ($Doc.handover -and $Doc.handover.public_interface) { $Doc.handover.public_interface } else { "无" }
    $notes = if ($Doc.handover -and $Doc.handover.context_notes) { $Doc.handover.context_notes } else { "无" }
    $nextAct = if ($Doc.handover -and $Doc.handover.next_action) { $Doc.handover.next_action } else { "运行 sync 检查后续波次" }
    $entry = @"
## $(Get-Date -Format 'yyyy-MM-dd HH:mm') | Agent: Sub-Agent ($($Doc.task_id)) | 归档 $($Doc.title)
- **改动摘要**：交付文件 ``$files``；对外接口：$iface
- **交接与坑点备注**：$notes
- **验证结果**：门禁 3 白名单与门禁 4 `verify_cmd` 实测通过，已 Squash 合并至 ``main``。
- **遗留 / 下一步**：$nextAct
"@

    $existing = Get-Content $SessionLogFile -Raw -Encoding UTF8
    $firstSection = $existing.IndexOf("`n## ")
    if ($firstSection -ge 0) {
        $updated = $existing.Insert($firstSection + 1, "$entry`n`n")
    } else {
        $updated = $existing.TrimEnd() + "`n`n$entry`n"
    }
    [IO.File]::WriteAllText($SessionLogFile, $updated, $utf8NoBom)
    Write-Host "  [CONTEXT] 已自动追加交接流水账: context/SESSION_LOG.md" -ForegroundColor DarkCyan
}

switch ($Command) {
    "help" {
        Write-Host "`n用法: $RunPrefix <命令> [任务编号]`n" -ForegroundColor Cyan
        Write-Host "  doctor          只读体检 6 项核心环境健康度（钩子/换行/BOM/忽略规则/上下文/入口）"
        Write-Host "  dispatch        批量创建 READY 任务的并发 Worktree、映射依赖，并生成/拉起子会话"
        Write-Host "  sync            跨目录巡检文档状态、分支提交数与卡死日志，局部刷新 docs/STATE.md"
        Write-Host "  collect <Txx>   执行白名单与验收命令硬核验 -> 合并 -> 冒烟 -> 移入归档 -> 自动解锁下波"
        Write-Host "  drop    <Txx>   安全卸载映射并销毁指定任务沙盒与分支`n"
    }

    "doctor" {
        Write-Host "`n正在执行跨 Agent 工程环境体检 (doctor)...`n" -ForegroundColor Cyan
        $failures = 0

        function Report-Check {
            param([bool]$Ok, [string]$Name, [string]$FixHint)
            if ($Ok) {
                Write-Host "  [PASS] $Name" -ForegroundColor Green
            } else {
                Write-Host "  [FAIL] $Name" -ForegroundColor Red
                if ($FixHint) { Write-Host "         修复建议: $FixHint" -ForegroundColor Yellow }
                $script:failures++
            }
        }

        $hooksPath = (Invoke-QuietNative { git config --get core.hooksPath })
        Report-Check ($LASTEXITCODE -eq 0 -and "$hooksPath".Trim() -eq ".ai/hooks") "Git core.hooksPath 指向 .ai/hooks" "git config core.hooksPath .ai/hooks"

        $hookFile = Join-Path $RepoRoot ".ai\hooks\pre-commit"
        $hookOk = $false
        if (Test-Path $hookFile) {
            $hb = [IO.File]::ReadAllBytes($hookFile)
            $hookOk = -not ($hb -contains 0x0D)
        }
        Report-Check $hookOk "pre-commit 钩子存在且为纯 LF 换行" "确保 .gitattributes 包含 '.ai/hooks/pre-commit text eol=lf' 并转换为 LF"

        $selfBytes = [IO.File]::ReadAllBytes($PSCommandPath)
        $hasBom = ($selfBytes.Length -ge 3 -and $selfBytes[0] -eq 0xEF -and $selfBytes[1] -eq 0xBB -and $selfBytes[2] -eq 0xBF)
        $tks = $null; $prsErr = $null
        [System.Management.Automation.Language.Parser]::ParseFile($PSCommandPath, [ref]$tks, [ref]$prsErr) | Out-Null
        Report-Check ($hasBom -and $prsErr.Count -eq 0) "orchestrate.ps1 具备 UTF-8 BOM 且语法无误" "以 UTF-8 with BOM 重新保存 .ai/scripts/orchestrate.ps1"

        Invoke-QuietNative { git check-ignore -q docs/STATE.md } | Out-Null
        $isIgnored = ($LASTEXITCODE -eq 0)
        $trackedState = (Invoke-QuietNative { git ls-files docs/STATE.md })
        Report-Check ($isIgnored -and [string]::IsNullOrWhiteSpace($trackedState)) "docs/STATE.md 已被 .gitignore 忽略且未受 Git 跟踪" "在 .gitignore 加入 docs/STATE.md 并执行 git rm --cached docs/STATE.md"

        $curFile = Join-Path $RepoRoot "context\CURRENT.md"
        $curOk = $false; $curCount = 0
        if (Test-Path $curFile) {
            $curCount = @(Get-Content $curFile -Encoding UTF8).Count
            $curOk = ($curCount -le 100)
        }
        Report-Check $curOk "context/CURRENT.md 存在且未超 100 行 (当前 $curCount 行)" "精简 context/CURRENT.md 至 100 行以内"

        $requiredPaths = @(
            "AGENTS.md", "CLAUDE.md", "GEMINI.md", "WORKBUDDY.md", "CODEBUDDY.md", "QWEN.md", "opencode.json",
            ".cursor\rules\00-context.mdc", ".trae\rules\project_rules.md", ".lingma\rules\project_rule.md", ".comate\rules\project_rules.md", ".dsh\rules\00-context.md",
            "context\DECISIONS.md", "context\SESSION_LOG.md", "context\ENV.md", "docs\WORKFLOW_REF.md"
        )
        $missing = @($requiredPaths | Where-Object { -not (Test-Path (Join-Path $RepoRoot $_)) })
        Report-Check ($missing.Count -eq 0) "多端入口指针与核心上下文文档齐全" ("缺失: " + ($missing -join ", "))

        $gitUser = (Invoke-QuietNative { git config --get user.name })
        $gitMail = (Invoke-QuietNative { git config --get user.email })
        if ([string]::IsNullOrWhiteSpace($gitUser) -or [string]::IsNullOrWhiteSpace($gitMail)) {
            Write-Host "  [WARN] Git user.name 或 user.email 未配置，首次提交前请先配置。" -ForegroundColor Yellow
        } else {
            Write-Host "  [INFO] Git 提交身份: $gitUser <$gitMail>" -ForegroundColor DarkCyan
        }

        if ($failures -gt 0) {
            Write-Host "`n[DOCTOR FAILED] 发现 $failures 项异常，请按上方提示修复。`n" -ForegroundColor Red
            exit 1
        }
        Write-Host "`n[DOCTOR PASS] 全部 6 项工程健康检查通过！`n" -ForegroundColor Green
    }

    "dispatch" {
        if (((git rev-parse --abbrev-ref HEAD).Trim()) -ne "main") {
            Write-Host "[BLOCKED] dispatch 必须在 main 分支执行，请先 git checkout main。" -ForegroundColor Red
            exit 1
        }
        # 新 Worktree 从 main 切出，未提交的 02_SPEC.md 与任务卡必须先落地
        $dirtyDocs = (git status --porcelain -- docs/)
        if (-not [string]::IsNullOrWhiteSpace($dirtyDocs)) {
            Write-Host "[BLOCKED] docs/ 存在未提交改动，请先提交 02_SPEC.md 与任务卡再派发：" -ForegroundColor Red
            Write-Host $dirtyDocs
            exit 1
        }
        if (-not (Test-Path $TasksDir)) {
            Write-Host "[ERROR] 任务目录不存在: $TasksDir" -ForegroundColor Red
            exit 1
        }
        New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

        $dispatched = @()
        Get-ChildItem -Path $TasksDir -Filter "T*.md" | Sort-Object Name | ForEach-Object {
            $doc = Parse-TaskDoc -FilePath $_.FullName
            if ([string]::IsNullOrWhiteSpace($doc.task_id) -or [string]::IsNullOrWhiteSpace($doc.branch)) {
                Write-Host "[WARN] 任务卡 $($_.Name) 缺少 task_id 或 branch，已跳过，请先补全。" -ForegroundColor Yellow
                return
            }
            if ($doc.status -ne "READY") { return }

            $id     = $doc.task_id.ToUpper()
            $wtPath = Join-Path $ParentDir "$RepoName-wt-$id"
            $branch = $doc.branch

            if (-not (Test-Path $wtPath)) {
                Write-Host "[DISPATCH] 创建并发沙盒 $id -> $wtPath ($branch)" -ForegroundColor Cyan
                git worktree add -b $branch $wtPath main
                if ($LASTEXITCODE -ne 0) {
                    Write-Host "[ERROR] 创建 Worktree 失败，请检查 main 分支或重名分支。" -ForegroundColor Red
                    exit 1
                }
            } else {
                Write-Host "[SKIP] 沙盒已存在: $wtPath" -ForegroundColor Yellow
            }

            Init-WorktreeEnv -WtPath $wtPath

            $prompt = "请严格遵循根目录 AGENTS.md 的【角色 B：子会话】协议，读取 docs/02_SPEC.md、docs/tasks/$($doc.file_name) 并只读参考 context/DECISIONS.md 与 context/ENV.md（严禁修改 context/），独立完成开发、测试与 MVE 实测，严格填写 HANDOVER JSON 块（如有坑点或跨会话交接建议请填在 context_notes）并提交到当前分支。"
            $dispatched += [PSCustomObject]@{ Id = $id; Title = $doc.title; WtPath = $wtPath; Prompt = $prompt }

            if (-not [string]::IsNullOrWhiteSpace($HeadlessAgentCmd)) {
                $logFile = Join-Path $LogsDir "$id.log"
                $escapedPrompt = $prompt -replace '"', '\"'
                $runCmd = $HeadlessAgentCmd.Replace("{PROMPT}", $escapedPrompt)
                Write-Host "  [AUTO] 后台拉起无头子会话 (日志: .ai/logs/$id.log)..." -ForegroundColor Green
                Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$wtPath'; $runCmd 2>&1 | Tee-Object -FilePath '$logFile'"
            }
        }

        if ($dispatched.Count -eq 0) {
            Write-Host "[INFO] 当前没有状态为 READY 的待派发任务。" -ForegroundColor Yellow
            exit 0
        }

        Write-Host "`n==========================================================================" -ForegroundColor Green
        Write-Host " 已就绪 $($dispatched.Count) 个并发 Worktree 沙盒（依赖环境已自动映射）" -ForegroundColor Green
        Write-Host "==========================================================================" -ForegroundColor Green
        foreach ($d in $dispatched) {
            Write-Host "`n>>> [$($d.Id)] $($d.Title)" -ForegroundColor Cyan
            Write-Host "    工作目录 : $($d.WtPath)"
            Write-Host "    一键口令 : $($d.Prompt)" -ForegroundColor Yellow
        }
        Write-Host "`n提示：随时运行 '$RunPrefix sync' 自动巡检进度与卡死告警。`n"
    }

    "sync" {
        New-Item -ItemType Directory -Force -Path (Join-Path $RepoRoot "docs") | Out-Null
        $rows = @()
        $readyMerge = @()
        $readyDispatch = @()
        $alerts = @()

        Write-Host "`n正在跨 Worktree 自动巡检全局进度与客观探针...`n" -ForegroundColor Cyan
        if (Test-Path $TasksDir) {
            Get-ChildItem -Path $TasksDir -Filter "T*.md" | Sort-Object Name | ForEach-Object {
                $mainDoc = Parse-TaskDoc -FilePath $_.FullName
                $id = $mainDoc.task_id.ToUpper()
                $wtPath = Join-Path $ParentDir "$RepoName-wt-$id"
                $wtDocPath = Join-Path $wtPath "docs\tasks\$($_.Name)"

                $liveDoc = if (Test-Path $wtDocPath) { Parse-TaskDoc -FilePath $wtDocPath } else { $mainDoc }
                $status = $liveDoc.status
                if ($liveDoc.handover -and $liveDoc.handover.status -and $liveDoc.handover.status -ne "PENDING") {
                    $status = $liveDoc.handover.status
                }

                # 客观探针 1：分支相对 main 的提交次数（分支不存在直接记 0，避免 stderr 在 Stop 模式炸停）
                $commits = "0"
                if (-not [string]::IsNullOrWhiteSpace($liveDoc.branch)) {
                    Invoke-QuietNative { git show-ref --verify --quiet "refs/heads/$($liveDoc.branch)" } | Out-Null
                    if ($LASTEXITCODE -eq 0) {
                        $count = Invoke-QuietNative { git rev-list --count "main..$($liveDoc.branch)" }
                        if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($count)) {
                            $commits = ($count | Select-Object -First 1)
                        }
                    }
                }

                # 客观探针 2：日志卡死检测
                $logFile = Join-Path $LogsDir "$id.log"
                if ($status -eq "RUNNING" -and (Test-Path $logFile)) {
                    $idleMins = ((Get-Date) - (Get-Item $logFile).LastWriteTime).TotalMinutes
                    if ($idleMins -gt $StallMinutes) {
                        $status = "STALLED"
                        $alerts += "$id(日志已停滞 $([math]::Round($idleMins,0)) 分钟)"
                    }
                }

                if ($status -eq "READY_FOR_MERGE") { $readyMerge += $id }
                elseif ($status -eq "READY")       { $readyDispatch += $id }
                elseif ($status -eq "BLOCKED")     { $alerts += "$id(已阻塞)" }

                $note = "待启动"
                if ($liveDoc.handover) {
                    if ($liveDoc.handover.blockers) { $note = "阻塞: $($liveDoc.handover.blockers)" }
                    elseif ($liveDoc.handover.next_action) { $note = $liveDoc.handover.next_action }
                }

                $titleCell = Format-MarkdownCell $liveDoc.title
                $noteCell  = Format-MarkdownCell $note
                $rows += "| ``$id`` | $titleCell | Wave $($liveDoc.wave) | **$status** | $commits | $noteCell |"
                Write-Host ("  [{0,-15}] {1} (Commits:{2}) -> {3}" -f $status, $id, $commits, $note)
            }
        }

        if ($rows.Count -eq 0) {
            $rows += "| - | 当前无活跃任务（均已归档） | - | **ALL_DONE** | - | 可运行全量回归测试并生成 docs/04_REVIEW.md |"
        }

        $nextCmd = "等待活跃子会话完成实现后再次执行 sync。"
        if ($alerts.Count -gt 0) {
            $nextCmd = "检测到异常任务 [$($alerts -join ', ')]，请主会话读取对应任务文档与 .ai/logs/ 介入排障。"
        } elseif ($readyMerge.Count -gt 0) {
            $nextCmd = "执行 '$RunPrefix collect $($readyMerge[0])' 进行硬核验合并与归档。"
        } elseif ($readyDispatch.Count -gt 0) {
            $nextCmd = "有已解锁的待派发任务 [$($readyDispatch -join ', ')]，可执行 '$RunPrefix dispatch' 并发启动。"
        } elseif ((Test-Path $TasksDir) -and @(Get-ChildItem -Path $TasksDir -Filter "T*.md").Count -eq 0) {
            $nextCmd = "所有任务已清空归档！请回到主会话运行回归测试并生成 docs/04_REVIEW.md 收尾。"
        }

        $autoBlock = @"
<!-- AUTO-BOARD-START -->
- **最后自动巡检时间**: $(Get-Date -Format "yyyy-MM-dd HH:mm:ss")
- **主控下一步指令**: **$nextCmd**

| Task ID | 任务名称 | 波次 | 实时状态 | 分支提交数 | 交接指令 / 阻塞详情 |
| :--- | :--- | :---: | :---: | :---: | :--- |
$($rows -join "`n")
<!-- AUTO-BOARD-END -->
"@

        # 局部锚点刷新，绝对保留用户在 STATE.md 顶部或底部写的备忘内容
        if (Test-Path $StateFile) {
            $existing = Get-Content $StateFile -Raw -Encoding UTF8
            if ($existing -match '(?s)<!-- AUTO-BOARD-START -->.*?<!-- AUTO-BOARD-END -->') {
                $updated = [regex]::Replace($existing, '(?s)<!-- AUTO-BOARD-START -->.*?<!-- AUTO-BOARD-END -->', { param($m) $autoBlock })
                Set-Content -Path $StateFile -Value $updated -Encoding UTF8
            } else {
                Add-Content -Path $StateFile -Value "`n$autoBlock" -Encoding UTF8
            }
        } else {
            $initState = "# 项目全局状态总控台 (STATE)`n> 此区域外可自由记录你的全局备忘，sync 脚本仅局部更新下方自动看板。`n`n$autoBlock`n"
            Set-Content -Path $StateFile -Value $initState -Encoding UTF8
        }

        Write-Host "`n[SYNC DONE] 已局部刷新 docs/STATE.md" -ForegroundColor Green
        Write-Host "[NEXT] $nextCmd`n" -ForegroundColor Yellow
    }

    "collect" {
        if ([string]::IsNullOrWhiteSpace($TargetTaskId)) {
            Write-Host "[ERROR] 请指定任务编号，例如: collect T01" -ForegroundColor Red
            exit 1
        }
        $id = $TargetTaskId.ToUpper()

        # 门禁 0：主仓库状态核验
        if (((git rev-parse --abbrev-ref HEAD).Trim()) -ne "main") {
            Write-Host "[BLOCKED] 主仓库不在 main 分支，请先 git checkout main。" -ForegroundColor Red
            exit 1
        }
        if (-not [string]::IsNullOrWhiteSpace((git status --porcelain))) {
            Write-Host "[BLOCKED] 主仓库 main 分支存在未提交改动，请先处理干净。" -ForegroundColor Red
            exit 1
        }

        # 精确匹配 T01-*.md 或 T01.md，防止 T1 误匹配 T10
        $mainTaskFile = Get-ChildItem -Path $TasksDir -Filter "T*.md" |
            Where-Object { $_.BaseName -match ("^" + [regex]::Escape($id) + "(-|$)") } |
            Select-Object -First 1
        if (-not $mainTaskFile) {
            Write-Host "[ERROR] 在 docs/tasks/ 中未找到任务 $id。" -ForegroundColor Red
            exit 1
        }

        $wtPath = Join-Path $ParentDir "$RepoName-wt-$id"
        $wtTaskFile = Join-Path $wtPath "docs\tasks\$($mainTaskFile.Name)"
        if (-not (Test-Path $wtPath)) {
            Write-Host "[ERROR] 未找到沙盒目录: $wtPath" -ForegroundColor Red
            exit 1
        }

        # 门禁 1：检查沙盒是否有漏提交的文件
        $wtDirty = git -C $wtPath status --porcelain
        if (-not [string]::IsNullOrWhiteSpace($wtDirty)) {
            Write-Host "[BLOCKED] 沙盒 '$wtPath' 有未提交改动，拒绝合并以防丢代码：" -ForegroundColor Red
            Write-Host $wtDirty
            exit 1
        }

        # 信任边界：branch、whitelist、verify_cmd、title 一律以 main 上冻结的任务卡为准。
        # 沙盒任务卡由子会话持有写权限，只允许提供 handover 交接回执，防止配置被篡改绕过门禁。
        $mainTaskRaw = Get-Content $mainTaskFile.FullName -Raw -Encoding UTF8
        $wtTaskRaw   = Get-Content $wtTaskFile -Raw -Encoding UTF8
        $wtHandoverSection = $null
        if ($wtTaskRaw -match '(?s)(<!-- HANDOVER-START -->.*?<!-- HANDOVER-END -->)') {
            $wtHandoverSection = $Matches[1]
        }
        $mainDoc = Parse-TaskDoc -FilePath $mainTaskFile.FullName
        $wtDoc   = Parse-TaskDoc -FilePath $wtTaskFile
        $doc = $mainDoc
        $doc.handover = $wtDoc.handover
        $branch = $doc.branch

        # 门禁 2：核验 JSON 交接回执完整性
        if (-not $doc.handover -or $doc.handover.status -ne "READY_FOR_MERGE" -or $doc.handover.mve_passed -ne $true) {
            Write-Host "[BLOCKED] 任务 $id 的 HANDOVER JSON 缺失，或 status 不为 READY_FOR_MERGE，或 mve_passed 不为 true，拒绝合并！" -ForegroundColor Red
            exit 1
        }
        if ([string]::IsNullOrWhiteSpace($branch)) {
            Write-Host "[BLOCKED] 任务 $id 的 branch 字段为空，无法核验改动范围，拒绝合并！" -ForegroundColor Red
            exit 1
        }

        # 门禁 3：物理文件白名单硬核查（防越界重构）
        Write-Host "[1/6] 正在执行文件白名单物理核查..." -ForegroundColor Cyan
        $wtBranch = ((git -C $wtPath rev-parse --abbrev-ref HEAD).Trim())
        if ($wtBranch -ne $branch) {
            Write-Host "[BLOCKED] 沙盒当前分支为 '$wtBranch'，与任务卡声明的 '$branch' 不一致，拒绝合并！" -ForegroundColor Red
            exit 1
        }
        $allowed = New-Object System.Collections.Generic.HashSet[string]
        [void]$allowed.Add(("docs/tasks/$($mainTaskFile.Name)").ToLower())
        if ($doc.config -and $doc.config.whitelist) {
            foreach ($w in $doc.config.whitelist) {
                $norm = ($w.ToString() -replace '\\', '/') -replace '^\./', ''
                $norm = $norm.ToLower()
                [void]$allowed.Add($norm)
            }
        }
        $diffOut = @(git -c core.quotepath=false diff --name-only --no-renames "main...$branch")
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[BLOCKED] 核验分支差异失败（git diff 退出码 $LASTEXITCODE），拒绝合并！" -ForegroundColor Red
            exit 1
        }
        $changedFiles = $diffOut | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
        $violations = @()
        foreach ($cf in $changedFiles) {
            $normCf = ($cf.Trim() -replace '\\', '/').ToLower()
            if (-not $allowed.Contains($normCf)) { $violations += $cf }
        }
        if ($violations.Count -gt 0) {
            Write-Host "[BLOCKED] 检测到越界修改白名单之外的文件，已物理拦截合并！" -ForegroundColor Red
            $violations | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
            exit 1
        }
        Write-Host "  [PASS] 全部 $($changedFiles.Count) 个改动文件均在白名单内。" -ForegroundColor Green

        # 门禁 4：反幻觉实测，脚本亲自在沙盒重跑 verify_cmd
        if ($doc.config -and (-not [string]::IsNullOrWhiteSpace($doc.config.verify_cmd))) {
            Write-Host "[2/6] 正在沙盒内重跑验收命令以防 AI 幻觉: $($doc.config.verify_cmd)" -ForegroundColor Cyan
            Push-Location $wtPath
            try {
                cmd /c $doc.config.verify_cmd
                if ($LASTEXITCODE -ne 0) {
                    Write-Host "[BLOCKED] 验收命令实测失败（退出码 $LASTEXITCODE），已拦截合并！请退回子会话修复。" -ForegroundColor Red
                    exit 1
                }
            } finally {
                Pop-Location
            }
            Write-Host "  [PASS] 验收命令实测 100% 通过！" -ForegroundColor Green
        }

        # 步骤 5：Squash Merge 回 main + 二次集成冒烟预检
        Write-Host "[3/6] 正在将 '$branch' Squash Merge 回 main..." -ForegroundColor Cyan
        git merge --squash $branch
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[CONFLICT] 自动合并发生冲突！请手动解决冲突，或执行 git reset --hard HEAD 回退。" -ForegroundColor Red
            exit 1
        }

        if (-not [string]::IsNullOrWhiteSpace($SmokeTestCmd)) {
            Write-Host "[4/6] 正在 main 上执行集成冒烟防漂移检测: $SmokeTestCmd" -ForegroundColor Cyan
            cmd /c $SmokeTestCmd
            if ($LASTEXITCODE -ne 0) {
                Write-Host "[SMOKE FAILED] 合并后主干冒烟失败！已中止提交，保留冲突现场供排查（若需撤回请运行 git reset --hard HEAD）。" -ForegroundColor Red
                exit 1
            }
            Write-Host "  [PASS] 主干集成冒烟通过！" -ForegroundColor Green
        }

        # 步骤 6：移动式归档（仅保留 main 冻结正文 + 沙盒 HANDOVER 回执，防止归档文档被篡改） + 自动更新 PROJECT_MAP + 解锁下一波次
        Write-Host "[5/6] 正在移动归档任务文档、更新 PROJECT_MAP 并解锁后续波次..." -ForegroundColor Cyan
        $mergedTaskFile = Join-Path $TasksDir $mainTaskFile.Name
        if (Test-Path $mergedTaskFile) {
            $archivedRaw = $mainTaskRaw -replace '(?m)^status:\s*[A-Z_]+', 'status: ARCHIVED'
            if ($wtHandoverSection -and ($archivedRaw -match '(?s)<!-- HANDOVER-START -->.*?<!-- HANDOVER-END -->')) {
                $archivedRaw = [regex]::Replace($archivedRaw, '(?s)<!-- HANDOVER-START -->.*?<!-- HANDOVER-END -->', { param($m) $wtHandoverSection })
            }
            $monthDir = Join-Path $ArchiveDir (Get-Date -Format "yyyy-MM")
            New-Item -ItemType Directory -Force -Path $monthDir | Out-Null
            [IO.File]::WriteAllText((Join-Path $monthDir $mainTaskFile.Name), $archivedRaw, (New-Object Text.UTF8Encoding($false)))
            Remove-Item -Path $mergedTaskFile -Force
        }

        Update-ProjectMap -Doc $doc
        Update-SessionLog -Doc $doc
        $unlocked = Unlock-DependentTasks

        # 授权来源必须是门禁 3 已核验的 Git 实际路径，与 pre-commit 的严格大小写匹配保持同一套标准
        # 绝不填写任务卡 whitelist 的原始写法，避免门禁 3 忽略大小写放行、钩子严格匹配拦截的半归档现场
        New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null
        $allowlistFile = Join-Path $LogsDir ".squash_allowlist"
        $allowLines = @($changedFiles | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
        # 强制纯 LF：WriteAllLines 在 Windows 下写 CRLF，会让 Git Bash 的 grep -Fxq 整行匹配失败
        $allowText = ($allowLines -join "`n") + "`n"
        [IO.File]::WriteAllText($allowlistFile, $allowText, (New-Object Text.UTF8Encoding($false)))

        git add docs/
        if (Test-Path $SessionLogFile) { git add context/SESSION_LOG.md }
        $env:AI_SQUASH_MERGE = "1"
        try {
            git commit -m "feat($id): $($doc.title) [门禁通过并已归档]"
            if ($LASTEXITCODE -ne 0) {
                Write-Host "[ERROR] 提交被 pre-commit 拦截，请检查输出。" -ForegroundColor Red
                exit 1
            }
        } finally {
            Remove-Item Env:\AI_SQUASH_MERGE -ErrorAction SilentlyContinue
            Remove-Item $allowlistFile -ErrorAction SilentlyContinue
        }

        Write-Host "[6/6] 正在安全卸载依赖联接并清理沙盒与临时分支..." -ForegroundColor Cyan
        Remove-WorktreeSafely -WtPath $wtPath
        git branch -D $branch

        & $PSCommandPath sync
        Write-Host "[DONE] 任务 $id 全流程闭环交付完成！" -ForegroundColor Green
        if ($unlocked.Count -gt 0) {
            Write-Host "[AUTO-UNLOCK] 已自动解锁下一波次任务: $($unlocked -join ', ')，可直接运行 dispatch 继续！`n" -ForegroundColor Yellow
        }
    }

    "drop" {
        if ([string]::IsNullOrWhiteSpace($TargetTaskId)) {
            Write-Host "[ERROR] 请指定任务编号，例如: drop T01" -ForegroundColor Red
            exit 1
        }
        $id = $TargetTaskId.ToUpper()
        $wtPath = Join-Path $ParentDir "$RepoName-wt-$id"
        $confirm = Read-Host "确认彻底销毁任务 $id 的 Worktree 沙盒与临时分支？未合并改动将丢失 (y/N)"
        if ($confirm -ne "y" -and $confirm -ne "Y") { exit 0 }

        Remove-WorktreeSafely -WtPath $wtPath
        $branches = @(git branch --list "feat/$id" "feat/$id-*") | ForEach-Object { $_.Trim().TrimStart('*').Trim() } | Where-Object { $_ -ne "" }
        foreach ($b in $branches) { git branch -D $b }
        Write-Host "[DONE] 任务 $id 沙盒与分支已安全清理。`n" -ForegroundColor Green
        & $PSCommandPath sync
    }
}
