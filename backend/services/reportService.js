'use strict';
/** Denúncias enviadas pelo site (caem no painel) e mensagens de contato. Nenhum IP é guardado. */
const crypto = require('node:crypto');
const db = require('../lib/db');
const { E } = require('../lib/errors');
const { Fields, digits, isValidPhone, isValidEmail, likeEscape } = require('../lib/validators');
const { isYmd, todayLocal } = require('../lib/dates');

const CATEGORIES = [
  ['seguranca', 'Segurança / crime'], ['transito', 'Trânsito'], ['meio_ambiente', 'Meio ambiente'],
  ['saude', 'Saúde'], ['servicos_publicos', 'Serviços públicos (buracos, iluminação, lixo)'],
  ['corrupcao', 'Corrupção / irregularidade'], ['consumidor', 'Consumidor'], ['outros', 'Outros'],
];
const CAT = Object.fromEntries(CATEGORIES);
const STATUS = { nova: 'Nova', em_analise: 'Em análise', apurada: 'Apurada', arquivada: 'Arquivada' };
const iso = (s) => (s ? String(s).replace(' ', 'T') + 'Z' : null);

function newProtocol() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 10; i++) {
    const b = crypto.randomBytes(6);
    const p = 'D67-' + Array.from(b, (x) => A[x % A.length]).join('');
    if (!db.get('SELECT 1 AS x FROM reports WHERE protocol = ?', p)) return p;
  }
  throw E.unavailable('PROTOCOL', 'Tente novamente em instantes.');
}

