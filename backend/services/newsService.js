'use strict';
/**
 * Notícias por RSS. Busca os feeds cadastrados (padrão: G1 Mato Grosso do Sul e UOL Notícias) a cada
 * NEWS_REFRESH_MINUTES minutos e guarda SÓ manchete, resumo curto, foto e o link da matéria original.
 * O texto completo pertence ao veículo: o leitor sempre é levado ao site de origem.
 */
const dns = require('node:dns').promises;
const net = require('node:net');
const config = require('../config');
const db = require('../lib/db');
const logger = require('../lib/logger');
const { E } = require('../lib/errors');
const { Fields } = require('../lib/validators');
const { parseFeed, safeUrl, truncate } = require('../lib/rss');
const { sqlDate, sqlNow, sqlAgo } = require('../lib/dates');

const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

/** Fontes cadastradas na primeira execução. Podem ser editadas no painel (Fontes de notícias). */
const REGIONS = { ms: 'Mato Grosso do Sul', brasil: 'Brasil', mundo: 'Mundo' };
const GOOGLE_MUNDO = 'https://news.google.com/rss/headlines/section/topic/WORLD?hl=pt-BR&gl=BR&ceid=BR:pt-419';
const DEFAULT_FEEDS = [
  { name: 'G1 Mato Grosso do Sul', short_name: 'G1 MS', region: 'ms', url: 'https://g1.globo.com/rss/g1/mato-grosso-do-sul/', site_url: 'https://g1.globo.com/ms/mato-grosso-do-sul/' },
  { name: 'UOL Notícias', short_name: 'UOL', region: 'brasil', url: 'https://rss.uol.com.br/feed/noticias.xml', site_url: 'https://www.uol.com.br/' },
];
/** Fontes do mundo todo (adicionadas uma única vez em bancos que já existiam). */
const WORLD_FEEDS = [
  { name: 'G1 Mundo', short_name: 'G1 Mundo', region: 'mundo', url: 'https://g1.globo.com/rss/g1/mundo/', site_url: 'https://g1.globo.com/mundo/' },
  { name: 'BBC News Brasil', short_name: 'BBC Brasil', region: 'mundo', url: 'https://feeds.bbci.co.uk/portuguese/rss.xml', site_url: 'https://www.bbc.com/portuguese' },
  { name: 'DW Brasil', short_name: 'DW', region: 'mundo', url: 'https://rss.dw.com/xml/rss-br-all', site_url: 'https://www.dw.com/pt-br/' },
  { name: 'Google Notícias — Mundo', short_name: 'Google Mundo', region: 'mundo', url: GOOGLE_MUNDO, site_url: 'https://news.google.com/' },
  { name: 'BBC World (inglês)', short_name: 'BBC World', region: 'mundo', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', site_url: 'https://www.bbc.com/news/world' },
];
/** Se o endereço principal falhar, tenta estes (o painel continua mostrando o endereço cadastrado). */
const FALLBACKS = {
  'https://g1.globo.com/rss/g1/mundo/': [GOOGLE_MUNDO],
  'https://g1.globo.com/rss/g1/mato-grosso-do-sul/': ['https://news.google.com/rss/search?q=site:g1.globo.com/ms&hl=pt-BR&gl=BR&ceid=BR:pt-419'],
};
function seedFeeds() {
  // bancos criados por versões antigas não têm a coluna "region"
  if (!db.all('PRAGMA table_info(feeds)').some((c) => c.name === 'region')) {
    db.exec("ALTER TABLE feeds ADD COLUMN region TEXT NOT NULL DEFAULT 'brasil'");
    db.run("UPDATE feeds SET region = 'ms' WHERE url = ?", DEFAULT_FEEDS[0].url);
  }
  const ins = (f, i) => db.run('INSERT OR IGNORE INTO feeds (name, short_name, region, url, site_url, position) VALUES (?, ?, ?, ?, ?, ?)', f.name, f.short_name, f.region, f.url, f.site_url, i);
  if (!db.get('SELECT 1 AS x FROM feeds LIMIT 1')) DEFAULT_FEEDS.forEach(ins);
  if (!db.get("SELECT 1 AS x FROM settings WHERE key = 'world_feeds_added'")) {
    WORLD_FEEDS.forEach((f, i) => ins(f, 10 + i));
    db.run("INSERT INTO settings (key, value) VALUES ('world_feeds_added', '1')");
  }
}

/* ---- segurança do endereço do feed (evita que o servidor seja usado para acessar redes internas) ---- */
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (net.isIPv6(ip)) { const x = ip.toLowerCase(); return x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80') || x.startsWith('::ffff:'); }
  return true;
}
async function assertPublicHost(urlStr) {
  if (config.news.allowPrivateHosts) return;
  const host = new URL(urlStr).hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('Endereço interno não é permitido.');
  if (net.isIP(host)) { if (isPrivateIp(host)) throw new Error('Endereço interno não é permitido.'); return; }
  const addrs = await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('O endereço aponta para uma rede interna.');
}

async function readLimited(res) {
  const reader = res.body.getReader();
  const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { try { await reader.cancel(); } catch (e) { /* ignora */ } throw new Error('O feed é grande demais.'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
function decodeBody(buf, contentType) {
  const head = buf.subarray(0, 300).toString('latin1');
  const enc = (/charset=([\w-]+)/i.exec(contentType || '') || /<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(head) || [])[1];
  try { return new TextDecoder(enc || 'utf-8').decode(buf); } catch (e) { return buf.toString('utf8'); }
}
async function fetchFeedXml(url) {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHost(current);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(current, {
        redirect: 'manual', signal: ctl.signal,
        headers: { 'User-Agent': `Pulso67/1.0 (+${config.baseUrl})`, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5' },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        current = new URL(res.headers.get('location'), current).toString();
        if (!/^https?:/i.test(current)) throw new Error('Redirecionamento inválido.');
        continue;
      }
      if (!res.ok) throw new Error(`O site respondeu HTTP ${res.status}.`);
      return decodeBody(await readLimited(res), res.headers.get('content-type'));
    } finally { clearTimeout(timer); }
  }
  throw new Error('Redirecionamentos demais.');
}

function store(feedId, items) {
  const now = new Date();
  const maxFuture = now.getTime() + 3600_000;
  db.tx(() => {
    for (const it of items.slice(0, config.news.maxPerFeed)) {
      const d = it.date && it.date.getTime() <= maxFuture ? it.date : now;
      db.run(`INSERT INTO news (feed_id, guid, title, link, summary, image_url, published_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(feed_id, guid) DO UPDATE SET title = excluded.title, summary = excluded.summary, link = excluded.link,
          image_url = COALESCE(excluded.image_url, news.image_url)`, feedId, it.guid, it.title, it.link, it.summary, it.image, sqlDate(d));
    }
  });
}

async function refreshFeed(feed) {
  const before = db.get('SELECT COUNT(*) AS n FROM news WHERE feed_id = ?', feed.id).n;
  try {
    let parsed = null; let firstErr = null;
    for (const u of [feed.url, ...(FALLBACKS[feed.url] || [])]) {
      try {
        const p = parseFeed(await fetchFeedXml(u));
        if (!p.items.length) throw new Error('O feed não trouxe nenhuma notícia.');
        parsed = p; break;
      } catch (e) { if (!firstErr) firstErr = e; }
    }
    if (!parsed) throw firstErr;
    store(feed.id, parsed.items);
    const after = db.get('SELECT COUNT(*) AS n FROM news WHERE feed_id = ?', feed.id).n;
    db.run("UPDATE feeds SET last_fetched_at = ?, last_ok_at = ?, last_status = 'ok', last_error = NULL, last_count = ? WHERE id = ?", sqlNow(), sqlNow(), parsed.items.length, feed.id);
    return { ok: true, items: parsed.items.length, added: Math.max(0, after - before) };
  } catch (e) {
    const msg = String(e && e.name === 'AbortError' ? 'Tempo esgotado ao buscar o feed.' : (e && e.message) || e).slice(0, 300);
    db.run("UPDATE feeds SET last_fetched_at = ?, last_status = 'erro', last_error = ? WHERE id = ?", sqlNow(), msg, feed.id);
    logger.warn(`Feed "${feed.name}" falhou: ${msg}`);
    return { ok: false, error: msg };
  }
}

let running = null;
/** Busca todos os feeds ativos, um por vez. Não roda duas vezes ao mesmo tempo. */
function refreshAll() {
  if (running) return running;
  running = (async () => {
    const out = [];
    for (const f of db.all('SELECT * FROM feeds WHERE active = 1 ORDER BY position, id')) out.push({ id: f.id, name: f.name, ...(await refreshFeed(f)) });
    cleanup();
    return out;
  })().finally(() => { running = null; });
  return running;
}
async function refreshOne(id) {
  const f = db.get('SELECT * FROM feeds WHERE id = ?', id);
  if (!f) throw E.notFound('Fonte não encontrada.');
  return { id: f.id, name: f.name, ...(await refreshFeed(f)) };
}
const cleanup = () => db.run('DELETE FROM news WHERE published_at < ?', sqlAgo(config.news.keepDays * 86400_000));

let timer = null;
function startScheduler() {
  if (timer || !config.news.autoStart) return;
  setTimeout(() => refreshAll().catch((e) => logger.error('atualização inicial das notícias', e)), 2000).unref();
  timer = setInterval(() => refreshAll().catch((e) => logger.error('atualização das notícias', e)), config.news.refreshMinutes * 60_000);
  timer.unref();
  logger.info(`Notícias: atualização automática a cada ${config.news.refreshMinutes} min.`);
}
function stopScheduler() { if (timer) { clearInterval(timer); timer = null; } }

/* ------------------------------ site público ------------------------------ */
const iso = (s) => (s ? String(s).replace(' ', 'T') + 'Z' : null);
const pubItem = (r, full) => ({ id: r.id, title: r.title, link: r.link, summary: full ? r.summary : truncate(r.summary, 260), image: r.image_url, published_at: iso(r.published_at), source: { id: r.feed_id, name: r.feed_name, short: r.feed_short || r.feed_name } });
const likeOf = (q) => '%' + String(q).trim().slice(0, 80).replace(/[\\%_]/g, '\\$&') + '%';

function list({ source, region, q, page = 1, limit = 20 } = {}) {
  limit = Math.min(40, Math.max(1, Number(limit) || 20));
  page = Math.max(1, Number(page) || 1);
  const where = ['n.hidden = 0', 'f.active = 1']; const args = [];
  if (source && Number.isInteger(Number(source))) { where.push('n.feed_id = ?'); args.push(Number(source)); }
  if (region && REGIONS[region]) { where.push('f.region = ?'); args.push(region); }
  if (q && String(q).trim()) { const like = likeOf(q); where.push("(n.title LIKE ? ESCAPE '\\' OR n.summary LIKE ? ESCAPE '\\')"); args.push(like, like); }
  const W = where.join(' AND ');
  const total = db.get(`SELECT COUNT(*) AS n FROM news n JOIN feeds f ON f.id = n.feed_id WHERE ${W}`, ...args).n;
  const rows = db.all(`SELECT n.*, f.name AS feed_name, f.short_name AS feed_short FROM news n JOIN feeds f ON f.id = n.feed_id
    WHERE ${W} ORDER BY n.published_at DESC, n.id DESC LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
  return { items: rows.map(pubItem), total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}
/** Alimenta o aviso "X novas notícias": quantas notícias com id maior que after_id existem. */
function status(afterId) {
  const base = 'FROM news n JOIN feeds f ON f.id = n.feed_id WHERE n.hidden = 0 AND f.active = 1';
  const latest = db.get(`SELECT MAX(n.id) AS id ${base}`).id || 0;
  const a = Number(afterId);
  const fresh = Number.isInteger(a) && a > 0 ? db.get(`SELECT COUNT(*) AS n ${base} AND n.id > ?`, a).n : 0;
  return { latest_id: latest, new_count: fresh, updated_at: iso(db.get('SELECT MAX(last_ok_at) AS t FROM feeds WHERE active = 1').t) };
}
const publicSources = () => db.all('SELECT id, name, short_name, site_url, region FROM feeds WHERE active = 1 ORDER BY position, id').map((f) => ({ id: f.id, name: f.name, short: f.short_name || f.name, site_url: f.site_url, region: f.region }));

/** Uma notícia visível (para a página /noticia/ID). null se não existir ou estiver oculta. */
function getPublic(id) {
  const r = db.get(`SELECT n.*, f.name AS feed_name, f.short_name AS feed_short FROM news n JOIN feeds f ON f.id = n.feed_id WHERE n.id = ? AND n.hidden = 0 AND f.active = 1`, id);
  return r ? pubItem(r, true) : null;
}
const recentIds = (limit = 200) => db.all('SELECT n.id FROM news n JOIN feeds f ON f.id = n.feed_id WHERE n.hidden = 0 AND f.active = 1 ORDER BY n.published_at DESC LIMIT ?', limit).map((r) => r.id);

/* ------------------------------ painel ------------------------------ */
const feedView = (f) => ({ id: f.id, name: f.name, short_name: f.short_name, url: f.url, site_url: f.site_url, region: f.region, position: f.position, active: !!f.active, status: f.last_status, error: f.last_error, last_fetched_at: iso(f.last_fetched_at), last_ok_at: iso(f.last_ok_at), last_count: f.last_count, stored: f.stored || 0 });
const listFeeds = () => db.all('SELECT f.*, (SELECT COUNT(*) FROM news n WHERE n.feed_id = f.id) AS stored FROM feeds f ORDER BY position, id').map(feedView);

function saveFeed(id, body) {
  const f = new Fields(body);
  f.str('name', 'Nome', { max: 60 });
  f.str('short_name', 'Rótulo curto', { max: 14, required: false });
  const url = f.str('url', 'Endereço do RSS', { max: 500 });
  f.str('site_url', 'Site do veículo', { max: 300, required: false });
  const region = f.str('region', 'Região', { max: 10, required: false });
  f.int('position', 'Ordem', { min: 0, max: 999, required: false });
  f.bool('active', { def: true });
  const v = f.done();
  const clean = safeUrl(url);
  if (!clean) throw E.validation({ url: 'Use um endereço completo começando com http:// ou https://' });
  const site = v.site_url ? safeUrl(v.site_url) : '';
  if (v.site_url && !site) throw E.validation({ site_url: 'Endereço do site inválido.' });
  const reg = REGIONS[region] ? region : 'brasil';
  const dup = db.get('SELECT id FROM feeds WHERE url = ?', clean);
  if (dup && dup.id !== id) throw E.conflict('Esta fonte já está cadastrada.', 'CONFLICT', { url: 'Já cadastrada.' });
  if (!id) return db.run('INSERT INTO feeds (name, short_name, region, url, site_url, position, active) VALUES (?, ?, ?, ?, ?, ?, ?)', v.name, v.short_name || v.name, reg, clean, site || '', v.position ?? 99, v.active ? 1 : 0).lastInsertRowid;
  if (!db.get('SELECT id FROM feeds WHERE id = ?', id)) throw E.notFound('Fonte não encontrada.');
  db.run('UPDATE feeds SET name = ?, short_name = ?, region = ?, url = ?, site_url = ?, position = ?, active = ? WHERE id = ?', v.name, v.short_name || v.name, reg, clean, site || '', v.position ?? 99, v.active ? 1 : 0, id);
  return id;
}
function deleteFeed(id) { if (!db.run('DELETE FROM feeds WHERE id = ?', id).changes) throw E.notFound('Fonte não encontrada.'); }

function adminList({ q, hidden, page = 1, limit = 25 } = {}) {
  limit = Math.min(100, Math.max(1, Number(limit) || 25)); page = Math.max(1, Number(page) || 1);
  const where = ['1=1']; const args = [];
  if (hidden === '1') where.push('n.hidden = 1');
  if (q && String(q).trim()) { where.push("n.title LIKE ? ESCAPE '\\'"); args.push(likeOf(q)); }
  const W = where.join(' AND ');
  const total = db.get(`SELECT COUNT(*) AS n FROM news n WHERE ${W}`, ...args).n;
  const rows = db.all(`SELECT n.*, f.name AS feed_name, f.short_name AS feed_short FROM news n JOIN feeds f ON f.id = n.feed_id WHERE ${W} ORDER BY n.published_at DESC, n.id DESC LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
  return { items: rows.map((r) => ({ ...pubItem(r), hidden: !!r.hidden })), total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}
function setHidden(id, hidden) { if (!db.run('UPDATE news SET hidden = ? WHERE id = ?', hidden ? 1 : 0, id).changes) throw E.notFound('Notícia não encontrada.'); }
const counts = () => ({
  total: db.get('SELECT COUNT(*) AS n FROM news').n, hidden: db.get('SELECT COUNT(*) AS n FROM news WHERE hidden = 1').n,
  feeds_ok: db.get("SELECT COUNT(*) AS n FROM feeds WHERE active = 1 AND last_status = 'ok'").n,
  feeds_err: db.get("SELECT COUNT(*) AS n FROM feeds WHERE active = 1 AND last_status = 'erro'").n,
  last_ok_at: iso(db.get('SELECT MAX(last_ok_at) AS t FROM feeds').t),
});

module.exports = { REGIONS, FALLBACKS, getPublic, recentIds, seedFeeds, refreshAll, refreshOne, startScheduler, stopScheduler, list, status, publicSources, listFeeds, saveFeed, deleteFeed, adminList, setHidden, counts };
