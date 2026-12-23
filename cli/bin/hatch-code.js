#!/usr/bin/env node
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { LanguageManager } from '../lib/language-manager.js';
import { mergeSettings, parseSettings } from '../lib/profile-settings.js';
import { applyExtensionRules, extensionPlan, reconcileExtensions } from '../lib/managed-extensions.js';
import { SettingsSource, writeSettingsJson } from '../lib/settings-source.js';
import { mergeRuntimeProfileSettings, runtimeProfileSettings } from '../lib/runtime-profile-settings.js';
import { configureShellPath } from '../lib/shell-path.js';
import { downloadExtension, isRemoteExtensionUrl, preserveOrphans, validateExtensionConfiguration, withDownloadedExtensions } from '../lib/extension-installer.js';
import { languageSelectionPrompt, parseLanguageSelection } from '../lib/language-selection.js';
import { prepareMacUninstall, removeDesktopShortcutsAndLogs, removeHatchFiles, removeWindowsUserPath, scheduleWindowsCleanup } from '../lib/uninstall.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const branding = JSON.parse(await readFile(resolve(here, '../branding.json'), 'utf8'));
const productName = branding.productName;
const commandName = branding.commandName;
const profile = join(root, 'vscode-profile');
const hatchHome = process.env.HATCH_HOME || join(homedir(), '.hatch');
const codeData = join(hatchHome, 'vscode');
const extensionDir = join(codeData, 'extensions');
const userDataDir = join(codeData, 'user-data');
const settingsTarget = join(userDataDir, 'User', 'settings.json');
const settingsSource = new SettingsSource(hatchHome, branding.settingsSource);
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
  console.log(`Usage: ${commandName} [folder] [--reuse-window] [-- <VS Code arguments>]

Commands:
  --version              Print the installed ${productName} launcher version
  (no command)           Start the isolated ${productName} environment
  setup                  Synchronize ${productName} settings, extensions, and language packs
  configure-languages [selection]
                         Select language packs interactively or by IDs
  --install-extension <id|path|https-url>
                         Install a Marketplace extension, local or remote VSIX
  --uninstall-extension <id>
                         Uninstall an extension from the private profile
  --reuse-window, -r     Reuse the last active Hatch window
  -- <arguments>         Forward arguments to VS Code (private profile enforced)
  <folder>               Open an existing folder without modifying it
  add-lang <language>    Enable a user-wide language pack
  remove-lang <language> Disable a user-wide language pack
  list-langs             Show available and enabled language packs
  language-status [language] --json
                         Report machine-readable language readiness
  catalog [url|--reset]  Show, set, or reset the remote language catalog
  --settings-source [https-url|path|--reset|--disable]
                         Show or configure the settings source used at startup
  doctor                 Check ${productName} programs and enabled language capabilities
  uninstall, --uninstall Remove ${productName} from this user account`);
}

function resolveWindowsCommand(command, environment) {
  if (process.platform !== 'win32' || /[\\/]/.test(command)) return command;
  const path = Object.entries(environment).find(([name]) => name.toLowerCase() === 'path')?.[1] || '';
  for (const entry of path.split(';')) {
    const directory = entry.replace(/^"(.*)"$/, '$1');
    if (!directory) continue;
    const candidate = join(directory, command);
    if (existsSync(candidate)) return candidate;
  }
  return command;
}

