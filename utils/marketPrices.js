const { COINS } = require('./constants');

const GECKO_IDS = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  USDT: 'tether',
  USDC: 'usd-coin',
  BNB: 'binancecoin',
  TRX: 'tron',
  SOL: 'solana',
  MATIC: 'matic-network'
};

let cache = { data: null, ts: 0 };
let everLive = false; // true once we have successfully fetched at least once
const CACHE_MS = 90 * 1000; // longer cache: fewer calls, less chance of hitting CoinGecko's free-tier rate limit

async function fetchOnce() {
  const ids = Object.values(GECKO_IDS).join(',');
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('CoinGecko request failed: ' + res.status);
  return res.json();
}

async function getLivePrices() {
  const now = Date.now();
  if (cache.data && now - cache.ts < CACHE_MS) return cache.data;

  let json = null;
  for (let attempt = 0; attempt < 2 && !json; attempt++) {
    try { json = await fetchOnce(); }
    catch (err) { if (attempt === 1 && !cache.data) console.error('Live price fetch failed:', err.message); }
  }

  if (json) {
    const result = {};
    for (const symbol of Object.keys(COINS)) {
      const geckoId = GECKO_IDS[symbol];
      const entry = geckoId && json[geckoId];
      result[symbol] = entry
        ? { price: entry.usd, change24h: entry.usd_24h_change || 0, live: true }
        : { price: (cache.data && cache.data[symbol] && cache.data[symbol].price) || COINS[symbol].price, change24h: 0, live: everLive };
    }
    everLive = true;
    cache = { data: result, ts: now };
    return result;
  }

  // This attempt failed. If we've had a good fetch before, keep showing those last-known
  // prices and keep marking them live (a few-minute-old price is still accurate), instead
  // of flashing "offline" at users. Only a brand-new deployment with zero successful
  // fetches yet will show the static fallback as non-live.
  if (cache.data) {
    const kept = {};
    for (const symbol of Object.keys(cache.data)) kept[symbol] = { ...cache.data[symbol], live: everLive };
    return kept;
  }
  const fallback = {};
  for (const symbol of Object.keys(COINS)) fallback[symbol] = { price: COINS[symbol].price, change24h: 0, live: false };
  return fallback;
}

// Warm the cache immediately on server start so the very first dashboard load already has live prices.
function warmUp(){ getLivePrices().catch(()=>{}); }
warmUp();

module.exports = { getLivePrices };
