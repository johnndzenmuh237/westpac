/* withdrawal-lock-routes.js: lets admin lock/unlock a user's withdrawals with a note.
   Enforced server-side inside existing withdraw routes via a shared check function. */
const { db } = require('./config/db');
const { requireAdmin, requireUser } = require('./middleware/auth');

try { db.exec(`ALTER TABLE users ADD COLUMN withdrawalLocked INTEGER NOT NULL DEFAULT 0`); } catch (e) {}
try { db.exec(`ALTER TABLE users ADD COLUMN withdrawalLockNote TEXT`); } catch (e) {}

function isLocked(userId) {
  const row = db.prepare('SELECT withdrawalLocked, withdrawalLockNote FROM users WHERE id=?').get(userId);
  return row ? { locked: !!row.withdrawalLocked, note: row.withdrawalLockNote || '' } : { locked: false, note: '' };
}
module.exports.isLocked = isLocked;

module.exports = function (app) {
  app.get('/api/admin/users/:id/withdrawal-lock', requireAdmin, (req, res) => {
    res.json(isLocked(req.params.id));
  });

  app.post('/api/admin/users/:id/withdrawal-lock', requireAdmin, (req, res) => {
    const note = String((req.body && req.body.note) || '').trim().slice(0, 500);
    const r = db.prepare('UPDATE users SET withdrawalLocked=1, withdrawalLockNote=? WHERE id=?').run(note, req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'User not found' });
    res.json({ ok: true, locked: true, note });
  });

  app.post('/api/admin/users/:id/withdrawal-unlock', requireAdmin, (req, res) => {
    const r = db.prepare("UPDATE users SET withdrawalLocked=0, withdrawalLockNote='' WHERE id=?").run(req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'User not found' });
    res.json({ ok: true, locked: false });
  });

  app.get('/api/user/withdrawal-lock', requireUser, (req, res) => {
    res.json(isLocked(req.auth.userId));
  });

  app.use('/api/user/withdraw', (req, res, next) => {
    const uid = req.auth && req.auth.userId;
    if (!uid) return next();
    const st = isLocked(uid);
    if (st.locked) {
      return res.status(403).json({ error: 'Your withdrawals are currently locked by the administrator.' + (st.note ? ' Note: ' + st.note : ''), withdrawalLocked: true, note: st.note });
    }
    next();
  });
};