function spawnCommand(command, args, options) {
  if (process.platform !== 'win32' || !/\.(cmd|bat)$/i.test(command)) return spawnSync(command, args, options);
  const path = resolveWindowsCommand(command, options.env || process.env);
  // Pass a single command line to cmd.exe. Expand quoted arguments via
  // environment variables so percent signs in paths aren't expanded again.
  const env = { ...(options.env || process.env) };
  const line = [path, ...args].map((value, index) => {
    if (/["\r\n\0]/.test(value)) throw new Error('Invalid character in Windows batch argument.');
    if (/^[a-zA-Z0-9_.:@/=-]+$/.test(value)) return value;
    env[`HATCH_ARG_${index}`] = value.replace(/(\\+)$/g, '$1$1');
    return `"%HATCH_ARG_${index}%"`;
  }).join(' ');
  return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/v:off', '/s', '/c', `"${line}"`],
    { ...options, env, windowsVerbatimArguments: true });
}

function runCode(args, environment = process.env) {
  if (windowsCodeUpdateMarker && existsSync(windowsCodeUpdateMarker)) {
    throw new Error('Visual Studio Code is currently being updated. Close all Visual Studio Code windows, wait for the update to finish, then try again.');
  }
  const installing = args.includes('--install-extension');
  const result = spawnCommand(code, args, { stdio: installing ? ['inherit', 'inherit', 'pipe'] : 'inherit',
    encoding: 'utf8', env: environment });
  if (result.stderr) {
    // VS Code emits this upstream warning once per Marketplace request.
    process.stderr.write(result.stderr.replace(/^\(node:\d+\) \[DEP0169\] DeprecationWarning: .*\r?\n(?:\(Use .*--trace-deprecation.*\r?\n)?/gm, '')
      .replace(/Please delete the folder manually and try again/gi, 'Setup can retry without manual deletion.'));
  }
  if (result.error) throw new Error(`Could not run '${code}'. Install VS Code and add the code command to PATH, or set HATCH_CODE_BIN.`);
  if (result.status !== 0) {
    const recovery = args.includes('--install-extension')
      ? ` Close all ${productName} windows and any running debug sessions, then retry. If VS Code reports a locked extension folder, restart Windows before retrying.`
      : '';
    throw new Error(`VS Code command failed with exit code ${result.status}.${recovery}`);
  }
}

function runHatchCode(args, environment = process.env) {
  runCode([...args, ...disabledBuiltInExtensions.flatMap(id => ['--disable-extension', id])], environment);
}

let managedExtensions = extensionPlan();

async function syncProfileSettings({ configureRuntimes = false, report } = {}) {
  const defaults = JSON.parse(await readFile(join(profile, 'settings.json'), 'utf8'));
  const managed = await settingsSource.read();
  let source;
  let existing = {};
  try {
    source = await readFile(settingsTarget, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (source !== undefined) {
    try { existing = parseSettings(source); }
    catch (error) {
      throw new Error(`Cannot read settings at ${settingsTarget}: ${error.message} Fix the file and retry; your settings have been preserved.`);
    }
  }
  const settings = mergeSettings(defaults, existing, managed);
  try {
    managedExtensions = extensionPlan(managed['hatch.extensions'] ?? defaults['hatch.extensions']);
  } catch (error) {
    report?.failed.push('extension configuration');
    console.warn(error.message);
    managedExtensions = extensionPlan();
  }
  applyExtensionRules(settings, managedExtensions);
  const runtimeState = join(hatchHome, 'config', process.platform === 'win32' ? 'windows-runtime-settings.json' : 'runtime-profile-settings.json');
  let appliedRuntimes;
  if (configureRuntimes && ['win32', 'darwin', 'linux'].includes(process.platform)) {
    const catalog = await readLanguageCatalog();
    const enabled = await readEnabledLanguages(catalog);
    const runtimeSettings = runtimeProfileSettings(languageManager, catalog, enabled);
    appliedRuntimes = await mergeRuntimeProfileSettings(settings, runtimeSettings, runtimeState);
  }
  if (process.platform === 'darwin') {
    const catalog = await readLanguageCatalog();
    if ((await readEnabledLanguages(catalog)).includes('cpp') && languageManager.macosCpp.ready()) {
      settings['C_Cpp.default.compilerPath'] = join(languageManager.macosCpp.bin, 'g++');
    } else if (settings['C_Cpp.default.compilerPath'] === join(languageManager.macosCpp.bin, 'g++')) {
      delete settings['C_Cpp.default.compilerPath'];
    }
  }
  if (source === undefined || JSON.stringify(existing) !== JSON.stringify(settings)) {
    await writeSettingsJson(settingsTarget, settings);
  }
  if (appliedRuntimes) await writeSettingsJson(runtimeState, appliedRuntimes);
  await reconcileExtensions(hatchHome, profile, managedExtensions, (action, id) => {
    if (report) return setupExtension(report, action, id);
    runCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, `--${action}-extension`, id]);
  }).catch(error => {
    report?.failed.push('settings synchronization');
    console.warn(`Could not synchronize extensions: ${error.message}`);
  });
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
  if (!Array.isArray(config.enabled) || config.enabled.some(id => typeof id !== 'string')) {
    throw new Error(`Invalid language selection at ${enabledLanguagesFile}.`);
  }
  return [...new Set(config.enabled)].filter(id => catalog.packs[id]);
}

async function desiredExtensions() {
  const config = validateExtensionConfiguration(JSON.parse(await readFile(extensionConfig, 'utf8')));
  const catalog = await readLanguageCatalog();
  const languages = await readEnabledLanguages(catalog);
  return {
    enabled: [...new Set([...config.enabled.filter(id => !managedExtensions.uninstall.includes(id.toLowerCase())),
      ...languages.flatMap(id => catalog.packs[id].extensions), ...managedExtensions.install])],
    disabled: config.disabled.filter(id => !managedExtensions.install.includes(id.toLowerCase())),
    catalog,
    languages,
  };
}
async function prepareWindowsInstall(id, afterFailure) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const backups = await preserveOrphans(extensionDir, id, afterFailure);
      for (const backup of backups) console.log(`Saved incomplete extension in ${backup}`);
      return backups.length > 0;
    } catch (cause) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(cause.code)) {
        console.warn(`Could not move incomplete extension: ${cause.message}`);
        return false;
      }
      if (attempt || !interactiveTerminal()) {
        throw new Error(`The folder is locked. Close ${productName} and stop debugging. If needed, restart Windows before running setup again.`);
      }
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      try { await prompt.question(promptLine(`Close ${productName} and stop debugging. Press Enter to retry ${id}. `)); }
      finally { prompt.close(); }
    }
  }
}

