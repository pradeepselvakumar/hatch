import { createHash } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

// Write POSIX tar records directly so Windows builders need no external tar
// and host permissions never determine whether a Unix launcher is executable.
function header(name, size, mode, type) {
  const block = Buffer.alloc(512);
  const octal = (offset, width, value) => {
    const digits = value.toString(8);
    if (digits.length >= width) throw new Error('Tar field exceeds its size limit');
    block.write(digits.padStart(width - 1, '0'), offset);
  };
  block.write(name, 0, 100);
  octal(100, 8, mode);
  octal(108, 8, 0);
  octal(116, 8, 0);
  octal(124, 12, size);
  octal(136, 12, 0);
  block.fill(32, 148, 156);
  block.write(type, 156);
  block.write('ustar', 257);
  block.write('00', 263);
  block.write(block.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0') + '\0 ', 148);
  return block;
}

export async function createTarball(root, files, executables, output) {
  const parts = [];
  function append(name, bytes, mode, type) {
    parts.push(header(name, bytes.length, mode, type), bytes, Buffer.alloc((512 - bytes.length % 512) % 512));
  }
  for (const file of files) {
    const name = relative(root, file).split(sep).join('/');
    const long = Buffer.byteLength(name) > 100;
    if (long) {
      // POSIX extended path records count their own decimal length in bytes.
      const field = ' path=' + name + '\n';
      let length = Buffer.byteLength(field) + 1;
      while (length !== Buffer.byteLength(length + field)) length = Buffer.byteLength(length + field);
      append('PaxHeader', Buffer.from(length + field), 0o644, 'x');
    }
    append(long ? 'PaxFile' : name, await readFile(file), executables.has(name) ? 0o755 : 0o644, '0');
  }
  parts.push(Buffer.alloc(1024));
  await writeFile(output, gzipSync(Buffer.concat(parts)));
}

export function downloadBase(value) {
  if (value === undefined) return '';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || /[?#]/.test(value)) {
    throw new Error('--download-base-url requires an HTTPS directory URL without credentials, query or fragment.');
  }
  return url.href.replace(/\/+$/, '');
}

export async function createUnixInstaller(dist, prefix, product, command, base) {
  const fields = { PRODUCT: product, COMMAND: command, PREFIX: prefix };
  for (const platform of ['macOS', 'Linux']) {
    const name = prefix + '-' + platform + '.tar.gz';
    const bytes = await readFile(join(dist, name));
    fields[platform + '_FILE'] = name;
    fields[platform + '_URL'] = base ? base + '/' + encodeURIComponent(name) : '';
    fields[platform + '_SHA'] = createHash('sha256').update(bytes).digest('hex');
  }
  const logger = await readFile(new URL('../scripts/install-log.sh', import.meta.url), 'utf8');
  const template = (await readFile(new URL('./install-unix.sh.template', import.meta.url), 'utf8'))
    .replace('# INSTALL_LOG_FUNCTIONS', () => logger);
  const script = template.replace(/\r\n/g, '\n').replace(/@([a-zA-Z_]+)@/g, (_, key) =>
    "'" + fields[key].replaceAll("'", "'\\''") + "'");
  const path = join(dist, prefix + '-install.sh');
  await writeFile(path, script);
  await chmod(path, 0o755);
  console.log('Created ' + path);
}
