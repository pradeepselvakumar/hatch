import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';

// Fixed application policy, never commands supplied by a language catalog.
export class MacosCpp {
  constructor(hatchHome, { run = spawnSync, exists = existsSync } = {}) {
    this.bin = join(hatchHome, 'toolchains', 'cpp', 'macos-gcc15', 'bin');
    this.run = run;
    this.exists = exists;
  }

  compiler() {
    const candidates = [
      ...String(process.env.PATH || '').split(delimiter).filter(Boolean).map(dir => join(dir, 'g++-15')),
      '/opt/homebrew/opt/gcc@15/bin/g++-15', '/usr/local/opt/gcc@15/bin/g++-15',
      '/opt/homebrew/bin/g++-15', '/usr/local/bin/g++-15',
    ];
    return candidates.find(file => {
      if (!this.exists(file)) return false;
      const result = this.run(file, ['-dumpfullversion'], { encoding: 'utf8' });
      return result.status === 0 && /^15\./.test(result.stdout.trim());
    });
  }

  ready() {
    if (!this.exists(join(this.bin, 'g++'))) return false;
    const version = this.run(join(this.bin, 'g++'), ['-dumpfullversion'], { encoding: 'utf8' });
    return version.status === 0 && /^15\./.test(version.stdout.trim());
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
      if (this.run(brew, ['install', 'gcc@15'], { stdio: 'inherit' }).status !== 0) {
        throw new Error('Could not install gcc@15. Resolve the Homebrew error and rerun add-lang cpp.');
      }
      // The formula prefix also supports Homebrew in a nonstandard location.
      const prefix = this.run(brew, ['--prefix', 'gcc@15'], { encoding: 'utf8' });
      if (prefix.status === 0) {
        const candidate = join(prefix.stdout.trim(), 'bin', 'g++-15');
        const version = this.run(candidate, ['-dumpfullversion'], { encoding: 'utf8' });
        if (version.status === 0 && /^15\./.test(version.stdout.trim())) compiler = candidate;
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