async function setupExtension(report, action, id) {
  const install = action === 'install';
  const remote = isRemoteExtensionUrl(id);
  const execute = () => remote ? installRemoteExtension(id) :
    runCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, `--${action}-extension`, id]);
  const label = `${action} ${id}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const repaired = install && !remote && process.platform === 'win32' &&
        await prepareWindowsInstall(id, attempt > 0);
      await execute();
      report[attempt || repaired ? 'recovered' : 'completed'].push(label);
      return;
    } catch (error) {
      if (attempt || !install) {
        console.warn(`Could not ${action} extension '${id}': ${error.message}`);
        report.failed.push(label);
        return;
      }
      console.warn(`Retrying ${id} automatically...`);
      // Give exiting debug processes time to release their file handles.
      if (process.platform === 'win32') await delay(750);
    }
  }
}

async function setup(removed = []) {
  const report = { completed: [], recovered: [], failed: [] };
  await mkdir(extensionDir, { recursive: true });
  await syncProfileSettings({ configureRuntimes: true, report });
  const config = await desiredExtensions();
  const remote = config.enabled.filter(isRemoteExtensionUrl);
  const marketplace = config.enabled.filter(value => !isRemoteExtensionUrl(value) &&
    !managedExtensions.install.includes(value.toLowerCase()));
  for (const id of marketplace) await setupExtension(report, 'install', id);
  for (const id of config.disabled) await setupExtension(report, 'uninstall', id);
  for (const url of remote) await setupExtension(report, 'install', url);
  for (const id of [...new Set(removed)].reverse()) {
    if (!config.enabled.includes(id)) await setupExtension(report, 'uninstall', id);
  }
  console.log(`${productName} ${report.failed.length ? 'setup completed with extension warnings' : 'is ready'} at ${codeData}`);
  for (const [key, values] of Object.entries(report)) {
    if (values.length) console.log(`Extensions ${key} (${values.length}): ${values.join(', ')}`);
  }
  if (report.failed.length) console.warn(`Some extension features may be unavailable. Run ${commandName} setup to retry.`);
  console.log(`Enabled languages: ${config.languages.join(', ') || 'none'}`);
  return report;
}

async function openFolder(folderArgument, args = []) {
  const folder = resolve(folderArgument);
  let details;
  try { details = await stat(folder); }
  catch { throw new Error(`Folder does not exist: ${folder}`); }
  if (!details.isDirectory()) throw new Error(`Not a folder: ${folder}`);
  const windowMode = args.some(value => ['--reuse-window', '-r', '--new-window', '-n'].includes(value)) ? [] : ['--new-window'];
  await launch([...windowMode, folder, ...args]);
}

function commandWorks(command) {
  const result = spawnCommand(command, ['--version'], { encoding: 'utf8' });
  return !result.error && result.status === 0;
}

async function changeLanguage(language, enable) {
  if (!language) throw new Error(`Specify a language: ${commandName} ${enable ? 'add-lang' : 'remove-lang'} <language>`);
  const id = language.toLowerCase();
  const catalog = await readLanguageCatalog();
  const pack = catalog.packs[id];
  if (!pack) throw new Error(`Unknown language '${language}'. Run ${commandName} list-langs to see available language packs.`);
  const enabled = await readEnabledLanguages(catalog);
  const wasEnabled = enabled.includes(id);
  await writeEnabledLanguages(enable ? [...enabled, id] : enabled.filter(item => item !== id));
  if (enable) {
    let status = await languageManager.capabilityStatus(id, pack);
    if (!status.runtimeReady || !status.runReady || !status.debugReady) await languageManager.installIfAvailable(id, pack);
    await setup();
    status = await languageManager.capabilityStatus(id, pack);
    console.log(`${pack.name} support is ${wasEnabled ? 'already enabled' : 'enabled'} for every folder opened with ${productName}.`);
    for (const [capability, missing] of Object.entries(status.missing)) {
      if (missing.length > 0) console.warn(`${pack.name} ${capability} support is missing ${missing.map(group => group.join(' or ')).join(', ')}. Install it for this user, then run ${commandName} doctor.`);
    }
    console.log(`Restart any open ${productName} windows before using newly installed extensions or managed toolchains.`);
  } else {
    await syncProfileSettings({ configureRuntimes: true });
    if (wasEnabled) {
      const stillNeeded = new Set((await desiredExtensions()).enabled);
      for (const extension of [...pack.extensions].reverse()) {
        if (!stillNeeded.has(extension)) runCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, '--uninstall-extension', extension]);
      }
    }
    console.log(`${pack.name} support is ${wasEnabled ? 'disabled' : 'already disabled'} in ${productName}.`);
    console.log(`Downloaded toolchains and workspace files were kept. Restart any open ${productName} windows to finish disabling this language.`);
  }
}

async function installRemoteExtension(url) {
  const downloaded = await downloadExtension(url);
  try {
    runCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, '--install-extension', downloaded.path, '--force']);
    if (downloaded.label) console.log(`Extension '${downloaded.label}' was successfully installed.`);
  } finally {
    await downloaded.cleanup();
  }
}

function interactiveTerminal() {
  return process.stdin.isTTY && (process.stdout.isTTY || ['1', 'powershell'].includes(process.env.HATCH_INSTALL_TERMINAL));
}

// Windows PowerShell forwards logged native output one complete line at a time.
function promptLine(text) {
  if (process.env.HATCH_INSTALL_TERMINAL !== 'powershell') return text;
  return `[HATCH_PROMPT]${text}\n`;
}

async function promptForLanguages(catalog) {
  const prompt = languageSelectionPrompt(catalog);
  console.log(prompt.text);
  if (!interactiveTerminal()) {
    console.log(`No interactive terminal detected; using defaults: ${catalog.defaults.join(', ') || 'none'}`);
    return [...catalog.defaults];
  }

  const readline = createInterface({ input: process.stdin, output: process.stdout });
  try {
    while (true) {
      console.log();
      const answer = await readline.question(promptLine(`Selection [${prompt.defaultAnswer || 'none'}]: `));
      try { return parseLanguageSelection(answer, catalog); }
      catch (error) { console.error(error.message); }
    }
  } finally {
    readline.close();
  }
}

async function configureLanguages(selection) {
  const catalog = await readLanguageCatalog();
  const previous = await readEnabledLanguages(catalog);
  const requested = selection ?? process.env.HATCH_LANGUAGES;
  const selected = requested === undefined ? await promptForLanguages(catalog) : parseLanguageSelection(requested, catalog);

  for (const id of selected) {
    const status = await languageManager.capabilityStatus(id, catalog.packs[id]);
    if (!status.runtimeReady || !status.runReady || !status.debugReady) await languageManager.installIfAvailable(id, catalog.packs[id]);
  }

  await writeEnabledLanguages(selected);
  const removedExtensions = previous
    .filter(id => !selected.includes(id))
    .flatMap(id => catalog.packs[id].extensions);
  const report = await setup(removedExtensions);
  let needsSupport = report.failed.length > 0;

  const installed = await installedExtensionIds();
  for (const id of selected) {
    const status = await completeCapabilityStatus(id, catalog.packs[id], installed);
    for (const [capability, missing] of Object.entries(status.missing)) {
      if (missing.length) needsSupport = true;
      if (missing.length > 0) console.warn(`${catalog.packs[id].name} ${capability} support is missing ${missing.map(group => Array.isArray(group) ? group.join(' or ') : group).join(', ')}.`);
    }
  }
  console.log(`Language support configured: ${selected.map(id => catalog.packs[id].name).join(', ') || 'none'}`);
  // Only bootstraps opt in to a distinct, nonfatal partial setup result.
  if (needsSupport && process.env.HATCH_INSTALL_REPORT === '1') process.exitCode = 2;
}

function readinessSummary(status) {
  return [
    `runtime ${status.runtimeReady ? 'ready' : 'missing'}`,
    `run ${status.runReady ? 'ready' : 'missing'}`,
    `debug ${status.debugReady ? 'ready' : 'missing'}`,
  ].join(', ');
}

async function installedExtensionIds() {
  if (!existsSync(extensionDir)) return [];
  const registry = join(extensionDir, 'extensions.json');
  if (existsSync(registry)) {
    const entries = JSON.parse(await readFile(registry, 'utf8'));
    return entries.filter(entry => !entry.relativeLocation || existsSync(join(extensionDir, entry.relativeLocation, 'package.json')))
      .map(entry => entry.identifier.id.toLowerCase());
  }
  const entries = await readdir(extensionDir, { withFileTypes: true });
  return entries.filter(entry => entry.isDirectory()).map(entry => entry.name.toLowerCase());
}

function hasExtension(installed, id) {
  const normalized = id.toLowerCase();
  return installed.some(name => name === normalized ||
    (name.startsWith(`${normalized}-`) && /^\d+\./.test(name.slice(normalized.length + 1))));
}

async function completeCapabilityStatus(id, pack, installed = undefined) {
  const status = await languageManager.capabilityStatus(id, pack);
  const extensionIds = installed || await installedExtensionIds();
  const missingRunExtensions = (pack.runExtensions || []).filter(extension => !hasExtension(extensionIds, extension));
  const missingDebugExtensions = (pack.debugExtensions || []).filter(extension => !hasExtension(extensionIds, extension));
  const runReady = status.runReady && missingRunExtensions.length === 0;
  const debugReady = runReady && status.debugReady && missingDebugExtensions.length === 0;
  return {
    ...status,
    runReady,
    debugReady,
    missing: {
      ...status.missing,
      runExtensions: missingRunExtensions,
      debugExtensions: missingDebugExtensions,
    },
  };
}

async function listLanguages() {
  const catalog = await readLanguageCatalog();
  const enabled = new Set(await readEnabledLanguages(catalog));
  const installed = await installedExtensionIds();
  for (const [id, pack] of Object.entries(catalog.packs)) {
    const status = await completeCapabilityStatus(id, pack, installed);
    console.log(`${enabled.has(id) ? 'ENABLED ' : 'AVAILABLE'}  ${id.padEnd(12)} ${pack.name}${enabled.has(id) ? ` (${readinessSummary(status)})` : ''}`);
  }
}

async function languageStatus(arguments_) {
  const json = arguments_.includes('--json');
  const values = arguments_.filter(argument => argument !== '--json');
  if (!json || values.length > 1) throw new Error(`Usage: ${commandName} language-status [language] --json`);
  const requested = values[0]?.toLowerCase();
  const catalog = await readLanguageCatalog();
  if (requested && !catalog.packs[requested]) throw new Error(`Unknown language '${values[0]}'.`);
  const enabled = new Set(await readEnabledLanguages(catalog));
  const ids = requested ? [requested] : Object.keys(catalog.packs);
  const languages = [];
  const installed = await installedExtensionIds();
  for (const id of ids) {
    const pack = catalog.packs[id];
    const status = await completeCapabilityStatus(id, pack, installed);
    languages.push({
      id,
      name: pack.name,
      enabled: enabled.has(id),
      managedToolchain: status.managed,
      runtimeReady: status.runtimeReady,
      runReady: status.runReady,
      debugReady: status.debugReady,
      missing: status.missing,
    });
  }
  console.log(JSON.stringify({ schemaVersion: 1, languages }));
}
async function launch(args = []) {
  validateCodeArguments(args);
  const extensionOperation = args.some(value => /^--(?:install|uninstall)-extension(?:=|$)/.test(value));
  if (extensionOperation) {
    await syncProfileSettings();
    await mkdir(extensionDir, { recursive: true });
  } else if (!existsSync(settingsTarget)) await setup();
  else await syncProfileSettings();
  const catalog = await readLanguageCatalog();
  const environment = await languageManager.environmentFor(await readEnabledLanguages(catalog), catalog);
  await withDownloadedExtensions(args, forwarded =>
    runHatchCode(['--user-data-dir', userDataDir, '--extensions-dir', extensionDir, ...forwarded], environment));
}

function validateCodeArguments(args) {
  // Alternate profiles or extension enablement can bypass managed settings.
  const reserved = new Set(['--', '--user-data-dir', '--extensions-dir', '--profile', '--profile-temp', '--enable-extension', '--enable-proposed-api']);
  for (const value of args) {
    if (reserved.has(value.split('=')[0]) || ['chat', 'agent', 'tunnel', 'serve-web'].includes(value)) {
      throw new Error(`VS Code argument '${value}' is unavailable in the managed ${productName} environment.`);
    }
  }
}

async function launchArguments(values) {
  const separator = values.indexOf('--');
  const own = separator < 0 ? values : values.slice(0, separator);
  const forwarded = separator < 0 ? [] : values.slice(separator + 1);
  const args = [];
  let folder;
  for (let index = 0; index < own.length; index++) {
    const value = own[index];
    if (['--reuse-window', '-r'].includes(value)) args.push('--reuse-window');
    else if (['--install-extension', '--uninstall-extension'].includes(value)) {
      const source = own[++index];
      if (!source || source.startsWith('-')) throw new Error(`Specify an extension for ${value}.`);
      args.push(value, source);
    } else if (/^--(?:install|uninstall)-extension=.+/.test(value)) args.push(value);
    else if (value.startsWith('-')) throw new Error(`Unknown option '${value}'. Use -- to pass VS Code options.`);
    else if (folder) throw new Error('Specify one folder, or use -- to pass multiple paths to VS Code.');
    else folder = value;
  }
  args.push(...forwarded);
  validateCodeArguments(args);
  if (folder) await openFolder(folder, args);
  else await launch(args);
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
  const installedApplication = resolve(here, '..', '..') === resolve(hatchHome, 'app')
    && existsSync(join(hatchHome, 'npm'));
  const npmArguments = privateRuntime || installedApplication
    ? ['uninstall', '--global', '--prefix', join(hatchHome, 'npm'), '@hatch/code']
    : ['uninstall', '--global', '@hatch/code'];
  if (process.platform === 'darwin' && (privateRuntime || installedApplication)) {
    // The entire private npm prefix is already included in removeHatchFiles.
    await prepareMacUninstall(hatchHome, commandName);
  } else {
    const result = spawnCommand(npm, npmArguments, { stdio: 'inherit' });
    if (result.error || result.status !== 0) throw new Error(`${productName} profile was not removed because its CLI could not be removed.`);
  }

  await removeDesktopShortcutsAndLogs({ productName });
  if (process.platform === 'win32') {
    removeWindowsUserPath(join(hatchHome, 'runtime', 'node'));
    removeWindowsUserPath(join(hatchHome, 'npm'));
    await scheduleWindowsCleanup(hatchHome);
  } else {
    await configureShellPath(hatchHome, { remove: true });
    await removeHatchFiles(hatchHome);
  }
  console.log(`${productName} has been removed. Cleanup of files still in use may finish momentarily. VS Code, Git, user workspaces, and system-installed language runtimes were left unchanged.`);
}

async function doctor() {
  const checks = [{ name: `${productName} Node.js`, alternatives: [process.execPath] }, { name: 'VS Code CLI', alternatives: [code] }];
  const catalog = await readLanguageCatalog();
  const enabled = await readEnabledLanguages(catalog);
  const installed = await installedExtensionIds();
  for (const id of enabled) {
    const status = await completeCapabilityStatus(id, catalog.packs[id], installed);
    checks.push(
      { name: `${catalog.packs[id].name} runtime`, ok: status.runtimeReady },
      { name: `${catalog.packs[id].name} run support`, ok: status.runReady },
      { name: `${catalog.packs[id].name} debug support`, ok: status.debugReady },
    );
  }
  let failed = false;
  for (const check of checks) {
    const ok = check.ok ?? check.alternatives.some(commandWorks);
    console.log(`${ok ? 'OK' : 'MISSING'}  ${check.name}`);
    failed ||= !ok;
  }
  if (failed) process.exitCode = 1;
}

const [command, ...arguments_] = process.argv.slice(2);
const argument = arguments_[0];
const jsonStatusRequested = command === 'language-status' && arguments_.includes('--json');
try {
  if (command === '--uninstall' || command === 'uninstall') await uninstall();
  else if (!command) await launch();
  else if (command === 'setup') await setup();
  else if (command === 'configure-languages') await configureLanguages(arguments_.join(' ') || undefined);
  else if (command === 'install-extension') throw new Error(`Use ${commandName} --install-extension <extension-id|local-vsix-path|https-url>.`);
  else if (command === 'add-lang' || command === '--add-lang') await changeLanguage(argument, true);
  else if (command === 'remove-lang' || command === '--remove-lang') await changeLanguage(argument, false);
  else if (command === 'list-langs' || command === '--list-langs') await listLanguages();
  else if (command === 'language-status') await languageStatus(arguments_);
  else if (command === 'catalog' || command === '--catalog') await configureCatalog(argument);
  else if (command === '--settings-source') {
    if (arguments_.length > 1) throw new Error('--settings-source accepts one value.');
    const configured = await settingsSource.configure(argument);
    console.log(`Settings source: ${configured ?? 'disabled'}`);
  }
  else if (command === 'doctor') await doctor();
  else if (command === '--version') {
    const metadata = JSON.parse(await readFile(resolve(here, '../package.json'), 'utf8'));
    console.log(metadata.version);
  }
  else if (command === '--help' || command === '-h' || command === 'help') usage();
  else await launchArguments([command, ...arguments_]);
} catch (error) {
  if (jsonStatusRequested) console.error(JSON.stringify({ schemaVersion: 1, error: { code: 'LANGUAGE_STATUS_FAILED', message: error.message } }));
  else console.error(`${commandName}: ${error.message}`);
  process.exitCode = 1;
}
