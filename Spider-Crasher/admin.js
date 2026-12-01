// admin.js
const fs = require('fs-extra');
const chalk = require('chalk');
const config = require('./config');
const { loadJSON, saveJSON, ensureDir } = require('./utils');
const path = require('path');

ensureDir(config.SESSIONS_DIR);
const premiumFile = config.PREMIUM_FILE;
const adminFile = config.ADMIN_FILE;
const cooldownFile = config.COOLDOWN_FILE;

let premiumUsers = loadJSON(premiumFile, []);
let adminUsers = loadJSON(adminFile, []);
let cooldownData = loadJSON(cooldownFile, { time: 30000, users: {} });

const commands = {
  help: () => {
    console.log(chalk.cyan(`
╭─[ CIKIDAW ADMIN CLI ]
│
│ USAGE: node admin.js <command> [args]
│
╰─ COMMANDS:
  ${chalk.bold('list')}                List active sessions, admins, and premium users.
  ${chalk.bold('addadmin')} <number>   Add a user ID to the admin list.
  ${chalk.bold('deladmin')} <number>   Remove a user ID from the admin list.
  ${chalk.bold('addprem')} <id> <days> Add/Extend premium user.
  ${chalk.bold('delprem')} <id>        Remove premium user.
  ${chalk.bold('setcd')} <time>       Set global cooldown (e.g., 5m, 10s, 1h).
  ${chalk.bold('reset')}               Reset premium and admin lists.
  ${chalk.bold('export')}              Backup all JSON configs.
    `));
  },

  list: () => {
    const sessions = loadJSON(config.SESSIONS_FILE, []);
    console.log(chalk.green(`\n📋 Active Sessions: ${sessions.length}`));
    sessions.forEach(s => console.log(`  • ${s}`));

    console.log(chalk.green(`\n👑 Admins: ${adminUsers.length}`));
    adminUsers.forEach(a => console.log(`  • ${a}`));

    console.log(chalk.green(`\n💎 Premium Users: ${premiumUsers.length}`));
    premiumUsers.forEach(p => console.log(`  • ${p.id} (Expires: ${new Date(p.expiresAt).toLocaleDateString()})`));
  },

  addadmin: (id) => {
    if (!id) return console.log(chalk.red("Usage: node admin.js addadmin <numeric_id>"));
    const uid = parseInt(id);
    if (adminUsers.some(u => u.toString() === uid.toString())) {
      return console.log(chalk.yellow("User is already an admin."));
    }
    adminUsers.push(uid);
    saveJSON(adminFile, adminUsers);
    console.log(chalk.green(`✅ Admin ${uid} added.`));
  },

  deladmin: (id) => {
    if (!id) return console.log(chalk.red("Usage: node admin.js deladmin <numeric_id>"));
    const uid = parseInt(id);
    adminUsers = adminUsers.filter(u => u.toString() !== uid.toString());
    saveJSON(adminFile, adminUsers);
    console.log(chalk.green(`✅ Admin ${uid} removed.`));
  },

  addprem: (id, days) => {
    if (!id) return console.log(chalk.red("Usage: node admin.js addprem <numeric_id> <days>"));
    const uid = parseInt(id);
    const duration = parseInt(days) || 30;
    const expiration = new Date(Date.now() + duration * 24 * 60 * 60 * 1000).toISOString();

    const existing = premiumUsers.find(u => u.id.toString() === uid.toString());
    if (existing) {
      existing.expiresAt = expiration;
    } else {
      premiumUsers.push({ id: uid, expiresAt: expiration });
    }
    saveJSON(premiumFile, premiumUsers);
    console.log(chalk.green(`✅ Premium added for ${uid} until ${new Date(expiration).toLocaleDateString()}.`));
  },

  delprem: (id) => {
    if (!id) return console.log(chalk.red("Usage: node admin.js delprem <numeric_id>"));
    const uid = parseInt(id);
    premiumUsers = premiumUsers.filter(u => u.id.toString() !== uid.toString());
    saveJSON(premiumFile, premiumUsers);
    console.log(chalk.green(`✅ Premium removed for ${uid}.`));
  },

  setcd: (timeStr) => {
    if (!timeStr) return console.log(chalk.red("Usage: node admin.js setcd <time> (e.g., 5m, 10s)"));
    const match = timeStr.match(/(\d+)([smh])/);
    if (!match) return console.log(chalk.red("Invalid time format. Use: 5m, 10s, 1h"));

    const val = parseInt(match[1]);
    const unit = match[2];
    cooldownData.time = unit === 's' ? val * 1000 : unit === 'm' ? val * 60 * 1000 : val * 60 * 60 * 1000;
    saveJSON(cooldownFile, cooldownData);
    console.log(chalk.green(`✅ Cooldown set to ${val}${unit}.`));
  },

  reset: () => {
    adminUsers = [];
    premiumUsers = [];
    saveJSON(adminFile, adminUsers);
    saveJSON(premiumFile, premiumUsers);
    console.log(chalk.green("✅ Admins and Premiums reset."));
  },

  export: () => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = './backup';
    ensureDir(backupDir);

    const backup = {
      premiumUsers,
      adminUsers,
      cooldownData,
      exportedAt: new Date().toISOString()
    };

    const backupFile = path.join(backupDir, `backup_${timestamp}.json`);
    saveJSON(backupFile, backup);
    console.log(chalk.green(`✅ Backup exported to ${backupFile}`));
  }
};

const args = process.argv.slice(2);
const command = args[0];
const params = args.slice(1);

if (!command || command === 'help') {
  commands.help();
} else if (commands[command]) {
  commands[command](...params);
} else {
  console.log(chalk.red(`Unknown command: ${command}. Run 'node admin.js help'`));
}
