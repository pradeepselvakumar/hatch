import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { dirname, isAbsolute, join, normalize, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MacosCpp } from './macos-cpp.js';

function safeRelativePath(value) {
  if (typeof value !== 'string' || !value || isAbsolute(value)) return false;
  const normalized = normalize(value);
  return normalized !== '..' && !normalized.startsWith(`..${sep}`) && !normalized.includes(`:${sep}`);
}

function validateCatalog(catalog) {
  if (!catalog || typeof catalog !== 'object' || !catalog.packs || typeof catalog.packs !== 'object') throw new Error('Language catalog must contain a packs object.');
  if (!Array.isArray(catalog.defaults)) throw new Error('Language catalog defaults must be an array.');
  for (const [id, pack] of Object.entries(catalog.packs)) {
    if (!/^[a-z][a-z0-9-]*$/.test(id) || typeof pack.name !== 'string') throw new Error(`Invalid language pack: ${id}`);
    if (!Array.isArray(pack.extensions) || !pack.extensions.every(item => typeof item === 'string')) throw new Error(`Invalid extensions for ${id}.`);
    for (const field of ['runExtensions', 'debugExtensions']) {
      if (pack[field] !== undefined && (!Array.isArray(pack[field]) || !pack[field].every(item => typeof item === 'string' && pack.extensions.includes(item)))) {
        throw new Error(`Invalid ${field} for ${id}; every entry must also appear in extensions.`);
      }
    }
    for (const field of ['runtimeCommands', 'runCommands', 'debugCommands']) {
      if (field !== 'runtimeCommands' && pack[field] === undefined) continue;
      if (!Array.isArray(pack[field]) || !pack[field].every(group => Array.isArray(group) && group.length > 0 && group.every(item => typeof item === 'string' && item))) {
        throw new Error(`Invalid ${field} for ${id}.`);
      }
    }
    if (pack.minimumCommandVersions !== undefined) {
      if (!pack.minimumCommandVersions || typeof pack.minimumCommandVersions !== 'object' || Array.isArray(pack.minimumCommandVersions)
        || Object.entries(pack.minimumCommandVersions).some(([command, version]) =>
          ![...pack.runtimeCommands, ...(pack.runCommands || []), ...(pack.debugCommands || [])].flat().includes(command)
          || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version))) {
        throw new Error(`Invalid minimumCommandVersions for ${id}.`);
      }
    }
    if (!pack.toolchain) continue;
    if (typeof pack.toolchain.version !== 'string' || !pack.toolchain.artifacts || typeof pack.toolchain.artifacts !== 'object') throw new Error(`Invalid toolchain for ${id}.`);
    for (const artifact of Object.values(pack.toolchain.artifacts)) {
      if (typeof artifact.url !== 'string' || !/^[a-f0-9]{64}$/i.test(artifact.sha256 || '')) throw new Error(`Toolchain artifacts for ${id} require a URL and SHA-256 checksum.`);
      for (const field of ['executables', 'binDirectories']) {
        if (!Array.isArray(artifact[field]) || !artifact[field].every(safeRelativePath)) throw new Error(`Invalid ${field} for ${id}.`);
      }
      if (artifact.stripComponents !== undefined && (!Number.isInteger(artifact.stripComponents) || artifact.stripComponents < 0)) throw new Error(`Invalid stripComponents for ${id}.`);
      if (artifact.environment && (typeof artifact.environment !== 'object' || Object.values(artifact.environment).some(value => typeof value !== 'string'))) throw new Error(`Invalid environment for ${id}.`);
    }
  }
  return catalog;
}

