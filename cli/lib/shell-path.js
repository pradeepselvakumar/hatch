import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const quote = value => `'${value.replace(/'/g, `'"'"'`)}'`;
const pathLine = hatchHome => `export PATH=${quote(join(hatchHome, 'bin'))}:"$PATH" # Hatch Code CLI`;
async function readOptional(path) {
  try { return await readFile(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export async function configureShellPath(hatchHome, { home = homedir(), zDotDir = process.env.ZDOTDIR || home, shell = process.env.SHELL || '/bin/zsh', remove = false } = {}) {
  const candidates = [...new Set([join(zDotDir, '.zshrc'), join(home, '.zshrc'), ...['.bashrc', '.bash_profile', '.bash_login', '.profile'].map(name => join(home, name))])];
  const line = pathLine(hatchHome);
  if (remove) {
    for (const path of candidates) {
      const original = await readOptional(path);
      if (original === null) continue;
      const updated = original.split(/(?<=\n)/).filter(part => part.replace(/\r?\n$/, '') !== line).join('');
      if (updated !== original) await writeFile(path, updated);
    }
    return;
  }
  let targets;
  if (shell.endsWith('/zsh')) targets = [join(zDotDir, '.zshrc')];
  else if (shell.endsWith('/bash')) {
    let login = join(home, '.bash_profile');
    for (const name of ['.bash_profile', '.bash_login', '.profile']) {
      if (await readOptional(join(home, name)) !== null) { login = join(home, name); break; }
    }
    targets = [login, join(home, '.bashrc')];
  } else {
    console.log(`Add ${join(hatchHome, 'bin')} to your shell PATH to use the installed command.`);
    return;
  }
  for (const path of targets) {
    const original = await readOptional(path) || '';
    if (original.split(/\r?\n/).includes(line)) continue;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${original}${original && !original.endsWith('\n') ? '\n' : ''}${line}\n`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await configureShellPath(resolve(process.argv[2]));
}