function create(body) {
  // campo-isca: se um robô preencher, finge sucesso sem gravar
  if (body && typeof body.website === 'string' && body.website.trim()) return { protocol: 'D67-' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6), ignored: true };
  const f = new Fields(body);
  const category = f.str('category', 'Categoria', { max: 30 });
  f.str('subject', 'Assunto', { min: 5, max: 120 });
  f.str('description', 'Descrição', { min: 20, max: 4000, multiline: true });
  f.str('location', 'Local (cidade, bairro ou endereço)', { max: 160, required: false });
  const occurred = f.str('occurred_on', 'Data do fato', { max: 10, required: false });
  const anonymous = f.bool('anonymous', { def: true });
  f.str('reporter_name', 'Nome', { max: 100, required: false });
  f.str('reporter_contact', 'Contato', { max: 120, required: false });
  if (!f.bool('consent')) f.fail('consent', 'Para enviar, marque que concorda com a Política de Privacidade.');
  const v = f.done();
  const fields = {};
  if (!CAT[category]) fields.category = 'Escolha uma categoria.';
  if (occurred && (!isYmd(occurred) || occurred > todayLocal())) fields.occurred_on = 'Informe uma data válida que não seja futura.';
  let contact = null;
  if (!anonymous && v.reporter_contact) {
    if (isValidEmail(v.reporter_contact.toLowerCase())) contact = v.reporter_contact.toLowerCase();
    else if (isValidPhone(v.reporter_contact)) contact = digits(v.reporter_contact);
    else fields.reporter_contact = 'Informe um e-mail válido ou um telefone com DDD.';
  }
  if (Object.keys(fields).length) throw E.validation(fields);
  const protocol = newProtocol();
  db.run(`INSERT INTO reports (protocol, category, subject, description, location, occurred_on, anonymous, reporter_name, reporter_contact)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, protocol, category, v.subject, v.description, v.location || null, occurred || null,
    anonymous ? 1 : 0, anonymous ? null : (v.reporter_name || null), anonymous ? null : contact);
  return { protocol };
}

const view = (r) => ({ id: r.id, protocol: r.protocol, category: r.category, category_label: CAT[r.category] || r.category, subject: r.subject, description: r.description, location: r.location || '', occurred_on: r.occurred_on || '', anonymous: !!r.anonymous, reporter_name: r.reporter_name || '', reporter_contact: r.reporter_contact || '', status: r.status, status_label: STATUS[r.status], admin_notes: r.admin_notes || '', created_at: iso(r.created_at), updated_at: iso(r.updated_at) });

function list({ status, category, q, page = 1, limit = 20 } = {}) {
  limit = Math.min(100, Math.max(1, Number(limit) || 20)); page = Math.max(1, Number(page) || 1);
  const where = ['1=1']; const args = [];
  if (STATUS[status]) { where.push('status = ?'); args.push(status); }
  if (CAT[category]) { where.push('category = ?'); args.push(category); }
  if (q && String(q).trim()) { const like = '%' + likeEscape(String(q).trim().slice(0, 80)) + '%'; where.push("(subject LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR protocol LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\')"); args.push(like, like, like, like); }
  const W = where.join(' AND ');
  const total = db.get(`SELECT COUNT(*) AS n FROM reports WHERE ${W}`, ...args).n;
  const rows = db.all(`SELECT * FROM reports WHERE ${W} ORDER BY CASE status WHEN 'nova' THEN 0 ELSE 1 END, created_at DESC, id DESC LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
  return { items: rows.map(view), total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}
function get(id) { const r = db.get('SELECT * FROM reports WHERE id = ?', id); if (!r) throw E.notFound('Denúncia não encontrada.'); return view(r); }
function update(id, body, userId) {
  const f = new Fields(body);
  const status = f.str('status', 'Situação', { max: 20 });
  f.str('admin_notes', 'Anotações internas', { max: 4000, required: false, multiline: true });
  const v = f.done();
  if (!STATUS[status]) throw E.validation({ status: 'Situação inválida.' });
  if (!db.run("UPDATE reports SET status = ?, admin_notes = ?, handled_by = ?, updated_at = datetime('now') WHERE id = ?", status, v.admin_notes || null, userId || null, id).changes) throw E.notFound('Denúncia não encontrada.');
  return get(id);
}
function remove(id) { if (!db.run('DELETE FROM reports WHERE id = ?', id).changes) throw E.notFound('Denúncia não encontrada.'); }
const reportCounts = () => Object.fromEntries(['nova', 'em_analise', 'apurada', 'arquivada'].map((s) => [s, db.get('SELECT COUNT(*) AS n FROM reports WHERE status = ?', s).n]));

/* ------------------------------ contato ------------------------------ */
function createContact(body) {
  if (body && typeof body.website === 'string' && body.website.trim()) return { ok: true, ignored: true };
  const f = new Fields(body);
  f.str('name', 'Nome', { min: 2, max: 100 });
  f.str('email', 'E-mail', { max: 120, required: false });
  f.str('phone', 'Telefone / WhatsApp', { max: 25, required: false });
  f.str('subject', 'Assunto', { min: 3, max: 120 });
  f.str('message', 'Mensagem', { min: 10, max: 3000, multiline: true });
  if (!f.bool('consent')) f.fail('consent', 'Para enviar, marque que concorda com a Política de Privacidade.');
  const v = f.done();
  const fields = {};
  if (!v.email && !v.phone) fields.email = 'Informe um e-mail ou telefone para podermos responder.';
  if (v.email && !isValidEmail(v.email.toLowerCase())) fields.email = 'E-mail inválido.';
  if (v.phone && !isValidPhone(v.phone)) fields.phone = 'Informe o telefone com DDD.';
  if (Object.keys(fields).length) throw E.validation(fields);
  db.run('INSERT INTO contacts (name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?)', v.name, v.email ? v.email.toLowerCase() : null, v.phone ? digits(v.phone) : null, v.subject, v.message);
  return { ok: true };
}
const cview = (c) => ({ id: c.id, name: c.name, email: c.email || '', phone: c.phone || '', subject: c.subject, message: c.message, status: c.status, created_at: iso(c.created_at) });
function listContacts({ status, page = 1, limit = 20 } = {}) {
  limit = Math.min(100, Math.max(1, Number(limit) || 20)); page = Math.max(1, Number(page) || 1);
  const ok = ['nova', 'lida', 'respondida'].includes(status);
  const total = db.get(`SELECT COUNT(*) AS n FROM contacts${ok ? ' WHERE status = ?' : ''}`, ...(ok ? [status] : [])).n;
  const rows = db.all(`SELECT * FROM contacts${ok ? ' WHERE status = ?' : ''} ORDER BY CASE status WHEN 'nova' THEN 0 ELSE 1 END, created_at DESC, id DESC LIMIT ? OFFSET ?`, ...(ok ? [status] : []), limit, (page - 1) * limit);
  return { items: rows.map(cview), total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}
function setContactStatus(id, status) {
  if (!['nova', 'lida', 'respondida'].includes(status)) throw E.validation({ status: 'Situação inválida.' });
  if (!db.run('UPDATE contacts SET status = ? WHERE id = ?', status, id).changes) throw E.notFound('Mensagem não encontrada.');
}
function removeContact(id) { if (!db.run('DELETE FROM contacts WHERE id = ?', id).changes) throw E.notFound('Mensagem não encontrada.'); }
const contactCounts = () => ({ nova: db.get("SELECT COUNT(*) AS n FROM contacts WHERE status = 'nova'").n, total: db.get('SELECT COUNT(*) AS n FROM contacts').n });

module.exports = { CATEGORIES, STATUS, create, list, get, update, remove, reportCounts, createContact, listContacts, setContactStatus, removeContact, contactCounts };
