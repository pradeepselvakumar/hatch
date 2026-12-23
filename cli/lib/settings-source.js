import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseSettings } from './profile-settings.js';
import { extensionPlan } from './managed-extensions.js';

export function normalizeSettingsSource(value, baseDirectory) {
  if (/^https:\/\//i.test(value)) {
    const url = new URL(value);
    if (url.username || url.password || url.hash) {
      throw new Error('Settings source URLs cannot contain credentials or a fragment.');
    }
    return url.href;
  }
  if (!value.trim() || value.startsWith('--') || /^[a-z][a-z\d+.-]*:\/\//i.test(value)) {
    throw new Error('Specify an HTTPS URL or a local settings file path.');
  }
  return baseDirectory === undefined ? value : resolve(baseDirectory, value);
}

async function readOptionalJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

export async function writeSettingsJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export class SettingsSource {
  constructor(hatchHome, releaseSource) {
    this.hatchHome = hatchHome;
    this.configPath = join(hatchHome, 'config', 'settings-source.json');
    this.cacheDirectory = join(hatchHome, 'config', 'settings-cache');
    this.releaseSource = releaseSource;
  }

  async configured() {
    const config = await readOptionalJson(this.configPath);
    return config?.source === undefined ? this.releaseSource : config.source;
  }

  async configure(value) {
    if (value === '--reset') await rm(this.configPath, { force: true });
    else if (value !== undefined) {
      const source = value === '--disable' ? null : normalizeSettingsSource(value, process.cwd());
      await writeSettingsJson(this.configPath, { source });
    }
    return this.configured();
  }

  async read({ log, timeoutMs = 2000 } = {}) {
    let cached;
    let stage = 'configuration';
    try {
      const configured = await this.configured();
      if (!configured) {
        log?.('Settings source disabled or unconfigured.');
        return {};
      }
      const source = normalizeSettingsSource(configured, this.hatchHome);
      const key = createHash('sha256').update(source).digest('hex');
      const cachePath = join(this.cacheDirectory, `${key}.json`);
      cached = await readOptionalJson(cachePath).catch(() => undefined);
      let content;
      let etag = null;
      if (source.startsWith('https://')) {
        stage = 'HTTPS request';
        log?.(`Checking HTTPS source (${timeoutMs} ms timeout).`);
        const response = await fetch(source, {
          headers: cached?.etag ? { 'If-None-Match': cached.etag } : {},
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs),
        });
        log?.(`HTTP ${response.status}`);
        if (response.status === 304 && cached?.settings) return cached.settings;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        content = await response.text();
        etag = response.headers.get('etag');
      } else {
        stage = 'local file';
        log?.('Reading local settings source.');
        if (!(await stat(source)).isFile()) throw new Error('Source must be a regular file.');
        content = await readFile(source, 'utf8');
      }
      stage = 'settings validation';
      const settings = parseSettings(content);
      extensionPlan(settings['hatch.extensions']);
      if (etag !== cached?.etag || JSON.stringify(settings) !== JSON.stringify(cached?.settings)) {
        stage = 'cache write';
        await writeSettingsJson(cachePath, { etag, settings });
        log?.('Updated settings cache.');
      }
      return settings;
    } catch (error) {
      if (log) {
        const reason = error.cause?.code || (typeof error.code === 'string' ? error.code : error.name);
        log(`Failed during ${stage} (${reason}). ${cached?.settings ? 'Using cached settings.' : 'No cached settings available.'}`);
      } else console.warn(`Could not refresh the Hatch settings source: ${error.message}`);
      return cached?.settings ?? {};
    }
  }
}
