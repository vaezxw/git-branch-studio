param(
  [string]$PluginDir = (Join-Path $env:USERPROFILE ".gemini\config\plugins\git-branch-studio")
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Resolve-Path (Join-Path $scriptDir "..\..")
$exeSrc = Join-Path $repoRoot "target\release\gbs.exe"

if (-not (Test-Path $exeSrc)) {
  throw "未找到 $exeSrc，请先在仓库根目录执行: cargo build --release -p gbs-cli"
}

$binDir = Join-Path $PluginDir "bin"
New-Item -ItemType Directory -Force $binDir | Out-Null

# 复制插件清单、技能、规则、徽标与原生二进制
Copy-Item -Force (Join-Path $scriptDir "plugin.json") $PluginDir
Copy-Item -Force (Join-Path $scriptDir "README.md") $PluginDir
Copy-Item -Recurse -Force (Join-Path $scriptDir "assets") $PluginDir
Copy-Item -Recurse -Force (Join-Path $scriptDir "rules") $PluginDir
Copy-Item -Recurse -Force (Join-Path $scriptDir "skills") $PluginDir
$exeDest = Join-Path $binDir "gbs.exe"
Copy-Item -Force $exeSrc $exeDest

# Antigravity 启动插件 MCP Server 时不对 command 展开 ${PLUGIN_ROOT}，因此生成绝对路径 mcp_config.json
$normalizedExe = $exeDest.Replace('\', '/')
$mcpConfig = @{
  mcpServers = @{
    "git-branch-studio" = @{
      command = $normalizedExe
      args = @("mcp")
    }
  }
} | ConvertTo-Json -Depth 4

Set-Content -Path (Join-Path $PluginDir "mcp_config.json") -Value $mcpConfig -Encoding UTF8

Write-Output "已安装 Git Branch Studio 插件至: $PluginDir"
Write-Output "MCP 可执行文件绝对路径: $normalizedExe"
