# Portable Windows installer for agy-code-mode
# Copies the Antigravity plugin bundle to %USERPROFILE%\.gemini\config\plugins\agy-code-mode
# and installs a `cm.cmd` shim into %USERPROFILE%\.local\bin (added to User PATH if missing).
# Optionally creates a Desktop shortcut for the live HTML monitor (`cm web`) ONLY with user consent.

param(
    [switch]$WithShortcut,
    [switch]$NoShortcut
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$pluginDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\agy-code-mode"
$shimDir = Join-Path $env:USERPROFILE ".local\bin"
$shimPath = Join-Path $shimDir "cm.cmd"

Write-Host "Installing agy-code-mode plugin to $pluginDir ..."

# Overwrite in place (Antigravity may hold plugin files open while running, so never delete the folder)
New-Item -ItemType Directory -Force -Path $pluginDir | Out-Null

# Copy only plugin runtime files (exclude .git, benchmark, test)
$filesToCopy = @("plugin.json", "README.md", "LICENSE")
foreach ($f in $filesToCopy) {
    $src = Join-Path $repoRoot $f
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination (Join-Path $pluginDir $f) -Force
    }
}

$dirsToCopy = @("assets", "core", "bin", "skills", "rules")
foreach ($d in $dirsToCopy) {
    $src = Join-Path $repoRoot $d
    $dst = Join-Path $pluginDir $d
    if (Test-Path $src) {
        New-Item -ItemType Directory -Force -Path $dst | Out-Null
        Copy-Item -Path (Join-Path $src "*") -Destination $dst -Recurse -Force
    }
}

# Create portable cm.cmd shim using %USERPROFILE% (no hardcoded usernames)
New-Item -ItemType Directory -Force -Path $shimDir | Out-Null
$shimContent = @(
    '@echo off',
    'setlocal',
    'if not defined NODE_BIN (',
    '  set "NODE_BIN=node"',
    '  where node >nul 2>&1',
    '  if errorlevel 1 if exist "C:\Program Files\nodejs\node.exe" set "NODE_BIN=C:\Program Files\nodejs\node.exe"',
    ')',
    '"%NODE_BIN%" "%USERPROFILE%\.gemini\config\plugins\agy-code-mode\bin\cm.mjs" %*'
) -join "`r`n"
Set-Content -Path $shimPath -Value ($shimContent + "`r`n") -Encoding Ascii -NoNewline

# Ensure %USERPROFILE%\.local\bin is in User PATH
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
$pathParts = if ($userPath) { $userPath -split ';' | Where-Object { $_ -ne '' } } else { @() }
$alreadyInPath = $pathParts | Where-Object { $_.TrimEnd('\') -ieq $shimDir.TrimEnd('\') }
if (-not $alreadyInPath) {
    $newPath = ($pathParts + $shimDir) -join ';'
    [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
    Write-Host "Added $shimDir to User PATH."
}
if ($env:Path -notlike "*$shimDir*") {
    $env:Path = "$shimDir;$env:Path"
}

# Resolve node.exe for verification
$nodeExe = if ($env:NODE_BIN -and (Test-Path $env:NODE_BIN)) { $env:NODE_BIN } else { (Get-Command node -ErrorAction SilentlyContinue).Source }
if (-not $nodeExe -and (Test-Path "C:\Program Files\nodejs\node.exe")) { $nodeExe = "C:\Program Files\nodejs\node.exe" }
if (-not $nodeExe) {
    throw "Node.js (v20+) not found in PATH or C:\Program Files\nodejs\node.exe. Install Node.js or set NODE_BIN."
}

# Verify
$ver = & $nodeExe (Join-Path $pluginDir "bin\cm.mjs") tools
if ($LASTEXITCODE -ne 0) {
    throw "Verification failed!"
}

Write-Host "Installed agy-code-mode successfully!"
Write-Host "  Plugin: $pluginDir"
Write-Host "  CLI:    $shimPath (run 'cm help' or 'cm web' in any new terminal)"

# Optional 1-click Desktop shortcut for the live HTML monitor (explicit user consent only)
$createShortcut = $false
if ($WithShortcut) {
    $createShortcut = $true
} elseif (-not $NoShortcut -and [Environment]::UserInteractive) {
    try {
        $ans = Read-Host "Create a 1-click 'Code Mode Stats' Desktop shortcut for the live HTML monitor? (y/N)"
        if ($ans -match '^(y|yes)$') { $createShortcut = $true }
    } catch {
        $createShortcut = $false
    }
}

if ($createShortcut) {
    $desktop = [Environment]::GetFolderPath("Desktop")
    $lnk = Join-Path $desktop "Code Mode Stats.lnk"
    $ws = New-Object -ComObject WScript.Shell
    $sc = $ws.CreateShortcut($lnk)
    $sc.TargetPath = "powershell.exe"
    $sc.Arguments = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "$env:Path = [Environment]::GetEnvironmentVariable(''Path'',''User'') + '';'' + [Environment]::GetEnvironmentVariable(''Path'',''Machine''); cm web"'
    $sc.WindowStyle = 7
    $sc.Description = "Open Code Mode Live HTML Savings Monitor"
    $sc.IconLocation = "shell32.dll,21"
    $sc.Save()
    Write-Host "  Shortcut: $lnk"
}
