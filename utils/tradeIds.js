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

module.exports = { listingButtonId, confirmationButtonId, parseListingButtonId };
