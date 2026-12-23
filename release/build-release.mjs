#!/usr/bin/env node
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeSettingsSource } from '../cli/lib/settings-source.js';
import { createTarball, createUnixInstaller, downloadBase } from './unix-release.mjs';

const targetNames = new Map([
  ['windows', 'Windows'],
  ['macos', 'macOS'],
  ['linux', 'Linux'],
]);
const valueOptions = new Set(['--target', '--name', '--command', '--icon', '--extension-url', '--settings-source', '--download-base-url']);
const flagOptions = new Set(['--readme']);

for (let index = 2; index < process.argv.length; index += 1) {
  const option = process.argv[index];
  if (flagOptions.has(option)) continue;
  if (!valueOptions.has(option)) throw new Error(`Unknown release option: ${option}`);
  if (!process.argv[index + 1] || process.argv[index + 1].startsWith('--')) throw new Error(`${option} requires a value.`);
  index += 1;
}

function parseTarget() {
  const index = process.argv.indexOf('--target');
  const requested = process.argv[index + 1]?.toLowerCase();
  if (!targetNames.has(requested)) {
    throw new Error('Use --target windows, macos, or linux.');
  }
  return requested;
}

function optionValue(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} requires a value.`);
  return value;
}

function optionValues(name) {
  const values = [];
  for (let index = 2; index < process.argv.length; index += 1) {
    if (process.argv[index] === name) values.push(process.argv[index + 1]);
  }
  return values;
}

function validateExtensionUrl(value) {
  let parsed;
  try { parsed = new URL(value); }
  catch { throw new Error(`Invalid --extension-url: ${value}`); }
  if (parsed.protocol !== 'https:' || !parsed.hostname || !/^https:\/\//i.test(value)) {
    throw new Error(`--extension-url must use HTTPS: ${value}`);
  }
}

function commandFromProductName(productName) {
  return productName.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function installationReadme(productName, productFileName, commandName, windowsInstaller) {
  return `# ${productName} Installation Guide

## What is ${productName}?

${productName} is a preconfigured Visual Studio Code environment for learning
and writing software. It provides an isolated editor profile, selected language
support, and managed development tools without changing your normal VS Code
settings. You can open existing project folders, and ${productName} will not
take ownership of or rewrite those projects merely because you open them.

## Installation

Choose the archive for your operating system, download it, and extract the entire
archive before running the installer. Setup requires internet access and
installs the editor extensions configured by the release maintainer.

Setup keeps its log in temporary storage until it finishes. A clean
installation or cancellation leaves no log on your Desktop.
If setup reports a problem and shows a log path, email your instructor
the ${productFileName}-Install-*.log file at that location (usually your Desktop).
Review the log for private information before attaching it.

## Windows
${windowsInstaller ? `
For a standalone installation, download ${productFileName}-install.ps1 from your
release provider and run it in PowerShell. The script includes the Windows ZIP.

Alternatively, install from the ZIP:
` : ''}

1. Download ${productFileName}-Windows.zip.
2. Extract all files from the ZIP.
3. Double-click "Install ${productName}.cmd".
4. Keep the terminal open until setup reports that it finished.

## macOS

1. Download ${productFileName}-macOS.tar.gz.
2. Extract the entire archive into an empty folder.
3. Double-click "Install ${productName}.command".
4. Keep Terminal open until setup reports that it finished.

## Linux

1. Download ${productFileName}-Linux.tar.gz.
2. Extract the entire archive into an empty folder.
3. Double-click "Install ${productName}.desktop".
4. Keep the terminal open until setup reports that it finished. Some desktop
   environments may first ask you to trust or allow launching the file.

## Language support

During interactive installation, select language packs using their numbers or
IDs. Press Enter to accept the default JavaScript/TypeScript support. Use
"all" for every listed language or "none" for no language packs.

## After installation

Open ${productName} from its desktop shortcut, or run this command in a new
terminal:

    ${commandName}