async function readUrl(url) {
  const parsed = new URL(url);
  if (parsed.protocol === 'file:') return readFile(fileURLToPath(parsed), 'utf8');
  if (parsed.protocol !== 'https:') throw new Error('Catalog and toolchain URLs must use HTTPS (or file: for local development).');
  const response = await fetch(parsed, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Download failed with HTTP ${response.status}: ${url}`);
  return response.text();
}

async function download(url, destination) {
  const parsed = new URL(url);
  if (parsed.protocol === 'file:') return copyFile(fileURLToPath(parsed), destination);
  if (parsed.protocol !== 'https:') throw new Error('Toolchain URLs must use HTTPS (or file: for local development).');
  const response = await fetch(parsed, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`Download failed with HTTP ${response.status}: ${url}`);
  await pipeline(response.body, createWriteStream(destination));
}

async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export function commandWorks(command, environment = process.env, minimumVersion, run = spawnSync) {
  let executable = command;
  if (command === 'node') {
    // Probe the runtime the editor will find on PATH, not the Node running Hatch.
    const pathName = Object.keys(environment).find(name => process.platform === 'win32' ? name.toLowerCase() === 'path' : name === 'PATH');
    executable = (environment[pathName] || '').split(process.platform === 'win32' ? ';' : ':')
      .filter(Boolean).map(directory => join(directory.replace(/^"|"$/g, ''), process.platform === 'win32' ? 'node.exe' : 'node'))
      .find(candidate => existsSync(candidate));
    if (!executable) return false;
  }
  const gcc = /^g\+\+(?:-\d+)?(?:\.exe)?$/.test(command);
  const result = run(executable, [gcc && minimumVersion ? '-dumpfullversion' : '--version'], { encoding: 'utf8', shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(executable), env: environment });
  if (result.error || result.status !== 0) return false;
  if (!minimumVersion) return true;
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(result.stdout.trim());
  if (!match) return false;
  const actual = match.slice(1).map(Number);
  const minimum = minimumVersion.split('.').map(Number);
  for (let index = 0; index < 3; index++) {
    if (actual[index] !== minimum[index]) return actual[index] > minimum[index];
  }
  return true;
}

function missingCommands(groups, environment, minimumVersions = {}) {
  return (groups || []).filter(alternatives => !alternatives.some(command => commandWorks(command, environment, minimumVersions[command])));
}

export function prependPath(environment, entries, platform = process.platform) {
  const pathNames = Object.keys(environment).filter(name => platform === 'win32' ? name.toLowerCase() === 'path' : name === 'PATH');
  const pathName = pathNames[0] || 'PATH';
  const currentPath = environment[pathName] || '';
  for (const duplicate of pathNames.slice(1)) delete environment[duplicate];
  environment[pathName] = [...entries, currentPath].filter(Boolean).join(platform === 'win32' ? ';' : ':');
  return environment;
}

export class LanguageManager {
  constructor({ hatchHome, localCatalogPath }) {
    this.hatchHome = hatchHome;
    this.localCatalogPath = localCatalogPath;
    this.sourceFile = join(hatchHome, 'config', 'catalog.json');
    this.cacheFile = join(hatchHome, 'cache', 'languages.json');
    this.toolchainRoot = join(hatchHome, 'toolchains');
    this.macosCpp = process.platform === 'darwin' ? new MacosCpp(hatchHome) : null;
  }

  async configuredUrl() {
    if (process.env.HATCH_LANGUAGE_CATALOG_URL) return process.env.HATCH_LANGUAGE_CATALOG_URL;
    if (!existsSync(this.sourceFile)) return null;
    return JSON.parse(await readFile(this.sourceFile, 'utf8')).url || null;
  }

  async loadFromUrl(url) {
    return validateCatalog(JSON.parse(await readUrl(url)));
  }

  async readCatalog() {
    const url = await this.configuredUrl();
    if (!url) return validateCatalog(JSON.parse(await readFile(this.localCatalogPath, 'utf8')));
    try {
      const catalog = await this.loadFromUrl(url);
      await mkdir(dirname(this.cacheFile), { recursive: true });
      await writeFile(this.cacheFile, `${JSON.stringify({ url, catalog }, null, 2)}\n`);
      return catalog;
    } catch (error) {
      if (!existsSync(this.cacheFile)) throw error;
      console.warn(`Could not refresh the language catalog; using the cached copy. ${error.message}`);
      const cached = JSON.parse(await readFile(this.cacheFile, 'utf8'));
      if (cached.url !== url) throw error;
      return validateCatalog(cached.catalog);
    }
  }

  async configureCatalog(value) {
    if (!value) return await this.configuredUrl();
    if (value === '--reset') {
      await rm(this.sourceFile, { force: true });
      await rm(this.cacheFile, { force: true });
      return null;
    }
    const parsed = new URL(value);
    if (!['https:', 'file:'].includes(parsed.protocol)) throw new Error('Catalog URL must use HTTPS (or file: for local development).');
    const catalog = await this.loadFromUrl(parsed.href);
    await mkdir(dirname(this.sourceFile), { recursive: true });
    await mkdir(dirname(this.cacheFile), { recursive: true });
    await writeFile(this.sourceFile, `${JSON.stringify({ url: parsed.href }, null, 2)}\n`);
    await writeFile(this.cacheFile, `${JSON.stringify({ url: parsed.href, catalog }, null, 2)}\n`);
    return parsed.href;
  }

  platformArtifact(pack) {
    return pack.toolchain?.artifacts?.[`${process.platform}-${process.arch}`] || null;
  }

  installDirectory(id, pack) {
    return join(this.toolchainRoot, id, pack.toolchain.version, `${process.platform}-${process.arch}`);
  }

  managedEnvironment(id, pack) {
    if (id === 'cpp' && this.macosCpp) {
      return this.macosCpp.ready() ? prependPath({ ...process.env }, [this.macosCpp.bin]) : null;
    }
    const artifact = this.platformArtifact(pack);
    if (!artifact) return null;
    const root = this.installDirectory(id, pack);
    if (!artifact.executables.every(item => existsSync(join(root, item)))) return null;
    const environment = { ...process.env };
    const bins = artifact.binDirectories.map(item => join(root, item));
    prependPath(environment, bins);
    for (const [name, value] of Object.entries(artifact.environment || {})) environment[name] = value.replaceAll('${toolchainRoot}', root);
    return environment;
  }

  async capabilityStatus(id, pack) {
    const managedEnvironment = this.managedEnvironment(id, pack);
    const environment = managedEnvironment || process.env;
    // Linux tasks invoke GCC 15 directly; an older default g++ can coexist.
    const linuxCpp = id === 'cpp' && process.platform === 'linux';
    const runtimeMissing = missingCommands(linuxCpp ? [['g++-15']] : pack.runtimeCommands,
      environment, linuxCpp ? { 'g++-15': '15.0.0' } : pack.minimumCommandVersions);
    if (id === 'cpp' && this.macosCpp && !managedEnvironment) runtimeMissing.push(['g++-15']);
    const runMissing = missingCommands(pack.runCommands, environment, pack.minimumCommandVersions);
    const debugMissing = missingCommands(pack.debugCommands, environment, pack.minimumCommandVersions);
    const runtimeReady = runtimeMissing.length === 0;
    const runReady = runtimeReady && runMissing.length === 0;
    const debugReady = runReady && debugMissing.length === 0;
    return {
      managed: Boolean(managedEnvironment),
      runtimeReady,
      runReady,
      debugReady,
      missing: {
        runtime: runtimeMissing,
        run: runMissing,
        debug: debugMissing,
      },
    };
  }

  async runtimeStatus(id, pack) {
    const status = await this.capabilityStatus(id, pack);
    return { ok: status.runtimeReady, managed: status.managed, missing: status.missing.runtime };
  }

  async installIfAvailable(id, pack) {
    if (id === 'cpp' && this.macosCpp) return this.macosCpp.install();
    const artifact = this.platformArtifact(pack);
    if (!artifact) return false;
    const destination = this.installDirectory(id, pack);
    if (this.managedEnvironment(id, pack)) return true;
    const temporaryParent = join(this.hatchHome, 'tmp');
    await mkdir(temporaryParent, { recursive: true });
    const temporary = await mkdtemp(join(temporaryParent, `${id}-`));
    const archive = join(temporary, 'toolchain.archive');
    const extracted = join(temporary, 'extracted');
    try {
      console.log(`Downloading ${pack.name} ${pack.toolchain.version}...`);
      await download(artifact.url, archive);
      const actual = await sha256(archive);
      if (actual.toLowerCase() !== artifact.sha256.toLowerCase()) throw new Error(`Checksum verification failed for ${pack.name}.`);
      const listing = spawnSync('tar', ['-tf', archive], { encoding: 'utf8' });
      if (listing.error || listing.status !== 0) throw new Error(`Could not inspect the ${pack.name} toolchain archive.`);
      for (const entry of listing.stdout.split(/\r?\n/).filter(Boolean)) {
        const normalized = entry.replaceAll('\\', '/');
        if (normalized.startsWith('/') || normalized.split('/').includes('..') || /^[A-Za-z]:/.test(normalized)) throw new Error(`Unsafe path in ${pack.name} archive: ${entry}`);
      }
      await mkdir(extracted, { recursive: true });
      const arguments_ = ['-xf', archive, '-C', extracted];
      if (artifact.stripComponents) arguments_.push(`--strip-components=${artifact.stripComponents}`);
      const extraction = spawnSync('tar', arguments_, { encoding: 'utf8' });
      if (extraction.error || extraction.status !== 0) throw new Error(`Could not extract ${pack.name}: ${extraction.stderr || extraction.error?.message}`);
      for (const executable of artifact.executables) if (!existsSync(join(extracted, executable))) throw new Error(`${pack.name} archive is missing ${executable}.`);
      await mkdir(dirname(destination), { recursive: true });
      await rm(destination, { recursive: true, force: true });
      await rename(extracted, destination);
      console.log(`${pack.name} ${pack.toolchain.version} installed at ${destination}`);
      return true;
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }

  async environmentFor(enabled, catalog) {
    const environment = { ...process.env };
    const pathEntries = [];
    for (const id of enabled) {
      const pack = catalog.packs[id];
      const managed = pack && this.managedEnvironment(id, pack);
      if (!managed) continue;
      if (id === 'cpp' && this.macosCpp) {
        pathEntries.push(this.macosCpp.bin);
        continue;
      }
      const artifact = this.platformArtifact(pack);
      const root = this.installDirectory(id, pack);
      pathEntries.push(...artifact.binDirectories.map(item => join(root, item)));
      for (const [name, value] of Object.entries(artifact.environment || {})) environment[name] = value.replaceAll('${toolchainRoot}', root);
    }
    prependPath(environment, pathEntries);
    return environment;
  }
}
