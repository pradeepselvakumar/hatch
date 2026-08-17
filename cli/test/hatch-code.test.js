import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { prependPath } from '../lib/language-manager.js';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../bin/hatch-code.js');

async function fakeCode(directory) {
  const windows = process.platform === 'win32';
  const path = join(directory, windows ? 'code.cmd' : 'code');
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

test('preserves Windows Path casing when prepending toolchain directories', () => {
  const environment = { Path: 'C:\\Windows\\System32' };
  prependPath(environment, ['C:\\Hatch\\bin'], 'win32');
  assert.deepEqual(environment, { Path: 'C:\\Hatch\\bin;C:\\Windows\\System32' });
});

test('uses user-wide language state and opens arbitrary folders without modifying them', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'hatch-code-test-'));
  try {
    const hatchHome = join(temporary, 'hatch home');
    const code = await fakeCode(temporary);
    const environment = { HATCH_HOME: hatchHome, HATCH_CODE_BIN: code };

    const languages = run(['list-langs'], environment);
    assert.equal(languages.status, 0, languages.stderr);
    assert.match(languages.stdout, /ENABLED\s+javascript/);

    const workspace = join(temporary, 'lecture work');
    await mkdir(workspace);
    const log = join(temporary, 'code.log');
    const opened = run([workspace], { ...environment, FAKE_CODE_LOG: log });
    assert.equal(opened.status, 0, opened.stderr);
    assert.match(await readFile(log, 'utf8'), new RegExp(workspace.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await assert.rejects(readFile(join(workspace, '.devcontainer', 'devcontainer.json')));

    const added = run(['add-lang', 'java'], environment);
    assert.equal(added.status, 0, added.stderr);
    let state = JSON.parse(await readFile(join(hatchHome, 'config', 'languages.json'), 'utf8'));
    assert.deepEqual(state.enabled, ['java', 'javascript']);

    const removed = run(['remove-lang', 'java'], environment);
    assert.equal(removed.status, 0, removed.stderr);
    state = JSON.parse(await readFile(join(hatchHome, 'config', 'languages.json'), 'utf8'));
    assert.deepEqual(state.enabled, ['javascript']);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('rejects a missing workspace path', () => {
  const result = run([join(tmpdir(), 'hatch-folder-that-does-not-exist')], { HATCH_HOME: join(tmpdir(), 'unused-hatch-home') });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Folder does not exist/);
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
          runtimeCommands: [['hatch-command-that-does-not-exist']],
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
    const added = run(['add-lang', 'toy'], environment);
    assert.equal(added.status, 0, added.stderr);
    assert.match(added.stdout, /installed at/);
    const installed = join(hatchHome, 'toolchains', 'toy', '1.0', platform, 'bin', executable);
    assert.equal((await readFile(installed, 'utf8')).includes('toy 1.0'), true);
    const listed = run(['list-langs'], environment);
    assert.match(listed.stdout, /ENABLED\s+toy.*runtime ready/);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
