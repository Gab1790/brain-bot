const db = require('./db');

const cache = new Map();

async function getSheetValues(guildId = null) {
  const key = guildId || '_global';
  if (cache.has(key)) return cache.get(key);
  const data = db.readData('values.json', {});
  const values = guildId ? (data[guildId] || data._global || {}) : (data._global || {});
  cache.set(key, values);
  return values;
}

function getGlobalAverage(guildId = null) {
  const data = db.readData('values.json', {});
  const values = guildId ? (data[guildId] || data._global || {}) : (data._global || {});
  const numbers = Object.values(values)
    .map(item => Number(item?.value))
    .filter(Number.isFinite);
  return numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : 0;
}

function invalidateCache(guildId = null) {
  if (guildId === null) cache.clear();
  else cache.delete(guildId || '_global');
}

module.exports = { getSheetValues, getGlobalAverage, invalidateCache };
