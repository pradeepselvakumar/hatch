import { readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { commandWorks } from './language-manager.js';

export function runtimeProfileSettings(manager, catalog, enabled, platform = process.platform) {
  const terminal = {};
  const settings = {};
  const bins = [];
  for (const id of enabled) {
    const pack = catalog.packs[id];
    if (!manager.managedEnvironment(id, pack)) {
      // The editor started from Finder may not see the Node selected by setup.
      if (platform !== 'win32' && id === 'javascript' &&
          commandWorks(process.execPath, process.env, pack.minimumCommandVersions?.node)) {
        bins.push(dirname(process.execPath));
        settings['debug.javascript.defaultRuntimeExecutable'] = { 'pwa-node': process.execPath };
      }
      continue;
    }
    if (id === 'cpp' && manager.macosCpp) {
      bins.push(manager.macosCpp.bin);
      continue;
    }
    const artifact = manager.platformArtifact(pack);
    const root = manager.installDirectory(id, pack);
    const executable = artifact.executables.find(item => {
      const name = basename(item).toLowerCase();
      return (id === 'javascript' && ['node', 'node.exe'].includes(name)) ||
        (id === 'python' && ['python', 'python3', 'python.exe'].includes(name)) ||
        (id === 'cpp' && ['g++', 'g++.exe'].includes(name));
    });
    bins.push(...artifact.binDirectories.map(item => join(root, item)));
    for (const [name, value] of Object.entries(artifact.environment || {})) {
      terminal[name] = value.replaceAll('${toolchainRoot}', root);
    }
    if (id === 'javascript' && executable) {
      settings['debug.javascript.defaultRuntimeExecutable'] = { 'pwa-node': join(root, executable) };
    }
    if (id === 'python' && executable) {
      settings['python.defaultInterpreterPath'] = join(root, executable);
    }
    if (id === 'cpp' && executable) {
      settings['C_Cpp.default.compilerPath'] = join(root, executable);
    }
    if (id === 'java' && terminal.JAVA_HOME) {
      settings['java.jdt.ls.java.home'] = terminal.JAVA_HOME;
    }
  }
  if (bins.length) terminal.PATH = [...new Set(bins), '${env:PATH}'].join(platform === 'win32' ? ';' : ':');
  const terminalPlatform = { win32: 'windows', darwin: 'osx', linux: 'linux' }[platform];
  if (Object.keys(terminal).length) settings['terminal.integrated.env.' + terminalPlatform] = terminal;
  return settings;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export async function mergeRuntimeProfileSettings(settings, next, statePath) {
  let previous = {};
  try {
    previous = JSON.parse(await readFile(statePath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const applied = {};
  for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (isObject(previous[key]) || isObject(next[key])) {
      if (settings[key] !== undefined && !isObject(settings[key])) continue;
      const values = { ...settings[key] };
      const owned = {};
      for (const [name, value] of Object.entries(previous[key] || {})) {
        if (values[name] === value) delete values[name];
      }
      for (const [name, value] of Object.entries(next[key] || {})) {
        if (Object.hasOwn(values, name)) continue;
        values[name] = value;
        owned[name] = value;
      }
      if (Object.keys(values).length) settings[key] = values;
      else delete settings[key];
      if (Object.keys(owned).length) applied[key] = owned;
    } else {
      if (settings[key] === previous[key]) delete settings[key];
      if (!Object.hasOwn(settings, key) && Object.hasOwn(next, key)) {
        settings[key] = next[key];
        applied[key] = next[key];
      }
    }
  }
  return applied;
}
