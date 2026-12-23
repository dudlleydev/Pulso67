'use strict';
/** Usuários da equipe, tokens de recuperação de senha, sessões e auditoria. */
const db = require('../lib/db');
const { sqlNow } = require('../lib/dates');

const findById = (id) => db.get('SELECT * FROM users WHERE id = ?', id);
const findByEmail = (email) => db.get('SELECT * FROM users WHERE email = ?', email);
const listAll = () => db.all('SELECT id, name, email, phone, role, active, locked_until, created_at FROM users ORDER BY name COLLATE NOCASE');
const countAdmins = () => db.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").n;

function create({ name, email, phone, passwordHash, role = 'staff' }) {
  return db.run('INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)',
    name, email, phone || null, passwordHash, role).lastInsertRowid;
}
const update = (id, { name, email, phone, role, active }) =>
  db.run('UPDATE users SET name = ?, email = ?, phone = ?, role = ?, active = ?, updated_at = ? WHERE id = ?',
    name, email, phone || null, role, active ? 1 : 0, sqlNow(), id);
const setPassword = (id, hash) =>
  db.run('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?', hash, sqlNow(), id);
const registerFailedLogin = (id, lockUntil) =>
  db.run('UPDATE users SET failed_logins = failed_logins + 1, locked_until = COALESCE(?, locked_until) WHERE id = ?', lockUntil, id);
const resetFailedLogins = (id) => db.run('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', id);

/* tokens */
function createToken(userId, type, tokenHash, expiresAt) {
  db.run('UPDATE user_tokens SET used_at = ? WHERE user_id = ? AND type = ? AND used_at IS NULL', sqlNow(), userId, type);
  db.run('INSERT INTO user_tokens (user_id, type, token_hash, expires_at) VALUES (?, ?, ?, ?)', userId, type, tokenHash, expiresAt);
}
const findToken = (hash, type) =>
  db.get('SELECT * FROM user_tokens WHERE token_hash = ? AND type = ? AND used_at IS NULL AND expires_at > ?', hash, type, sqlNow());
const useToken = (id) => db.run('UPDATE user_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL', sqlNow(), id).changes === 1;
const purgeTokens = () => db.run('DELETE FROM user_tokens WHERE expires_at < ?', sqlNow());

/* sessões */
function createSession({ id, userId, csrf, expiresAt, ip, ua }) {
  db.run('INSERT INTO sessions (id, user_id, csrf_token, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
    id, userId, csrf, expiresAt, ip, ua ? String(ua).slice(0, 255) : null);
}
const findSession = (id) => db.get('SELECT * FROM sessions WHERE id = ? AND expires_at > ?', id, sqlNow());
const touchSession = (id, expiresAt) => db.run('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?', sqlNow(), expiresAt, id);
const deleteSession = (id) => db.run('DELETE FROM sessions WHERE id = ?', id);
const deleteSessionsOfUser = (userId, exceptId = null) => db.run('DELETE FROM sessions WHERE user_id = ? AND id IS NOT ?', userId, exceptId);
const purgeSessions = () => db.run('DELETE FROM sessions WHERE expires_at < ?', sqlNow());

/* auditoria */
function audit(userId, action, entity, entityId, details, ip) {
  db.run('INSERT INTO audit_log (user_id, action, entity, entity_id, details, ip) VALUES (?, ?, ?, ?, ?, ?)',
    userId || null, action, entity || null, entityId == null ? null : String(entityId),
    details == null ? null : (typeof details === 'string' ? details : JSON.stringify(details)), ip || null);
}
const recentAudit = (limit = 100) => db.all(
  `SELECT a.id, a.action, a.entity, a.entity_id, a.details, a.created_at, u.name AS user_name
   FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ?`, limit);
const purgeAudit = (olderThan) => db.run('DELETE FROM audit_log WHERE created_at < ?', olderThan);

module.exports = {
  findById, findByEmail, listAll, countAdmins, create, update, setPassword, registerFailedLogin, resetFailedLogins,
  createToken, findToken, useToken, purgeTokens,
  createSession, findSession, touchSession, deleteSession, deleteSessionsOfUser, purgeSessions,
  audit, recentAudit, purgeAudit,
};
