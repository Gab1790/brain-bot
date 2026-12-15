const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
process.env.BRAINBOT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'brainbot-community-'));
const { cleanItemName, getBrainrotImageUrl } = require('../utils/fandomImage');
const db = require('../utils/db');
const {
  listingButtonId,
  confirmationButtonId,
  parseListingButtonId,
  parseLegacyTradeAcceptId
} = require('../utils/tradeIds');

test('cleans mutations, quantities, and parenthetical rates before wiki lookup', () => {
  assert.equal(cleanItemName('Tralalero Tralala Rainbow x2 (25M/s)'), 'Tralalero Tralala');
});

test('looks up and caches the wiki thumbnail using the cleaned search term', async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url: new URL(url), options });
    return {
      ok: true,
      json: async () => ({ query: { pages: { 1: { thumbnail: { source: 'https://images.example/item.png' } } } } })
    };
  };

  try {
    const first = await getBrainrotImageUrl('Unit Test Rainbow x2 (25M/s)');
    const second = await getBrainrotImageUrl('Unit Test Gold');
    assert.equal(first, 'https://images.example/item.png');
    assert.equal(second, first);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url.searchParams.get('gsrsearch'), 'Unit Test');
    assert.equal(calls[0].url.searchParams.get('gsrlimit'), '1');
    assert.equal(calls[0].url.searchParams.get('pithumbsize'), '400');
    assert.ok(calls[0].options.signal instanceof AbortSignal);
  } finally {
    global.fetch = originalFetch;
  }
});

test('uses the supplied fallback when the wiki has no image or search term', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ query: { pages: { 2: { title: 'No thumbnail' } } } })
  });
  try {
    assert.equal(await getBrainrotImageUrl('Fallback Test No Thumbnail', 'https://fallback.example/image.png'), 'https://fallback.example/image.png');
    assert.equal(await getBrainrotImageUrl('', 'https://fallback.example/empty.png'), 'https://fallback.example/empty.png');
  } finally {
    global.fetch = originalFetch;
  }
});

test('builds listing and confirmation IDs and parses both listing generations', () => {
  const listingId = 'SELL-0001';
  assert.equal(listingButtonId(listingId), 'trade_accept_listing_SELL-0001');
  assert.equal(parseListingButtonId(listingButtonId(listingId)), listingId);
  assert.equal(confirmationButtonId(listingId), 'trade_confirm_success_SELL-0001');
  assert.deepEqual(parseLegacyTradeAcceptId('trade_accept_12345678901234567_true'), {
    userId: '12345678901234567',
    mmRequested: true
  });
  assert.deepEqual(parseLegacyTradeAcceptId('trade_accept_12345678901234567'), {
    userId: '12345678901234567',
    mmRequested: false
  });
  assert.equal(parseLegacyTradeAcceptId('trade_accept_listing_SELL-0001'), null);
});

test('market and boost remain available through dynamic command registration', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const commands = fs.readdirSync(path.join(__dirname, '..', 'commands'))
    .filter(file => file.endsWith('.js'))
    .map(file => require(path.join(__dirname, '..', 'commands', file)).data.name);
  assert.ok(commands.includes('market'));
  assert.ok(commands.includes('boost'));
});

test('boost and double-confirmation state persist through SQLite', () => {
  const ad = {
    id: 'SELL-TEST-1',
    type: 'SELL',
    user_id: '12345678901234567',
    guild_id: '98765432109876543',
    item_name: 'Test Brainrot',
    quantity: 1,
    min_price: '1',
    max_price: '2',
    payment: 'Robux',
    middleman: 'Oui'
  };
  db.createAd(ad);
  const boost = db.setAdBoost(ad.id);
  assert.ok(boost.expiresAt > Date.now());
  assert.equal(db.isAdBoosted(db.getAd(ad.id)), true);

  db.createTradeSession({
    channel_id: '11111111111111111',
    listing_id: ad.id,
    guild_id: ad.guild_id,
    creator_id: ad.user_id,
    partner_id: '22222222222222222'
  });
  assert.equal(db.confirmTradeSession('11111111111111111', ad.user_id).complete, false);
  assert.equal(db.confirmTradeSession('11111111111111111', '33333333333333333').error, 'unauthorized');
  assert.equal(db.confirmTradeSession('11111111111111111', ad.user_id).complete, false);
  assert.equal(db.confirmTradeSession('11111111111111111', '22222222222222222').complete, true);

  assert.equal(db.closeAd(ad.id), true);
  db.addReputation(ad.guild_id, ad.user_id, 1);
  db.addReputation(ad.guild_id, '22222222222222222', 1);
  assert.equal(db.getReputation(ad.guild_id, ad.user_id), 1);
  assert.equal(db.getAd(ad.id).status, 'CLOSED');
  assert.deepEqual(db.getRecentAds(ad.guild_id), []);
});
