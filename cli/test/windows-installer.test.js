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
        New-Item -ItemType Directory payload/cli,payload/scripts,downloads | Out-Null
        $env:TEMP = (Resolve-Path downloads).Path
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
      assert.match(result.stdout, /learn-cli\.cmd doctor/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
