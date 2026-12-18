import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export function extensionPlan(value) {
  const plan = { install: [], uninstall: [], disable: [], enable: [] };
  if (value === undefined) return plan;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a hatch.extensions object.');
  for (const [action, ids] of Object.entries(value)) {
    if (!Object.hasOwn(plan, action) || !Array.isArray(ids)) throw new Error('Invalid hatch.extensions action or list.');
    for (const entry of ids) {
      if (typeof entry !== 'string' || !/^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/i.test(entry) || /\.vsix$/i.test(entry)) {
        throw new Error('Expected a Marketplace publisher.extension ID in hatch.extensions.');
      }
      const id = entry.toLowerCase();
      if (id === 'impleta.vcr' && ['disable', 'uninstall'].includes(action)) continue;
      if (['github.copilot', 'github.copilot-chat'].includes(id) && ['install', 'enable'].includes(action)) continue;
      if (!plan[action].includes(id)) plan[action].push(id);
    }
  }
  if (plan.uninstall.some(id => plan.install.includes(id) || plan.enable.includes(id)) ||
      plan.disable.some(id => plan.enable.includes(id) || plan.install.includes(id))) {
    throw new Error('Conflicting hatch.extensions actions.');
  }
  return plan;
}

export function applyExtensionRules(settings, plan) {
  delete settings['hatch.extensions'];
  if (!plan.disable.length && !plan.enable.length) return;
  const existing = settings['extensions.allowed'];
  const rules = existing && typeof existing === 'object' && !Array.isArray(existing)
    ? { ...existing } : { '*': true };
  for (const key of Object.keys(rules)) {
    if (plan.disable.includes(key.toLowerCase()) || plan.enable.includes(key.toLowerCase())) delete rules[key];
  }
  for (const id of plan.disable) rules[id] = false;
  for (const id of plan.enable) rules[id] = true;
  settings['extensions.allowed'] = rules;
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
}

export async function reconcileExtensions(home, profile, plan, execute) {
  if (!plan.install.length && !plan.uninstall.length) return;
  const entries = await readJson(join(home, 'vscode', 'extensions', 'extensions.json'), []);
  const installed = new Set(entries.map(entry => entry.identifier.id.toLowerCase()));
  const required = new Set();
  if (plan.uninstall.length) {
    const config = await readJson(join(home, 'config', 'catalog.json'), {});
    const url = process.env.HATCH_LANGUAGE_CATALOG_URL || config.url;
    const cache = url && await readJson(join(home, 'cache', 'languages.json'));
    if (url && cache.url !== url) throw new Error('Missing current language catalog cache.');
    const catalog = url ? cache.catalog : await readJson(join(profile, 'languages.json'));
    const { enabled } = await readJson(join(home, 'config', 'languages.json'), { enabled: catalog.defaults });
    for (const language of enabled) {
      for (const id of catalog.packs[language]?.extensions ?? []) required.add(id.toLowerCase());
    }
  }
  for (const action of ['install', 'uninstall']) {
    for (const id of plan[action]) {
      if (action === 'install' && installed.has(id)) continue;
      if (action === 'uninstall' && (!installed.has(id) || required.has(id))) continue;
      try {
        await execute(action, id);
      } catch (error) {
        console.warn(`Could not ${action} ${id}: ${error.message}`);
      }
    }
  }
}
