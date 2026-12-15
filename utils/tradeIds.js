function listingButtonId(listingId) {
  return `trade_accept_listing_${listingId}`;
}

function confirmationButtonId(listingId) {
  return `trade_confirm_success_${listingId}`;
}

function parseListingButtonId(customId) {
  const match = /^trade_accept_listing_(.+)$/.exec(customId || '');
  return match ? match[1] : null;
}

function parseLegacyTradeAcceptId(customId) {
  const match = /^trade_accept_(\d{17,20})(?:_(.+))?$/.exec(customId || '');
  if (!match) return null;
  return {
    userId: match[1],
    mmRequested: ['true', '1', 'yes', 'mm'].includes((match[2] || '').toLowerCase())
  };
}

module.exports = {
  listingButtonId,
  confirmationButtonId,
  parseListingButtonId,
  parseLegacyTradeAcceptId
};
