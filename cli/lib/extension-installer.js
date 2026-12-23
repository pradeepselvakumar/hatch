import { createWriteStream } from 'node:fs';
import { lstat, mkdtemp, open, readFile, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// Before setup, handle only interrupted extractions. A complete manifest
// requires an actual install failure before we move an unregistered copy.
export async function preserveOrphans(directory, id, afterFailure) {
  if (!/^[a-z0-9-]+\.[a-z0-9-]+$/i.test(id)) return [];
  for (const path of [dirname(directory), directory, join(directory, 'extensions.json')]) {
    try {
      if ((await lstat(path)).isSymbolicLink()) return [];
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }
  const entries = JSON.parse(await readFile(join(directory, 'extensions.json'), 'utf8'));
  if (!Array.isArray(entries) || entries.some(entry => typeof entry?.identifier?.id !== 'string'
    || entry.identifier.id.toLowerCase() === id.toLowerCase())) return [];
  const prefix = id.toLowerCase() + '-';
  const saved = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = entry.name.toLowerCase();
    if (!entry.isDirectory() || !name.startsWith(prefix)
      || !/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(name.slice(prefix.length))
      || entries.some(item => item.relativeLocation?.toLowerCase() === name)) continue;
    const path = join(directory, entry.name);
    try {
      const manifest = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'));
      if (!afterFailure || `${manifest.publisher}.${manifest.name}`.toLowerCase() !== id.toLowerCase()) continue;
    } catch (error) {
      // Interrupted extraction can leave a missing or truncated manifest.
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    const backup = await mkdtemp(join(dirname(directory), 'extension-backup-'));
    try {
      await rename(path, join(backup, entry.name));
    } catch (error) {
      await rmdir(backup).catch(() => {});
      throw error;
    }
    saved.push(backup);
  }
  return saved;
}

// Read only the manifest, without extracting archive paths or loading the VSIX.
// Metadata is optional: VS Code remains responsible for validating the package.
export async function extensionLabel(path) {
  let file;
  try {
    file = await open(path, 'r');
    const { size } = await file.stat();
    const read = async (offset, length) => {
      if (offset < 0 || length < 0 || offset + length > size) throw new Error('Invalid ZIP bounds');
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await file.read(buffer, 0, length, offset);
      if (bytesRead !== length) throw new Error('Truncated ZIP');
      return buffer;
    };
    const tail = await read(Math.max(0, size - 65557), Math.min(size, 65557));
    let end = tail.length - 22;
    while (end >= 0 && (tail.readUInt32LE(end) !== 0x06054b50 || end + 22 + tail.readUInt16LE(end + 20) !== tail.length)) end--;
    if (end < 0) return null;
    let offset = tail.readUInt32LE(end + 16);
    const count = tail.readUInt16LE(end + 10);
    for (let index = 0; index < count; index++) {
      const entry = await read(offset, 46);
      if (entry.readUInt32LE(0) !== 0x02014b50) return null;
      const nameLength = entry.readUInt16LE(28);
      const name = (await read(offset + 46, nameLength)).toString('utf8');
      offset += 46 + nameLength + entry.readUInt16LE(30) + entry.readUInt16LE(32);
      if (name !== 'extension/package.json') continue;
      const compressedSize = entry.readUInt32LE(20);
      if (compressedSize > 1048576 || entry.readUInt32LE(24) > 1048576 || (entry.readUInt16LE(8) & 1)) return null;
      const localOffset = entry.readUInt32LE(42);
      const local = await read(localOffset, 30);
      if (local.readUInt32LE(0) !== 0x04034b50) return null;
      const data = await read(localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28), compressedSize);
      const method = entry.readUInt16LE(10);
      const decoded = method === 0 ? data : method === 8 ? inflateRawSync(data, { maxOutputLength: 1048576 }) : null;
      if (!decoded) return null;
      const manifest = JSON.parse(decoded.toString('utf8'));
      const label = typeof manifest.displayName === 'string' && !manifest.displayName.startsWith('%')
        ? manifest.displayName : manifest.name;
      return typeof label === 'string' ? label.replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim().slice(0, 120) || null : null;
    }
  } catch {
    return null;
  } finally {
    await file?.close();
  }
  return null;
}

export function isRemoteExtensionUrl(value) {
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) return false;
  let parsed;
  try { parsed = new URL(value); }
  catch { throw new Error(`Invalid extension URL: ${value}`); }
  if (parsed.protocol !== 'https:' || !parsed.hostname || !/^https:\/\//i.test(value)) {
    throw new Error(`Extension URL must use HTTPS: ${value}`);
  }
  return true;
}

export function validateExtensionConfiguration(config) {
  if (!config || !Array.isArray(config.enabled) || !Array.isArray(config.disabled)) {
    throw new Error('Extension configuration requires enabled and disabled arrays.');
  }
  for (const value of [...config.enabled, ...config.disabled]) {
    if (typeof value !== 'string' || !value.trim()) throw new Error('Extension entries must be non-empty strings.');
  }
  for (const value of config.enabled) isRemoteExtensionUrl(value);
  for (const value of config.disabled) {
    if (isRemoteExtensionUrl(value)) throw new Error('Remote extension URLs cannot appear in the disabled list.');
  }
  return config;
}

export async function downloadExtension(url, { fetchImplementation = globalThis.fetch, temporaryDirectory = tmpdir() } = {}) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error('Extension URLs must use HTTPS.');

  const directory = await mkdtemp(join(temporaryDirectory, 'hatch-extension-'));
  let path = join(directory, 'extension.vsix');
  try {
    const response = await fetchImplementation(parsed, { redirect: 'follow' });
    if (!response.ok) throw new Error(`Could not download extension (${response.status} ${response.statusText}).`);
    if (response.headers.get('content-type')?.toLowerCase().includes('text/html')) {
      throw new Error('Extension URL returned an HTML page. Use the raw file or GitHub release download URL.');
    }
    if (!response.body) throw new Error('Extension download returned an empty response.');
    await pipeline(Readable.fromWeb(response.body), createWriteStream(path));
    const label = await extensionLabel(path);
    const filename = label?.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
    if (filename) {
      const namedPath = join(directory, `extension-${filename}.vsix`);
      await rename(path, namedPath);
      path = namedPath;
    }
    return {
      path,
      label,
      cleanup: () => rm(directory, { recursive: true, force: true }),
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

// Keep downloaded VSIX files alive until the synchronous VS Code CLI exits.
export async function withDownloadedExtensions(args, operation, downloadOptions) {
  const forwarded = [...args];
  const downloads = [];
  try {
    for (let index = 0; index < forwarded.length; index++) {
      const value = forwarded[index];
      const inline = value.startsWith('--install-extension=');
      if (!inline && value !== '--install-extension') continue;
      const sourceIndex = inline ? index : ++index;
      const source = inline ? value.slice('--install-extension='.length) : forwarded[sourceIndex];
      // Drive-letter paths are local files, not URL schemes.
      if (!source || /^[a-z]:/i.test(source) || !isRemoteExtensionUrl(source)) continue;
      const downloaded = await downloadExtension(source, downloadOptions);
      downloads.push(downloaded);
      forwarded[sourceIndex] = inline ? `--install-extension=${downloaded.path}` : downloaded.path;
    }
    return await operation(forwarded);
  } finally {
    await Promise.all(downloads.map(downloaded => downloaded.cleanup()));
  }
}
