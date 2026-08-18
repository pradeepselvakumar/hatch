#!/usr/bin/env node
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LanguageManager } from '../lib/language-manager.js';
import { downloadExtension } from '../lib/extension-installer.js';
import { removeDesktopShortcuts, removeHatchFiles, removeWindowsUserPath, scheduleWindowsCleanup } from '../lib/uninstall.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const profile = join(root, 'vscode-profile');
const hatchHome = process.env.HATCH_HOME || join(homedir(), '.hatch');
const codeData = join(hatchHome, 'vscode');
const extensionDir = join(codeData, 'extensions');
const userDataDir = join(codeData, 'user-data');
const settingsTarget = join(userDataDir, 'User', 'settings.json');
const extensionConfig = join(profile, 'extensions.json');
const languagePackConfig = join(profile, 'languages.json');
const enabledLanguagesFile = join(hatchHome, 'config', 'languages.json');
const languageManager = new LanguageManager({ hatchHome, localCatalogPath: languagePackConfig });
const bundledCodeCandidates = process.platform === 'darwin'
  ? [
      join(homedir(), 'Applications', 'Visual Studio Code.app', 'Contents', 'Resources', 'app', 'bin', 'code'),
      join('/Applications', 'Visual Studio Code.app', 'Contents', 'Resources', 'app', 'bin', 'code'),
    ]
  : [];
const code = process.env.HATCH_CODE_BIN
  || bundledCodeCandidates.find(candidate => existsSync(candidate))
  || (process.platform === 'win32' ? 'code.cmd' : 'code');
const windowsCodeUpdateMarker = process.platform === 'win32' && !process.env.HATCH_CODE_BIN && process.env.LOCALAPPDATA
  ? join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'updating_version')
  : null;
const disabledBuiltInExtensions = ['github.copilot', 'github.copilot-chat'];

function usage() {
  console.log(`Usage: hatch-code [folder]

Commands:
  (no command)           Start the isolated Hatch Code environment
  setup                  Synchronize Hatch settings, extensions, and language packs
  install-extension <source>
                         Install a VSIX from an HTTPS URL or local path
  <folder>               Open an existing folder without modifying it
  add-lang <language>    Enable a user-wide language pack
  remove-lang <language> Disable a user-wide language pack
  list-langs             Show available and enabled language packs
  catalog [url|--reset]  Show, set, or reset the remote language catalog
  doctor                 Check Hatch programs and enabled language toolchains
  uninstall, --uninstall Remove Hatch Code from this user account`);
}

function runCode(args, environment = process.env) {
  if (windowsCodeUpdateMarker && existsSync(windowsCodeUpdateMarker)) {
    throw new Error('Visual Studio Code is currently being updated. Close all Visual Studio Code windows, wait for the update to finish, then try again.');
  }
  const result = spawnSync(code, args, { stdio: 'inherit', shell: process.platform === 'win32', env: environment });
  if (result.error) throw new Error(`Could not run '${code}'. Install VS Code and add the code command to PATH, or set HATCH_CODE_BIN.`);
  if (result.status !== 0) throw new Error(`VS Code command failed with exit code ${result.status}.`);
}

function runHatchCode(args, environment = process.env) {
  runCode([...args, ...disabledBuiltInExtensions.flatMap(id => ['--disable-extension', id])], environment);
}

async function syncProfileSettings() {
  await mkdir(dirname(settingsTarget), { recursive: true });
  await copyFile(join(profile, 'settings.json'), settingsTarget);
}

async function readLanguageCatalog() {
  return languageManager.readCatalog();
}

async function writeEnabledLanguages(enabled) {
  await mkdir(dirname(enabledLanguagesFile), { recursive: true });
  await writeFile(enabledLanguagesFile, `${JSON.stringify({ enabled: [...new Set(enabled)].sort() }, null, 2)}\n`);
}

