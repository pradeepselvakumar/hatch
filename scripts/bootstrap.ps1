<#
Installs Hatch prerequisites for the current Windows user only, then configures
an isolated Hatch VS Code profile. Double-click bootstrap.cmd from the extracted
release folder, or run this script manually from that folder.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$logPrefix = 'Hatch-Code'
$installLog = $null
$installIssues = @{ KeepLog = $false }
try {
  $logName = $logPrefix + ("-Install-{0:yyyyMMdd-HHmmss-fff}-$PID.log" -f (Get-Date))
  $file = Join-Path ([IO.Path]::GetTempPath()) ("hatch-log-" + [guid]::NewGuid() + ".log")
  Start-Transcript -LiteralPath $file -NoClobber | Out-Null
  $installLog = $file
} catch {
  Write-Warning 'Cannot save the installation log. Please save any terminal errors.'
}

# Windows PowerShell transcripts omit native output sent directly to the console.
function Invoke-InstallerTool($tool, [string[]]$arguments, [switch]$LanguageSetup) {
  $executable = (Get-Command $tool -ErrorAction Stop).Source
  $ErrorActionPreference = 'Continue'
  $headingShown = $false
  & $executable @arguments 2>&1 | ForEach-Object {
    $line = "$_"
    if ($LanguageSetup -and $line -ceq 'Installing extensions...') {
      # VS Code repeats this heading for each independent install or retry.
      if (!$headingShown) { Write-Host $line }
      $headingShown = $true
    } elseif ($LanguageSetup -and $line -cmatch '^\[HATCH_PROMPT\](.*)$') {
      Write-Host -NoNewline $Matches[1]
    } else {
      Write-Host $line
    }
  }
  if ($LanguageSetup -and $LASTEXITCODE -eq 2) {
    $installIssues.KeepLog = $true
  } elseif ($LASTEXITCODE -ne 0) { throw "$tool failed with exit code $LASTEXITCODE." }
}

