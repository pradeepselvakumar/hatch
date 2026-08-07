<#
Installs Hatch prerequisites for the current Windows user only, then configures
an isolated Hatch VS Code profile. Double-click bootstrap.cmd from the extracted
release folder, or run this script manually from that folder.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$RepositoryRoot = Split-Path -Parent $PSScriptRoot
$HatchHome = if ($env:HATCH_HOME) { $env:HATCH_HOME } else { Join-Path $HOME '.hatch' }
$NodeHome = Join-Path $HatchHome 'runtime\node'
$UserCodeBin = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\bin'
$UserDockerBin = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin'
$SharedDocker = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'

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
  & winget @arguments
  if ($LASTEXITCODE -ne 0) { throw "Could not install $Name for the current user with winget." }
}

function Install-UserNode {
  $nodeExe = Join-Path $NodeHome 'node.exe'
  if (Test-Path -LiteralPath $nodeExe) { Add-UserPath $NodeHome; return }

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

function Get-DockerDesktopShortcutPath {
  $desktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::Desktop)
  return Join-Path $desktop 'Docker Desktop.lnk'
}

function Remove-DockerDesktopShortcutIfCreated([bool]$ShortcutExistedBeforeBootstrap) {
  if ($ShortcutExistedBeforeBootstrap) { return }
  $shortcut = Get-DockerDesktopShortcutPath
  if (Test-Path -LiteralPath $shortcut) { Remove-Item -LiteralPath $shortcut -Force }
}

function New-HatchDesktopShortcut {
  $desktop = [Environment]::GetFolderPath([Environment+SpecialFolder]::Desktop)
  $npmPrefix = (& npm prefix --global).Trim()
  $launcher = Join-Path $npmPrefix 'hatch-code.cmd'
  if (-not (Test-Path -LiteralPath $launcher)) { throw "Could not find the Hatch Code launcher at $launcher." }

  New-Item -ItemType Directory -Path $HatchHome -Force | Out-Null
  $hiddenLauncher = Join-Path $HatchHome 'launch-hatch-code.vbs'
  @"
Set shell = CreateObject("WScript.Shell")
shell.Environment("PROCESS")("PATH") = "$NodeHome;" & shell.Environment("PROCESS")("PATH")
shell.Run """" & "$launcher" & """", 0, False
"@ | Set-Content -LiteralPath $hiddenLauncher -Encoding Ascii -NoNewline

  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut((Join-Path $desktop 'Hatch Code.lnk'))
  $shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
  $shortcut.Arguments = '"' + $hiddenLauncher + '"'
  $shortcut.WorkingDirectory = $RepositoryRoot
  $shortcut.Description = 'Open the isolated Hatch Code development environment'
  $codeIcon = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'
  if (Test-Path -LiteralPath $codeIcon) { $shortcut.IconLocation = "$codeIcon,0" }
  $shortcut.Save()
}

if (-not (Test-Command 'winget')) {
  throw 'Windows Package Manager (winget) is required. Update App Installer from the Microsoft Store, then run this script again.'
}

Install-UserNode
$dockerShortcutExistedBeforeBootstrap = Test-Path -LiteralPath (Get-DockerDesktopShortcutPath)
if (-not (Test-Path -LiteralPath (Join-Path $UserCodeBin 'code.cmd'))) {
  Install-WingetPackage 'Microsoft.VisualStudioCode' 'Visual Studio Code'
}
Add-UserPath $UserCodeBin

if (-not (Test-Path -LiteralPath (Join-Path $UserDockerBin 'docker.exe'))) {
  if (Test-Path -LiteralPath $SharedDocker) {
    throw 'Docker Desktop is installed for all Windows users. Hatch will not use or modify shared Docker. Ask the device administrator to remove that installation, then rerun this script to install Docker Desktop for this user only.'
  }
  Install-WingetPackage 'Docker.DockerDesktop' 'Docker Desktop' -ExtraArgs @('--override', 'install --user --quiet') -InstallerControlsScope
}
Add-UserPath $UserDockerBin
Remove-DockerDesktopShortcutIfCreated $dockerShortcutExistedBeforeBootstrap
if (-not (Test-Path -LiteralPath (Join-Path $UserDockerBin 'docker.exe'))) {
  throw 'Docker Desktop was not installed in the current user profile. Re-run the installer and select the per-user / WSL 2 installation mode.'
}

Push-Location $RepositoryRoot
try {
  npm install --global ./cli
  $npmPrefix = (& npm prefix --global).Trim()
  Add-UserPath $npmPrefix
  $hatchCommand = Join-Path $npmPrefix 'hatch-code.cmd'
  if (-not (Test-Path -LiteralPath $hatchCommand)) { throw "Hatch Code was installed but its launcher was not found at $hatchCommand." }
  & $hatchCommand setup
  New-HatchDesktopShortcut
} finally {
  Pop-Location
}

Write-Host 'Hatch is configured for the current Windows user. Start Docker Desktop and complete its first-run setup before opening an assignment.'