import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, cp, mkdtemp, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { LanguageManager, prependPath, commandWorks } from '../lib/language-manager.js';
import { MacosCpp } from '../lib/macos-cpp.js';
import { MacHomebrew, macArchitecture } from '../lib/macos-homebrew.js';
import { configureShellPath } from '../lib/shell-path.js';
import { SettingsSource } from '../lib/settings-source.js';
import { runtimeProfileSettings } from '../lib/runtime-profile-settings.js';
import { languageSelectionPrompt, parseLanguageSelection } from '../lib/language-selection.js';
import { downloadExtension, isRemoteExtensionUrl, validateExtensionConfiguration } from '../lib/extension-installer.js';
import { hatchOwnedPaths, prepareMacUninstall, removeDesktopShortcutsAndLogs, removeHatchFiles, scheduleWindowsCleanup, withoutPathEntry } from '../lib/uninstall.js';

const here = dirname(fileURLToPath(import.meta.url));
test('GCC readiness rejects old compilers and probes the numeric GCC version', () => {
  for (const command of ['g++', 'g++-15']) {
    for (const [version, expected] of [['13.3.0', false], ['14.2.0', false], ['15.1.0', true], ['16.1.0', true], ['garbage', false]]) {
      assert.equal(commandWorks(command, {}, '15.0.0', (executable, args) => {
        assert.equal(executable, command);
        assert.deepEqual(args, ['-dumpfullversion']);
        return { status: 0, stdout: `${version}\n` };
      }), expected);
    }
  }
});
const cli = resolve(here, '../bin/hatch-code.js');
const repositoryRoot = resolve(here, '../..');