try {
$RepositoryRoot = Split-Path -Parent $PSScriptRoot
$BrandingPath = Join-Path $RepositoryRoot 'cli\branding.json'
if (-not (Test-Path -LiteralPath $BrandingPath)) { throw 'The extracted installer is missing cli\branding.json.' }
$Branding = Get-Content -LiteralPath $BrandingPath -Raw -Encoding UTF8 | ConvertFrom-Json
$ProductName = [string]$Branding.productName
$CommandName = [string]$Branding.commandName
$IconRelativePath = if ($null -eq $Branding.iconPath) { $null } else { [string]$Branding.iconPath }
$HatchHome = if ($env:HATCH_HOME) { $env:HATCH_HOME } else { Join-Path $HOME '.hatch' }
$NodeHome = Join-Path $HatchHome 'runtime\node'
$AppHome = Join-Path $HatchHome 'app'
$UserCodeBin = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\bin'
$UserGitBin = Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd'

function Test-Command([string]$Name) {
  return $null -ne (Get-Command $Name -ErrorAction SilentlyContinue)
}

function Add-UserPath([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return }
  if ($env:Path -notlike "*$Path*") { $env:Path = "$Path;$env:Path" }
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ([string]::IsNullOrEmpty($userPath)) { $userPath = $Path }
  elseif ($userPath -notlike "*$Path*") { $userPath = "$Path;$userPath" }
  [Environment]::SetEnvironmentVariable('Path', $userPath, 'User')
}

function Install-WingetPackage([string]$Id, [string]$Name, [string[]]$ExtraArgs = @(), [switch]$InstallerControlsScope) {
  Write-Host "Installing $Name for the current user..."
  $arguments = @('install', '--id', $Id, '--exact', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements')
  if (-not $InstallerControlsScope) { $arguments += @('--scope', 'user') }
  $arguments += $ExtraArgs
  Invoke-InstallerTool winget $arguments
}

function Install-UserNode {
  $nodeExe = Join-Path $NodeHome 'node.exe'
  if (Test-Path -LiteralPath $nodeExe) { Add-UserPath $NodeHome; return }

  $existingNode = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($existingNode) {
    $existingHome = Split-Path -Parent $existingNode.Source
    $existingNpm = Join-Path $existingHome 'npm.cmd'
    try {
      $version = & $existingNode.Source --version 2>$null
      if ($LASTEXITCODE -eq 0 -and $version -match '^v(\d+)\.\d+\.\d+$' -and [int]$Matches[1] -ge 18 -and (Test-Path -LiteralPath $existingNpm)) {
        & $existingNpm --version 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) {
          $script:NodeHome = $existingHome
          $env:Path = "$existingHome;$env:Path"
          Write-Host "Using existing Node.js $version at $existingHome"
          return
        }
      }
    } catch { Write-Verbose 'Existing Node.js/npm could not be used; downloading a private runtime.' }
  }

  Write-Host 'Installing Node.js LTS for the current user...'
  $architecture = if ([Environment]::Is64BitOperatingSystem) { if ([Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq 'Arm64') { 'arm64' } else { 'x64' } } else { 'x86' }
  # Node 24 is the current long-term-support release. Its manifest avoids the
  # inconsistent JSON-array handling of Windows PowerShell 5.1.
  $manifestUrl = 'https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt'
  $manifest = (Invoke-WebRequest -Uri $manifestUrl -UseBasicParsing -UserAgent 'Hatch-Code Bootstrap').Content
  $archivePattern = "(?m)^([a-fA-F0-9]{64})\s+(node-(v\d+\.\d+\.\d+)-win-$architecture\.zip)\s*$"
  $archiveMatch = [regex]::Match($manifest, $archivePattern)
  if (-not $archiveMatch.Success) { throw "Could not find a Node.js 24 LTS archive for Windows $architecture." }
  $expectedHash = $archiveMatch.Groups[1].Value.ToLowerInvariant()
  $archiveFileName = $archiveMatch.Groups[2].Value
  $version = $archiveMatch.Groups[3].Value
  $downloadUrl = "https://nodejs.org/dist/$version/$archiveFileName"

  $temporaryRoot = Join-Path ([IO.Path]::GetTempPath()) "hatch-node-$version-$architecture"
  $archive = Join-Path $temporaryRoot 'node.zip'
  try {
    New-Item -ItemType Directory -Path $temporaryRoot -Force | Out-Null
    Write-Host "Downloading $downloadUrl"
    Invoke-WebRequest -Uri $downloadUrl -OutFile $archive -UseBasicParsing -UserAgent 'Hatch-Code Bootstrap'
    $actualHash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $expectedHash) { throw 'The downloaded Node.js archive did not match its published checksum.' }
    Expand-Archive -LiteralPath $archive -DestinationPath $temporaryRoot -Force
    $extracted = Get-ChildItem -LiteralPath $temporaryRoot -Directory | Where-Object { $_.Name -like 'node-v*-win-*' } | Select-Object -First 1
    if ($null -eq $extracted) { throw 'The Node.js archive did not contain the expected runtime directory.' }
    New-Item -ItemType Directory -Path (Split-Path -Parent $NodeHome) -Force | Out-Null
    Move-Item -LiteralPath $extracted.FullName -Destination $NodeHome -Force
  } finally {
    Remove-Item -LiteralPath $temporaryRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
  Add-UserPath $NodeHome
}

function Install-HatchApplication {
  $sourceCli = Join-Path $RepositoryRoot 'cli'
  $sourceProfile = Join-Path $RepositoryRoot 'vscode-profile'
  if (-not (Test-Path -LiteralPath $sourceCli) -or -not (Test-Path -LiteralPath $sourceProfile)) {
    throw 'The extracted installer is incomplete: cli and vscode-profile are required.'
  }

  $temporaryApp = Join-Path $HatchHome 'app-installing'
  Remove-Item -LiteralPath $temporaryApp -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Path $temporaryApp -Force | Out-Null
  Copy-Item -LiteralPath $sourceCli -Destination (Join-Path $temporaryApp 'cli') -Recurse
  Copy-Item -LiteralPath $sourceProfile -Destination (Join-Path $temporaryApp 'vscode-profile') -Recurse
  Remove-Item -LiteralPath $AppHome -Recurse -Force -ErrorAction SilentlyContinue
  Move-Item -LiteralPath $temporaryApp -Destination $AppHome
}

function New-HatchDesktopShortcut([string]$Desktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::Desktop)) {
  $codeExe = Join-Path (Split-Path -Parent $UserCodeBin) 'Code.exe'
  if (-not (Test-Path -LiteralPath $codeExe -PathType Leaf)) { throw "VS Code executable was not found at $codeExe." }
  $userData = Join-Path $HatchHome 'vscode\user-data'
  $extensions = Join-Path $HatchHome 'vscode\extensions'
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut((Join-Path $Desktop "$ProductName.lnk"))
  $shortcut.TargetPath = $codeExe
  $shortcut.Arguments = '--user-data-dir "{0}" --extensions-dir "{1}" --disable-extension github.copilot --disable-extension github.copilot-chat' -f $userData, $extensions
  $shortcut.WindowStyle = 1
  $shortcut.WorkingDirectory = $HatchHome
  $shortcut.Description = "Open the isolated $ProductName development environment"
  $customIcon = if ($IconRelativePath) { Join-Path (Join-Path $AppHome 'cli') $IconRelativePath } else { $null }
  if ($customIcon -and (Test-Path -LiteralPath $customIcon)) { $shortcut.IconLocation = "$customIcon,0" }
  else { $shortcut.IconLocation = "$codeExe,0" }
  $shortcut.Save()
  Remove-Item -LiteralPath (Join-Path $HatchHome 'launch-hatch-code.vbs') -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath (Join-Path $HatchHome 'launch-hatch-code.ps1') -Force -ErrorAction SilentlyContinue
}

function Wait-HatchEditor {
  $profile = Join-Path $HatchHome 'vscode\user-data'
  $extensions = Join-Path $HatchHome 'vscode\extensions'
  if (!(Test-Path -LiteralPath $profile) -and !(Test-Path -LiteralPath $extensions)) { return }
  $paths = [regex]::Escape($profile) + '|' + [regex]::Escape($extensions)
  $pattern = '(?:^|\s)"?--(?:user-data-dir|extensions-dir)(?:=|\s+)"?(?:' + $paths + ')(?="|\s|$)'
  while ($true) {
    try {
      $running = Get-CimInstance Win32_Process -Filter "Name='Code.exe' OR Name='Code - Insiders.exe'" |
        Where-Object { $_.CommandLine -match $pattern }
    } catch {
      Write-Warning "Could not check running editors. Close $ProductName windows and debug sessions before continuing."
      if ((Read-Host 'Press Enter when ready, or Q to cancel') -eq 'q') { throw 'Setup cancelled.' }
      return
    }
    if (!$running) { return }
    Write-Host "Save your work, stop debugging and close all $ProductName windows. Other VS Code windows can stay open."
    if ((Read-Host 'Press Enter to check again, or Q to cancel') -eq 'q') { throw 'Setup cancelled.' }
  }
}

Wait-HatchEditor
if (-not (Test-Command 'winget')) {
  throw 'Windows Package Manager (winget) is required. Update App Installer from the Microsoft Store, then run this script again.'
}

Install-UserNode
if (-not (Test-Command 'git')) {
  Install-WingetPackage 'Git.Git' 'Git'
}
Add-UserPath $UserGitBin
if (-not (Test-Path -LiteralPath (Join-Path $UserCodeBin 'code.cmd'))) {
  Install-WingetPackage 'Microsoft.VisualStudioCode' 'Visual Studio Code'
}
Add-UserPath $UserCodeBin

Install-HatchApplication
$env:npm_config_prefix = Join-Path $HatchHome 'npm'
Push-Location $AppHome
try {
  Invoke-InstallerTool npm.cmd @('install', '--global', './cli')
  $npmPrefix = (& npm prefix --global).Trim()
  Add-UserPath $npmPrefix
  $hatchCommand = Join-Path $npmPrefix "$CommandName.cmd"
  if (-not (Test-Path -LiteralPath $hatchCommand)) { throw "$ProductName was installed but its launcher was not found at $hatchCommand." }
  $env:HATCH_INSTALL_TERMINAL = 'powershell'
  $env:HATCH_INSTALL_REPORT = '1'
  try { Invoke-InstallerTool $hatchCommand @('configure-languages') -LanguageSetup }
  finally { Remove-Item Env:HATCH_INSTALL_TERMINAL, Env:HATCH_INSTALL_REPORT -ErrorAction SilentlyContinue }
  New-HatchDesktopShortcut
} finally {
  Pop-Location
}

Write-Host 'Installation complete!'
Write-Host "Double-click the $ProductName shortcut on your Desktop to get started."
} catch {
  if ($_.Exception.Message -eq 'Setup cancelled.') { throw }
  $installIssues.KeepLog = $true
  Write-Host "Installation failed. $($_.Exception.Message)"
  throw
} finally {
  if ($installLog) {
    Stop-Transcript -ErrorAction SilentlyContinue | Out-Null
    if ($installIssues.KeepLog) {
      foreach ($folder in @([Environment]::GetFolderPath('DesktopDirectory'), $HOME)) {
        if (!$folder) { continue }
        try {
          $destination = Join-Path $folder $logName
          [IO.File]::Move($installLog, $destination)
          $installLog = $destination
          break
        } catch { continue }
      }
      Write-Host "Please email the installation log to your instructor."
      Write-Host "Review the log for private information before attaching it."
      Write-Host $installLog
    } else {
      try { Remove-Item -LiteralPath $installLog }
      catch { Write-Warning "Could not remove temporary installation log: $installLog" }
    }
  }
}
