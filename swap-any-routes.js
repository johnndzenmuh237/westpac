/* swap-any-routes.js: any-to-any swap (crypto <-> USD <-> any fiat currency),
   plus an admin-controlled swap lock/unlock with a note shown on the user's dashboard. */
const crypto = require('crypto');
const { db, transaction } = require('./config/db');
const { requireUser, requireAdmin } = require('./middleware/auth');
const User = require('./models/User');
const Transaction = require('./models/Transaction');
const { COINS, isValidCoinNetwork, GAS_COIN, NETWORK_FEE } = require('./config/coins');
const HttpError = require('./utils/HttpError');

try { db.exec(`ALTER TABLE users ADD COLUMN swapLocked INTEGER NOT NULL DEFAULT 0`); } catch (e) {}
try { db.exec(`ALTER TABLE users ADD COLUMN swapLockNote TEXT`); } catch (e) {}
db.exec(`CREATE TABLE IF NOT EXISTS fiat_account_balances (
  userId TEXT NOT NULL, currency TEXT NOT NULL, balance REAL NOT NULL DEFAULT 0,
  updatedAt INTEGER NOT NULL, PRIMARY KEY(userId,currency)
);
CREATE TABLE IF NOT EXISTS fiat_account_transactions (
  id TEXT PRIMARY KEY, userId TEXT NOT NULL, currency TEXT NOT NULL, amount REAL NOT NULL,
  type TEXT NOT NULL, status TEXT NOT NULL, reference TEXT NOT NULL UNIQUE,
  description TEXT, createdAt INTEGER NOT NULL, source TEXT NOT NULL DEFAULT 'admin'
);`);

function isSwapLocked(userId) {
  const row = db.prepare('SELECT swapLocked, swapLockNote FROM users WHERE id=?').get(userId);
  return row ? { locked: !!row.swapLocked, note: row.swapLockNote || '' } : { locked: false, note: '' };
}

const fxCache = { at: 0, rates: null };
async function getFxRates() {
  if (fxCache.rates && Date.now() - fxCache.at < 5 * 60 * 1000) return fxCache.rates;
  const r = await fetch('https://api.frankfurter.dev/v1/latest?base=USD');
  if (!r.ok) throw new Error('FX provider unavailable');
  const data = await r.json();
  fxCache.rates = { base: 'USD', date: data.date, rates: { USD: 1, ...data.rates } };
  fxCache.at = Date.now();
  return fxCache.rates;
}

