import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, delimiter } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { MacHomebrew } from './macos-homebrew.js';

// Keep download progress visible and inspect diagnostics without buffering the install log.
function installGcc(homebrew, start) {
  return new Promise((resolve, reject) => {
    const child = homebrew.invoke(['install', 'gcc@15'], { stdio: ['inherit', 'pipe', 'pipe'] }, start);
    const issues = new Set();
    for (const [stream, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      let tail = '';
      stream.setEncoding('utf8');
      stream.on('data', chunk => {
        const output = stripVTControlCharacters(tail + chunk);
        if (/homebrew-(core|cask) is a shallow clone/i.test(output)) issues.add('shallow');
        if (/directories are not writable by your user|permission denied|not writable by the current user/i.test(output)) issues.add('permissions');
        tail = output.slice(-128);
      });
      stream.pipe(target, { end: false });
    }
    child.once('error', reject);
    child.once('close', status => resolve({ status, issues }));
  });
}

// Fixed application policy, never commands supplied by a language catalog.
export class MacosCpp {
  constructor(hatchHome, { run = spawnSync, exists = existsSync, start = spawn, arch } = {}) {
    this.bin = join(hatchHome, 'toolchains', 'cpp', 'macos-gcc15', 'bin');
    this.run = run;
    this.exists = exists;
    this.start = start;
    this.arch = arch;
  }

  get homebrew() {
    return this.nativeBrew ??= new MacHomebrew({ run: this.run, exists: this.exists, arch: this.arch });
  }

  compiler() {
    const candidates = [
      this.homebrew.prefix + '/opt/gcc@15/bin/g++-15', this.homebrew.prefix + '/bin/g++-15',
      ...String(process.env.PATH || '').split(delimiter).filter(Boolean).map(dir => join(dir, 'g++-15')),
    ];
    return candidates.find(file => this.exists(file) && this.isGcc15(file));
  }

  isGcc15(file) {
    const result = this.run(file, ['-dumpfullversion'], { encoding: 'utf8' });
    if (result.status !== 0 || !/^15\./.test(result.stdout.trim())) return false;
    const target = this.run(file, ['-dumpmachine'], { encoding: 'utf8' });
    const native = this.homebrew.arch === 'arm64' ? /^(arm64|aarch64)-apple-darwin/ : /^x86_64-apple-darwin/;
    return target.status === 0 && native.test(target.stdout.trim());
  }

  brewCompiler() {
    const prefix = this.homebrew.invoke(['--prefix', 'gcc@15'], { encoding: 'utf8' });
    if (prefix.status !== 0 || !prefix.stdout.trim()) return;
    const candidate = join(prefix.stdout.trim(), 'bin', 'g++-15');
    if (this.isGcc15(candidate)) return candidate;
  }

  ready() {
    if (!this.exists(join(this.bin, 'g++'))) return false;
    return this.isGcc15(join(this.bin, 'g++'));
  }

  async install() {
    if (this.ready()) return true;
    let compiler = this.compiler();
    if (!compiler) {
      const { brew } = this.homebrew;
      this.homebrew.ensure();
      compiler = this.brewCompiler();
      if (!compiler) {
        const { status, issues } = await installGcc(this.homebrew, this.start);
        if (status !== 0) {
          const advice = ['Could not install gcc@15.'];
          if (issues.has('permissions')) advice.push(`Homebrew reported a permissions problem. Run "${brew} doctor" and ask the installation owner or IT to check write access before changing ownership.`);
          if (issues.has('shallow')) advice.push(`Homebrew reported a shallow clone. Once write access is available, have the owner fetch the full history for the affected tap as shown above, then run "${brew} update".`);
          if (!issues.size) advice.push('Resolve the Homebrew error above.');
          advice.push('Rerun the installer or retry add-lang cpp. To finish setup without C++, deselect it in the installer.');
          throw new Error(advice.join('\n'));
        }
        compiler = this.brewCompiler();
      }
      if (!compiler) throw new Error('Homebrew finished but g++-15 is unavailable. Check gcc@15 and rerun add-lang cpp.');
    }
    await mkdir(this.bin, { recursive: true });
    const quoted = `'${compiler.replaceAll("'", "'\\''")}'`;
    for (const name of ['g++', 'g++-15', 'c++']) {
      await writeFile(join(this.bin, name), `#!/bin/sh\nexec ${quoted} "$@"\n`, { mode: 0o755 });
    }
    return true;
  }
}
