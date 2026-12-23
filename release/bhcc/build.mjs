import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const file = name => fileURLToPath(new URL(name, import.meta.url));
execFileSync(process.execPath, [file('../build-release.mjs'), '--target', 'windows',
  '--name', 'BHCC Code', '--command', 'bhcc-code', '--settings-source',
  'https://raw.githubusercontent.com/profpradeep/BHCCCode/main/vscode-profile/settings.json'],
{ stdio: 'inherit' });
const zip = await readFile(file('../dist/BHCC-Code-Windows.zip'));
const digest = createHash('sha256').update(zip).digest('hex');
const template = await readFile(file('install.ps1'), 'utf8');
const script = template
  .replace("$embedded = ''", `$embedded = '${zip.toString('base64')}'`)
  .replace(/\$revision = '[a-f0-9]{40}'/, `$revision = 'local build ${digest.slice(0, 12)}'`)
  .replace(/\$sha256 = '[A-F0-9]{64}'/, `$sha256 = '${digest}'`);
if (!script.includes(digest) || !script.includes(zip.toString('base64'))) throw new Error('Invalid installer template');
const output = file('../dist/BHCC-Code-install.ps1');
await writeFile(output, script);
console.log(`Created ${output}`);