async function readEnabledLanguages(catalog) {
  if (!existsSync(enabledLanguagesFile)) {
    await writeEnabledLanguages(catalog.defaults);
    return [...catalog.defaults];
  }
  const config = JSON.parse(await readFile(enabledLanguagesFile, 'utf8'));
  return [...new Set(config.enabled || [])].filter(id => catalog.packs[id]);
}

async function desiredExtensions() {
  const config = JSON.parse(await readFile(extensionConfig, 'utf8'));
  const catalog = await readLanguageCatalog();
  const languages = await readEnabledLanguages(catalog);
  return {
    enabled: [...new Set([...config.enabled, ...languages.flatMap(id => catalog.packs[id].extensions)])],
    disabled: config.disabled,
    catalog,
    languages,
  };
}
async function setup() {
  await syncProfileSettings();
  await mkdir(extensionDir, { recursive: true });
  const config = await desiredExtensions();
  for (const id of config.enabled) runCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, '--install-extension', id, '--force']);
  for (const id of config.disabled) runCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, '--uninstall-extension', id]);
  console.log(`Hatch Code is ready at ${codeData}`);
  console.log(`Enabled languages: ${config.languages.join(', ') || 'none'}`);
}

async function openFolder(folderArgument) {
  const folder = resolve(folderArgument);
  let details;
  try { details = await stat(folder); }
  catch { throw new Error(`Folder does not exist: ${folder}`); }
  if (!details.isDirectory()) throw new Error(`Not a folder: ${folder}`);
  if (!existsSync(settingsTarget)) await setup();
  else await syncProfileSettings();
  const catalog = await readLanguageCatalog();
  const environment = await languageManager.environmentFor(await readEnabledLanguages(catalog), catalog);
  runHatchCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, folder], environment);
}

function commandWorks(command) {
  const result = spawnSync(command, ['--version'], { encoding: 'utf8', shell: process.platform === 'win32' });
  return !result.error && result.status === 0;
}

async function changeLanguage(language, enable) {
  if (!language) throw new Error(`Specify a language: hatch-code ${enable ? 'add-lang' : 'remove-lang'} <language>`);
  const id = language.toLowerCase();
  const catalog = await readLanguageCatalog();
  const pack = catalog.packs[id];
  if (!pack) throw new Error(`Unknown language '${language}'. Run hatch-code list-langs to see available language packs.`);
  const enabled = await readEnabledLanguages(catalog);
  await writeEnabledLanguages(enable ? [...enabled, id] : enabled.filter(item => item !== id));
  if (enable) {
    let status = await languageManager.runtimeStatus(id, pack);
    if (!status.ok) await languageManager.installIfAvailable(id, pack);
    await setup();
    status = await languageManager.runtimeStatus(id, pack);
    console.log(`${pack.name} support is enabled for every folder opened with Hatch Code.`);
    if (!status.ok) console.warn(`Runtime not found (${status.missing.map(group => group.join(' or ')).join(', ')}). Install it for this user, then run hatch-code doctor.`);
  } else {
    const stillNeeded = new Set((await desiredExtensions()).enabled);
    for (const extension of pack.extensions) {
      if (!stillNeeded.has(extension)) runCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, '--uninstall-extension', extension]);
    }
    console.log(`${pack.name} support is disabled in Hatch Code.`);
  }
}

async function listLanguages() {
  const catalog = await readLanguageCatalog();
  const enabled = new Set(await readEnabledLanguages(catalog));
  for (const [id, pack] of Object.entries(catalog.packs)) {
    const status = await languageManager.runtimeStatus(id, pack);
    console.log(`${enabled.has(id) ? 'ENABLED ' : 'AVAILABLE'}  ${id.padEnd(12)} ${pack.name}${enabled.has(id) ? status.ok ? ' (runtime ready)' : ' (runtime missing)' : ''}`);
  }
}
async function launch() {
  if (!existsSync(settingsTarget)) await setup();
  else await syncProfileSettings();
  const catalog = await readLanguageCatalog();
  const environment = await languageManager.environmentFor(await readEnabledLanguages(catalog), catalog);
  runHatchCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir], environment);
}

