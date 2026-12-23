import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('Windows installer verifies before bootstrap and protects other editions',
  { skip: process.platform !== 'win32' }, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'installer test '));
    try {
      const env = { ...process.env };
      // Let Windows PowerShell discover its own modules when launched from pwsh.
      for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
      const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `
        $ErrorActionPreference = 'Stop'
        $source = Get-Content -Raw -LiteralPath $env:INSTALLER
        $source = $source.Replace('[Environment]::GetFolderPath(''DesktopDirectory''), $HOME', '$PWD.Path')
        New-Item -ItemType Directory payload/cli,payload/scripts,downloads | Out-Null
        $env:TEMP = (Resolve-Path downloads).Path
        $env:TMP = $env:TEMP
        '{"productName":"Campus Code","commandName":"learn-cli"}' | Set-Content payload/cli/branding.json
        'Set-Content -LiteralPath "$env:HATCH_HOME.marker" -Value ran; exit $env:STUB_EXIT' | Set-Content payload/scripts/bootstrap.ps1
        Compress-Archive payload/* fixture.zip
        $digest = (Get-FileHash fixture.zip).Hash
        $base64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path fixture.zip).Path))
        $source = $source.Replace('@ZIP_BASE64@', $base64)
        $installer = [scriptblock]::Create($source.Replace('@ZIP_SHA256@', ('0' * 64)))
        function Read-Host { $answer }
        function ExpectFailure($pattern) {
          try { & $installer } catch { if ($_.Exception.Message -match $pattern) { return }; throw }
          throw "Expected failure matching $pattern"
        }
        ExpectFailure 'SHA-256'
        if (!(Select-String -Path Hatch-Code-Install-*.log -Pattern 'SHA-256')) { throw 'Missing failure log' }
        $bootstrap = Get-Content -Raw (Join-Path (Split-Path $env:INSTALLER) '../scripts/bootstrap.ps1')
        $bootstrap = $bootstrap.Replace('[Environment]::GetFolderPath(''DesktopDirectory''), $HOME', '$PWD.Path')
        $head = $bootstrap.Substring(0, $bootstrap.IndexOf('$RepositoryRoot ='))
        $tail = $bootstrap.Substring($bootstrap.LastIndexOf([string][char]10 + '} catch {'))
        $bootstrap = $head +
          'Invoke-InstallerTool cmd.exe @("/d", "/c", "echo [HATCH_PROMPT]Selection [1]: & echo answer& echo Installing extensions...& echo First installed& echo Installing extensions...& echo Second installed& echo simulated error 1>&2 & exit /b 7") -LanguageSetup' +
          $tail
        try { & ([scriptblock]::Create($bootstrap)) } catch { if ($_.Exception.Message -notmatch 'exit code 7') { throw } }
        if (!(Select-String -Path Hatch-Code-Install-*.log -Pattern 'simulated error')) { throw 'Missing native stderr' }
        if (!(Select-String -Path Hatch-Code-Install-*.log -Pattern 'exit code 7')) { throw 'Missing bootstrap failure' }
        $before = @(Get-ChildItem -Filter 'Hatch-Code-Install-*.log').Count
        $checkTemp = {
          if (!$installLog -or !(Test-Path -LiteralPath $installLog) -or (Split-Path $installLog) -ne $env:TEMP) {
            throw 'Expected an active transcript in TEMP'
          }
          if (@(Get-ChildItem -Filter 'Hatch-Code-Install-*.log').Count -ne $before) { throw 'Premature Desktop log' }
        }
        & ([scriptblock]::Create($head + '& $checkTemp; Write-Host "Clean setup"' + $tail))
        try { & ([scriptblock]::Create($head + 'throw "Setup cancelled."' + $tail)) }
        catch { if ($_.Exception.Message -ne 'Setup cancelled.') { throw } }
        if (@(Get-ChildItem -Filter 'Hatch-Code-Install-*.log').Count -ne $before) { throw 'Clean or cancelled setup kept a log' }
        & ([scriptblock]::Create($head + 'Invoke-InstallerTool cmd.exe @("/c", "echo partial setup & exit /b 2") -LanguageSetup' + $tail))
        if (!(Select-String -Path Hatch-Code-Install-*.log -Pattern 'partial setup')) { throw 'Missing partial setup log' }
        if (Get-ChildItem downloads -Filter 'hatch-log-*') { throw 'Temporary transcript remains' }
        $installer = [scriptblock]::Create($source.Replace('@ZIP_SHA256@', $digest))
        $answer = 'n'
        & $installer
        $answer = 'y'
        & $installer -VerifyOnly
        New-Item -ItemType Directory home/app/cli | Out-Null
        '{}' | Set-Content home/app/cli/branding.json
        ExpectFailure 'ownership'
        '{"productName":"Campus Code","commandName":"different"}' | Set-Content home/app/cli/branding.json
        ExpectFailure 'Another edition'
        if (Test-Path home.marker) { throw 'Unexpected bootstrap' }
        Copy-Item payload/cli/branding.json home/app/cli/branding.json
        $env:STUB_EXIT = '7'
        ExpectFailure 'exit 7'
        $env:STUB_EXIT = '0'
        & $installer
        if (!(Test-Path home.marker) -or (Get-ChildItem downloads -Filter 'hatch-install-*')) { throw 'Bootstrap or cleanup failed' }
      `], { cwd: dir, encoding: 'utf8', env: { ...env, HATCH_HOME: join(dir, 'home'),
        INSTALLER: fileURLToPath(new URL('../../release/install-windows.ps1.template', import.meta.url)) } });
      assert.equal(result.status, 0, result.error?.message || result.stderr + result.stdout);
      assert.doesNotMatch(result.stdout, /learn-cli\.cmd doctor/);
      assert.match(result.stdout, /email the installation log to your instructor/);
      assert.match(result.stdout, /Selection \[1\]: answer/);
      assert.equal(result.stdout.match(/Installing extensions\.\.\./g)?.length, 1);
      // Native stderr can arrive between the two stdout lines.
      assert.match(result.stdout, /First installed[\s\S]*Second installed/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
