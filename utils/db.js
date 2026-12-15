const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.BRAINBOT_DATA_DIR
  ? path.resolve(process.env.BRAINBOT_DATA_DIR)
  : path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'brainbot.sqlite');

const BOOST_DURATION_HOURS = 24;

let dbInstance = null;

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function ensureCooldownsSchema() {
  const cols = dbInstance.prepare("PRAGMA table_info(cooldowns)").all();
  const hasGuildId = cols.some(c => c.name === 'guild_id');
  if (!hasGuildId) {
    // Les cooldowns sont des données transitoires (non critiques) :
    // on peut recréer la table sans risque pour passer au schéma multi-serveur.
    dbInstance.exec('DROP TABLE IF EXISTS cooldowns');
    dbInstance.exec(`
      CREATE TABLE cooldowns (
        guild_id TEXT,
        user_id TEXT,
        command_type TEXT,
        expires_at INTEGER,
        PRIMARY KEY (guild_id, user_id, command_type)
      );
    `);
  }
}

function getDb() {
  if (dbInstance) return dbInstance;
  ensureDataDir();
  dbInstance = new DatabaseSync(DB_PATH);

  // Create tables
  dbInstance.exec(`
    CREATE TABLE IF NOT EXISTS config (
      guild_id TEXT PRIMARY KEY,
      sell_channel TEXT,
      buy_channel TEXT,
      sell_cooldown INTEGER DEFAULT 5,
      buy_cooldown INTEGER DEFAULT 5,
      bypass_roles TEXT DEFAULT '[]',
      mm_roles TEXT DEFAULT '[]',
      staff_roles TEXT DEFAULT '[]',
      embed_color TEXT DEFAULT '#3498db'
    );

    CREATE TABLE IF NOT EXISTS ads (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      user_id TEXT NOT NULL,
      guild_id TEXT,
      message_id TEXT,
      channel_id TEXT,
      item_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      min_price TEXT NOT NULL,
      max_price TEXT NOT NULL,
      payment TEXT NOT NULL,
      middleman TEXT NOT NULL,
      description TEXT,
      image_url TEXT,
      boosted_until INTEGER,
      status TEXT NOT NULL DEFAULT 'OPEN',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS cooldowns (
      guild_id TEXT,
      user_id TEXT,
      command_type TEXT,
      expires_at INTEGER,
      PRIMARY KEY (guild_id, user_id, command_type)
    );

    CREATE TABLE IF NOT EXISTS guild_members (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      reputation INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS trade_sessions (
      channel_id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      creator_id TEXT NOT NULL,
      partner_id TEXT NOT NULL,
      confirmations TEXT NOT NULL DEFAULT '[]'
    );
  `);

  // Migrations douces pour les bases existantes créées avant ces ajouts
  const softMigrations = [
    `ALTER TABLE ads ADD COLUMN guild_id TEXT`,
    `ALTER TABLE ads ADD COLUMN boosted_until INTEGER`,
    `ALTER TABLE config ADD COLUMN staff_roles TEXT DEFAULT '[]'`,
    `ALTER TABLE ads ADD COLUMN status TEXT NOT NULL DEFAULT 'OPEN'`
  ];
  for (const sql of softMigrations) {
    try {
      dbInstance.exec(sql);
    } catch (err) {
      // La colonne existe déjà : on ignore l'erreur "duplicate column name"
    }
  }

  ensureCooldownsSchema();

  return dbInstance;
}

// Config functions
function getConfig(guildId) {
  const db = getDb();
  const stmt = db.prepare('SELECT * FROM config WHERE guild_id = ?');
  const row = stmt.get(guildId);
  if (!row) {
    return {
      guild_id: guildId,
      sell_channel: null,
      buy_channel: null,
      sell_cooldown: 5,
      buy_cooldown: 5,
      bypass_roles: [],
      mm_roles: [],
      staff_roles: [],
      embed_color: '#3498db'
    };
  }
  return {
    ...row,
    bypass_roles: JSON.parse(row.bypass_roles),
    mm_roles: JSON.parse(row.mm_roles),
    staff_roles: JSON.parse(row.staff_roles || '[]')
  };
}