async function configureCatalog(value) {
  const configured = await languageManager.configureCatalog(value);
  if (value === '--reset') console.log('Using the bundled language catalog.');
  else if (value) console.log(`Language catalog set to ${configured}`);
  else console.log(configured ? `Language catalog: ${configured}` : 'Language catalog: bundled');
}
async function uninstall() {
  const privateRuntime = process.platform !== 'win32' && process.execPath.startsWith(join(hatchHome, 'runtime'));
  const npm = privateRuntime ? join(dirname(process.execPath), 'npm') : (process.platform === 'win32' ? 'npm.cmd' : 'npm');
  const npmArguments = privateRuntime
    ? ['uninstall', '--global', '--prefix', join(hatchHome, 'npm'), '@hatch/code']
    : ['uninstall', '--global', '@hatch/code'];
  const result = spawnSync(npm, npmArguments, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error || result.status !== 0) throw new Error('Hatch profile was not removed because the Hatch CLI could not be removed.');

  await removeDesktopShortcuts();
  if (process.platform === 'win32') {
    removeWindowsUserPath(join(hatchHome, 'runtime', 'node'));
    await scheduleWindowsCleanup(hatchHome);
  } else {
    await removeHatchFiles(hatchHome);
  }
  console.log('Hatch Code has been removed. Cleanup of files still in use may finish momentarily. VS Code, Git, user workspaces, and system-installed language runtimes were left unchanged.');
}

async function installExtension(source) {
  if (!source) throw new Error('Specify a VSIX URL or local path: hatch-code install-extension <source>');
  await mkdir(extensionDir, { recursive: true });
  await mkdir(userDataDir, { recursive: true });

  const remote = /^https?:\/\//i.test(source);
  const downloaded = remote ? await downloadExtension(source) : null;
  const path = downloaded?.path || resolve(source);
  try {
    if (!remote) {
      let details;
      try { details = await stat(path); }
      catch { throw new Error(`VSIX file does not exist: ${path}`); }
      if (!details.isFile()) throw new Error(`Not a VSIX file: ${path}`);
    }
    runCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, '--install-extension', path, '--force']);
    console.log(`Extension installed in Hatch Code from ${source}`);
  } finally {
    await downloaded?.cleanup();
  }
}

async function doctor() {
  const checks = [{ name: 'Hatch Node.js', alternatives: [process.execPath] }, { name: 'VS Code CLI', alternatives: [code] }];
  const catalog = await readLanguageCatalog();
  const enabled = await readEnabledLanguages(catalog);
  for (const id of enabled) {
    const status = await languageManager.runtimeStatus(id, catalog.packs[id]);
    checks.push({ name: `${catalog.packs[id].name} runtime`, ok: status.ok });
  }
  let failed = false;
  for (const check of checks) {
    const ok = check.ok ?? check.alternatives.some(commandWorks);
    console.log(`${ok ? 'OK' : 'MISSING'}  ${check.name}`);
    failed ||= !ok;
  }
  if (failed) process.exitCode = 1;
}

const [command, argument] = process.argv.slice(2);
try {
  if (command === '--uninstall' || command === 'uninstall') await uninstall();
  else if (!command) await launch();
  else if (command === 'setup') await setup();
  else if (command === 'install-extension' || command === '--install-extension') await installExtension(argument);
  else if (command === 'add-lang' || command === '--add-lang') await changeLanguage(argument, true);
  else if (command === 'remove-lang' || command === '--remove-lang') await changeLanguage(argument, false);
  else if (command === 'list-langs' || command === '--list-langs') await listLanguages();
  else if (command === 'catalog' || command === '--catalog') await configureCatalog(argument);
  else if (command === 'doctor') await doctor();
  else if (command === '--help' || command === '-h' || command === 'help') usage();
  else await openFolder(command);
} catch (error) {
  console.error(`hatch-code: ${error.message}`);
  process.exitCode = 1;
}
