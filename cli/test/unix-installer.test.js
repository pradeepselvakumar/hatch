import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createTarball, createUnixInstaller, downloadBase } from '../../release/unix-release.mjs';

test('release download location is an HTTPS directory', () => {
  assert.equal(downloadBase('https://example.test/a b/'), 'https://example.test/a%20b');
  for (const url of ['http://example.test', 'https://user@example.test/', 'https://example.test/?key=value']) {
    assert.throws(() => downloadBase(url));
  }
});

test('Unix installer selects and verifies the archive, preserves stdin and cleans up', async t => {
  const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
  if (spawnSync(bash, ['--version']).status !== 0) return t.skip('Bash unavailable');
  const root = await mkdtemp(join(tmpdir(), 'unix install '));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'temp'));
  await mkdir(join(root, 'Desktop'));
  const files = ['cli/branding.json', 'cli/bin/demo.js', 'vscode-profile/settings.json', 'scripts/bootstrap.sh'];
  for (const name of files) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), '{}');
  }
  for (const os of ['macOS', 'Linux']) {
    await writeFile(join(root, 'scripts/bootstrap.sh'), `
      read -r choice
      compgen -G "$TMPDIR/hatch-log.*/Demo-Install-*.log" >/dev/null || exit 81
      if [[ -z "$MODE" ]] && compgen -G "$HOME/Desktop/*.log" >/dev/null; then exit 82; fi
      echo "BOOT ${os} $choice"
      if [[ $MODE == partial ]]; then echo partial >&5; fi
      exit "$STUB_EXIT"
    `);
    await createTarball(root, files.map(name => join(root, name)), new Set(['scripts/bootstrap.sh']),
      join(root, 'Demo-' + os + '.tar.gz'));
  }
  await createUnixInstaller(root, 'Demo', "Student's $HOME", 'demo', 'https://example.test/releases');
  const script = await readFile(join(root, 'Demo-install.sh'), 'utf8');
  assert.ok(!script.includes('\r'));
  const harness = `
    export HOME="$PWD" TMPDIR="$PWD/temp" HATCH_HOME="$PWD/isolated"
    xdg-user-dir() { echo "$HOME/Desktop"; }
    export -f xdg-user-dir
    uname() { if [[ "$1" == -s ]]; then echo "$TEST_OS"; else echo arm64; fi; }
    curl() {
      [[ "$1" == -q && "$3" == --proto && "$4" == =https && "$5" == --proto-redir && "$6" == =https ]] || return 1
      [[ "$9" == https://example.test/releases/Demo-*.tar.gz ]] || return 1
      case "$MODE" in
        broken) return 22 ;;
        corrupt) echo corrupt > "$8" ;;
        *) cp "$(basename "$9")" "$8" ;;
      esac
    }
    export -f uname curl
    /bin/bash -c "$(cat Demo-install.sh)" installer "$@"
  `;
  const run = (os, mode = '', input = 'y\nall\n', args = []) => spawnSync(bash, ['-c', harness, 'test', ...args], {
    cwd: root, input, encoding: 'utf8',
    env: { ...process.env, TEST_OS: os, MODE: mode, STUB_EXIT: mode === 'fail' ? '7' : '0' },
  });
  for (const [os, platform] of [['Darwin', 'macOS'], ['Linux', 'Linux']]) {
    const result = run(os);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(result.stdout.includes('BOOT ' + platform + ' all'), result.stdout);
    assert.doesNotMatch(result.stdout, /demo doctor/);
    assert.doesNotMatch(result.stdout, /email the installation log to your instructor/);
    assert.ok(result.stdout.includes("Student's $HOME"));
    const verify = run(os, '', '', ['--verify-only']);
    assert.equal(verify.status, 0, verify.stderr);
    assert.doesNotMatch(verify.stdout, /BOOT/);
  }
  assert.match(run('Linux', '', 'n\n').stdout, /Cancelled/);
  assert.deepEqual(await readdir(join(root, 'Desktop')), []);
  const partial = run('Darwin', 'partial');
  assert.equal(partial.status, 0);
  assert.match(partial.stdout, /email the installation log to your instructor/);
  assert.match(run('Linux', 'broken').stderr, /Could not download/);
  assert.match(run('Linux', 'corrupt').stderr, /SHA-256 verification failed/);
  assert.match(run('Other').stderr, /requires macOS or Linux/);
  const failure = run('Linux', 'fail');
  assert.equal(failure.status, 7);
  assert.match(failure.stdout, /email the installation log to your instructor/);
  const logs = await readdir(join(root, 'Desktop'));
  assert.equal(logs.length, 5);
  for (const file of logs) assert.match(file, /^Demo-Install-.*\.log$/);
  const contents = await Promise.all(logs.map(file => readFile(join(root, 'Desktop', file), 'utf8')));
  assert.ok(contents.some(log => log.includes('BOOT Linux all') && log.includes('Installer exit code: 7')));
  assert.ok(contents.some(log => log.includes('SHA-256 verification failed')));
  assert.deepEqual(await readdir(join(root, 'temp')), []);
});
