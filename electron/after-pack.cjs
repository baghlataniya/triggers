const fs = require('node:fs');
const path = require('node:path');

/**
 * Ensure desktop-agent/node_modules is always copied into resources/desktop-agent/node_modules
 * because electron-builder strips node_modules inside extraResources by default.
 */
exports.default = async function afterPack(context) {
  const srcModules = path.join(context.packager.projectDir, 'desktop-agent', 'node_modules');
  const destModules = path.join(context.appOutDir, 'resources', 'desktop-agent', 'node_modules');
  if (!fs.existsSync(srcModules)) {
    throw new Error(`Missing desktop-agent/node_modules at ${srcModules}. Run "npm --prefix desktop-agent install" first.`);
  }
  fs.mkdirSync(path.dirname(destModules), { recursive: true });
  fs.cpSync(srcModules, destModules, { recursive: true, force: true });
  console.log(`[afterPack] Bundled desktop-agent/node_modules -> ${destModules}`);
};
