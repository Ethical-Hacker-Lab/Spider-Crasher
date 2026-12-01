// config.js
const path = require("path");

const CONFIG = {
  DEVELOPER: "Shayan Javaid",
  CONTACT: "telegram: @blackhathacker75",
  BANNER_NAME: "SPIDER CRASHER",
  BANNER_TAGLINE: "CRASHER",

  BOT_NUMBER: "923128926259",
  OWNER_ID: ["923285322873@s.whatsapp.net"],

  PAIRING: false,

  BASE_DIR: __dirname,
  SESSIONS_DIR: path.join(__dirname, "sessions"),
  SESSIONS_FILE: path.join(__dirname, "sessions", "active_sessions.json"),
  ADMIN_FILE: path.join(__dirname, "admin.json"),
  PREMIUM_FILE: path.join(__dirname, "premium.json"),
  COOLDOWN_FILE: path.join(__dirname, "cooldown.json"),
  LOCKS_FILE: path.join(__dirname, "locks.json"),

  DEFAULT_COOLDOWN_MS: 5000,
  MAX_BUG_INTENSITY: 500,
  BUG_THROTTLE_MS: 50,
  MAX_BOTS: 12,

  PREFIXES: [".", "!", "#", "/"],
  FREE_COMMANDS: ["helloshayan", "menu", "help", "start", "latency", "ping", "uptime", "runtime", "info", "about"],

  STEALTH: true,
  STEALTH_PURGE: false,

  SILENCE_INTERVAL_MIN: 3,
  SILENCE_MUTE_MS: 31536000000,
  DEFAULT_LOCK_MIN: 60,

  GHOST_POOL: [
    "971500000010", "971500000011", "971500000012", "971500000013",
    "971500000014", "14155552672", "447400000001", "61400000001",
    "6280000000001", "6281234567891", "6281111111111", "6282222222222",
  ],

  HARD_CONCURRENCY: { 1: 6, 2: 12, 3: 22 },
  HARD_SCALE: { 1: 0.4, 2: 1, 3: 2.2 },

  APOC_SCALE: { 1: 0.25, 2: 0.45, 3: 0.75, 4: 1 },
  APOC_LANES: { 1: 6, 2: 12, 3: 20, 4: 28 },
  APOC_SOCKETS: { 1: 2, 2: 4, 3: 8, 4: 10 },
  APOC_DOC_MB: { 1: 2, 2: 3, 3: 5, 4: 8 },
  APOC_REACT_MULT: { 1: 2, 2: 2, 3: 3, 4: 3 },
  APOC_MAX_MS: 1800000,
  APOC_IMG_SIZE: 320,
  APOC_KEY_CAP: 6000,

  NUKE_CONCURRENCY: { 1: 10, 2: 18, 3: 26 },
  NUKE_YIELD: { 1: 0.25, 2: 0.55, 3: 1 },
  NUKE_MAX_MS: 1200000,
  NUKE_TEXT: 65000,
  NUKE_VCARD: 60000,
  NUKE_THUMB: 150000,

  BOMB_TEXT: 64000,
  BOMB_VCARD: 60000,
  BOMB_THUMB: 300000,
  BOMB_CONC: 3,
  BOMB_IMG_SIZE: 900,

  RAM_PASSES: 2,
  RAM_MAX_PASSES: 5,
  RAM_MAX_MS: 600000,
  RAM_THUMB: 400000,
  RAM_NEST_SEED: 64000,
  RAM_VCARD_NAME: 40000,
  RAM_VCARD_TELS: 300,
  RAM_DOC_MB: 10,

  DOOM_ROUNDS: 4,
  DOOM_MAX_ROUNDS: 8,
  DOOM_MAX_MS: 1200000,
  DOOM_DOC_MB: 6,

  JAM_DOC_MB: 50,
  JAM_IMG_MB: 2.4,
  JAM_MAX_MS: 3600000,
  JAM_CONC: 3,
};

module.exports = CONFIG;
