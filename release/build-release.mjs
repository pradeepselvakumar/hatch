#!/usr/bin/env node
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const targetNames = new Map([
  ['windows', 'Windows'],
  ['macos', 'macOS'],
  ['linux', 'Linux'],
]);
const defaultTarget = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform];

function parseTarget() {
  const index = process.argv.indexOf('--target');
  const requested = index === -1 ? defaultTarget : process.argv[index + 1]?.toLowerCase();
  if (!targetNames.has(requested)) {
    throw new Error('Use --target windows, macos, or linux.');
  }
  return requested;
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

async function createZip(source, destination, modeForFile) {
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
    const mode = modeForFile(name, stat.mode & 0o777);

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

const target = parseTarget();
const here = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(here, '..');
const distRoot = join(here, 'dist');
const releaseName = `Hatch-Code-${targetNames.get(target)}`;
const stagingRoot = join(distRoot, releaseName);
const archivePath = join(distRoot, `${releaseName}.zip`);
const commonReleaseFiles = [
  'cli/bin/hatch-code.js',
  'cli/lib/extension-installer.js',
  'cli/lib/language-manager.js',
  'cli/lib/uninstall.js',
  'cli/package.json',
  'vscode-profile/extensions.json',
  'vscode-profile/languages.json',
  'vscode-profile/settings.json',
];
const platformReleaseFiles = {
  windows: ['scripts/bootstrap.cmd', 'scripts/bootstrap.ps1'],
  macos: ['scripts/bootstrap.sh'],
  linux: ['scripts/bootstrap.sh'],
};

await rm(stagingRoot, { recursive: true, force: true });
await rm(archivePath, { force: true });
await mkdir(stagingRoot, { recursive: true });
for (const item of [...commonReleaseFiles, ...platformReleaseFiles[target]]) {
  const destination = join(stagingRoot, item);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(join(repositoryRoot, item), destination);
}

const launchers = {
  windows: ['Install Hatch Code.cmd', '@echo off\r\ncall "%~dp0scripts\\bootstrap.cmd"\r\n'],
  macos: ['Install Hatch Code.command', '#!/usr/bin/env bash\nscript_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"\nexec /usr/bin/env bash "$script_dir/scripts/bootstrap.sh"\n'],
  linux: ['Install Hatch Code.desktop', '[Desktop Entry]\nType=Application\nVersion=1.0\nName=Install Hatch Code\nComment=Install Hatch Code and its prerequisites\nExec=sh -c \'exec "$(dirname "$1")/scripts/bootstrap.sh"\' dummy %k\nTerminal=true\nCategories=Development;Education;\n'],
};
const [launcherName, launcherContents] = launchers[target];
await writeFile(join(stagingRoot, launcherName), launcherContents, { mode: 0o755 });

const executableFiles = new Set();
if (target === 'macos') {
  executableFiles.add('Install Hatch Code.command');
  executableFiles.add('scripts/bootstrap.sh');
}
if (target === 'linux') executableFiles.add('Install Hatch Code.desktop');

await createZip(stagingRoot, archivePath, (name, originalMode) => executableFiles.has(name) ? 0o755 : originalMode);
await rm(stagingRoot, { recursive: true, force: true });
console.log(`Created ${archivePath}`);
