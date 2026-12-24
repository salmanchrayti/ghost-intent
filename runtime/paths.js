"use strict";

const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

function getDataDirectory(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.GHOST_INTENT_HOME) return path.resolve(env.GHOST_INTENT_HOME);
  if (platform === "win32") {
    return path.join(env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "GhostIntent");
  }
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "GhostIntent");
  return path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "ghost-intent");
}

function ensureDataDirectory(options = {}) {
  const directory = options.directory || getDataDirectory(options.env, options.platform, options.home);
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

function getDatabasePath(options = {}) {
  return path.join(ensureDataDirectory(options), "ghost-intent.sqlite");
}

module.exports = { getDataDirectory, ensureDataDirectory, getDatabasePath };
