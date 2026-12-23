'use strict';
/** Infraestrutura dos testes: banco em memória, servidor HTTP real em porta aleatória e um servidor RSS falso. */
process.env.DATABASE_PATH = ':memory:';
process.env.RATE_LIMIT_DISABLED = '1';
process.env.SCRYPT_N = '1024';
process.env.NEWS_AUTOSTART = 'false';
process.env.ALLOW_PRIVATE_FEEDS = 'true';
process.env.BASE_URL = 'https://pulso67.teste.br';
process.env.ENV_FILE = '/nonexistent.env';

const http = require('node:http');
const path = require('node:path');
const root = path.join(__dirname, '..', 'backend');
const db = require(path.join(root, 'lib/db'));
const users = require(path.join(root, 'repositories/userRepository'));
const news = require(path.join(root, 'services/newsService'));
const { hashPassword } = require(path.join(root, 'lib/security'));
const { createServer } = require(path.join(root, 'app'));

const RSS = (items, title = 'Feed de teste') => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>${title}</title>${items.join('')}</channel></rss>`;
const item = (n, extra = '') => `<item><title><![CDATA[Notícia ${n} &amp; mais]]></title><link>https://exemplo.com/materia-${n}</link><guid isPermaLink="false">guid-${n}</guid>
<description><![CDATA[<img src="http://img.exemplo.com/${n}.jpg"/><p>Resumo da <b>notícia</b> ${n}.</p>]]></description><pubDate>${new Date(Date.now() - n * 60000).toUTCString()}</pubDate>${extra}</item>`;

/** Servidor RSS falso. feeds['/a.xml'] = corpo; status['/b.xml'] = 500. */
async function fakeFeeds() {
  const state = { feeds: {}, status: {} };
  const srv = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (state.status[p]) { res.writeHead(state.status[p]); return res.end('erro'); }
    if (state.feeds[p] === undefined) { res.writeHead(404); return res.end('nada'); }
    res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=utf-8' }); res.end(state.feeds[p]);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  state.base = `http://127.0.0.1:${srv.address().port}`;
  state.close = () => srv.close();
  return state;
}

async function addUser(name, email, role) { return users.create({ name, email, passwordHash: await hashPassword('Senha12345'), role }); }

async function boot() {
  db.init();
  news.seedFeeds();
  // fonte fictícia de MS só para os testes (o G1 não é mais padrão); fica na frente da UOL
  db.run("INSERT INTO feeds (name, short_name, region, url, site_url, position) VALUES ('Fonte MS (teste)', 'MS Teste', 'ms', 'http://teste.invalid/ms.xml', '', -1)");
  await addUser('Dono Teste', 'dono@teste.com', 'admin');
  await addUser('Editor Teste', 'editor@teste.com', 'staff');
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

/** Cliente HTTP com cookie + CSRF. */
function client(base) {
  const c = { cookie: '', csrf: '' };
  c.call = async (method, p, body, opts = {}) => {
    const headers = { Cookie: c.cookie };
    if (c.csrf) headers['X-CSRF-Token'] = c.csrf;
    Object.assign(headers, opts.headers || {});
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const r = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie');
    if (sc) c.cookie = sc.split(';')[0];
    const t = await r.text();
    let json = null; try { json = JSON.parse(t); } catch (e) { json = t; }
    return { status: r.status, json, headers: r.headers };
  };
  c.session = async () => { const r = await c.call('GET', '/api/session'); c.csrf = r.json.csrfToken; return r.json; };
  c.login = async (email, password = 'Senha12345') => { await c.session(); const r = await c.call('POST', '/api/auth/login', { email, password }); await c.session(); return r; };
  return c;
}

module.exports = { boot, client, fakeFeeds, RSS, item, db, news, root };