function saveConfig(guildId, config) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO config (guild_id, sell_channel, buy_channel, sell_cooldown, buy_cooldown, bypass_roles, mm_roles, staff_roles, embed_color)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET
      sell_channel = excluded.sell_channel,
      buy_channel = excluded.buy_channel,
      sell_cooldown = excluded.sell_cooldown,
      buy_cooldown = excluded.buy_cooldown,
      bypass_roles = excluded.bypass_roles,
      mm_roles = excluded.mm_roles,
      staff_roles = excluded.staff_roles,
      embed_color = excluded.embed_color
  `);
  stmt.run(
    guildId,
    config.sell_channel || null,
    config.buy_channel || null,
    config.sell_cooldown,
    config.buy_cooldown,
    JSON.stringify(config.bypass_roles || []),
    JSON.stringify(config.mm_roles || []),
    JSON.stringify(config.staff_roles || []),
    config.embed_color || '#3498db'
  );
}

// Ads functions
// L'ID est désormais numéroté PAR SERVEUR (chaque serveur a son propre SELL-0001, SELL-0002...)
function generateAdId(type, guildId) {
  const db = getDb();
  const prefix = type === 'SELL' ? 'SELL-' : 'BUY-';
  const stmt = db.prepare('SELECT COUNT(*) as count FROM ads WHERE type = ? AND guild_id = ?');
  const count = stmt.get(type, guildId).count;
  const num = (count + 1).toString().padStart(4, '0');
  return prefix + num;
}

function createAd(data) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO ads (id, type, user_id, guild_id, message_id, channel_id, item_name, quantity, min_price, max_price, payment, middleman, description, image_url, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    data.id,
    data.type,
    data.user_id,
    data.guild_id || null,
    data.message_id || null,
    data.channel_id || null,
    data.item_name,
    data.quantity,
    data.min_price,
    data.max_price,
    data.payment,
    data.middleman,
    data.description || null,
    data.image_url || null,
    data.status || 'OPEN'
  );
}

function updateAdMessage(id, messageId, channelId) {
  const db = getDb();
  const stmt = db.prepare('UPDATE ads SET message_id = ?, channel_id = ? WHERE id = ?');
  stmt.run(messageId, channelId, id);
}

function getAd(id) {
  const db = getDb();
  const stmt = db.prepare('SELECT * FROM ads WHERE id = ?');
  return stmt.get(id);
}

// Récupère les offres les plus récentes d'un serveur, boostées en premier
function getRecentAds(guildId, type = 'ALL', limit = 10) {
  const db = getDb();
  const now = Date.now();
  const rows = type === 'ALL'
    ? db.prepare("SELECT * FROM ads WHERE guild_id = ? AND status = 'OPEN' ORDER BY CASE WHEN boosted_until > ? THEN 0 ELSE 1 END, created_at DESC LIMIT ?").all(guildId, now, limit)
    : db.prepare("SELECT * FROM ads WHERE guild_id = ? AND type = ? AND status = 'OPEN' ORDER BY CASE WHEN boosted_until > ? THEN 0 ELSE 1 END, created_at DESC LIMIT ?").all(guildId, type, now, limit);
  return rows;
}

function getOpenAdsByUser(guildId, userId) {
  return getDb().prepare("SELECT * FROM ads WHERE guild_id = ? AND user_id = ? AND status = 'OPEN' ORDER BY created_at DESC").all(guildId, userId);
}

function closeAd(id) {
  return getDb().prepare("UPDATE ads SET status = 'CLOSED' WHERE id = ? AND status = 'OPEN'").run(id).changes > 0;
}

function setAdBoost(id) {
  const db = getDb();
  const ad = getAd(id);
  if (!ad || ad.status !== 'OPEN') return { error: 'closed' };

  const now = Date.now();
  const cooldown = db.prepare("SELECT expires_at FROM cooldowns WHERE guild_id = ? AND user_id = ? AND command_type = 'BOOST'").get(ad.guild_id, ad.user_id);
  if (cooldown && cooldown.expires_at > now) {
    return { error: 'cooldown', remaining: cooldown.expires_at - now };
  }

  const expiresAt = now + 24 * 60 * 60 * 1000;
  db.prepare('UPDATE ads SET boosted_until = ? WHERE id = ?').run(expiresAt, id);
  db.prepare(`
    INSERT INTO cooldowns (guild_id, user_id, command_type, expires_at)
    VALUES (?, ?, 'BOOST', ?)
    ON CONFLICT(guild_id, user_id, command_type) DO UPDATE SET expires_at = excluded.expires_at
  `).run(ad.guild_id, ad.user_id, now + 6 * 60 * 60 * 1000);
  return { expiresAt };
}

function isAdBoosted(ad) {
  return Number(ad.boosted_until) > Date.now();
}

function checkCooldown(guildId, userId, commandType, cooldownMinutes, memberRoles = [], bypassRoles = []) {
  if (memberRoles.some(role => bypassRoles.includes(role))) return { onCooldown: false, remaining: 0 };
  const now = Date.now();
  const row = getDb().prepare('SELECT expires_at FROM cooldowns WHERE guild_id = ? AND user_id = ? AND command_type = ?').get(guildId, userId, commandType);
  if (row && row.expires_at > now) return { onCooldown: true, remaining: row.expires_at - now };
  const expiresAt = now + cooldownMinutes * 60 * 1000;
  getDb().prepare(`
    INSERT INTO cooldowns (guild_id, user_id, command_type, expires_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id, command_type) DO UPDATE SET expires_at = excluded.expires_at
  `).run(guildId, userId, commandType, expiresAt);
  return { onCooldown: false, remaining: 0 };
}

function getReputation(guildId, userId) {
  const row = getDb().prepare('SELECT reputation FROM guild_members WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
  return row ? row.reputation : 0;
}

function addReputation(guildId, userId, amount = 1) {
  getDb().prepare(`
    INSERT INTO guild_members (guild_id, user_id, reputation)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET reputation = reputation + excluded.reputation
  `).run(guildId, userId, amount);
}

function createTradeSession(session) {
  getDb().prepare(`
    INSERT INTO trade_sessions (channel_id, listing_id, guild_id, creator_id, partner_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(session.channel_id, session.listing_id, session.guild_id, session.creator_id, session.partner_id);
}