function getFiatBalance(userId, currency) {
  const row = db.prepare('SELECT balance FROM fiat_account_balances WHERE userId=? AND currency=?').get(userId, currency);
  return row ? row.balance : 0;
}
function addFiatBalance(userId, currency, delta) {
  db.prepare(`INSERT INTO fiat_account_balances(userId,currency,balance,updatedAt) VALUES(?,?,?,?)
    ON CONFLICT(userId,currency) DO UPDATE SET balance=balance+excluded.balance,updatedAt=excluded.updatedAt`)
    .run(userId, currency, delta, Date.now());
}
function logFiatTx(userId, currency, amount, type, description) {
  const id = crypto.randomUUID();
  const reference = 'SWP-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  db.prepare(`INSERT INTO fiat_account_transactions(id,userId,currency,amount,type,status,reference,description,createdAt,source)
    VALUES(?,?,?,?,?,?,?,?,?,'swap')`).run(id, userId, currency, amount, type, 'confirmed', reference, description, Date.now());
}

function chargeNetworkFee(userId, coin, network, amount, action) {
  const gasCoin = GAS_COIN[network];
  const fee = NETWORK_FEE[network] || 0;
  if (!gasCoin || fee <= 0) return {};
  const sameHolding = gasCoin === coin;
  const available = User.getHoldingBalance(userId, gasCoin, network);
  const enough = sameHolding ? available >= amount + fee : available >= fee;
  if (!enough) {
    throw new HttpError(400, sameHolding
      ? `Not enough ${coin} to cover the amount plus the ${fee} ${gasCoin} network fee`
      : `${gasCoin} needed before ${action} can work`,
      { code: 'GAS_COIN_REQUIRED', gasCoin, required: fee, available });
  }
  User.addToHolding(userId, gasCoin, network, -fee);
  return { feeCoin: gasCoin, feeAmount: fee };
}

async function usdValueOf(leg, live) {
  if (leg.kind === 'crypto') {
    if (!isValidCoinNetwork(leg.code, leg.network)) throw new HttpError(400, 'Invalid coin/network combination');
    const price = live[leg.code]?.price ?? COINS[leg.code]?.price;
    if (!price) throw new HttpError(503, 'Live price unavailable for ' + leg.code);
    return price;
  }
  const code = String(leg.code || '').toUpperCase();
  if (code === 'USD') return 1;
  const fx = await getFxRates();
  const rate = fx.rates[code];
  if (!rate || rate <= 0) throw new HttpError(503, 'Live FX rate unavailable for ' + code + '. Please try again shortly.');
  return 1 / rate;
}
function sameLeg(a, b) {
  return a.kind === b.kind && a.code === b.code && (a.kind !== 'crypto' || a.network === b.network);
}

module.exports = function (app) {
  app.get('/api/admin/users/:id/swap-lock', requireAdmin, (req, res) => res.json(isSwapLocked(req.params.id)));
  app.post('/api/admin/users/:id/swap-lock', requireAdmin, (req, res) => {
    const note = String((req.body && req.body.note) || '').trim().slice(0, 500);
    const r = db.prepare('UPDATE users SET swapLocked=1, swapLockNote=? WHERE id=?').run(note, req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'User not found' });
    res.json({ ok: true, locked: true, note });
  });
  app.post('/api/admin/users/:id/swap-unlock', requireAdmin, (req, res) => {
    const r = db.prepare("UPDATE users SET swapLocked=0, swapLockNote='' WHERE id=?").run(req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'User not found' });
    res.json({ ok: true, locked: false });
  });

  app.get('/api/user/swap-lock', requireUser, (req, res) => res.json(isSwapLocked(req.auth.userId)));

  app.get('/api/user/fx-rates', requireUser, async (req, res) => {
    try { res.json(await getFxRates()); }
    catch (e) { res.status(503).json({ error: 'Live fiat exchange rates are temporarily unavailable.' }); }
  });

  app.post('/api/user/swap-any', requireUser, async (req, res) => {
    const userId = req.auth.userId;
    const st = isSwapLocked(userId);
    if (st.locked) {
      throw new HttpError(403, 'Your swaps are currently locked by the administrator.' + (st.note ? ' Note: ' + st.note : ''),
        { swapLocked: true, note: st.note });
    }

    const { from, to, amount } = req.body || {};
    const amt = Number(amount);
    if (!from || !to || !from.kind || !to.kind || !from.code || !to.code) throw new HttpError(400, 'Choose both currencies to swap between');
    if (!amt || amt <= 0) throw new HttpError(400, 'Enter a valid amount');
    if (sameLeg(from, to)) throw new HttpError(400, 'Choose a different currency or network to swap into');

    const live = {};
    if (from.kind === 'crypto' || to.kind === 'crypto') {
      const { getLivePrices } = require('./utils/prices');
      Object.assign(live, await getLivePrices());
    }

    const fromRate = await usdValueOf(from, live);
    const toRate = await usdValueOf(to, live);

    const tx = transaction(() => {
      const user = User.findById(userId);
      if (!user) throw new HttpError(404, 'User not found');

      if (from.kind === 'crypto') {
        if (User.getHoldingBalance(userId, from.code, from.network) < amt) throw new HttpError(400, 'Amount exceeds available balance');
      } else if (from.code === 'USD') {
        if (amt > user.usdBalance) throw new HttpError(400, 'Amount exceeds your USD balance');
      } else {
        if (amt > getFiatBalance(userId, from.code)) throw new HttpError(400, `Amount exceeds your ${from.code} balance`);
      }

      let fee = {};
      if (from.kind === 'crypto') {
        fee = chargeNetworkFee(userId, from.code, from.network, amt, 'swapping');
        User.addToHolding(userId, from.code, from.network, -amt);
      } else if (from.code === 'USD') {
        User.update(userId, { usdBalance: user.usdBalance - amt });
      } else {
        addFiatBalance(userId, from.code, -amt);
        logFiatTx(userId, from.code, -amt, 'swap_out', `Swapped to ${to.code}`);
      }

      const usdValue = amt * fromRate;
      const received = usdValue / toRate;
      if (to.kind === 'crypto') {
        User.addToHolding(userId, to.code, to.network, received);
      } else if (to.code === 'USD') {
        User.update(userId, { usdBalance: (User.findById(userId).usdBalance) + received });
      } else {
        addFiatBalance(userId, to.code, received);
        logFiatTx(userId, to.code, received, 'swap_in', `Swapped from ${from.code}`);
      }

      return Transaction.create({
        userId, type: 'swap', status: 'approved',
        coin: from.kind === 'crypto' ? from.code : from.code, network: from.kind === 'crypto' ? from.network : null,
        amount: amt, usdAmount: usdValue,
        toCoin: to.code, toNetwork: to.kind === 'crypto' ? to.network : null, toAmount: received,
        ...fee
      });
    });

    const fresh = User.findById(userId);
    res.json({
      user: { ...fresh, holdings: fresh.holdings, usdBalance: fresh.usdBalance },
      fiatBalances: db.prepare('SELECT currency,balance,updatedAt FROM fiat_account_balances WHERE userId=? ORDER BY currency').all(userId),
      transaction: tx
    });
  });
};
