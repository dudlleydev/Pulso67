'use strict';
/** Login da equipe, logout, troca e recuperação de senha. (Clientes NÃO têm conta: agendam só com nome e telefone.) */
const config = require('../config');
const users = require('../repositories/userRepository');
const sessionService = require('./sessionService');
const { E } = require('../lib/errors');
const { Fields } = require('../lib/validators');
const { hashPassword, verifyPassword, burnPasswordCheck, randomToken, sha256 } = require('../lib/security');
const { sqlIn, sqlNow } = require('../lib/dates');
const logger = require('../lib/logger');

const toUser = (u) => u && ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role });

async function login(ctx, body) {
  const f = new Fields(body);
  f.email();
  const password = body && typeof body.password === 'string' ? body.password : '';
  if (!password) f.fail('password', 'Senha é obrigatória.');
  const v = f.done();
  const bad = () => E.unauthenticated('E-mail ou senha incorretos.', 'INVALID_CREDENTIALS');

  const user = users.findByEmail(v.email);
  if (!user) { await burnPasswordCheck(password); throw bad(); }
  if (user.locked_until && user.locked_until > sqlNow()) {
    throw E.locked('Conta bloqueada temporariamente por excesso de tentativas. Tente novamente em alguns minutos.');
  }
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    const attempts = user.failed_logins + 1;
    const lock = attempts >= config.security.maxFailedLogins ? sqlIn(config.security.lockMinutes * 60_000) : null;
    users.registerFailedLogin(user.id, lock);
    if (lock) throw E.locked('Conta bloqueada temporariamente por excesso de tentativas. Tente novamente em alguns minutos.');
    throw bad();
  }
  if (!user.active) throw E.forbidden('Esta conta está desativada. Fale com o administrador.', 'ACCOUNT_DISABLED');
  users.resetFailedLogins(user.id);
  if (ctx.session) users.deleteSession(ctx.session.id);
  ctx.session = sessionService.start(ctx, user.id);
  users.audit(user.id, 'login', 'user', user.id, null, ctx.ip);
  return { user: toUser(user) };
}

function logout(ctx) {
  sessionService.end(ctx);
  return { ok: true };
}

async function changePassword(ctx, body) {
  const f = new Fields(body);
  f.password('new_password');
  const cur = body && typeof body.current_password === 'string' ? body.current_password : '';
  if (!cur) f.fail('current_password', 'Informe a senha atual.');
  if (!body || body.new_password_confirm !== f.values.new_password) f.fail('new_password_confirm', 'As senhas não conferem.');
  const v = f.done();
  const user = users.findById(ctx.user.id);
  if (!(await verifyPassword(cur, user.password_hash))) throw E.validation({ current_password: 'Senha atual incorreta.' });
  users.setPassword(user.id, await hashPassword(v.new_password));
  users.deleteSessionsOfUser(user.id, ctx.session.id); // encerra as outras sessões
  users.audit(user.id, 'password_change', 'user', user.id, null, ctx.ip);
  return { ok: true };
}

module.exports = { login, logout, changePassword, toUser };