function getTradeSession(channelId) {
  const row = getDb().prepare('SELECT * FROM trade_sessions WHERE channel_id = ?').get(channelId);
  return row ? { ...row, confirmations: JSON.parse(row.confirmations) } : null;
}

function confirmTradeSession(channelId, userId) {
  const db = getDb();
  const session = getTradeSession(channelId);
  if (!session || ![session.creator_id, session.partner_id].includes(userId)) return { error: 'unauthorized' };
  const confirmations = new Set(session.confirmations);
  confirmations.add(userId);
  db.prepare('UPDATE trade_sessions SET confirmations = ? WHERE channel_id = ?').run(JSON.stringify([...confirmations]), channelId);
  return { complete: confirmations.has(session.creator_id) && confirmations.has(session.partner_id), session };
}

function readData(filename, fallback = {}) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, filename), 'utf8'));
  } catch {
    return fallback;
  }
}

function writeData(filename, data) {
  ensureDataDir();
  fs.writeFileSync(path.join(DATA_DIR, filename), JSON.stringify(data, null, 2));
}

module.exports = {
  getDb, getConfig, saveConfig, generateAdId, createAd, updateAdMessage, getAd,
  getRecentAds, getOpenAdsByUser, closeAd, setAdBoost, isAdBoosted, checkCooldown,
  getReputation, addReputation, createTradeSession, getTradeSession, confirmTradeSession,
  readData, writeData
};