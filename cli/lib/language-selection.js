export function languageSelectionPrompt(catalog) {
  const ids = Object.keys(catalog.packs);
  const defaults = new Set(catalog.defaults);
  const lines = ['Select language support (comma-separated numbers):', ''];
  ids.forEach((id, index) => {
    lines.push(`  ${index + 1}. ${catalog.packs[id].name}${defaults.has(id) ? ' (default)' : ''}`);
  });
  lines.push('', "Enter numbers or language IDs; use 'all' or 'none'.");
  return {
    text: lines.join('\n'),
    defaultAnswer: catalog.defaults.map(id => ids.indexOf(id) + 1).join(','),
  };
}

export function parseLanguageSelection(value, catalog) {
  const ids = Object.keys(catalog.packs);
  const input = value.trim();
  if (!input) return [...catalog.defaults];
  if (/^(none|0)$/i.test(input)) return [];
  if (/^all$/i.test(input)) return ids;

  const selected = new Set();
  for (const token of input.split(/[\s,]+/).filter(Boolean)) {
    const numeric = /^\d+$/.test(token);
    const id = numeric ? ids[Number(token) - 1] : token.toLowerCase();
    if (!id || !catalog.packs[id]) throw new Error(`Unknown language selection '${token}'. Use a listed number or language ID.`);
    selected.add(id);
  }
  return ids.filter(id => selected.has(id));
}
