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

  async read() {
    let cached;
    try {
      const configured = await this.configured();
      if (!configured) return {};
      const source = normalizeSettingsSource(configured, this.hatchHome);
      const key = createHash('sha256').update(source).digest('hex');
      const cachePath = join(this.cacheDirectory, `${key}.json`);
      cached = await readOptionalJson(cachePath).catch(() => undefined);
      let content;
      let etag = null;
      if (source.startsWith('https://')) {
        const response = await fetch(source, {
          headers: cached?.etag ? { 'If-None-Match': cached.etag } : {},
          redirect: 'error',
          signal: AbortSignal.timeout(2000),
        });
        if (response.status === 304 && cached?.settings) return cached.settings;
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        content = await response.text();
        etag = response.headers.get('etag');
      } else {
        if (!(await stat(source)).isFile()) throw new Error('Source must be a regular file.');
        content = await readFile(source, 'utf8');
      }
      const settings = parseSettings(content);
      extensionPlan(settings['hatch.extensions']);
      if (etag !== cached?.etag || JSON.stringify(settings) !== JSON.stringify(cached?.settings)) {
        await writeSettingsJson(cachePath, { etag, settings });
      }
      return settings;
    } catch (error) {
      console.warn(`Could not refresh the Hatch settings source: ${error.message}`);
      return cached?.settings ?? {};
    }
  }
}
