import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export async function downloadExtension(url, { fetchImplementation = globalThis.fetch, temporaryDirectory = tmpdir() } = {}) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error('Extension URLs must use HTTPS.');

  const directory = await mkdtemp(join(temporaryDirectory, 'hatch-extension-'));
  const path = join(directory, 'extension.vsix');
  try {
    const response = await fetchImplementation(parsed, { redirect: 'follow' });
    if (!response.ok) throw new Error(`Could not download extension (${response.status} ${response.statusText}).`);
    if (response.headers.get('content-type')?.toLowerCase().includes('text/html')) {
      throw new Error('Extension URL returned an HTML page. Use the raw file or GitHub release download URL.');
    }
    if (!response.body) throw new Error('Extension download returned an empty response.');
    await pipeline(Readable.fromWeb(response.body), createWriteStream(path));
    return {
      path,
      cleanup: () => rm(directory, { recursive: true, force: true }),
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
