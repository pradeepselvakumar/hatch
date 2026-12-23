import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// An Intel Node binary can run under Rosetta even in a native terminal.
export function macArchitecture(run = spawnSync, arch = process.arch) {
  if (arch === 'arm64') return 'arm64';
  if (arch !== 'x64') throw new Error(`Unsupported Mac architecture: ${arch}`);
  for (const key of ['sysctl.proc_translated', 'hw.optional.arm64']) {
    const probe = run('/usr/sbin/sysctl', ['-n', key], { encoding: 'utf8' });
    if (probe.status === 0 && probe.stdout.trim() === '1') return 'arm64';
  }
  return 'x64';
}

export class MacHomebrew {
  constructor({ run = spawnSync, exists = existsSync, arch = macArchitecture(run) } = {}) {
    this.run = run;
    this.exists = exists;
    this.arch = arch;
    this.prefix = arch === 'arm64' ? '/opt/homebrew' : '/usr/local';
    this.brew = this.prefix + '/bin/brew';
    this.env = { ...process.env, PATH: this.prefix + '/bin:' + process.env.PATH };
    for (const key of ['HOMEBREW_PREFIX', 'HOMEBREW_REPOSITORY', 'HOMEBREW_CELLAR']) delete this.env[key];
  }

  // Launch the shell natively even when the parent process is translated.
  shell(args, options, launch = this.run) {
    const opts = { ...options, env: this.env };
    return this.arch === 'arm64'
      ? launch('/usr/bin/arch', ['-arm64', '/bin/bash', ...args], opts)
      : launch('/bin/bash', args, opts);
  }

  invoke(args, options, launch) {
    return this.shell(['-pu', this.brew, ...args], options, launch);
  }

  ensure(tools = []) {
    const { prefix, brew } = this;
    console.error(`Using ${this.arch === 'arm64' ? 'Apple Silicon' : 'Intel'} Homebrew location: ${prefix}`);
    if (!this.exists(brew)) {
      if (this.arch === 'x64') {
        throw new Error(`Homebrew was not found at ${brew}. The current Homebrew installer does not support Intel Macs. Ask your instructor or IT for the missing prerequisites.`);
      }
      console.error('Installing native Homebrew. Homebrew may ask for confirmation and your administrator password.');
      const download = this.run('/usr/bin/curl', ['--fail', '--silent', '--show-error', '--location', 'https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh'], { encoding: 'utf8' });
      if (download.status !== 0 || !download.stdout) throw new Error('Could not download the Homebrew installer. Check your connection and retry.');
      if (this.shell(['-c', download.stdout], { stdio: [0, 2, 2] }).status !== 0) {
        throw new Error('Homebrew installation failed. Resolve the error above and retry.');
      }
    }
    const check = this.invoke(['--prefix'], { encoding: 'utf8' });
    if (check.status !== 0 || check.stdout.trim() !== prefix) {
      throw new Error(`Expected Homebrew at ${prefix}. Check ${brew} --prefix before retrying. ${check.stderr || ''}`.trim());
    }
    if (tools.includes('git') && !this.exists(prefix + '/bin/git') &&
        this.invoke(['install', 'git'], { stdio: [0, 2, 2] }).status !== 0) {
      throw new Error('Homebrew could not install Git.');
    }
    if (tools.includes('code') && !this.exists(prefix + '/bin/code') &&
        this.invoke(['install', '--cask', 'visual-studio-code'], { stdio: [0, 2, 2] }).status !== 0) {
      throw new Error('Homebrew could not install Visual Studio Code.');
    }
  }
}

// The bootstrap captures only the prefix. Keep prompts and progress on stderr.
// macOS temporary paths can reach /private/var through the /var symlink.
if (process.platform === 'darwin' && process.argv[1] && existsSync(process.argv[1]) &&
    realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const homebrew = new MacHomebrew();
    homebrew.ensure(process.argv.slice(2));
    console.log(homebrew.prefix);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
