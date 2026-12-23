'use strict';
/**
 * Matérias escritas pela equipe no painel (aparecem na página inicial e em /materia/ID-título).
 * O texto é guardado como texto simples: parágrafos separados por linha em branco, "## " começa um intertítulo.
 * Nenhum HTML é aceito (sempre escapado ao exibir) — sem risco de XSS.
 */
const db = require('../lib/db');
const { E } = require('../lib/errors');
const { Fields, likeEscape } = require('../lib/validators');
const { sqlDate, sqlNow } = require('../lib/dates');

const CATEGORIES = [
  ['geral', 'Geral'], ['cidades', 'Cidades'], ['policia', 'Polícia'], ['politica', 'Política'], ['economia', 'Economia'],
  ['esportes', 'Esportes'], ['entretenimento', 'Entretenimento'], ['educacao', 'Educação'], ['saude', 'Saúde'],
  ['mundo', 'Mundo'], ['tecnologia', 'Tecnologia'],
];
const CAT = Object.fromEntries(CATEGORIES);
const iso = (s) => (s ? String(s).replace(' ', 'T') + 'Z' : null);

const slugify = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '');
const pathOf = (r) => '/materia/' + r.id + (slugify(r.title) ? '-' + slugify(r.title) : '');
const excerpt = (body, n = 200) => { const t = String(body).replace(/^## .*$/gm, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };

const view = (r, full) => ({
  id: r.id, title: r.title, subtitle: r.subtitle, category: r.category, category_label: CAT[r.category] || 'Geral',
  image: r.image_url || null, image_credit: r.image_credit, author: r.author, status: r.status, featured: !!r.featured,
  published_at: iso(r.published_at), updated_at: iso(r.updated_at), path: pathOf(r),
  summary: r.subtitle || excerpt(r.body), ...(full ? { body: r.body } : {}),
});

function validate(body) {
  const f = new Fields(body);
  f.str('title', 'Título', { min: 5, max: 200 });
  f.str('subtitle', 'Subtítulo', { max: 300, required: false });
  const category = f.str('category', 'Editoria', { max: 30 });
  f.str('body', 'Texto da matéria', { min: 30, max: 30000, multiline: true });
  f.str('image_url', 'Foto', { max: 300, required: false });
  f.str('image_credit', 'Crédito da foto', { max: 120, required: false });
  f.str('author', 'Autor', { max: 80, required: false });
  const status = f.str('status', 'Situação', { max: 12 });
  f.bool('featured');
  const v = f.done();
  if (!CAT[category]) throw E.validation({ category: 'Escolha uma editoria da lista.' });
  if (status !== 'rascunho' && status !== 'publicada') throw E.validation({ status: 'Situação inválida.' });
  if (v.image_url && !/^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp|gif)$/.test(v.image_url)) throw E.validation({ image_url: 'Use o botão para enviar a foto.' });
  return v;
}

function save(id, body, user) {
  const v = validate(body);
  const author = v.author || (user && user.name) || 'Redação';
  if (!id) {
    const r = db.run(`INSERT INTO articles (title, subtitle, category, body, image_url, image_credit, author, status, featured, user_id, published_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, v.title, v.subtitle || '', v.category, v.body, v.image_url || '', v.image_credit || '', author, v.status, v.featured ? 1 : 0, user ? user.id : null, v.status === 'publicada' ? sqlNow() : null);
    return r.lastInsertRowid;
  }
  const old = db.get('SELECT * FROM articles WHERE id = ?', id);
  if (!old) throw E.notFound('Matéria não encontrada.');
  const pub = v.status === 'publicada' ? (old.published_at || sqlNow()) : old.published_at;
  db.run(`UPDATE articles SET title = ?, subtitle = ?, category = ?, body = ?, image_url = ?, image_credit = ?, author = ?, status = ?, featured = ?, published_at = ?, updated_at = datetime('now') WHERE id = ?`,
    v.title, v.subtitle || '', v.category, v.body, v.image_url || '', v.image_credit || '', author, v.status, v.featured ? 1 : 0, pub, id);
  return id;
}
function remove(id) { if (!db.run('DELETE FROM articles WHERE id = ?', id).changes) throw E.notFound('Matéria não encontrada.'); }

function adminList({ q, status, page = 1, limit = 20 } = {}) {
  limit = Math.min(100, Math.max(1, Number(limit) || 20)); page = Math.max(1, Number(page) || 1);
  const where = ['1=1']; const args = [];
  if (status === 'rascunho' || status === 'publicada') { where.push('status = ?'); args.push(status); }
  if (q && String(q).trim()) { where.push("title LIKE ? ESCAPE '\\'"); args.push('%' + likeEscape(String(q).trim().slice(0, 80)) + '%'); }
  const W = where.join(' AND ');
  const total = db.get(`SELECT COUNT(*) AS n FROM articles WHERE ${W}`, ...args).n;
  const rows = db.all(`SELECT * FROM articles WHERE ${W} ORDER BY COALESCE(published_at, created_at) DESC, id DESC LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
  return { items: rows.map((r) => view(r)), total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}
const adminGet = (id) => { const r = db.get('SELECT * FROM articles WHERE id = ?', id); if (!r) throw E.notFound('Matéria não encontrada.'); return view(r, true); };

/* ---- site público ---- */
function list({ category, page = 1, limit = 10 } = {}) {
  limit = Math.min(30, Math.max(1, Number(limit) || 10)); page = Math.max(1, Number(page) || 1);
  const where = ["status = 'publicada'"]; const args = [];
  if (category && CAT[category]) { where.push('category = ?'); args.push(category); }
  const W = where.join(' AND ');
  const total = db.get(`SELECT COUNT(*) AS n FROM articles WHERE ${W}`, ...args).n;
  const rows = db.all(`SELECT * FROM articles WHERE ${W} ORDER BY featured DESC, published_at DESC, id DESC LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
  return { items: rows.map((r) => view(r)), total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}
function getPublic(id) { const r = db.get("SELECT * FROM articles WHERE id = ? AND status = 'publicada'", id); return r ? view(r, true) : null; }
const recentIds = (limit = 200) => db.all("SELECT id, title FROM articles WHERE status = 'publicada' ORDER BY published_at DESC LIMIT ?", limit).map((r) => pathOf(r));
const counts = () => ({
  published: db.get("SELECT COUNT(*) AS n FROM articles WHERE status = 'publicada'").n,
  drafts: db.get("SELECT COUNT(*) AS n FROM articles WHERE status = 'rascunho'").n,
});

/** Texto simples → HTML seguro (parágrafos e intertítulos). */
function bodyHtml(body, esc) {
  return String(body).split(/\n{2,}/).map((blk) => blk.trim()).filter(Boolean).map((blk) => {
    if (/^## /.test(blk)) return '<h2>' + esc(blk.replace(/^##\s+/, '').split('\n')[0]) + '</h2>' + (blk.includes('\n') ? '<p>' + esc(blk.split('\n').slice(1).join('\n').trim()).replace(/\n/g, '<br>') + '</p>' : '');
    return '<p>' + esc(blk).replace(/\n/g, '<br>') + '</p>';
  }).join('\n');
}

module.exports = { CATEGORIES, CAT, save, remove, adminList, adminGet, list, getPublic, recentIds, counts, bodyHtml, pathOf, excerpt };
