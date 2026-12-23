import { readdir, rm, rmdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

export function hatchOwnedPaths(hatchHome) {
  return [
    'vscode',
    'config',
    'cache',
    'toolchains',
    'tmp',
    'app',
    'bin',
    'app-installing',
    'runtime',
    'npm',
    'launch-hatch-code.ps1',
    'launch-hatch-code.vbs',
    'launch-hatch-code.log',
    'launch-hatch-code.sh',
  ].map(name => join(hatchHome, name));
}

export function withoutPathEntry(value, entry, platform = process.platform) {
  if (!value) return '';
  const normalize = item => item.trim().replace(/^"|"$/g, '').replace(/[\\/]+$/, '');
  const target = normalize(entry);
  return value
    .split(platform === 'win32' ? ';' : ':')
    .filter(item => item && (platform === 'win32' ? normalize(item).toLowerCase() !== target.toLowerCase() : normalize(item) !== target))
    .join(platform === 'win32' ? ';' : ':');
}

function desktopLookup(platform) {
  if (platform === 'win32') return ['powershell.exe', ['-NoProfile', '-Command', '[Environment]::GetFolderPath([Environment+SpecialFolder]::Desktop)']];
  if (platform === 'darwin') return ['osascript', ['-e', 'POSIX path of (path to desktop folder)']];
  return ['xdg-user-dir', ['DESKTOP']];
}

async function removeInstallLogs(directory, productName) {
  const prefix = productName.replace(/\s+/g, '-') + '-Install-';
  // Windows includes milliseconds before the process ID. Unix omits them.
  const suffix = /^\d{8}-\d{6}-(?:\d{3}-)?\d+\.log$/;
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.startsWith(prefix) || !suffix.test(entry.name.slice(prefix.length))) continue;
      try { await rm(join(directory, entry.name), { force: true }); }
      catch (error) { console.warn(`Could not remove ${entry.name}: ${error.message}`); }
    }
  } catch (error) {
    // A locked log or denied Desktop access must not strand an uninstall.
    if (error.code !== 'ENOENT') console.warn(`Could not finish removing ${productName} installation logs in ${directory}: ${error.message}`);
  }
}

export async function removeDesktopShortcutsAndLogs({
  platform = process.platform,
  homeDirectory = homedir(),
  resolvedDesktop,
  productName = 'Hatch Code',
} = {}) {
  const suffixes = platform === 'win32' ? ['.lnk'] : platform === 'darwin' ? ['.command', '.app'] : ['.desktop'];
  const names = suffixes.map(suffix => `${productName}${suffix}`);
  const desktops = new Set([join(homeDirectory, 'Desktop')]);
  let desktop = resolvedDesktop;
  if (desktop === undefined) {
    const lookup = desktopLookup(platform);
    const result = spawnSync(lookup[0], lookup[1], { encoding: 'utf8', windowsHide: true });
    if (!result.error && result.status === 0) desktop = result.stdout.trim();
  }
  if (desktop) desktops.add(desktop);
  for (const directory of desktops) {
    for (const name of names) await rm(join(directory, name), { recursive: true, force: true });
  }
  for (const directory of new Set([...desktops, homeDirectory])) await removeInstallLogs(directory, productName);
}

export function removeWindowsUserPath(entry) {
  const script = [
    "$path = [Environment]::GetEnvironmentVariable('Path', 'User')",
    "if ([string]::IsNullOrEmpty($path)) { exit 0 }",
    "$target = $env:HATCH_UNINSTALL_PATH_ENTRY.Trim().TrimEnd('\\')",
    "$entries = @($path -split ';' | Where-Object { $_ -and $_.Trim().Trim([char]34).TrimEnd('\\') -ine $target })",
    "[Environment]::SetEnvironmentVariable('Path', ($entries -join ';'), 'User')",
  ].join('; ');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, HATCH_UNINSTALL_PATH_ENTRY: entry },
  });
  if (result.error || result.status !== 0) throw new Error(`Could not remove the Hatch runtime from the user PATH. ${result.stderr || result.error?.message || ''}`.trim());
}

export async function prepareMacUninstall(hatchHome, commandName, { run = spawnSync, remove = rm } = {}) {
  const profile = join(hatchHome, 'vscode');
  const data = join(profile, 'user-data');
  const result = run('/bin/ps', ['-axww', '-o', 'command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0) throw new Error('Could not check whether the private editor is running. Retry uninstall from Terminal.');
  const retry = `Quit the private editor with Command+Q, then run ${commandName} uninstall again from Terminal.`;
  for (const line of result.stdout.split('\n')) {
    for (const separator of ['=', ' ']) {
      const flag = '--user-data-dir' + separator + data;
      if (line.endsWith(flag) || line.includes(flag + ' ')) {
        throw new Error(`The private VS Code profile is still in use. ${retry}`);
      }
    }
  }
  // Finish profile cleanup while the command and its PATH entry still exist.
  try {
    await remove(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
  } catch (error) {
    if (!['ENOTEMPTY', 'EBUSY'].includes(error.code)) throw error;
    throw new Error(`Could not finish removing the private VS Code profile. ${retry}`, { cause: error });
  }
}

export async function removeHatchFiles(hatchHome) {
  for (const target of hatchOwnedPaths(hatchHome)) await rm(target, { recursive: true, force: true });
  try { await rmdir(hatchHome); }
  catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTEMPTY') throw error; }
}

export function scheduleWindowsCleanup(hatchHome, processId = process.pid) {
  const script = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    'Wait-Process -Id ([int]$env:HATCH_UNINSTALL_PROCESS_ID)',
    '$targets = $env:HATCH_UNINSTALL_TARGETS | ConvertFrom-Json',
    'foreach ($target in $targets) { Remove-Item -LiteralPath $target -Recurse -Force }',
    'Remove-Item -LiteralPath $env:HATCH_UNINSTALL_HOME -Force',
  ].join('; ');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const startScript = `Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList @('-NoProfile', '-EncodedCommand', '${encoded}')`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', startScript], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      HATCH_UNINSTALL_PROCESS_ID: String(processId),
      HATCH_UNINSTALL_TARGETS: JSON.stringify(hatchOwnedPaths(hatchHome)),
      HATCH_UNINSTALL_HOME: hatchHome,
    },
  });
  if (result.error || result.status !== 0) throw new Error(`Could not schedule removal of the Hatch runtime. ${result.stderr || result.error?.message || ''}`.trim());
}
