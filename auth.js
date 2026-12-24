'use strict';
const crypto = require('node:crypto');

const sha = t => crypto.createHash('sha256').update(t).digest('hex');

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}
function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

function createSession(db, userId, hours) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  db.insert('sessions', { token_hash: sha(token), user_id: userId, expires_at: Date.now() + hours * 3600e3 });
  return token;
}

const readToken = req => /(?:^|;\s*)bpc_session=([\w-]+)/.exec(req.headers.cookie || '')?.[1];

function currentUser(db, req) {
  const token = readToken(req);
  if (!token) return null;
  const user = db.get(`SELECT u.id,u.username,u.display_name,u.role_id,u.officer_id,u.must_change,u.seen_notification,
      r.name AS role, r.level FROM sessions s JOIN users u ON u.id=s.user_id JOIN roles r ON r.id=u.role_id
    WHERE s.token_hash=? AND s.expires_at>? AND u.active=1`, sha(token), Date.now());
  if (!user) return null;
  // Effective permissions = role permissions plus those of the linked officer's rank.
  user.permissions = db.all(`SELECT permission FROM role_permissions WHERE role_id=?
    UNION SELECT p.permission FROM rank_permissions p JOIN officers o ON o.rank_id=p.rank_id WHERE o.id=?`,
    user.role_id, user.officer_id).map(r => r.permission);
  return user;
}

const destroySession = (db, req) => db.run('DELETE FROM sessions WHERE token_hash=?', sha(readToken(req) || ''));

module.exports = { hashPassword, verifyPassword, createSession, currentUser, destroySession, readToken, sha };