test('preserves user settings across launch, setup, and extension operations', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-settings-'));
  try {
    const home = join(temporary, 'home');
    const environment = { HATCH_HOME: home, HATCH_CODE_BIN: await fakeCode(temporary), FAKE_CODE_LOG: join(temporary, 'code.log') };
    assert.equal(run(['setup'], environment).status, 0);
    const settingsPath = join(home, 'vscode', 'user-data', 'User', 'settings.json');
    const initial = JSON.parse(await readFile(settingsPath, 'utf8'));
    assert.equal(initial['workbench.colorTheme'], 'Default Dark Modern');
    assert.equal(initial['workbench.secondarySideBar.defaultVisibility'], 'hidden');
    await writeFile(settingsPath, `{
      // Theme selected in the editor
      "workbench.colorTheme": "GitHub Dark",
      "workbench.secondarySideBar.defaultVisibility": "visible",
      "editor.fontSize": 17,
      "editor.formatOnSave": false,
      "[python]": { "editor.tabSize": 4, },
      "custom.text": "https://example.test/*literal*/,}",
      /* These restrictions must be restored. */
      "chat.disableAIFeatures": false,
      "github.copilot.enable": { "*": true, "python": true },
      "telemetry.telemetryLevel": "all",
    }`);
    for (const args of [[], [], ['setup'], ['--install-extension', 'GitHub.github-vscode-theme'], ['configure-languages', 'none']]) {
      const result = run(args, environment);
      assert.equal(result.status, 0, result.stderr);
      const saved = JSON.parse(await readFile(settingsPath, 'utf8'));
      assert.equal(saved['workbench.colorTheme'], 'GitHub Dark');
      assert.equal(saved['workbench.secondarySideBar.defaultVisibility'], 'visible');
      assert.equal(saved['editor.fontSize'], 17);
      assert.equal(saved['editor.formatOnSave'], false);
      assert.deepEqual(saved['[python]'], { 'editor.tabSize': 4 });
      assert.equal(saved['custom.text'], 'https://example.test/*literal*/,}');
      assert.equal(saved['chat.disableAIFeatures'], true);
      assert.deepEqual(saved['github.copilot.enable'], { '*': false });
      assert.equal(saved['telemetry.telemetryLevel'], 'off');
    }
    for (const invalid of ['{"workbench.colorTheme":', '[]', 'null', '{ /* unfinished']) {
      await writeFile(settingsPath, invalid);
      const result = run([], environment);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /settings have been preserved/);
      assert.equal(await readFile(settingsPath, 'utf8'), invalid);
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('startup applies a configured settings file and falls back to its last valid contents', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-settings-source-'));
  try {
    const home = join(temporary, 'home');
    const environment = { HATCH_HOME: home, HATCH_CODE_BIN: await fakeCode(temporary), FAKE_CODE_LOG: join(temporary, 'code.log') };
    const settingsPath = join(home, 'vscode', 'user-data', 'User', 'settings.json');
    const source = join(temporary, 'managed settings.json');
    const readSettings = async () => JSON.parse(await readFile(settingsPath, 'utf8'));
    assert.equal(run(['setup'], environment).status, 0);
    await writeFile(settingsPath, JSON.stringify({ 'editor.fontSize': 18, 'editor.tabSize': 2 }));
    await writeFile(source, '{ // Managed\n "editor.fontSize": 20, "chat.disableAIFeatures": false, }');
    assert.equal(run(['--settings-source', source], environment).status, 0);
    assert.equal(run([], environment).status, 0);
    assert.equal((await readSettings())['editor.fontSize'], 20);
    assert.equal((await readSettings())['editor.tabSize'], 2);
    assert.equal((await readSettings())['chat.disableAIFeatures'], true);

    await writeFile(source, '{"editor.fontSize": 22}');
    assert.equal(run([], environment).status, 0);
    assert.equal((await readSettings())['editor.fontSize'], 22);
    await writeFile(source, '[]');
    await writeFile(settingsPath, '{"editor.fontSize": 18}');
    const fallback = run([], environment);
    assert.equal(fallback.status, 0, fallback.stderr);
    assert.match(fallback.stderr, /Could not refresh/);
    assert.equal((await readSettings())['editor.fontSize'], 22);
    assert.equal(run(['--settings-source', '--disable'], environment).status, 0);
    await writeFile(settingsPath, '{"editor.fontSize": 18}');
    assert.equal(run([], environment).status, 0);
    assert.equal((await readSettings())['editor.fontSize'], 18);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('managed extensions reconcile private inventory and preserve unrelated preferences', async t => {
  const home = await mkdtemp(join(tmpdir(), 'hatch extensions-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const log = join(home, 'calls');
  const env = { HATCH_HOME: home, HATCH_CODE_BIN: await fakeCode(home), FAKE_CODE_LOG: log };
  const source = join(home, 'source.json');
  const target = join(home, 'vscode', 'user-data', 'User', 'settings.json');
  const inventory = join(home, 'vscode', 'extensions', 'extensions.json');
  const setPlan = plan => writeFile(source, JSON.stringify({ 'hatch.extensions': plan }));
  const installed = ids => writeFile(inventory, JSON.stringify(ids.map(id => ({ identifier: { id } }))));
  assert.equal(run(['setup'], env).status, 0);
  await writeFile(target, '{"extensions.allowed":{"*":true,"demo.other":false}}');
  await installed(['demo.old', 'impleta.vcr', 'demo.existing', 'esbenp.prettier-vscode']);
  await setPlan({ install: ['Demo.New', 'demo.new', 'demo.existing', 'github.copilot'],
    uninstall: ['demo.old', 'impleta.vcr', 'esbenp.prettier-vscode'], disable: ['demo.blocked', 'impleta.vcr'] });
  assert.equal(run(['--settings-source', source], env).status, 0);
  await writeFile(log, '');
  assert.equal(run([], env).status, 0);
  const calls = await readFile(log, 'utf8');
  assert.equal(calls.match(/--install-extension demo.new/g)?.length, 1);
  assert.match(calls, /--uninstall-extension demo.old/);
  assert.doesNotMatch(calls, /--(?:un)?install-extension (?:impleta|github|demo.existing|esbenp)/);
  const settings = JSON.parse(await readFile(target, 'utf8'));
  assert.equal(Object.hasOwn(settings, 'hatch.extensions'), false);
  assert.deepEqual(settings['extensions.allowed'], { '*': true, 'demo.other': false, 'demo.blocked': false });
  await installed(['demo.new', 'demo.existing']);
  await writeFile(log, '');
  assert.equal(run([], env).status, 0);
  assert.doesNotMatch(await readFile(log, 'utf8'), /--(?:un)?install-extension/);
  await setPlan({ enable: ['demo.blocked'] });
  assert.equal(run([], env).status, 0);
  assert.equal(JSON.parse(await readFile(target, 'utf8'))['extensions.allowed']['demo.blocked'], true);
  await setPlan({ install: ['--force'] });
  assert.match(run([], env).stderr, /Marketplace/);
});

test('HTTPS settings refresh uses an ETag and retains validated settings on failure', async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-settings-https-'));
  try {
    const url = 'https://example.test/settings.json';
    const manager = new SettingsSource(temporary, url);
    const response = t.mock.method(globalThis, 'fetch', async () => new Response('{"editor.fontSize": 20}', {
      headers: { etag: '"first"' },
    }));
    assert.deepEqual(await manager.read(), { 'editor.fontSize': 20 });
    response.mock.mockImplementation(async () => new Response(null, { status: 304 }));
    assert.deepEqual(await manager.read(), { 'editor.fontSize': 20 });
    assert.equal(response.mock.calls[1].arguments[1].headers['If-None-Match'], '"first"');
    response.mock.mockImplementation(async () => new Response('<html>'));
    const diagnostics = [];
    const log = message => diagnostics.push(message);
    assert.deepEqual(await manager.read({ log }), { 'editor.fontSize': 20 });
    assert.match(diagnostics.at(-1), /settings validation.*Using cached settings/);
    assert.doesNotMatch(diagnostics.join(' '), /example.test|<html>/);
    await manager.configure('https://example.test/other.json');
    response.mock.mockImplementation(async () => { throw new DOMException('timeout', 'TimeoutError'); });
    assert.deepEqual(await manager.read({ log, timeoutMs: 15000 }), {});
    assert.match(diagnostics.at(-1), /HTTPS request.*TimeoutError.*No cached settings/);
    assert.equal(await manager.configure('--reset'), url);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('macOS C++ finds GCC 15 in both Homebrew prefixes outside the shell PATH', () => {
  for (const prefix of ['/usr/local', '/opt/homebrew']) {
    for (const directory of ['bin', 'opt/gcc@15/bin']) {
      const compiler = prefix + '/' + directory + '/g++-15';
      const cpp = new MacosCpp('test-home', {
        arch: prefix === '/usr/local' ? 'x64' : 'arm64',
        exists: file => file === compiler,
        run: (file, args) => {
          assert.equal(file, compiler);
          if (args[0] === '-dumpmachine') return { status: 0, stdout: prefix === '/usr/local' ? 'x86_64-apple-darwin23' : 'aarch64-apple-darwin25' };
          assert.deepEqual(args, ['-dumpfullversion']);
          return { status: 0, stdout: '15.1.0\n' };
        },
      });
      assert.equal(cpp.compiler(), compiler);
    }
  }
});

test('macOS C++ reports both Homebrew failures without running repairs', async () => {
  const calls = [];
  const cpp = new MacosCpp('test-home', {
    arch: 'x64',
    exists: file => file === '/usr/local/bin/brew',
    run(command, args) {
      calls.push([command, ...args]);
      return { status: args.at(-1) === '--prefix' ? 0 : 1, stdout: '/usr/local' };
    },
    start(command, args, options) {
      calls.push([command, ...args]);
      return spawn(process.execPath, ['-e', `
        console.log('homebrew-core is a shallow clone.');
        console.error('Error: The following directories are not writable by your user:');
        process.exitCode = 1;
      `], options);
    },
  });
  await assert.rejects(cpp.install(), /brew doctor.*shallow clone.*brew update.*add-lang cpp/s);
  const intel = ['/bin/bash', '-pu', '/usr/local/bin/brew'];
  assert.deepEqual(calls, [[...intel, '--prefix'], [...intel, '--prefix', 'gcc@15'], [...intel, 'install', 'gcc@15']]);
});

test('macOS C++ installs gcc@15, isolates launchers, reuses installation, and reports failures', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-cpp home-'));
  try {
    const calls = [];
    let installed = false;
    let ready = false;
    const compiler = join(temporary, "brew's prefix", 'bin', 'g++-15');
    const cpp = new MacosCpp(temporary, {
      arch: 'arm64',
      exists: file => file === '/opt/homebrew/bin/brew',
      run(command, args) {
        calls.push([command, ...args]);
        if (command === '/usr/bin/arch' && args.at(-1) === '--prefix') return { status: 0, stdout: '/opt/homebrew' };
        if (command === '/usr/bin/arch' && args.includes('--prefix')) return { status: 0, stdout: join(temporary, "brew's prefix") };
        if (args[0] === '-dumpmachine') return { status: 0, stdout: 'aarch64-apple-darwin25' };
        if ((command === compiler && installed) || (command === join(cpp.bin, 'g++') && ready)) return { status: 0, stdout: '15.3.0\n' };
        return { status: 1, stdout: '' };
      },
      start(command, args, options) {
        calls.push([command, ...args]);
        installed = true;
        return spawn(process.execPath, ['-e', ''], options);
      },
    });
    await cpp.install();
    assert.deepEqual(calls.find(call => call.includes('install')), ['/usr/bin/arch', '-arm64', '/bin/bash', '-pu', '/opt/homebrew/bin/brew', 'install', 'gcc@15']);
    const wrapper = await readFile(join(cpp.bin, 'g++'), 'utf8');
    assert.ok(wrapper.includes("'\\''"));
    assert.ok(wrapper.endsWith(' "$@"\n'));
    calls.length = 0;
    await cpp.install();
    assert.ok(calls.some(call => call.includes('--prefix')));
    assert.ok(!calls.some(call => call.includes('install')));
    ready = true;
    cpp.exists = file => file === join(cpp.bin, 'g++');
    calls.length = 0;
    await cpp.install();
    assert.equal(calls.some(call => call.includes('install')), false);
    const manager = new LanguageManager({ hatchHome: temporary, localCatalogPath: '' });
    manager.macosCpp = cpp;
    const catalog = { packs: { cpp: { runtimeCommands: [['g++']], runCommands: [], debugCommands: [] } } };
    assert.ok((await manager.environmentFor(['cpp'], catalog))[Object.keys(process.env).find(key => key.toLowerCase() === 'path')].startsWith(cpp.bin));
    assert.deepEqual(await manager.environmentFor([], catalog), { ...process.env });
    const failing = new MacosCpp(temporary, {
      arch: 'x64',
      exists: file => file === '/usr/local/bin/brew',
      run: (command, args) => ({ status: args.at(-1) === '--prefix' ? 0 : 1, stdout: '/usr/local' }),
      start: () => spawn(process.execPath, ['-e', 'process.exitCode = 1']),
    });
    await assert.rejects(failing.install(), /Could not install gcc@15/);
    const noBrew = new MacosCpp(temporary, { arch: 'arm64', exists: () => false, run: () => ({ status: 1, stdout: '' }) });
    await assert.rejects(noBrew.install(), /Could not download the Homebrew installer/);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

async function fakeCode(directory) {
  const windows = process.platform === 'win32';
  const binDirectory = join(directory, 'VS Code bin');
  await mkdir(binDirectory, { recursive: true });
  const path = join(binDirectory, windows ? 'code.cmd' : 'code');
  const contents = windows
    ? '@echo off\r\nif defined FAKE_CODE_LOG echo %*>>"%FAKE_CODE_LOG%"\r\nexit /b 0\r\n'
    : '#!/usr/bin/env sh\nif [ -n "$FAKE_CODE_LOG" ]; then printf "%s\\n" "$*" >> "$FAKE_CODE_LOG"; fi\nexit 0\n';
  await writeFile(path, contents);
  if (!windows) await chmod(path, 0o755);
  return path;
}

function run(args, environment) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...environment },
  });
}

test('forwards editor options and extension operations while enforcing isolation', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-forward-'));
  try {
    const code = await fakeCode(temporary);
    const recorder = join(temporary, 'recorder.cjs');
    const log = join(temporary, 'args.jsonl');
    await writeFile(recorder, 'require("fs").appendFileSync(process.env.FAKE_CODE_LOG, JSON.stringify(process.argv.slice(2)) + "\\n");');
    await writeFile(code, process.platform === 'win32'
      ? `@echo off\r\n"${process.execPath}" "${recorder}" %*\r\n`
      : `#!/bin/sh\nexec '${process.execPath.replace(/'/g, "'\\''")}' '${recorder.replace(/'/g, "'\\''")}' "$@"\n`);
    const home = join(temporary, 'private home');
    const folder = join(temporary, 'student folder');
    await mkdir(folder);
    await writeFile(join(folder, 'keep.txt'), 'unchanged');
    const environment = { HATCH_HOME: home, HATCH_CODE_BIN: code, FAKE_CODE_LOG: log };
    const cases = [
      [['--uninstall-extension', 'publisher.old'], ['--uninstall-extension', 'publisher.old']],
      [['--install-extension', 'publisher.first', '--install-extension', 'publisher.second', '--', '--force'], ['--install-extension', 'publisher.first', '--install-extension', 'publisher.second', '--force']],
      [['--install-extension=publisher.first'], ['--install-extension=publisher.first']],
      [['--reuse-window', folder], [folder, '--reuse-window']],
      [[folder, '--reuse-window'], [folder, '--reuse-window']],
      [['-r'], ['--reuse-window']],
      [[folder, '--', '--reuse-window', '--wait'], [folder, '--reuse-window', '--wait']],
      [['--', '--goto', 'a file.js:12:3', '--wait'], ['--goto', 'a file.js:12:3', '--wait']],
      [['--', '--list-extensions', '--show-versions'], ['--list-extensions', '--show-versions']],
      [[folder], ['--new-window', folder]],
    ];
    for (const [input, expected] of cases) {
      await writeFile(log, '');
      const result = run(input, environment);
      assert.equal(result.status, 0, result.stderr);
      const calls = (await readFile(log, 'utf8')).trim().split('\n').map(JSON.parse);
      assert.deepEqual(calls, [[
        '--user-data-dir', join(home, 'vscode', 'user-data'),
        '--extensions-dir', join(home, 'vscode', 'extensions'), ...expected,
        '--disable-extension', 'github.copilot', '--disable-extension', 'github.copilot-chat',
      ]]);
    }
    assert.deepEqual(await readdir(folder), ['keep.txt']);
    assert.equal(await readFile(join(folder, 'keep.txt'), 'utf8'), 'unchanged');
    for (const input of [
      ['--install-extension'], ['--uninstall-extension', '--reuse-window'],
      [folder, '--wait'], ['install-extension', 'old.vsix'],
      ['--', '--user-data-dir', temporary], ['--', '--extensions-dir=elsewhere'],
      ['--', '--profile', 'Other'], ['--', '--enable-extension=github.copilot'],
      ['--', 'chat', 'hello'],
      ['--', '--', '--user-data-dir', temporary],
    ]) {
      await writeFile(log, '');
      assert.notEqual(run(input, environment).status, 0, JSON.stringify(input));
      assert.equal(await readFile(log, 'utf8'), '');
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('remote install flags download VSIX files and clean up after success and failure', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-remote-cli-'));
  try {
    const code = await fakeCode(temporary);
    const preload = join(temporary, 'fetch.cjs');
    const recorder = join(temporary, 'record.cjs');
    const log = join(temporary, 'calls.json');
    await writeFile(preload, `globalThis.fetch = async url => {
      if (url.pathname.includes('offline')) throw new Error('Simulated network failure');
      if (url.pathname.includes('missing')) return new Response('missing', { status: 404 });
      return new Response('test VSIX', { headers: { 'content-type': url.pathname.includes('html') ? 'text/html' : 'application/octet-stream' } });
    };`);
    await writeFile(recorder, `const fs = require('fs');
      const args = process.argv.slice(2);
      for (let i = 0; i < args.length; i++) {
        const source = args[i] === '--install-extension' ? args[i + 1] : args[i].startsWith('--install-extension=') ? args[i].slice(20) : '';
        if (source && source.endsWith('.vsix') && fs.readFileSync(source, 'utf8') !== 'test VSIX') process.exit(9);
      }
      fs.writeFileSync(process.env.FAKE_CODE_LOG, JSON.stringify(args));
      process.exit(Number(process.env.FAKE_EXIT || 0));`);
    await writeFile(code, process.platform === 'win32'
      ? `@echo off\r\n"${process.execPath}" "${recorder}" %*\r\n`
      : `#!/bin/sh\nexec '${process.execPath.replace(/'/g, "'\\''")}' '${recorder.replace(/'/g, "'\\''")}' "$@"\n`);
    const home = join(temporary, 'home');
    const local = join(temporary, 'local extension.vsix');
    await writeFile(local, 'test VSIX');
    const env = { ...process.env, HATCH_HOME: home, HATCH_CODE_BIN: code, FAKE_CODE_LOG: log, TMPDIR: temporary, TEMP: temporary, TMP: temporary };
    for (const [args, failure] of [
      [['--install-extension', 'https://example.test/one.vsix', '--install-extension', 'publisher.name', '--install-extension', local, '--', '--force'], false],
      [['--install-extension=https://example.test/one.vsix'], false],
      [['--', '--install-extension', 'https://example.test/one.vsix', '--install-extension=https://example.test/two.vsix'], false],
      [['--install-extension', 'https://example.test/one.vsix'], true],
    ]) {
      const result = spawnSync(process.execPath, ['--require', preload, cli, ...args], { encoding: 'utf8', env: { ...env, FAKE_EXIT: failure ? '7' : '0' } });
      assert.equal(result.status, failure ? 1 : 0, result.stderr);
      if (failure) assert.match(result.stderr, /exit code 7/);
      const forwarded = JSON.parse(await readFile(log, 'utf8'));
      assert.ok(!forwarded.some(value => value.includes('https://')));
      assert.equal(forwarded[forwarded.indexOf('--extensions-dir') + 1], join(home, 'vscode', 'extensions'));
      assert.equal(forwarded.includes('--force'), args.includes('--force'));
      assert.ok(forwarded.some(value => value.includes('hatch-extension-')));
      assert.deepEqual((await readdir(temporary)).filter(name => name.startsWith('hatch-extension-')), []);
    }
    for (const [url, message] of [
      ['https://example.test/html', /HTML page/],
      ['https://example.test/missing', /404/],
      ['https://example.test/offline', /Simulated network failure/],
      ['http://example.test/extension.vsix', /HTTPS/],
    ]) {
      await writeFile(log, '');
      const result = spawnSync(process.execPath, ['--require', preload, cli, '--install-extension', 'https://example.test/one.vsix', '--install-extension', url], { encoding: 'utf8', env });
      assert.equal(result.status, 1);
      assert.match(result.stderr, message);
      assert.equal(await readFile(log, 'utf8'), '');
      assert.deepEqual((await readdir(temporary)).filter(name => name.startsWith('hatch-extension-')), []);
    }
    assert.equal(await readFile(local, 'utf8'), 'test VSIX');
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('repeated setup does not force Marketplace extension replacement', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-repeat-setup-'));
  try {
    const code = await fakeCode(temporary);
    const log = join(temporary, 'code.log');
    const environment = { HATCH_HOME: join(temporary, 'home'), HATCH_CODE_BIN: code, FAKE_CODE_LOG: log };
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = run(['setup'], environment);
      assert.equal(result.status, 0, result.stderr);
    }
    const installs = (await readFile(log, 'utf8')).split(/\r?\n/).filter(line => line.includes('--install-extension'));
    assert.ok(installs.length >= 2);
    for (const invocation of installs) {
      assert.doesNotMatch(invocation, /--force/);
      assert.match(invocation, /--user-data-dir/);
      assert.match(invocation, /--extensions-dir/);
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('Windows setup recovers an unregistered C++ folder after a lock and preserves registered extensions',
  { skip: process.platform !== 'win32' }, async t => {
    const home = await mkdtemp(join(tmpdir(), 'Hatch recovery '));
    t.after(() => rm(home, { recursive: true, force: true }));
    const extensions = join(home, 'vscode', 'extensions');
    const folder = 'ms-vscode.cpptools-1.35.6-win32-x64';
    const orphan = join(extensions, folder);
    const other = join(extensions, 'ms-vscode.cpptools-extra-1.0.0');
    const registered = join(extensions, 'impleta.vcr-0.0.13');
    await mkdir(join(orphan, 'bin'), { recursive: true });
    await writeFile(join(orphan, 'bin', 'saved'), 'original');
    await mkdir(other);
    await mkdir(registered);
    await writeFile(join(extensions, 'extensions.json'), JSON.stringify([{ identifier: { id: 'impleta.vcr' } }]));
    await mkdir(join(home, 'config'));
    await writeFile(join(home, 'config', 'languages.json'), '{"enabled":["cpp"]}');
    const code = await fakeCode(home);
    await writeFile(code, [
      '@echo off',
      'if "%6"=="impleta.vcr" exit /b 1',
      'if not "%6"=="ms-vscode.cpptools" exit /b 0',
      'if exist "%LEFTOVER%" (',
      '  echo Please delete the folder manually and try again 1>&2',
      '  exit /b 1',
      ')',
      'exit /b 0',
    ].join('\r\n'));
    const env = { HATCH_HOME: home, HATCH_CODE_BIN: code, LEFTOVER: orphan };
    const lock = spawn(process.execPath, ['-e', 'console.log("ready"); process.stdin.resume()'], { cwd: orphan });
    try {
      await once(lock.stdout, 'data');
      const locked = run(['setup'], env);
      assert.equal(locked.status, 0, locked.stderr);
      assert.match(locked.stdout, /Extensions failed .*ms-vscode.cpptools/);
      assert.doesNotMatch(locked.stderr, /delete the folder manually|DEP0190/);
      assert.ok(await stat(orphan));
    } finally {
      const closed = once(lock, 'close');
      lock.stdin.end();
      await closed;
    }
    const repaired = run(['setup'], env);
    assert.equal(repaired.status, 0, repaired.stderr);
    assert.match(repaired.stdout, /Extensions recovered .*ms-vscode.cpptools/);
    assert.match(repaired.stdout, /Extensions failed .*impleta.vcr/);
    assert.ok(await stat(other));
    assert.ok(await stat(registered));
    await assert.rejects(stat(orphan), { code: 'ENOENT' });
    const backup = (await readdir(join(home, 'vscode'))).find(name => name.startsWith('extension-backup-'));
    assert.equal(await readFile(join(home, 'vscode', backup, folder, 'bin', 'saved'), 'utf8'), 'original');
  });

test('setup finishes after Marketplace, removal, and remote extension failures', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-extension-failures-'));
  try {
    const app = join(temporary, 'app');
    await cp(join(repositoryRoot, 'cli'), join(app, 'cli'), { recursive: true });
    await cp(join(repositoryRoot, 'vscode-profile'), join(app, 'vscode-profile'), { recursive: true });
    await writeFile(join(app, 'vscode-profile', 'extensions.json'), JSON.stringify({
      enabled: ['test.first', 'test.second', 'https://127.0.0.1:1/missing.vsix', 'https://127.0.0.1:1/last.vsix'],
      disabled: ['test.disabled'],
    }));
    const code = await fakeCode(temporary);
    const contents = await readFile(code, 'utf8');
    await writeFile(code, contents.replace(process.platform === 'win32' ? 'exit /b 0' : 'exit 0', process.platform === 'win32' ? 'echo Simulated extension failure\r\nexit /b 7' : 'echo Simulated extension failure >&2\nexit 7'));
    const home = join(temporary, 'home');
    const log = join(temporary, 'code.log');
    for (const [args, installer] of [[['setup'], false], [['configure-languages', 'none'], false], [['configure-languages', 'none'], true]]) {
      const result = spawnSync(process.execPath, [join(app, 'cli', 'bin', 'hatch-code.js'), ...args], {
        encoding: 'utf8', env: { ...process.env, HATCH_HOME: home, HATCH_CODE_BIN: code, FAKE_CODE_LOG: log, HATCH_INSTALL_REPORT: installer ? '1' : '0' },
      });
      assert.equal(result.status, installer ? 2 : 0, result.stderr);
      assert.match(result.stdout + result.stderr, /Simulated extension failure/);
      for (const source of ['test.first', 'test.second', 'test.disabled', 'missing.vsix', 'last.vsix']) assert.ok(result.stderr.includes(source), result.stderr);
      assert.match(result.stdout, /setup completed with extension warnings/);
      assert.match(result.stderr, /hatch-code setup to retry/);
      if (args[0] === 'configure-languages') assert.match(result.stdout, /Language support configured: none/);
    }
    assert.match(await readFile(log, 'utf8'), /--install-extension test.second/);
    assert.ok(await stat(join(home, 'vscode', 'user-data', 'User', 'settings.json')));
    const explicit = spawnSync(process.execPath, [join(app, 'cli', 'bin', 'hatch-code.js'), '--install-extension', 'test.first'], {
      encoding: 'utf8', env: { ...process.env, HATCH_HOME: home, HATCH_CODE_BIN: code },
    });
    assert.notEqual(explicit.status, 0);
    assert.match(explicit.stderr, /exit code 7/);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('resolves a Windows code.cmd from PATH before launching it', { skip: process.platform !== 'win32' }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-code-path-test-'));
  try {
    const hatchHome = join(temporary, 'hatch home');
    const code = await fakeCode(temporary);
    const log = join(temporary, 'code.log');
    const pathName = Object.keys(process.env).find(name => name.toLowerCase() === 'path') || 'Path';
    const environment = {
      HATCH_HOME: hatchHome,
      HATCH_CODE_BIN: 'code.cmd',
      FAKE_CODE_LOG: log,
      [pathName]: `${dirname(code)};${process.env[pathName] || ''}`,
    };

    const result = run(['setup'], environment);
    assert.equal(result.status, 0, result.stderr);
    assert.match(await readFile(log, 'utf8'), /--install-extension/);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('default home with spaces preserves exact editor arguments during setup and launch', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch user home '));
  try {
    const recorder = join(temporary, 'record arguments.cjs');
    const log = join(temporary, 'arguments.jsonl');
    await writeFile(recorder, 'require("fs").appendFileSync(process.env.FAKE_CODE_LOG, JSON.stringify(process.argv.slice(2)) + "\\n");');
    const code = await fakeCode(temporary);
    await writeFile(code, process.platform === 'win32'
      ? `@echo off\r\n"${process.execPath}" "${recorder}" %*\r\n`
      : `#!/bin/sh\nexec '${process.execPath.replace(/'/g, "'\\''")}' '${recorder.replace(/'/g, "'\\''")}' "$@"\n`);
    const environment = { ...process.env, HOME: temporary, USERPROFILE: temporary, HATCH_CODE_BIN: code, FAKE_CODE_LOG: log };
    delete environment.HATCH_HOME;
    const workspace = join(temporary, 'student work');
    await mkdir(workspace);
    for (const args of [['setup'], [workspace]]) {
      const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: environment });
      assert.equal(result.status, 0, result.stderr);
    }
    const calls = (await readFile(log, 'utf8')).trim().split('\n').map(JSON.parse);
    for (const args of calls) {
      assert.equal(args[args.indexOf('--user-data-dir') + 1], join(temporary, '.hatch', 'vscode', 'user-data'));
      assert.equal(args[args.indexOf('--extensions-dir') + 1], join(temporary, '.hatch', 'vscode', 'extensions'));
    }
    assert.ok(calls.at(-1).includes(workspace));
    await stat(join(temporary, '.hatch', 'vscode', 'user-data', 'User', 'settings.json'));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('preserves Windows Path casing when prepending toolchain directories', () => {
  const environment = { Path: 'C:\\Windows\\System32' };
  prependPath(environment, ['C:\\Hatch\\bin'], 'win32');
  assert.deepEqual(environment, { Path: 'C:\\Hatch\\bin;C:\\Windows\\System32' });
});

test('removes Hatch from Windows PATH without changing other entries', () => {
  const value = 'C:\\Tools;C:\\Users\\student\\.hatch\\runtime\\node\\;C:\\Windows\\System32';
  assert.equal(withoutPathEntry(value, 'C:\\Users\\student\\.hatch\\runtime\\node', 'win32'), 'C:\\Tools;C:\\Windows\\System32');
});

test('removes desktop shortcuts from default and redirected desktops', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-uninstall-shortcuts-'));
  try {
    const home = join(temporary, 'home');
    const redirectedDesktop = join(temporary, 'redirected desktop');
    const shortcuts = [join(home, 'Desktop', 'Hatch Code.lnk'), join(redirectedDesktop, 'Hatch Code.lnk')];
    for (const shortcut of shortcuts) {
      await mkdir(dirname(shortcut), { recursive: true });
      await writeFile(shortcut, 'shortcut');
    }
    await removeDesktopShortcutsAndLogs({ platform: 'win32', homeDirectory: home, resolvedDesktop: redirectedDesktop });
    for (const shortcut of shortcuts) await assert.rejects(stat(shortcut), { code: 'ENOENT' });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('uninstall removes only this edition’s timestamped installer logs', async t => {
  const home = await mkdtemp(join(tmpdir(), 'bhcc-log-cleanup-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const desktop = join(home, 'Desktop');
  const redirected = join(home, 'redirected desktop');
  await mkdir(desktop);
  await mkdir(redirected);
  const windows = 'BHCC-Code-Install-20261223-125029-708-24480.log';
  const unix = 'BHCC-Code-Install-20261223-125029-24480.log';
  const owned = [join(desktop, windows), join(desktop, unix), join(redirected, windows), join(home, unix)];
  const preserved = [
    join(desktop, windows.replace('BHCC-Code', 'Hatch-Code')),
    join(home, unix.replace('BHCC-Code', 'Hatch')),
    join(home, 'BHCC-Code-Install-notes.log'),
    join(redirected, unix + '.bak'),
  ];
  for (const file of [...owned, ...preserved]) await writeFile(file, 'test');
  await mkdir(join(home, windows));
  const options = { homeDirectory: home, resolvedDesktop: redirected, productName: 'BHCC Code' };
  await removeDesktopShortcutsAndLogs(options);
  await removeDesktopShortcutsAndLogs(options);
  for (const file of owned) await assert.rejects(stat(file), { code: 'ENOENT' });
  for (const file of preserved) assert.equal(await readFile(file, 'utf8'), 'test');
  assert.ok((await stat(join(home, windows))).isDirectory());
});

test('removes branded desktop shortcuts including a macOS app bundle', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-branded-shortcuts-'));
  try {
    const home = join(temporary, 'home');
    const desktop = join(home, 'Desktop');
    const shortcut = join(desktop, 'Campus Code.app');
    await mkdir(join(shortcut, 'Contents'), { recursive: true });
    await writeFile(join(shortcut, 'Contents', 'Info.plist'), 'owned');
    await removeDesktopShortcutsAndLogs({ platform: 'darwin', homeDirectory: home, resolvedDesktop: desktop, productName: 'Campus Code' });
    await assert.rejects(stat(shortcut), { code: 'ENOENT' });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('builds a branded release with a renamed command, packaged icon, and installation readme', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-branded-release-'));
  const archive = join(repositoryRoot, 'release', 'dist', 'Campus-Code-Test-Linux.tar.gz');
  const readme = join(repositoryRoot, 'release', 'dist', 'Campus-Code-Test-README.md');
  try {
    const wrongIconType = spawnSync(process.execPath, [
      join(repositoryRoot, 'release', 'build-release.mjs'),
      '--target', 'windows',
      '--icon', join(repositoryRoot, 'release', 'test', 'fixtures', 'icon.svg'),
    ], { cwd: repositoryRoot, encoding: 'utf8' });
    assert.equal(wrongIconType.status, 1);
    assert.match(wrongIconType.stderr, /--icon for windows must be \.ico/);

    const insecureExtensionUrl = spawnSync(process.execPath, [
      join(repositoryRoot, 'release', 'build-release.mjs'),
      '--target', 'linux',
      '--extension-url', 'http://example.test/extension.vsix',
    ], { cwd: repositoryRoot, encoding: 'utf8' });
    assert.equal(insecureExtensionUrl.status, 1);
    assert.match(insecureExtensionUrl.stderr, /--extension-url must use HTTPS/);

    const built = spawnSync(process.execPath, [
      join(repositoryRoot, 'release', 'build-release.mjs'),
      '--target', 'linux',
      '--name', 'Campus Code Test',
      '--command', 'campus-code',
      '--settings-source', 'managed settings.json',
      '--icon', join(repositoryRoot, 'release', 'test', 'fixtures', 'icon.svg'),
      '--extension-url', 'https://example.test/extensions/first.vsix',
      '--extension-url', 'https://example.test/extensions/second.vsix',
      '--extension-url', 'https://example.test/extensions/first.vsix',
      '--readme',
    ], { cwd: repositoryRoot, encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    const extracted = spawnSync('tar', ['-xf', archive, '-C', temporary], { encoding: 'utf8' });
    assert.equal(extracted.status, 0, extracted.stderr);

    const branding = JSON.parse(await readFile(join(temporary, 'cli', 'branding.json'), 'utf8'));
    assert.deepEqual(branding, {
      productName: 'Campus Code Test',
      commandName: 'campus-code',
      iconPath: 'branding/icon.svg',
      settingsSource: 'managed settings.json',
    });
    const packageConfig = JSON.parse(await readFile(join(temporary, 'cli', 'package.json'), 'utf8'));
    assert.deepEqual(packageConfig.bin, { 'campus-code': 'bin/campus-code.js' });
    const versionHome = join(temporary, 'version-home');
    const version = spawnSync(process.execPath, [join(temporary, 'cli', 'bin', 'campus-code.js'), '--version'], {
      encoding: 'utf8', env: { ...process.env, HATCH_HOME: versionHome },
    });
    assert.equal(version.status, 0, version.stderr);
    assert.equal(version.stdout.trim(), packageConfig.version);
    await assert.rejects(stat(versionHome), { code: 'ENOENT' });
    const extensionConfig = JSON.parse(await readFile(join(temporary, 'vscode-profile', 'extensions.json'), 'utf8'));
    assert.deepEqual(extensionConfig.enabled, [
      'esbenp.prettier-vscode',
      'impleta.vcr',
      'https://example.test/extensions/first.vsix',
      'https://example.test/extensions/second.vsix',
    ]);
    await stat(join(temporary, 'cli', 'branding', 'icon.svg'));
    await stat(join(temporary, 'Install Campus Code Test.desktop'));
    await assert.rejects(stat(join(temporary, 'cli', 'bin', 'hatch-code.js')), { code: 'ENOENT' });

    const help = spawnSync(process.execPath, [join(temporary, 'cli', 'bin', 'campus-code.js'), '--help'], { encoding: 'utf8' });
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /Usage: campus-code \[folder\]/);
    assert.match(help.stdout, /Remove Campus Code Test from this user account/);

    const code = await fakeCode(join(temporary, 'fake-code'));
    const home = join(temporary, 'hatch-home');
    await mkdir(home);
    await writeFile(join(home, 'managed settings.json'), '{"editor.fontSize": 23}');
    const codeLog = join(temporary, 'setup-code.log');
    const fetchPreload = join(temporary, 'mock-fetch.mjs');
    await writeFile(fetchPreload, "globalThis.fetch = async () => new Response('VSIX contents', { headers: { 'content-type': 'application/octet-stream' } });\n");
    const setup = spawnSync(process.execPath, [join(temporary, 'cli', 'bin', 'campus-code.js'), 'setup'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        HATCH_HOME: home,
        HATCH_CODE_BIN: code,
        FAKE_CODE_LOG: codeLog,
        NODE_OPTIONS: `--import=${pathToFileURL(fetchPreload).href}`,
      },
    });
    assert.equal(setup.status, 0, setup.stderr);
    const settings = JSON.parse(await readFile(join(home, 'vscode', 'user-data', 'User', 'settings.json'), 'utf8'));
    assert.equal(settings['editor.fontSize'], 23);
    const setupInvocations = (await readFile(codeLog, 'utf8')).trim().split(/\r?\n/);
    assert.equal(setupInvocations.length, 4);
    assert.match(setupInvocations[0], /--install-extension esbenp\.prettier-vscode/);
    assert.match(setupInvocations[1], /--install-extension impleta\.vcr/);
    assert.match(setupInvocations[2], /--install-extension .*extension\.vsix/);
    assert.match(setupInvocations[3], /--install-extension .*extension\.vsix/);

    const instructions = await readFile(readme, 'utf8');
    assert.match(instructions, /^# Campus Code Test Installation Guide/);
    assert.match(instructions, /## What is Campus Code Test\?/);
    assert.match(instructions, /Campus Code Test is a preconfigured Visual Studio Code environment/);
    assert.match(instructions, /will not\s+take ownership of or rewrite those projects/);
    assert.match(instructions, /## Installation/);
    assert.match(instructions, /installs the editor extensions configured by the release maintainer/);
    assert.match(instructions, /Campus-Code-Test-Windows\.zip/);
    assert.match(instructions, /Install Campus Code Test\.cmd/);
    assert.match(instructions, /Campus-Code-Test-macOS\.tar\.gz/);
    assert.match(instructions, /Install Campus Code Test\.command/);
    assert.match(instructions, /Campus-Code-Test-Linux\.tar\.gz/);
    assert.doesNotMatch(instructions, /-(macOS|Linux)\.zip/);
    assert.match(instructions, /Install Campus Code Test\.desktop/);
    assert.match(instructions, /Press Enter to accept the default JavaScript\/TypeScript support/);
    assert.match(instructions, /^    campus-code$/m);
  } finally {
    await rm(archive, { force: true });
    await rm(readme, { force: true });
    await rm(temporary, { recursive: true, force: true });
  }
});

test('macOS and Linux profiles configure managed runtimes and terminal paths', async () => {
  const catalog = JSON.parse(await readFile(join(repositoryRoot, 'vscode-profile', 'languages.json'), 'utf8'));
  const rootFor = id => join('private home', 'toolchains', id);
  const compilerBin = join(rootFor('cpp'), 'macos-gcc15', 'bin');
  for (const [platform, terminalPlatform] of [['darwin', 'osx'], ['linux', 'linux']]) {
    const manager = {
      macosCpp: platform === 'darwin' ? { bin: compilerBin } : null,
      platformArtifact: pack => pack.toolchain?.artifacts[platform + '-x64'],
      managedEnvironment(id, pack) {
        return this.platformArtifact(pack) || (id === 'cpp' && this.macosCpp);
      },
      installDirectory: rootFor,
    };
    const settings = runtimeProfileSettings(manager, catalog, ['javascript', 'python', 'cpp', 'java'], platform);
    const javaHome = platform === 'darwin' ? rootFor('java') + '/Contents/Home' : rootFor('java');
    assert.deepEqual(settings['debug.javascript.defaultRuntimeExecutable'], { 'pwa-node': join(rootFor('javascript'), 'bin', 'node') });
    assert.equal(settings['python.defaultInterpreterPath'], join(rootFor('python'), 'bin', 'python3'));
    assert.equal(settings['java.jdt.ls.java.home'], javaHome);
    const bins = [join(rootFor('javascript'), 'bin'), join(rootFor('python'), 'bin')];
    if (platform === 'darwin') bins.push(compilerBin);
    bins.push(join(javaHome, 'bin'), '${env:PATH}');
    assert.deepEqual(settings['terminal.integrated.env.' + terminalPlatform], { JAVA_HOME: javaHome, PATH: bins.join(':') });
  }
});

test('macOS and Linux desktop shortcuts pass the private profile directly to VS Code', async t => {
  const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
  if (spawnSync(bash, ['--version']).status !== 0) return t.skip('Bash unavailable');
  const temporary = await mkdtemp(join(tmpdir(), 'hatch macos home '));
  try {
    const source = await readFile(join(repositoryRoot, 'scripts/bootstrap.sh'), 'utf8');
    const functionBody = source.slice(source.indexOf('create_desktop_shortcut() {'), source.indexOf('\nensure_curl()')).replace(/\r\n/g, '\n');
    const harness = join(temporary, 'shortcut-test.sh');
    await writeFile(harness, `set -euo pipefail
export MSYS2_ARG_CONV_EXCL='*'
HOME="$(cd "$1" && pwd)"
hatch_home="$HOME/state"
node_bin="$2"
npm_prefix="$hatch_home/npm"
app_home="$hatch_home/app"
product_name='Campus & Code'
command_name=campus-code
icon_relative_path=''
uname() { printf Darwin; }
osascript() { printf '%s/Desktop/' "$HOME"; }
${functionBody}
mkdir -p "$HOME/Desktop"
mkdir -p "$HOME/editor location" "$npm_prefix/bin"
printf '#!/bin/bash\\nprintf "%%s\\\\n" "$@"\\n' > "$HOME/editor location/code"
chmod +x "$HOME/editor location/code"
export PATH="$HOME/editor location:$PATH"
printf '#!/bin/bash\\nprintf "Hatch CLI: " \\nexec "$HATCH_CODE_BIN" "$@"\\n' > "$npm_prefix/bin/$command_name"
chmod +x "$npm_prefix/bin/$command_name"
printf '#!/usr/bin/env bash\\nexec %q "$@"\\n' "$hatch_home/launch-hatch-code.sh" > "$HOME/Desktop/$product_name.command"
create_desktop_shortcut
test ! -e "$HOME/Desktop/$product_name.command"
test -x "$HOME/Desktop/$product_name.app/Contents/MacOS/launcher"
expected="$(printf '%s\\n' --user-data-dir "$hatch_home/vscode/user-data" --extensions-dir "$hatch_home/vscode/extensions" --disable-extension github.copilot --disable-extension github.copilot-chat 'folder with spaces')"
test "$(env -u HATCH_CODE_BIN PATH=/usr/bin:/bin "$HOME/Desktop/$product_name.app/Contents/MacOS/launcher" 'folder with spaces')" = "$expected"
# Simulate a process task before any login shell has initialized PATH.
cpp_bin="$hatch_home/toolchains/cpp/macos-gcc15/bin"
mkdir -p "$cpp_bin" "$hatch_home/config"
printf '#!/bin/bash\\ncommand -v g++-15 || echo missing\\n' > "$HOME/editor location/code"
printf '#!/bin/bash\\nexit 0\\n' > "$cpp_bin/g++-15"
chmod +x "$cpp_bin/g++-15"
finder_launch() { env PATH=/usr/bin:/bin "$HOME/Desktop/$product_name.app/Contents/MacOS/launcher"; }
printf '{"enabled":["javascript","cpp"]}' > "$hatch_home/config/languages.json"
test "$(finder_launch)" = "$cpp_bin/g++-15"
printf '{"enabled":["javascript"]}' > "$hatch_home/config/languages.json"
test "$(finder_launch)" = missing
printf '#!/bin/bash\\nprintf "%%s\\\\n" "$@"\\n' > "$HOME/editor location/code"
printf '#!/bin/bash\\nprintf override\\n' > "$HOME/editor location/override"
chmod +x "$HOME/editor location/override"
test "$(env PATH=/usr/bin:/bin HATCH_CODE_BIN="$HOME/editor location/override" "$hatch_home/bin/$command_name")" = 'Hatch CLI: override'
printf 'user file' > "$HOME/Desktop/$product_name.command"
create_desktop_shortcut
test "$(cat "$HOME/Desktop/$product_name.command")" = 'user file'
# Exercise the Linux shortcut and shared command wrapper in the same spaced home.
uname() { printf Linux; }
xdg-user-dir() { printf '%s/Desktop' "$HOME"; }
create_desktop_shortcut
test "$(env -u HATCH_CODE_BIN PATH=/usr/bin:/bin "$hatch_home/bin/$command_name" 'folder with spaces')" = 'Hatch CLI: folder with spaces'
printf '%s\\n' "$expected"
`);
    const result = spawnSync(bash, [harness.replace(/\\/g, '/'), temporary.replace(/\\/g, '/'), dirname(process.execPath).replace(/\\/g, '/')], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const plist = await readFile(join(temporary, 'Desktop', 'Campus & Code.app', 'Contents', 'Info.plist'), 'utf8');
    assert.match(plist, /<key>CFBundleDisplayName<\/key><string>Campus &amp; Code<\/string>/);
    assert.match(plist, /<key>LSUIElement<\/key><true\/>/);
    const desktop = await readFile(join(temporary, 'Desktop', 'Campus & Code.desktop'), 'utf8');
    const exec = desktop.match(/^Exec=(.*)$/m)[1];
    const [executable, ...args] = [...exec.matchAll(/"((?:\\.|[^"\\])*)"/g)]
      .map(([, value]) => value.replace(/\\\\/g, '\\').replace(/\\(["`$\\])/g, '$1').replace(/%%/g, '%'));
    const launch = spawnSync(bash, [executable, ...args, 'folder with spaces'], { encoding: 'utf8' });
    assert.equal(launch.status, 0, launch.stderr);
    assert.equal(launch.stdout.replace(/\r\n/g, '\n'), result.stdout.replace(/\r\n/g, '\n'));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('macOS bootstrap reuses an existing app without requiring code on PATH or Homebrew', async t => {
  const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
  if (spawnSync(bash, ['--version']).status !== 0) return t.skip('Bash unavailable');
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-existing-editor-'));
  try {
    const source = (await readFile(join(repositoryRoot, 'scripts/bootstrap.sh'), 'utf8')).replace(/\r\n/g, '\n');
    const body = source.slice(source.indexOf('install_macos_prerequisites() {'), source.indexOf('\ninstall_debian()'));
    const harness = join(temporary, 'test.sh');
    await writeFile(harness, `set -euo pipefail
HOME="$(cd "$1" && pwd)"
unset HATCH_CODE_BIN
candidate="$HOME/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
mkdir -p "$(dirname "$candidate")"
printf '#!/bin/bash\\nexit 0\\n' > "$candidate"
chmod +x "$candidate"
git_exists() { return 0; }
command_exists() { return 1; }
brew() { echo 'Unexpected Homebrew invocation' >&2; exit 99; }
${body}
install_macos
test "$HATCH_CODE_BIN" = "$candidate"
# If only Git is missing, install Git without reinstalling the existing editor.
git_exists() { return 1; }
install_macos_prerequisites() { test "$*" = 'git'; }
install_macos
`);
    const result = spawnSync(bash, [harness.replace(/\\/g, '/'), temporary.replace(/\\/g, '/')], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('macOS selects native Homebrew on Intel, Apple Silicon and Rosetta', () => {
  const intel = () => ({ status: 1 });
  assert.equal(macArchitecture(intel, 'x64'), 'x64');
  assert.equal(macArchitecture(intel, 'arm64'), 'arm64');
  for (const key of ['sysctl.proc_translated', 'hw.optional.arm64']) {
    const probe = (cmd, args) => ({ status: 0, stdout: args[1] === key ? '1\n' : '0\n' });
    assert.equal(macArchitecture(probe, 'x64'), 'arm64');
  }
  const missingIntel = new MacHomebrew({ arch: 'x64', exists: () => false, run: () => assert.fail('Unexpected installer') });
  assert.throws(() => missingIntel.ensure(), /Intel Macs/);
  const cpp = new MacosCpp('test-home', {
    arch: 'arm64', exists: () => true,
    run: (_, args) => ({ status: 0, stdout: args[0] === '-dumpmachine' ? 'x86_64-apple-darwin24' : '15.3.0' }),
  });
  assert.equal(cpp.ready(), false);
  assert.equal(cpp.compiler(), undefined);
});

test('macOS installs native Homebrew alongside Intel, reuses it and stops on failures', () => {
  let installed = false;
  const calls = [];
  const brew = new MacHomebrew({
    arch: 'arm64',
    exists: file => file === '/usr/local/bin/brew' || (installed && file === '/opt/homebrew/bin/brew'),
    run(command, args, options) {
      calls.push([command, ...args]);
      if (command === '/usr/bin/curl') return { status: 0, stdout: 'installer' };
      assert.equal(command, '/usr/bin/arch');
      assert.deepEqual(args.slice(0, 2), ['-arm64', '/bin/bash']);
      assert.ok(options.env.PATH.startsWith('/opt/homebrew/bin:'));
      if (args[2] === '-c') installed = true;
      else assert.equal(args[3], '/opt/homebrew/bin/brew');
      return { status: 0, stdout: '/opt/homebrew\n' };
    },
  });
  brew.ensure(['git', 'code']);
  brew.ensure();
  assert.equal(calls.filter(call => call.includes('installer')).length, 1);
  assert.deepEqual(calls.filter(call => call.includes('install')).map(call => call.slice(5)),
    [['install', 'git'], ['install', '--cask', 'visual-studio-code']]);
  installed = false;
  brew.run = cmd => ({ status: cmd === '/usr/bin/curl' ? 0 : 1, stdout: 'installer' });
  assert.throws(() => brew.ensure(), /Homebrew installation failed/);
  brew.run = () => ({ status: 0, stdout: '/usr/local' });
  assert.throws(() => brew.ensure(), /Expected Homebrew at \/opt\/homebrew/);
});

test('registers the private command path once and removes only its own shell entry', async () => {
  const home = await mkdtemp(join(tmpdir(), 'hatch-shell-path-'));
  try {
    const hatchHome = join(home, "Hatch's home");
    const options = { home, zDotDir: home, shell: '/bin/zsh' };
    const rc = join(home, '.zshrc');
    const original = '# user settings\nexport EDITOR=vim\n';
    await writeFile(rc, original);
    await configureShellPath(hatchHome, options);
    await configureShellPath(hatchHome, options);
    const updated = await readFile(rc, 'utf8');
    assert.equal(updated.split('# Hatch Code CLI').length, 2);
    assert.ok(updated.startsWith(original));
    assert.ok(!updated.includes('runtime'));
    assert.ok(updated.includes(`'"'"'`));
    await configureShellPath(hatchHome, { ...options, remove: true });
    assert.equal(await readFile(rc, 'utf8'), original);
    await writeFile(join(home, '.profile'), original);
    await configureShellPath(hatchHome, { ...options, shell: '/bin/bash' });
    await assert.rejects(stat(join(home, '.bash_profile')), { code: 'ENOENT' });
    assert.match(await readFile(join(home, '.bashrc'), 'utf8'), /Hatch Code CLI/);
    await configureShellPath(hatchHome, { ...options, remove: true });
    assert.equal(await readFile(join(home, '.profile'), 'utf8'), original);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('builds all three operating-system archives when target is omitted', async () => {
  const dist = join(repositoryRoot, 'release', 'dist');
  const outputs = [
    join(dist, 'All-Targets-Test-Windows.zip'),
    join(dist, 'All-Targets-Test-README.md'),
    join(dist, 'All-Targets-Test-install.ps1'),
    join(dist, 'All-Targets-Test-install.sh'),
    join(dist, 'All-Targets-Test-macOS.tar.gz'),
    join(dist, 'All-Targets-Test-Linux.tar.gz'),
  ];
  try {
    const iconWithoutTarget = spawnSync(process.execPath, [
      join(repositoryRoot, 'release', 'build-release.mjs'),
      '--icon', join(repositoryRoot, 'release', 'test', 'fixtures', 'icon.svg'),
    ], { cwd: repositoryRoot, encoding: 'utf8' });
    assert.equal(iconWithoutTarget.status, 1);
    assert.match(iconWithoutTarget.stderr, /--icon requires --target/);

    const built = spawnSync(process.execPath, [
      join(repositoryRoot, 'release', 'build-release.mjs'),
      '--name', 'All Targets Test',
      '--command', 'all-targets-test',
      '--readme',
    ], { cwd: repositoryRoot, encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    for (const output of outputs) await stat(output);
    const zip = await readFile(join(dist, 'All-Targets-Test-Windows.zip'));
    const installer = await readFile(join(dist, 'All-Targets-Test-install.ps1'), 'utf8');
    const encodedPrefix = Buffer.from('All-Targets-Test').toString('base64');
    assert.ok(installer.includes(`FromBase64String('${encodedPrefix}')`));
    assert.match(await readFile(join(dist, 'All-Targets-Test-README.md'), 'utf8'), /All-Targets-Test-Install-\*\.log/);
    assert.ok(installer.includes(`$embedded = '${zip.toString('base64')}'`));
    assert.ok(installer.includes(`$sha256 = '${createHash('sha256').update(zip).digest('hex')}'`));
    assert.match(await readFile(join(dist, 'All-Targets-Test-README.md'), 'utf8'), /All-Targets-Test-install\.ps1/);
    if (process.platform === 'win32') {
      // Discover Windows PowerShell modules independently of the parent pwsh session.
      const bootstrap = spawnSync('tar', ['-xOf', join(dist, 'All-Targets-Test-Windows.zip'), 'scripts/bootstrap.ps1'], { encoding: 'utf8' });
      assert.ok(bootstrap.stdout.includes(`FromBase64String('${encodedPrefix}')`));
      assert.match(bootstrap.stdout, /Installation complete![\s\S]*Double-click the \$ProductName shortcut on your Desktop to get started\./);
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'psmodulepath'));
      const verified = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass',
        '-File', join(dist, 'All-Targets-Test-install.ps1'), '-VerifyOnly'], { encoding: 'utf8', env });
      assert.equal(verified.status, 0, verified.stderr);
      assert.match(verified.stdout, /Verified All Targets Test Windows package/);
    }
    for (const archive of outputs.filter(output => output.endsWith('.tar.gz'))) {
      await assert.rejects(stat(archive.replace(/\.tar\.gz$/, '.zip')), { code: 'ENOENT' });
      const launcher = archive.endsWith('-macOS.tar.gz') ? 'command' : 'desktop';
      for (const script of ['scripts/bootstrap.sh', 'cli/bin/all-targets-test.js', `Install All Targets Test.${launcher}`]) {
        const extracted = spawnSync('tar', ['-xOf', archive, script], { encoding: 'utf8' });
        assert.equal(extracted.status, 0, extracted.stderr);
        if (script === 'scripts/bootstrap.sh') {
          assert.ok(extracted.stdout.includes("start_install_log 'All-Targets-Test'"));
          assert.match(extracted.stdout, /Installation complete![\s\S]*Double-click the \$product_name shortcut on your Desktop to get started\./);
        }
        assert.ok(extracted.stdout.startsWith(script.endsWith('.desktop') ? '[Desktop Entry]' : '#!'), script);
        assert.ok(!extracted.stdout.includes('\r'), `${archive}: ${script} must use LF`);
        const mode = spawnSync('tar', ['-tvf', archive, script], { encoding: 'utf8' });
        assert.match(mode.stdout, /^-rwxr-xr-x/);
      }
    }
    assert.match(built.stdout, /All-Targets-Test-Windows\.zip/);
    assert.match(built.stdout, /All-Targets-Test-macOS\.tar\.gz/);
    assert.match(built.stdout, /All-Targets-Test-Linux\.tar\.gz/);
    assert.equal((built.stdout.match(/All-Targets-Test-README\.md/g) || []).length, 1);
  } finally {
    for (const output of outputs) await rm(output, { force: true });
  }
});

test('macOS uninstall preserves the command while the profile is active or busy', async () => {
  const home = await mkdtemp(join(tmpdir(), 'hatch mac uninstall '));
  try {
    const data = join(home, 'vscode', 'user-data');
    const storage = join(data, 'User', 'globalStorage');
    const cli = join(home, 'npm', 'bin', 'bhcc-code');
    await mkdir(storage, { recursive: true });
    await mkdir(dirname(cli), { recursive: true });
    await writeFile(cli, 'installed');
    await writeFile(join(storage, 'agent-host.db'), 'busy');
    const check = stdout => () => ({ status: 0, stdout });
    for (const separator of [' ', '=']) {
      const run = check(`Code Helper --user-data-dir${separator}${data} --other\n`);
      await assert.rejects(prepareMacUninstall(home, 'bhcc-code', { run }), /Command\+Q.*bhcc-code uninstall/);
      await stat(storage);
    }
    const run = check(`Code --user-data-dir=${data}-other\n`);
    const remove = async (path, options) => {
      assert.equal(path, join(home, 'vscode'));
      assert.ok(options.maxRetries > 0);
      throw Object.assign(new Error('busy'), { code: 'ENOTEMPTY' });
    };
    await assert.rejects(prepareMacUninstall(home, 'bhcc-code', { run, remove }), /bhcc-code uninstall again/);
    assert.equal(await readFile(cli, 'utf8'), 'installed');
    await prepareMacUninstall(home, 'bhcc-code', { run });
    await assert.rejects(stat(data), { code: 'ENOENT' });
    await stat(cli);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('removes every Hatch-owned path but preserves unrelated files in a custom home', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-uninstall-files-'));
  try {
    const hatchHome = join(temporary, 'custom hatch home');
    for (const target of hatchOwnedPaths(hatchHome)) {
      if (target.endsWith('.vbs') || target.endsWith('.log') || target.endsWith('.sh')) {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, 'owned');
      } else {
        await mkdir(target, { recursive: true });
        await writeFile(join(target, 'owned'), 'owned');
      }
    }
    const unrelated = join(hatchHome, 'keep.txt');
    await writeFile(unrelated, 'keep');
    await removeHatchFiles(hatchHome);
    for (const target of hatchOwnedPaths(hatchHome)) await assert.rejects(stat(target), { code: 'ENOENT' });
    assert.equal(await readFile(unrelated, 'utf8'), 'keep');
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('finishes Windows cleanup after the launching process exits', { skip: process.platform !== 'win32' }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-uninstall-deferred-'));
  const hatchHome = join(temporary, 'hatch');
  try {
    await mkdir(join(hatchHome, 'runtime', 'node'), { recursive: true });
    await writeFile(join(hatchHome, 'runtime', 'node', 'node.exe'), 'locked while Hatch runs');
    const launchingProcess = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 300)'], { stdio: 'ignore' });
    await new Promise((resolve, reject) => {
      launchingProcess.once('spawn', resolve);
      launchingProcess.once('error', reject);
    });
    scheduleWindowsCleanup(hatchHome, launchingProcess.pid);
    await stat(hatchHome);
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try { await stat(hatchHome); }
      catch (error) { if (error.code === 'ENOENT') return; throw error; }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.fail('Deferred Windows cleanup did not remove Hatch home.');
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('uses user-wide language state and opens arbitrary folders without modifying them', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-code-test-'));
  try {
    const hatchHome = join(temporary, 'hatch home');
    const code = await fakeCode(temporary);
    const log = join(temporary, 'code.log');
    const environment = { HATCH_HOME: hatchHome, HATCH_CODE_BIN: code, FAKE_CODE_LOG: log };

    const languages = run(['list-langs'], environment);
    assert.equal(languages.status, 0, languages.stderr);
    assert.match(languages.stdout, /ENABLED\s+javascript/);

    const workspace = join(temporary, 'lecture work');
    await mkdir(workspace);
    const opened = run([workspace], environment);
    assert.equal(opened.status, 0, opened.stderr);
    const folderLaunch = (await readFile(log, 'utf8')).trim().split(/\r?\n/).at(-1);
    assert.match(folderLaunch, /--new-window/);
    assert.doesNotMatch(folderLaunch, /--reuse-window/);
    assert.match(folderLaunch, /--user-data-dir/);
    assert.match(folderLaunch, /--extensions-dir/);
    const settingsPath = join(hatchHome, 'vscode', 'user-data', 'User', 'settings.json');
    const settings = JSON.parse(await readFile(settingsPath, 'utf8'));
    assert.equal(settings['window.openFoldersInNewWindow'], 'off');
    settings['window.openFoldersInNewWindow'] = 'on';
    await writeFile(settingsPath, JSON.stringify(settings));
    const reopened = run([workspace], environment);
    assert.equal(reopened.status, 0, reopened.stderr);
    assert.equal(JSON.parse(await readFile(settingsPath, 'utf8'))['window.openFoldersInNewWindow'], 'off');
    assert.match(await readFile(log, 'utf8'), new RegExp(workspace.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await assert.rejects(readFile(join(workspace, '.devcontainer', 'devcontainer.json')));

    const added = run(['add-lang', 'java'], environment);
    assert.equal(added.status, 0, added.stderr);
    assert.match(added.stdout, /Restart any open Hatch Code windows/);
    let state = JSON.parse(await readFile(join(hatchHome, 'config', 'languages.json'), 'utf8'));
    assert.deepEqual(state.enabled, ['java', 'javascript']);

    const addedAgain = run(['add-lang', 'java'], environment);
    assert.equal(addedAgain.status, 0, addedAgain.stderr);
    assert.match(addedAgain.stdout, /already enabled/);
    state = JSON.parse(await readFile(join(hatchHome, 'config', 'languages.json'), 'utf8'));
    assert.deepEqual(state, { enabled: ['java', 'javascript'] });

    const removed = run(['remove-lang', 'java'], environment);
    assert.equal(removed.status, 0, removed.stderr);
    assert.match(removed.stdout, /Downloaded toolchains and workspace files were kept/);
    const codeLog = await readFile(log, 'utf8');
    assert.ok(codeLog.indexOf('--uninstall-extension vscjava.vscode-java-debug') < codeLog.indexOf('--uninstall-extension redhat.java'));
    state = JSON.parse(await readFile(join(hatchHome, 'config', 'languages.json'), 'utf8'));
    assert.deepEqual(state.enabled, ['javascript']);

    const removedAgain = run(['remove-lang', 'java'], environment);
    assert.equal(removedAgain.status, 0, removedAgain.stderr);
    assert.match(removedAgain.stdout, /already disabled/);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('rejects a missing workspace path', () => {
  const result = run([join(tmpdir(), 'hatch-folder-that-does-not-exist')], { HATCH_HOME: join(tmpdir(), 'unused-hatch-home') });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Folder does not exist/);
});

test('parses numbered and named language selections with JavaScript as the default', () => {
  const catalog = {
    defaults: ['javascript'],
    packs: {
      javascript: { name: 'JavaScript / TypeScript' },
      python: { name: 'Python' },
      java: { name: 'Java' },
    },
  };
  const prompt = languageSelectionPrompt(catalog);
  assert.match(prompt.text, /1\. JavaScript \/ TypeScript \(default\)/);
  assert.equal(prompt.defaultAnswer, '1');
  assert.deepEqual(parseLanguageSelection('', catalog), ['javascript']);
  assert.deepEqual(parseLanguageSelection('1,3', catalog), ['javascript', 'java']);
  assert.deepEqual(parseLanguageSelection('python javascript', catalog), ['javascript', 'python']);
  assert.deepEqual(parseLanguageSelection('none', catalog), []);
  assert.deepEqual(parseLanguageSelection('all', catalog), ['javascript', 'python', 'java']);
  assert.throws(() => parseLanguageSelection('9', catalog), /Unknown language selection/);
});

test('uses default language support when configuration has no interactive terminal', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-language-default-test-'));
  try {
    const hatchHome = join(temporary, 'hatch');
    const code = await fakeCode(temporary);
    const result = run(['configure-languages'], { HATCH_HOME: hatchHome, HATCH_CODE_BIN: code, HATCH_INSTALL_TERMINAL: '1' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /No interactive terminal detected; using defaults: javascript/);
    assert.deepEqual(JSON.parse(await readFile(join(hatchHome, 'config', 'languages.json'), 'utf8')), { enabled: ['javascript'] });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('configures an exact language set in one setup pass and removes deselected extensions', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-language-selection-test-'));
  try {
    const hatchHome = join(temporary, 'hatch');
    const code = await fakeCode(temporary);
    const log = join(temporary, 'code.log');
    const catalogPath = join(temporary, 'languages.json');
    await writeFile(catalogPath, JSON.stringify({
      defaults: ['first'],
      packs: {
        first: { name: 'First', extensions: ['publisher.first'], runtimeCommands: [['node']], runCommands: [], debugCommands: [] },
        second: { name: 'Second', extensions: ['publisher.second'], runtimeCommands: [['node']], runCommands: [], debugCommands: [] },
      },
    }));
    const environment = { HATCH_HOME: hatchHome, HATCH_CODE_BIN: code, FAKE_CODE_LOG: log };
    assert.equal(run(['catalog', pathToFileURL(catalogPath).href], environment).status, 0);
    let configured = run(['configure-languages', 'first,second'], environment);
    assert.equal(configured.status, 0, configured.stderr);
    assert.deepEqual(JSON.parse(await readFile(join(hatchHome, 'config', 'languages.json'), 'utf8')), { enabled: ['first', 'second'] });
    let invocation = await readFile(log, 'utf8');
    assert.equal((invocation.match(/--install-extension/g) || []).length, 4);
    assert.match(invocation, /--install-extension impleta\.vcr/);

    await writeFile(log, '');
    configured = run(['configure-languages', 'first'], environment);
    assert.equal(configured.status, 0, configured.stderr);
    invocation = await readFile(log, 'utf8');
    assert.match(invocation, /--uninstall-extension publisher\.second/);
    assert.deepEqual(JSON.parse(await readFile(join(hatchHome, 'config', 'languages.json'), 'utf8')), { enabled: ['first'] });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('reports versioned machine-readable language readiness without caller state', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-language-status-test-'));
  try {
    const environment = { HATCH_HOME: join(temporary, 'hatch') };
    const result = run(['language-status', 'javascript', '--json'], environment);
    assert.equal(result.status, 0, result.stderr);
    const status = JSON.parse(result.stdout);
    assert.equal(status.schemaVersion, 1);
    assert.equal(status.languages.length, 1);
    assert.equal(status.languages[0].id, 'javascript');
    assert.equal(status.languages[0].enabled, true);
    assert.equal(status.languages[0].runtimeReady, true);
    assert.equal(status.languages[0].runReady, true);
    assert.equal(status.languages[0].debugReady, true);
    assert.equal(JSON.stringify(status).includes('course'), false);

    const unknown = run(['language-status', 'not-a-language', '--json'], environment);
    assert.equal(unknown.status, 1);
    const failure = JSON.parse(unknown.stderr);
    assert.equal(failure.schemaVersion, 1);
    assert.equal(failure.error.code, 'LANGUAGE_STATUS_FAILED');
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('preserves an extension shared by another enabled language', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-shared-extension-test-'));
  try {
    const hatchHome = join(temporary, 'hatch');
    const code = await fakeCode(temporary);
    const log = join(temporary, 'code.log');
    await writeFile(log, '');
    const catalogPath = join(temporary, 'languages.json');
    await writeFile(catalogPath, JSON.stringify({
      defaults: ['first', 'second'],
      packs: {
        first: { name: 'First', extensions: ['publisher.shared'], runtimeCommands: [['node']] },
        second: { name: 'Second', extensions: ['publisher.shared'], runtimeCommands: [['node']] },
      },
    }));
    const environment = { HATCH_HOME: hatchHome, HATCH_CODE_BIN: code, FAKE_CODE_LOG: log };
    const configured = run(['catalog', pathToFileURL(catalogPath).href], environment);
    assert.equal(configured.status, 0, configured.stderr);
    const removed = run(['remove-lang', 'first'], environment);
    assert.equal(removed.status, 0, removed.stderr);
    assert.doesNotMatch(await readFile(log, 'utf8'), /--uninstall-extension publisher\.shared/);
    assert.deepEqual(JSON.parse(await readFile(join(hatchHome, 'config', 'languages.json'), 'utf8')), { enabled: ['second'] });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('includes required private extensions in run and debug readiness', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-extension-readiness-test-'));
  try {
    const hatchHome = join(temporary, 'hatch');
    const catalogPath = join(temporary, 'languages.json');
    await writeFile(catalogPath, JSON.stringify({
      defaults: ['sample'],
      packs: {
        sample: {
          name: 'Sample',
          extensions: ['publisher.runner', 'publisher.debugger'],
          runExtensions: ['publisher.runner'],
          debugExtensions: ['publisher.debugger'],
          runtimeCommands: [['node']],
        },
      },
    }));
    const environment = { HATCH_HOME: hatchHome };
    const configured = run(['catalog', pathToFileURL(catalogPath).href], environment);
    assert.equal(configured.status, 0, configured.stderr);
    let result = run(['language-status', 'sample', '--json'], environment);
    assert.equal(result.status, 0, result.stderr);
    let status = JSON.parse(result.stdout).languages[0];
    assert.equal(status.runtimeReady, true);
    assert.equal(status.runReady, false);
    assert.equal(status.debugReady, false);
    assert.deepEqual(status.missing.runExtensions, ['publisher.runner']);
    assert.deepEqual(status.missing.debugExtensions, ['publisher.debugger']);

    const extensions = join(hatchHome, 'vscode', 'extensions');
    await mkdir(join(extensions, 'publisher.runner-1.0.0'), { recursive: true });
    await mkdir(join(extensions, 'publisher.debugger-2.0.0-win32-x64'), { recursive: true });
    result = run(['language-status', 'sample', '--json'], environment);
    assert.equal(result.status, 0, result.stderr);
    status = JSON.parse(result.stdout).languages[0];
    assert.equal(status.runReady, true);
    assert.equal(status.debugReady, true);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('installs a local VSIX in the isolated Hatch extension directory', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-extension-test-'));
  try {
    const hatchHome = join(temporary, 'hatch home');
    const code = await fakeCode(temporary);
    const vsix = join(temporary, 'sample extension.vsix');
    const log = join(temporary, 'code.log');
    await writeFile(vsix, 'test VSIX');

    const result = run(['--install-extension', vsix], {
      HATCH_HOME: hatchHome,
      HATCH_CODE_BIN: code,
      FAKE_CODE_LOG: log,
    });
    assert.equal(result.status, 0, result.stderr);
    const invocation = await readFile(log, 'utf8');
    assert.match(invocation, /--install-extension/);
    assert.match(invocation, new RegExp(vsix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(invocation, new RegExp(join(hatchHome, 'vscode', 'extensions').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('downloads a remote VSIX and removes its temporary directory', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-extension-download-test-'));
  try {
    const downloaded = await downloadExtension('https://example.test/extension.vsix', {
      temporaryDirectory: temporary,
      fetchImplementation: async () => new Response('VSIX contents', {
        headers: { 'content-type': 'application/octet-stream' },
      }),
    });
    assert.equal(await readFile(downloaded.path, 'utf8'), 'VSIX contents');
    const downloadDirectory = dirname(downloaded.path);
    await downloaded.cleanup();
    await assert.rejects(stat(downloadDirectory), { code: 'ENOENT' });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('accepts HTTPS URLs alongside Marketplace IDs in extension configuration', () => {
  const configuration = {
    enabled: ['publisher.extension', 'https://example.test/extensions/extension.vsix'],
    disabled: ['publisher.disabled'],
  };
  assert.equal(validateExtensionConfiguration(configuration), configuration);
  assert.equal(isRemoteExtensionUrl('publisher.extension'), false);
  assert.equal(isRemoteExtensionUrl('https://example.test/extensions/extension.vsix'), true);
  assert.throws(() => isRemoteExtensionUrl('http://example.test/extension.vsix'), /must use HTTPS/);
  assert.throws(
    () => validateExtensionConfiguration({ enabled: [], disabled: ['https://example.test/extension.vsix'] }),
    /cannot appear in the disabled list/,
  );
});

test('rejects HTML extension download pages', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-extension-html-test-'));
  try {
    await assert.rejects(
      downloadExtension('https://github.com/owner/repo/blob/main/extension.vsix', {
        temporaryDirectory: temporary,
        fetchImplementation: async () => new Response('<html></html>', {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      }),
      /raw file or GitHub release download URL/,
    );
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('reports a pending Windows VS Code update instead of failing silently', { skip: process.platform !== 'win32' }, async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-code-update-test-'));
  try {
    const marker = join(temporary, 'Programs', 'Microsoft VS Code', 'updating_version');
    await mkdir(dirname(marker), { recursive: true });
    await writeFile(marker, 'pending-commit');
    const result = run([], {
      HATCH_HOME: join(temporary, 'hatch'),
      HATCH_CODE_BIN: '',
      LOCALAPPDATA: temporary,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Visual Studio Code is currently being updated/);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('installs a checksum-verified toolchain from an external catalog', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-toolchain-test-'));
  try {
    const hatchHome = join(temporary, 'hatch');
    const code = await fakeCode(temporary);
    const payload = join(temporary, 'payload');
    const executable = process.platform === 'win32' ? 'toy.cmd' : 'toy';
    await mkdir(join(payload, 'bin'), { recursive: true });
    await writeFile(join(payload, 'bin', executable), process.platform === 'win32' ? '@echo toy 1.0\r\n' : '#!/bin/sh\necho toy 1.0\n');
    if (process.platform !== 'win32') await chmod(join(payload, 'bin', executable), 0o755);
    const archive = join(temporary, 'toy.tar');
    const packed = spawnSync('tar', ['-cf', archive, '-C', payload, '.'], { encoding: 'utf8' });
    assert.equal(packed.status, 0, packed.stderr);
    const checksum = createHash('sha256').update(await readFile(archive)).digest('hex');
    const platform = `${process.platform}-${process.arch}`;
    const catalog = {
      defaults: [],
      packs: {
        toy: {
          name: 'Toy Language',
          extensions: [],
          runtimeCommands: [[executable]],
          runCommands: [[executable]],
          debugCommands: [[executable]],
          toolchain: {
            version: '1.0',
            artifacts: {
              [platform]: {
                url: pathToFileURL(archive).href,
                sha256: checksum,
                stripComponents: 0,
                executables: [`bin/${executable}`],
                binDirectories: ['bin'],
                environment: { TOY_HOME: '${toolchainRoot}' },
              },
            },
          },
        },
      },
    };
    const catalogPath = join(temporary, 'languages.json');
    await writeFile(catalogPath, JSON.stringify(catalog));
    const environment = { HATCH_HOME: hatchHome, HATCH_CODE_BIN: code };
    const configured = run(['catalog', pathToFileURL(catalogPath).href], environment);
    assert.equal(configured.status, 0, configured.stderr);
    const unselected = run(['configure-languages', 'none'], environment);
    assert.equal(unselected.status, 0, unselected.stderr);
    await assert.rejects(stat(join(hatchHome, 'toolchains')), { code: 'ENOENT' });
    const added = run(['add-lang', 'toy'], environment);
    assert.equal(added.status, 0, added.stderr);
    assert.match(added.stdout, /installed at/);
    const repeated = run(['add-lang', 'toy'], environment);
    assert.equal(repeated.status, 0, repeated.stderr);
    assert.doesNotMatch(repeated.stdout, /Downloading/);
    const manager = new LanguageManager({ hatchHome, localCatalogPath: catalogPath });
    const enabledEnvironment = await manager.environmentFor(['toy'], catalog);
    const disabledEnvironment = await manager.environmentFor([], catalog);
    const pathKey = Object.keys(enabledEnvironment).find(key => key.toLowerCase() === 'path');
    assert.ok(enabledEnvironment[pathKey].includes(join(hatchHome, 'toolchains')));
    assert.ok(!disabledEnvironment[pathKey].includes(join(hatchHome, 'toolchains')));
    const installed = join(hatchHome, 'toolchains', 'toy', '1.0', platform, 'bin', executable);
    assert.equal((await readFile(installed, 'utf8')).includes('toy 1.0'), true);
    const listed = run(['list-langs'], environment);
    assert.match(listed.stdout, /ENABLED\s+toy.*runtime ready, run ready, debug ready/);
    const removed = run(['remove-lang', 'toy'], environment);
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal((await readFile(installed, 'utf8')).includes('toy 1.0'), true);
    assert.deepEqual(JSON.parse(await readFile(join(hatchHome, 'config', 'languages.json'), 'utf8')), { enabled: [] });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('Windows installer configures private runtimes and a direct branded editor shortcut', { skip: process.platform !== 'win32' }, async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'hatch shortcut-')));
  try {
    const home = join(temporary, "student's Hatch home");
    const app = join(home, 'app');
    const settings = join(home, 'vscode', 'user-data', 'User', 'settings.json');
    const source = join(temporary, 'managed settings.json');
    const legacyLauncher = join(home, 'launch-hatch-code.vbs');
    const code = await fakeCode(temporary);
    const fakeCodeExe = join(temporary, 'Microsoft VS Code', 'Code.exe');
    const shortcutPs = join(home, 'launch-hatch-code.ps1');
    await mkdir(join(app, 'cli'), { recursive: true });
    await cp(resolve(here, '../lib'), join(app, 'cli', 'lib'), { recursive: true });
    await cp(join(repositoryRoot, 'vscode-profile'), join(app, 'vscode-profile'), { recursive: true });
    await mkdir(join(app, 'cli', 'bin'));
    await cp(cli, join(app, 'cli', 'bin', 'campus-code.js'));
    await writeFile(join(app, 'cli', 'package.json'), '{"type":"module"}');
    await writeFile(join(app, 'cli', 'branding.json'), JSON.stringify({
      productName: 'Campus Code', commandName: 'campus-code', settingsSource: source,
    }));
    await mkdir(dirname(settings), { recursive: true });
    await writeFile(settings, '{"editor.fontSize":16,"chat.disableAIFeatures":false,"terminal.integrated.env.windows":{"HATCH_TEST":"preserved"}}');
    await writeFile(source, '{"editor.fontSize":23}');
    await mkdir(join(home, 'config'));
    const catalogPath = join(app, 'vscode-profile', 'languages.json');
    const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
    const platform = 'win32-' + process.arch;
    const enabled = ['javascript', 'python', 'cpp', 'java'];
    const runtimes = {};
    for (const id of enabled) {
      const toolchain = catalog.packs[id].toolchain;
      const artifact = toolchain.artifacts['win32-x64'];
      toolchain.artifacts[platform] = artifact;
      const root = join(home, 'toolchains', id, toolchain.version, platform);
      for (const executable of artifact.executables) {
        const path = join(root, executable);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, '');
      }
      runtimes[id] = root;
    }
    await writeFile(catalogPath, JSON.stringify(catalog));
    await writeFile(join(home, 'config', 'languages.json'), JSON.stringify({ enabled }));
    await mkdir(dirname(fakeCodeExe));
    await writeFile(fakeCodeExe, '');
    await writeFile(shortcutPs, '');
    await writeFile(legacyLauncher, '');
    const setup = spawnSync(process.execPath, [join(app, 'cli', 'bin', 'campus-code.js'), 'setup'], {
      encoding: 'utf8', env: { ...process.env, HATCH_HOME: home, HATCH_CODE_BIN: code },
    });
    assert.equal(setup.status, 0, setup.stdout + setup.stderr);

    const script = `
$ErrorActionPreference = 'Stop'
$tokens = $null; $errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PWD 'scripts/bootstrap.ps1'), [ref]$tokens, [ref]$errors)
if ($errors) { throw ($errors | Out-String) }
$definition = $ast.Find({ param($item) $item -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $item.Name -eq 'New-HatchDesktopShortcut' }, $true)
Invoke-Expression $definition.Extent.Text
$HatchHome = $env:HATCH_TEST_HOME
$ProductName = 'Campus Code'
  $wait = $ast.Find({ param($item) $item -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $item.Name -eq 'Wait-HatchEditor' }, $true)
  Invoke-Expression $wait.Extent.Text
  $script:checks = 0
  $script:prompts = 0
  function Get-CimInstance {
    $script:checks++
    [pscustomobject]@{ CommandLine = 'Code.exe --user-data-dir "' + $HatchHome + '\\vscode\\user-data-other"' }
    if ($script:checks -eq 1) {
      [pscustomobject]@{ CommandLine = 'Code.exe --user-data-dir "' + $HatchHome + '\\vscode\\user-data"' }
    }
  }
  function Read-Host {
    $script:prompts++
    if ($script:prompts -gt 1) { return 'q' }
    return ''
  }
  Wait-HatchEditor
  if ($script:checks -ne 2 -or $script:prompts -ne 1) { throw 'Expected only the matching editor to trigger a prompt' }
$UserCodeBin = Join-Path (Split-Path -Parent $env:HATCH_TEST_CODE_EXE) 'bin'
$IconRelativePath = $null
New-HatchDesktopShortcut $env:HATCH_TEST_DESKTOP
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut((Join-Path $env:HATCH_TEST_DESKTOP 'Campus Code.lnk'))
if ($shortcut.TargetPath -ne $env:HATCH_TEST_CODE_EXE -or $shortcut.WindowStyle -ne 1) { throw 'Expected a direct VS Code shortcut' }
$expected = '--user-data-dir "{0}" --extensions-dir "{1}" --disable-extension github.copilot --disable-extension github.copilot-chat' -f (Join-Path $HatchHome 'vscode/user-data'), (Join-Path $HatchHome 'vscode/extensions')
if ($shortcut.Arguments -ne $expected.Replace('/', '\\')) { throw $shortcut.Arguments }
`;
    const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], {
      cwd: repositoryRoot,
      encoding: 'utf8',
      windowsHide: true,
      env: {
        ...process.env,
        HATCH_TEST_DESKTOP: temporary,
        HATCH_TEST_HOME: home,
        HATCH_TEST_CODE_EXE: fakeCodeExe,
      },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const refreshed = JSON.parse(await readFile(settings, 'utf8'));
    assert.equal(refreshed['editor.fontSize'], 23);
    assert.equal(refreshed['chat.disableAIFeatures'], true);
    assert.deepEqual(refreshed['debug.javascript.defaultRuntimeExecutable'], { 'pwa-node': join(runtimes.javascript, 'node.exe') });
    assert.equal(refreshed['python.defaultInterpreterPath'], join(runtimes.python, 'python.exe'));
    assert.equal(refreshed['C_Cpp.default.compilerPath'], join(runtimes.cpp, 'bin', 'g++.exe'));
    assert.equal(refreshed['java.jdt.ls.java.home'], runtimes.java);
    assert.deepEqual(refreshed['terminal.integrated.env.windows'], {
      HATCH_TEST: 'preserved',
      JAVA_HOME: runtimes.java,
      PATH: [runtimes.javascript, runtimes.python, join(runtimes.cpp, 'bin'), join(runtimes.java, 'bin'), '${env:PATH}'].join(';'),
    });
    await assert.rejects(stat(shortcutPs), { code: 'ENOENT' });
    await assert.rejects(stat(legacyLauncher), { code: 'ENOENT' });
    const removed = run(['remove-lang', 'javascript'], { HATCH_HOME: home, HATCH_CODE_BIN: code });
    assert.equal(removed.status, 0, removed.stderr);
    const withoutRuntime = JSON.parse(await readFile(settings, 'utf8'));
    assert.equal(withoutRuntime['debug.javascript.defaultRuntimeExecutable'], undefined);
    assert.equal(withoutRuntime['terminal.integrated.env.windows'].PATH,
      [join(runtimes.cpp, 'bin'), join(runtimes.java, 'bin'), runtimes.python, '${env:PATH}'].join(';'));
    assert.equal(withoutRuntime['terminal.integrated.env.windows'].HATCH_TEST, 'preserved');
    await stat(join(runtimes.javascript, 'node.exe'));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('Windows bootstrap reuses Node 18+ with npm and falls back for unsuitable installations', { skip: process.platform !== 'win32' }, () => {
  const script = `
$ErrorActionPreference = 'Stop'
$source = Get-Content -LiteralPath 'scripts/bootstrap.ps1' -Raw
$tokens = $null; $errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseInput($source, [ref]$tokens, [ref]$errors)
$definition = $ast.Find({ param($item) $item -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $item.Name -eq 'Install-UserNode' }, $true)
Invoke-Expression $definition.Extent.Text
function Get-Command { [pscustomobject]@{ Source = 'C:\\existing\\node.exe' } }
function Test-Path { param($LiteralPath) return $LiteralPath -eq 'C:\\existing\\npm.cmd' }
function C:\\existing\\node.exe { $global:LASTEXITCODE = 0; $script:TestVersion }
function C:\\existing\\npm.cmd { $global:LASTEXITCODE = $script:NpmExit; '10.0.0' }
function Invoke-WebRequest { throw 'DOWNLOAD_FALLBACK' }
foreach ($case in @(@('v24.19.0', 0, $true), @('v18.0.0', 0, $true), @('v20.0.0', 0, $true), @('v22.0.0', 0, $true), @('v25.0.0', 0, $true), @('v16.0.0', 0, $false), @('v24.0.0-rc.1', 0, $false), @('v24.19.0', 1, $false))) {
  $script:NodeHome = 'C:\\disposable\\runtime\\node'
  $script:TestVersion = $case[0]; $script:NpmExit = $case[1]
  $fallback = $false
  try { Install-UserNode } catch { if ($_.Exception.Message -ne 'DOWNLOAD_FALLBACK') { throw }; $fallback = $true }
  if ($fallback -eq $case[2]) { throw "Wrong runtime selection for $case" }
  if ($case[2] -and $NodeHome -ne 'C:\\existing') { throw 'Selected Node path was not retained' }
}
`;
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { cwd: repositoryRoot, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});


test('language runtime versions are independent of the Node running Hatch', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-runtime-version-'));
  try {
    const command = process.platform === 'win32' ? join(temporary, 'runtime.cmd') : join(temporary, 'runtime');
    const manager = new LanguageManager({ hatchHome: temporary });
    const pack = { runtimeCommands: [[command]], minimumCommandVersions: { [command]: '24.0.0' } };
    for (const [version, ready] of [['18.20.0', false], ['22.18.0', false], ['24.0.0', true], ['24.20.0', true], ['26.0.0', true], ['24.0.0-rc.1', false], ['garbage', false]]) {
      await writeFile(command, process.platform === 'win32' ? `@echo ${version}\r\n` : `#!/bin/sh\necho ${version}\n`);
      if (process.platform !== 'win32') await chmod(command, 0o755);
      assert.equal((await manager.capabilityStatus('javascript', pack)).runtimeReady, ready, version);
    }
    // The running Node must not make a missing PATH runtime appear ready.
    const pathKey = Object.keys(process.env).find(key => key.toLowerCase() === 'path');
    const savedPath = process.env[pathKey];
    try {
      process.env[pathKey] = temporary;
      assert.equal((await manager.capabilityStatus('javascript', { runtimeCommands: [['node']], minimumCommandVersions: { node: '24.0.0' } })).runtimeReady, false);
    } finally { process.env[pathKey] = savedPath; }
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test('Unix bootstrap accepts Node 18+ without downloading a language runtime', async t => {
  const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
  if (spawnSync(bash, ['--version']).status !== 0) return t.skip('Bash unavailable');
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-bootstrap-node-'));
  try {
    const source = (await readFile(join(repositoryRoot, 'scripts/bootstrap.sh'), 'utf8')).replace(/\r\n/g, '\n');
    const body = source.slice(source.indexOf('install_user_node() {'), source.indexOf('\ninstall_macos()'));
    const harness = join(temporary, 'test.sh');
    await writeFile(harness, `set -euo pipefail
root="$(cd "$1" && pwd)"
node_home="$root/private"
mkdir -p "$root/existing node"
printf '#!/bin/bash\\nprintf "%%s" "$TEST_NODE_VERSION"\\n' > "$root/existing node/node"
printf '#!/bin/bash\\nexit "$TEST_NPM_EXIT"\\n' > "$root/existing node/npm"
chmod +x "$root/existing node/node" "$root/existing node/npm"
export TEST_NPM_EXIT=0 PATH="$root/existing node:$PATH"
ensure_curl() { echo DOWNLOAD_FALLBACK; exit 42; }
${body}
for version in v18.0.0 v20.0.0 v22.0.0 v24.0.0 v26.0.0; do
  export TEST_NODE_VERSION="$version"
  node_bin=unset
  install_user_node
  test "$node_bin" = "$root/existing node"
  test ! -e "$node_home"
done
for version in v16.0.0 v24.0.0-rc.1 garbage; do
  export TEST_NODE_VERSION="$version"
  status=0
  (install_user_node) || status=$?
  test "$status" = 42
done
export TEST_NODE_VERSION=v24.0.0 TEST_NPM_EXIT=1
status=0
(install_user_node) || status=$?
test "$status" = 42
`);
    const result = spawnSync(bash, [harness.replace(/\\/g, '/'), temporary.replace(/\\/g, '/')], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});