The downloaded archive and extracted installer folder can be deleted after setup
finishes successfully.
`;
}

function validateBranding(productName, commandName, iconPath, target) {
  const reservedWindowsName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(productName);
  if (!productName || productName.length > 80 || /[<>:"/\\|?*\u0000-\u001f]/.test(productName) || /[. ]$/.test(productName) || reservedWindowsName) {
    throw new Error('--name must be 1-80 characters and valid as a filename on Windows, macOS, and Linux.');
  }
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(commandName)) {
    throw new Error('--command must contain only letters, numbers, dots, underscores, and hyphens, and start with a letter or number.');
  }
  if (iconPath) {
    const supported = {
      windows: ['.ico'],
      macos: ['.icns'],
      linux: ['.png', '.svg', '.xpm'],
    }[target];
    if (!supported.includes(extname(iconPath).toLowerCase())) {
      throw new Error(`--icon for ${target} must be ${supported.join(', ')}.`);
    }
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(date.getFullYear(), 1980) - 1980;
  return {
    date: (year << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
  };
}

async function collectFiles(directory) {
  const files = [];
  async function visit(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) await visit(fullPath);
      else if (entry.isFile()) files.push(fullPath);
      else if (entry.isSymbolicLink()) throw new Error(`Release input contains an unsupported symbolic link: ${fullPath}`);
    }
  }
  await visit(directory);
  return files;
}

function writeUInt16(buffer, offset, value) {
  buffer.writeUInt16LE(value, offset);
}

function writeUInt32(buffer, offset, value) {
  buffer.writeUInt32LE(value >>> 0, offset);
}

async function createZip(source, destination) {
  const filePaths = await collectFiles(source);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const filePath of filePaths) {
    const data = await readFile(filePath);
    const compressed = deflateRawSync(data);
    const name = relative(source, filePath).split(sep).join('/');
    const nameBuffer = Buffer.from(name);
    const stat = await lstat(filePath);
    const { date, time } = dosDateTime(stat.mtime);
    const crc = crc32(data);
    const mode = stat.mode & 0o777;

    const local = Buffer.alloc(30 + nameBuffer.length);
    writeUInt32(local, 0, 0x04034b50);
    writeUInt16(local, 4, 20);
    writeUInt16(local, 6, 0x0800);
    writeUInt16(local, 8, 8);
    writeUInt16(local, 10, time);
    writeUInt16(local, 12, date);
    writeUInt32(local, 14, crc);
    writeUInt32(local, 18, compressed.length);
    writeUInt32(local, 22, data.length);
    writeUInt16(local, 26, nameBuffer.length);
    writeUInt16(local, 28, 0);
    nameBuffer.copy(local, 30);
    localParts.push(local, compressed);

    const central = Buffer.alloc(46 + nameBuffer.length);
    writeUInt32(central, 0, 0x02014b50);
    writeUInt16(central, 4, 0x0314);
    writeUInt16(central, 6, 20);
    writeUInt16(central, 8, 0x0800);
    writeUInt16(central, 10, 8);
    writeUInt16(central, 12, time);
    writeUInt16(central, 14, date);
    writeUInt32(central, 16, crc);
    writeUInt32(central, 20, compressed.length);
    writeUInt32(central, 24, data.length);
    writeUInt16(central, 28, nameBuffer.length);
    writeUInt16(central, 30, 0);
    writeUInt16(central, 32, 0);
    writeUInt16(central, 34, 0);
    writeUInt16(central, 36, 0);
    writeUInt32(central, 38, ((constants.S_IFREG | mode) << 16) >>> 0);
    writeUInt32(central, 42, offset);
    nameBuffer.copy(central, 46);
    centralParts.push(central);
    offset += local.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  writeUInt32(end, 0, 0x06054b50);
  writeUInt16(end, 4, 0);
  writeUInt16(end, 6, 0);
  writeUInt16(end, 8, filePaths.length);
  writeUInt16(end, 10, filePaths.length);
  writeUInt32(end, 12, centralDirectory.length);
  writeUInt32(end, 16, offset);
  writeUInt16(end, 20, 0);
  await writeFile(destination, Buffer.concat([...localParts, centralDirectory, end]));
}

const here = dirname(fileURLToPath(import.meta.url));
const distRoot = join(here, 'dist');
const productName = optionValue('--name') || 'Hatch Code';
const productFileName = productName.replace(/\s+/g, '-');
// Logging starts before Node or verified branding metadata is available.
// Encode the prefix for Windows PowerShell 5.1, which reads BOM-less scripts as ANSI.
function brandWindowsLog(script) {
  return script.replace("$logPrefix = 'Hatch-Code'", () =>
    `$logPrefix = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(productFileName).toString('base64')}'))`);
}
const commandName = optionValue('--command') || commandFromProductName(productName);
const base = downloadBase(optionValue('--download-base-url'));
if (!process.argv.includes('--target')) {
  if (process.argv.includes('--icon')) throw new Error('--icon requires --target because each operating system uses a different icon format.');
  const requestedReadme = process.argv.includes('--readme');
  const forwardedArguments = process.argv.slice(2).filter(argument => argument !== '--readme');
  for (const [index, target] of [...targetNames.keys()].entries()) {
    const arguments_ = [fileURLToPath(import.meta.url), ...forwardedArguments, '--target', target];
    if (requestedReadme && index === 0) arguments_.push('--readme');
    const result = spawnSync(process.execPath, arguments_, { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status || 1);
  }
  await createUnixInstaller(distRoot, productFileName, productName, commandName, base);
  process.exit(0);
}

const target = parseTarget();
const iconArgument = optionValue('--icon');
const settingsSourceArgument = optionValue('--settings-source');
const settingsSource = settingsSourceArgument && normalizeSettingsSource(settingsSourceArgument);
const extensionUrls = optionValues('--extension-url');
const generateReadme = process.argv.includes('--readme');
for (const url of extensionUrls) validateExtensionUrl(url);
validateBranding(productName, commandName, iconArgument, target);
const iconSource = iconArgument ? resolve(iconArgument) : null;
if (iconSource) {
  const iconDetails = await lstat(iconSource).catch(() => null);
  if (!iconDetails?.isFile() || iconDetails.isSymbolicLink()) throw new Error(`Icon is not a regular file: ${iconSource}`);
}
const repositoryRoot = resolve(here, '..');
const releaseName = `${productFileName}-${targetNames.get(target)}`;
const stagingRoot = join(distRoot, releaseName);
const archivePath = join(distRoot, releaseName + (target === 'windows' ? '.zip' : '.tar.gz'));
const readmePath = join(distRoot, `${productFileName}-README.md`);
const legacyReadmePath = join(distRoot, `${productFileName}-README.txt`);
const commonReleaseFiles = [
  'cli/bin/hatch-code.js',
  'cli/branding.json',
    'cli/lib/extension-installer.js',
    'cli/lib/profile-settings.js',
  'cli/lib/settings-source.js',
  'cli/lib/managed-extensions.js',
  'cli/lib/runtime-profile-settings.js',
  'cli/lib/language-manager.js',
  'cli/lib/macos-cpp.js',
  'cli/lib/macos-homebrew.js',
  'cli/lib/language-selection.js',
  'cli/lib/uninstall.js',
  'cli/lib/shell-path.js',
  'cli/package.json',
  'vscode-profile/extensions.json',
  'vscode-profile/languages.json',
  'vscode-profile/settings.json',
];
const platformReleaseFiles = {
  windows: ['scripts/bootstrap.cmd', 'scripts/bootstrap.ps1'],
  macos: ['scripts/bootstrap.sh', 'scripts/install-log.sh'],
  linux: ['scripts/bootstrap.sh', 'scripts/install-log.sh'],
};

await rm(stagingRoot, { recursive: true, force: true });
await rm(archivePath, { force: true });
await mkdir(stagingRoot, { recursive: true });
for (const item of [...commonReleaseFiles, ...platformReleaseFiles[target]]) {
  const destination = join(stagingRoot, item);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(join(repositoryRoot, item), destination);
  if (item === 'scripts/bootstrap.ps1') {
    await writeFile(destination, brandWindowsLog(await readFile(destination, 'utf8')));
  }
  // Windows checkouts can contain CRLF; Unix interpreters require LF scripts.
  if (target !== 'windows' && /\.(sh|js)$/.test(item)) {
    let contents = await readFile(destination, 'utf8');
    if (item === 'scripts/bootstrap.sh') {
      contents = contents.replace("start_install_log 'Hatch-Code'", () =>
        "start_install_log '" + productFileName.replaceAll("'", "'\\''") + "'");
    }
    await writeFile(destination, contents.replace(/\r\n/g, '\n'));
  }
}

if (extensionUrls.length > 0) {
  const stagedExtensionsPath = join(stagingRoot, 'vscode-profile', 'extensions.json');
  const stagedExtensions = JSON.parse(await readFile(stagedExtensionsPath, 'utf8'));
  stagedExtensions.enabled = [...new Set([...stagedExtensions.enabled, ...extensionUrls])];
  await writeFile(stagedExtensionsPath, `${JSON.stringify(stagedExtensions, null, 2)}\n`);
}

const stagedPackagePath = join(stagingRoot, 'cli', 'package.json');
const stagedPackage = JSON.parse(await readFile(stagedPackagePath, 'utf8'));
const stagedExecutableName = `${commandName}.js`;
stagedPackage.description = `${productName} environment command line tool`;
stagedPackage.bin = { [commandName]: `bin/${stagedExecutableName}` };
await writeFile(stagedPackagePath, `${JSON.stringify(stagedPackage, null, 2)}\n`);
if (stagedExecutableName !== 'hatch-code.js') {
  const source = join(stagingRoot, 'cli', 'bin', 'hatch-code.js');
  const destination = join(stagingRoot, 'cli', 'bin', stagedExecutableName);
  await copyFile(source, destination);
  await rm(source);
}

let packagedIconPath = null;
if (iconArgument) {
  const iconExtension = extname(iconSource).toLowerCase();
  packagedIconPath = `branding/icon${iconExtension}`;
  const iconDestination = join(stagingRoot, 'cli', ...packagedIconPath.split('/'));
  await mkdir(dirname(iconDestination), { recursive: true });
  await copyFile(iconSource, iconDestination);
}
await writeFile(join(stagingRoot, 'cli', 'branding.json'), `${JSON.stringify({
  productName, commandName, iconPath: packagedIconPath, settingsSource,
}, null, 2)}\n`);

const linuxInstallCommand = 'exec "$(dirname "$1")/scripts/bootstrap.sh"';
const linuxInstallArgument = '"' + linuxInstallCommand.replace(/[\\"`$]/g, character => '\\' + character).replace(/\\/g, '\\\\') + '"';
const launchers = {
  windows: [`Install ${productName}.cmd`, '@echo off\r\ncall "%~dp0scripts\\bootstrap.cmd"\r\n'],
  macos: [`Install ${productName}.command`, '#!/usr/bin/env bash\nscript_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"\nexec /usr/bin/env bash "$script_dir/scripts/bootstrap.sh"\n'],
  linux: [`Install ${productName}.desktop`, `[Desktop Entry]\nType=Application\nVersion=1.0\nName=Install ${productName}\nComment=Install ${productName} and its prerequisites\nExec=sh -c ${linuxInstallArgument} dummy %k\nTerminal=true\nCategories=Development;Education;\n`],
};
const [launcherName, launcherContents] = launchers[target];
await writeFile(join(stagingRoot, launcherName), launcherContents, { mode: 0o755 });

if (target === 'windows') {
  await createZip(stagingRoot, archivePath);
} else {
  const executables = new Set([launcherName, 'scripts/bootstrap.sh', `cli/bin/${stagedExecutableName}`]);
  await createTarball(stagingRoot, await collectFiles(stagingRoot), executables, archivePath);
}
await rm(stagingRoot, { recursive: true, force: true });
console.log(`Created ${archivePath}`);
if (target === 'windows') {
  const zip = await readFile(archivePath);
  const template = await readFile(join(here, 'install-windows.ps1.template'), 'utf8');
  const installer = brandWindowsLog(template).replace('@ZIP_SHA256@', createHash('sha256').update(zip).digest('hex'))
    .replace('@ZIP_BASE64@', zip.toString('base64'));
  const installerPath = join(distRoot, `${productFileName}-install.ps1`);
  await writeFile(installerPath, installer);
  console.log(`Created ${installerPath}`);
}
if (generateReadme) {
  await rm(legacyReadmePath, { force: true });
  await writeFile(readmePath, installationReadme(productName, productFileName, commandName, target === 'windows'));
  console.log(`Created ${readmePath}`);
}
