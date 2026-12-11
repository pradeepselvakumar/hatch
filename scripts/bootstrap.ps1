<#
Installs Hatch prerequisites for the current Windows user only, then configures
an isolated Hatch VS Code profile. Double-click bootstrap.cmd from the extracted
release folder, or run this script manually from that folder.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$RepositoryRoot = Split-Path -Parent $PSScriptRoot
$BrandingPath = Join-Path $RepositoryRoot 'cli\branding.json'
if (-not (Test-Path -LiteralPath $BrandingPath)) { throw 'The extracted installer is missing cli\branding.json.' }
$Branding = Get-Content -LiteralPath $BrandingPath -Raw | ConvertFrom-Json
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
  & winget @arguments
  if ($LASTEXITCODE -ne 0) { throw "Could not install $Name for the current user with winget." }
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
  $hiddenLauncher = Join-Path $HatchHome 'launch-hatch-code.ps1'
  @'
param([Parameter(Mandatory = $true)][string]$NodeHome)

$ErrorActionPreference = 'Stop'
$env:HATCH_HOME = $PSScriptRoot
$codeBin = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\bin'
$env:Path = "$NodeHome;$codeBin;$env:Path"
$launchLog = Join-Path $PSScriptRoot 'launch-hatch-code.log'
$productName = 'Hatch Code'

try {
  $cliHome = Join-Path $PSScriptRoot 'app\cli'
  $branding = Get-Content -LiteralPath (Join-Path $cliHome 'branding.json') -Raw | ConvertFrom-Json
  $productName = $branding.productName
  $cli = Join-Path $cliHome ("bin\" + $branding.commandName + '.js')
  $node = Join-Path $NodeHome 'node.exe'
  if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { throw "Node.js was not found at $node." }

  # In Windows PowerShell, redirected native stderr is emitted as error records.
  $ErrorActionPreference = 'Continue'
  & $node $cli 2>&1 | ForEach-Object { [string]$_ } | Out-File -LiteralPath $launchLog -Encoding utf8 -ErrorAction Stop
  $exitCode = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'

  if ($exitCode -ne 0) {
    $details = ([string](Get-Content -LiteralPath $launchLog -Raw)).Trim()
    if ($details.Length -gt 3000) { $details = '...' + $details.Substring($details.Length - 3000) }
    if (-not $details) { $details = "Hatch exited with code $exitCode." }
    throw $details
  }
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  $newline = [Environment]::NewLine
  $message = @("$productName could not start.", $_.Exception.Message, "Launch log: $launchLog") -join ($newline + $newline)
  [void][System.Windows.Forms.MessageBox]::Show($message, "$productName launch error", 'OK', 'Error')
  exit 1
}
'@ | Set-Content -LiteralPath $hiddenLauncher -Encoding Unicode -NoNewline

  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut((Join-Path $Desktop "$ProductName.lnk"))
  $shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $shortcut.Arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}" -NodeHome "{1}"' -f $hiddenLauncher, $NodeHome
  $shortcut.WindowStyle = 7
  $shortcut.WorkingDirectory = $HatchHome
  $shortcut.Description = "Open the isolated $ProductName development environment"
  $customIcon = if ($IconRelativePath) { Join-Path (Join-Path $AppHome 'cli') $IconRelativePath } else { $null }
  $codeIcon = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'
  if ($customIcon -and (Test-Path -LiteralPath $customIcon)) { $shortcut.IconLocation = "$customIcon,0" }
  elseif (Test-Path -LiteralPath $codeIcon) { $shortcut.IconLocation = "$codeIcon,0" }
  $shortcut.Save()
  Remove-Item -LiteralPath (Join-Path $HatchHome 'launch-hatch-code.vbs') -Force -ErrorAction SilentlyContinue
}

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
  npm install --global ./cli
  $npmPrefix = (& npm prefix --global).Trim()
  Add-UserPath $npmPrefix
  $hatchCommand = Join-Path $npmPrefix "$CommandName.cmd"
  if (-not (Test-Path -LiteralPath $hatchCommand)) { throw "$ProductName was installed but its launcher was not found at $hatchCommand." }
  & $hatchCommand configure-languages
  if ($LASTEXITCODE -ne 0) { throw "$ProductName language setup failed with exit code $LASTEXITCODE." }
  New-HatchDesktopShortcut
} finally {
  Pop-Location
}

Write-Host "$ProductName is configured for the current Windows user. Open any folder from the desktop shortcut or $CommandName command."
