import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, delimiter } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';

// Keep download progress visible and inspect diagnostics without buffering the install log.
function installGcc(brew, start) {
  return new Promise((resolve, reject) => {
    const child = start(brew, ['install', 'gcc@15'], { stdio: ['inherit', 'pipe', 'pipe'] });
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
  constructor(hatchHome, { run = spawnSync, exists = existsSync, start = spawn } = {}) {
    this.bin = join(hatchHome, 'toolchains', 'cpp', 'macos-gcc15', 'bin');
    this.run = run;
    this.exists = exists;
    this.start = start;
  }

  compiler() {
    const candidates = [
      ...String(process.env.PATH || '').split(delimiter).filter(Boolean).map(dir => join(dir, 'g++-15')),
      '/opt/homebrew/opt/gcc@15/bin/g++-15', '/usr/local/opt/gcc@15/bin/g++-15',
      '/opt/homebrew/bin/g++-15', '/usr/local/bin/g++-15',
    ];
    return candidates.find(file => this.exists(file) && this.isGcc15(file));
  }

  isGcc15(file) {
    const result = this.run(file, ['-dumpfullversion'], { encoding: 'utf8' });
    return result.status === 0 && /^15\./.test(result.stdout.trim());
  }

  brewCompiler(brew) {
    const prefix = this.run(brew, ['--prefix', 'gcc@15'], { encoding: 'utf8' });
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
      const findBrew = () => ['brew', '/opt/homebrew/bin/brew', '/usr/local/bin/brew'].find(file =>
        this.run(file, ['--version'], { encoding: 'utf8' }).status === 0);
      let brew = findBrew();
      if (!brew) {
        console.log('Installing Homebrew for GCC 15. Homebrew may ask for confirmation and your administrator password.');
        const download = this.run('/usr/bin/curl', ['--fail', '--silent', '--show-error', '--location', 'https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh'], { encoding: 'utf8' });
        if (download.status !== 0 || !download.stdout) throw new Error('Could not download the Homebrew installer. Rerun add-lang cpp after checking your connection.');
        const installed = this.run('/bin/bash', ['-c', download.stdout], { stdio: 'inherit' });
        if (installed.status !== 0) throw new Error('Homebrew installation failed. Resolve the error above and rerun add-lang cpp.');
        brew = findBrew();
        if (!brew) throw new Error('Homebrew was not found after installation. Rerun setup after installing Homebrew.');
      }
      compiler = this.brewCompiler(brew);
      if (!compiler) {
        const { status, issues } = await installGcc(brew, this.start);
        if (status !== 0) {
          const advice = ['Could not install gcc@15.'];
          if (issues.has('permissions')) advice.push(`Homebrew reported a permissions problem. Run "${brew} doctor" and ask the installation owner or IT to check write access before changing ownership.`);
          if (issues.has('shallow')) advice.push(`Homebrew reported a shallow clone. Once write access is available, have the owner fetch the full history for the affected tap as shown above, then run "${brew} update".`);
          if (!issues.size) advice.push('Resolve the Homebrew error above.');
          advice.push('Rerun the installer or retry add-lang cpp. To finish setup without C++, deselect it in the installer.');
          throw new Error(advice.join('\n'));
        }
        compiler = this.brewCompiler(brew);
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
