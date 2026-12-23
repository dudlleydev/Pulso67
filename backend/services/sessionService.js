'use strict';
/**
 * Sessões no servidor. O cookie guarda um token aleatório; o banco guarda só o SHA-256 dele.
 * A sessão anônima existe apenas para entregar o token CSRF (login e página pública).
 * No login a sessão é recriada (evita fixação de sessão).
 */
const config = require('../config');
const users = require('../repositories/userRepository');
const { randomToken, sha256 } = require('../lib/security');
const { sqlIn } = require('../lib/dates');
const { parseCookies, serializeCookie } = require('../lib/http');

const DAY = 86400000;
const ttlMs = (loggedIn) => (loggedIn ? config.session.ttlDays : config.session.guestTtlDays) * DAY;

function resolve(req) {
  const token = parseCookies(req.headers.cookie)[config.session.cookieName];
  if (!token || token.length < 20 || token.length > 100) return null;
  const id = sha256(token);
  const s = users.findSession(id);
  if (!s) return null;
  let user = null;
  if (s.user_id) {
    user = users.findById(s.user_id);
    if (!user || !user.active) { users.deleteSession(id); return null; }
  }
  if (Date.now() - Date.parse(s.last_seen_at.replace(' ', 'T') + 'Z') > 3600000) users.touchSession(id, sqlIn(ttlMs(!!user)));
  return { id, user, csrf: s.csrf_token, userId: s.user_id };
}

function start(ctx, userId) {
  const token = randomToken(32);
  const id = sha256(token);
  const csrf = randomToken(24);
  users.createSession({ id, userId: userId || null, csrf, expiresAt: sqlIn(ttlMs(!!userId)), ip: ctx.ip, ua: ctx.req.headers['user-agent'] });
  ctx.cookies.push(serializeCookie(config.session.cookieName, token, { maxAge: ttlMs(!!userId) / 1000 }));
  return { id, user: userId ? users.findById(userId) : null, csrf, userId: userId || null };
}

function end(ctx) {
  if (ctx.session) users.deleteSession(ctx.session.id);
  ctx.cookies.push(serializeCookie(config.session.cookieName, '', { maxAge: 0 }));
  ctx.session = null;
}

module.exports = { resolve, start, end };
