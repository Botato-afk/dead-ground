// Starts the game's Electron app from the repo root with extra command-line flags, in a clean
// environment: some hosts (e.g. VS Code extension terminals) set ELECTRON_RUN_AS_NODE, which would
// make Electron behave like plain Node.
const { spawn } = require('child_process');
const electron = require('electron');
const path = require('path');

module.exports = function launch(args, opts = {}) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return spawn(electron, ['.', ...args], { env, cwd: path.join(__dirname, '..'), ...opts });
};
