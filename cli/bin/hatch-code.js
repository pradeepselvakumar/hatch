#!/usr/bin/env node
import { copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const profile = join(root, 'vscode-profile');
const hatchHome = process.env.HATCH_HOME || join(homedir(), '.hatch');
const codeData = join(hatchHome, 'vscode');
const extensionDir = join(codeData, 'extensions');
const userDataDir = join(codeData, 'user-data');
const settingsTarget = join(userDataDir, 'User', 'settings.json');
const extensionConfig = join(profile, 'extensions.json');
const bundledCodeCandidates = process.platform === 'darwin'
  ? [
      join(homedir(), 'Applications', 'Visual Studio Code.app', 'Contents', 'Resources', 'app', 'bin', 'code'),
      join('/Applications', 'Visual Studio Code.app', 'Contents', 'Resources', 'app', 'bin', 'code'),
    ]
  : [];
const code = process.env.HATCH_CODE_BIN
  || bundledCodeCandidates.find(candidate => existsSync(candidate))
  || (process.platform === 'win32' ? 'code.cmd' : 'code');
const disabledBuiltInExtensions = ['github.copilot', 'github.copilot-chat'];

function usage() {
  console.log(`Usage: hatch-code <command> [assignment]

Commands:
  (no command)          Start VS Code with the isolated Hatch profile
  setup                 Create the isolated Hatch VS Code profile and install extensions
  open <assignment>     Open an assignment in the Hatch VS Code profile
  doctor                Check required programs
  --uninstall           Remove the Hatch profile, desktop shortcut, and CLI
  list | clone | test | submit | login  Reserved for the course service`);
}

function runCode(args) {
  const result = spawnSync(code, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error) throw new Error(`Could not run '${code}'. Install VS Code and add the code command to PATH, or set HATCH_CODE_BIN.`);
  if (result.status !== 0) throw new Error(`VS Code command failed with exit code ${result.status}.`);
}

function runHatchCode(args) {
  runCode([...args, ...disabledBuiltInExtensions.flatMap(id => ['--disable-extension', id])]);
}

async function syncProfileSettings() {
  await mkdir(dirname(settingsTarget), { recursive: true });
  await copyFile(join(profile, 'settings.json'), settingsTarget);
}

async function setup() {
  await syncProfileSettings();
  await mkdir(extensionDir, { recursive: true });
  const config = JSON.parse(await readFile(extensionConfig, 'utf8'));
  for (const id of config.enabled) runCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, '--install-extension', id, '--force']);
  for (const id of config.disabled) runCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, '--uninstall-extension', id]);
  console.log(`Hatch VS Code profile is ready at ${codeData}`);
}

async function open(assignment) {
  if (!assignment) throw new Error('Specify an assignment: hatch-code open <assignment>');
  if (!existsSync(settingsTarget)) await setup();
  else await syncProfileSettings();
  const folder = resolve(root, 'assignments', assignment);
  if (!existsSync(folder)) throw new Error(`Assignment '${assignment}' is not present in ${join(root, 'assignments')}.`);
  const devcontainerDir = join(folder, '.devcontainer');
  await mkdir(devcontainerDir, { recursive: true });
  await copyFile(join(root, 'devcontainer', 'Dockerfile'), join(devcontainerDir, 'Dockerfile'));
  await copyFile(join(root, 'devcontainer', 'devcontainer.json'), join(devcontainerDir, 'devcontainer.json'));
  runHatchCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, folder]);
  console.log('If prompted, choose “Reopen in Container” to start the assignment workspace.');
}

async function launch() {
  if (!existsSync(settingsTarget)) await setup();
  else await syncProfileSettings();
  runHatchCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir]);
}

async function removeDesktopShortcuts() {
  const name = process.platform === 'win32' ? 'Hatch Code.lnk' : process.platform === 'darwin' ? 'Hatch Code.command' : 'Hatch Code.desktop';
  const candidates = [join(homedir(), 'Desktop', name)];
  const desktopLookup = process.platform === 'win32'
    ? ['powershell.exe', ['-NoProfile', '-Command', '[Environment]::GetFolderPath([Environment+SpecialFolder]::Desktop)']]
    : process.platform === 'darwin'
      ? ['osascript', ['-e', 'POSIX path of (path to desktop folder)']]
      : ['xdg-user-dir', ['DESKTOP']];
  const result = spawnSync(desktopLookup[0], desktopLookup[1], { encoding: 'utf8', shell: process.platform === 'win32' });
  if (!result.error && result.status === 0 && result.stdout.trim()) candidates.push(join(result.stdout.trim(), name));
  for (const shortcut of new Set(candidates)) await rm(shortcut, { force: true });
}

async function uninstall() {
  const privateRuntime = process.platform !== 'win32' && process.execPath.startsWith(join(hatchHome, 'runtime'));
  const npm = privateRuntime ? join(dirname(process.execPath), 'npm') : (process.platform === 'win32' ? 'npm.cmd' : 'npm');
  const npmArguments = privateRuntime
    ? ['uninstall', '--global', '--prefix', join(hatchHome, 'npm'), '@hatch/code']
    : ['uninstall', '--global', '@hatch/code'];
  const result = spawnSync(npm, npmArguments, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error || result.status !== 0) throw new Error('Hatch profile was not removed because the Hatch CLI could not be removed.');

  await rm(codeData, { recursive: true, force: true });
  await rm(join(hatchHome, 'launch-hatch-code.vbs'), { force: true });
  await rm(join(hatchHome, 'launch-hatch-code.sh'), { force: true });
  if (hatchHome === join(homedir(), '.hatch')) await rm(hatchHome, { recursive: true, force: true });
  await removeDesktopShortcuts();
  console.log('Hatch Code has been removed. VS Code, system Node.js, Docker, assignments, and Docker data were left unchanged.');
}

function doctor() {
  const checks = [{ name: 'Node.js', command: process.execPath, args: ['--version'] }, { name: 'VS Code CLI', command: code, args: ['--version'] }, { name: 'Docker', command: 'docker', args: ['--version'] }];
  let failed = false;
  for (const check of checks) {
    const result = spawnSync(check.command, check.args, { encoding: 'utf8', shell: process.platform === 'win32' });
    const ok = !result.error && result.status === 0;
    console.log(`${ok ? 'OK' : 'MISSING'}  ${check.name}${ok ? `: ${result.stdout.split(/\r?\n/)[0]}` : ''}`);
    failed ||= !ok;
  }
  if (failed) process.exitCode = 1;
}

const [command, argument] = process.argv.slice(2);
try {
  if (command === '--uninstall' || command === 'uninstall') await uninstall();
  else if (!command) await launch();
  else if (command === 'setup') await setup();
  else if (command === 'open') await open(argument);
  else if (command === 'doctor') doctor();
  else if (['login', 'list', 'clone', 'test', 'submit'].includes(command)) console.log(`${command} is reserved for the Hatch API and is not implemented in this local MVP.`);
  else usage();
} catch (error) {
  console.error(`hatch-code: ${error.message}`);
  process.exitCode = 1;
}
