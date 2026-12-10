// VS Code settings are JSON with comments and trailing commas (JSONC).
export function parseSettings(source) {
  const withoutComments = source.replace(/^\uFEFF/, '').replace(
    /"(?:\\.|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    token => token.startsWith('"') ? token : token.replace(/[^\r\n]/g, ' '),
  );
  const json = withoutComments.replace(/"(?:\\.|[^"\\])*"|,(\s*[}\]])/g,
    (token, closing) => closing || token);
  const settings = JSON.parse(json);
  if (!settings || Array.isArray(settings) || typeof settings !== 'object') {
    throw new Error('Settings must be a JSON object.');
  }
  return settings;
}

const enforcedKeys = new Set([
  'telemetry.telemetryLevel', 'update.mode', 'extensions.ignoreRecommendations',
  'window.openFoldersInNewWindow', 'github.copilot.enable',
  'github.copilot.nextEditSuggestions.enabled', 'chat.agent.enabled',
  'chat.disableAIFeatures',
]);

export function mergeSettings(defaults, existing, managed) {
  const settings = { ...defaults, ...existing, ...managed };
  for (const key of enforcedKeys) {
    if (Object.hasOwn(defaults, key)) settings[key] = defaults[key];
  }
  return settings;
}
