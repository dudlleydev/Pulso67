'use strict';
/** Usuários da equipe, auditoria e backup do banco. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const db = require('../lib/db');
const users = require('../repositories/userRepository');
const { E } = require('../lib/errors');
const { Fields, digits, isValidPhone } = require('../lib/validators');
const { hashPassword } = require('../lib/security');
const { todayLocal } = require('../lib/dates');

const pub = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone || '', role: u.role, active: !!u.active, locked: !!(u.locked_until && u.locked_until > new Date().toISOString().replace('T', ' ').slice(0, 19)) });
const listUsers = () => users.listAll().map(pub);

async function saveUser(id, body, actor) {
  const f = new Fields(body);
  f.str('name', 'Nome', { min: 2, max: 100 });
  f.email();
  f.str('phone', 'Telefone', { max: 25, required: false });
  const role = f.str('role', 'Perfil', { max: 10 });
  f.bool('active', { def: true });
  if (!id || (body && body.password)) f.password();
  const v = f.done();
  if (!['admin', 'staff'].includes(role)) throw E.validation({ role: 'Perfil inválido.' });
  if (v.phone && !isValidPhone(v.phone)) throw E.validation({ phone: 'Telefone inválido.' });
  const dup = users.findByEmail(v.email);
  if (dup && dup.id !== id) throw E.conflict('Este e-mail já está em uso.', 'CONFLICT', { email: 'E-mail já cadastrado.' });
  if (!id) {
    const nid = users.create({ name: v.name, email: v.email, phone: v.phone ? digits(v.phone) : null, passwordHash: await hashPassword(v.password), role });
    if (!v.active) db.run('UPDATE users SET active = 0 WHERE id = ?', nid);
    users.audit(actor.id, 'user.create', 'user', nid);
    return pub(users.findById(nid));
  }
  const cur = users.findById(id);
  if (!cur) throw E.notFound('Usuário não encontrado.');
  if (cur.role === 'admin' && cur.active && (role !== 'admin' || !v.active) && users.countAdmins() <= 1) throw E.conflict('Deve existir pelo menos um administrador ativo.');
  if (id === actor.id && (!v.active || role !== 'admin')) throw E.conflict('Você não pode remover o próprio acesso de administrador.');
  users.update(id, { name: v.name, email: v.email, phone: v.phone ? digits(v.phone) : null, role, active: v.active });
  if (body.password) { users.setPassword(id, await hashPassword(v.password)); users.deleteSessionsOfUser(id); }
  if (!v.active) users.deleteSessionsOfUser(id);
  users.audit(actor.id, 'user.update', 'user', id);
  return pub(users.findById(id));
}

/** Cópia consistente do banco (VACUUM INTO). Contém usuários, denúncias, mensagens e notícias. */
function backup() {
  const file = path.join(os.tmpdir(), `pulso67-backup-${crypto.randomBytes(6).toString('hex')}.db`);
  try {
    db.open().exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const body = fs.readFileSync(file);
    return { raw: true, status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="pulso67-${todayLocal()}.db"`, 'Cache-Control': 'no-store' }, body };
  } finally { try { fs.unlinkSync(file); } catch (e) { /* ignora */ } }
}
module.exports = { listUsers, saveUser, backup };
