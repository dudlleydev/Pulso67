'use strict';
/**
 * Aplicação HTTP (sem frameworks): segurança, arquivos estáticos do site e despacho da API.
 *
 * Camadas de proteção aplicadas a TODA requisição /api:
 *   limite de taxa por IP -> sessão (cookie HttpOnly) -> CSRF (header X-CSRF-Token + checagem de Origin)
 *   -> autenticação/permissão da rota -> validação no serviço -> resposta JSON padronizada.
 */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const config = require('./config');
const { buildRouter } = require('./routes');
const sessionService = require('./services/sessionService');
const rateLimit = require('./lib/rateLimit');
const { HttpError, E } = require('./lib/errors');
const { readBody, sendJson, clientIp } = require('./lib/http');
const { safeEqual } = require('./lib/security');
const { canAccess } = require('./models/permissions');
const logger = require('./lib/logger');

const settingsService = require('./services/settingsService');
const news = require('./services/newsService');
const articles = require('./services/articleService');
const uploads = require('./services/uploadService');

const router = buildRouter();
const JSON_LIMIT = 100 * 1024;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/* ------------------------------ cabeçalhos de segurança ------------------------------ */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: https:",   // fotos das notícias vêm dos sites de origem (UOL, BBC...)
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (config.https) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

/* ------------------------------ API ------------------------------ */
function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return; // requisições same-origin de navegadores antigos/ferramentas: o token CSRF ainda é exigido
  let host;
  try { host = new URL(origin).host; } catch (e) { throw E.forbidden('Origem inválida.', 'CSRF_INVALID'); }
  const allowed = new Set([req.headers.host, new URL(config.baseUrl).host]);
  if (config.trustProxy && req.headers['x-forwarded-host']) allowed.add(String(req.headers['x-forwarded-host']).split(',')[0].trim());
  if (!allowed.has(host)) throw E.forbidden('Origem não permitida.', 'CSRF_INVALID');
}

function errorBody(err) {
  return { error: { code: err.code, message: err.message, ...(err.fields ? { fields: err.fields } : {}) } };
}

async function handleApi(req, res, url) {
  const ctx = {
    req, res, ip: clientIp(req), url, query: Object.fromEntries(url.searchParams), params: {}, body: {}, rawBody: null,
    cookies: [], headers: {}, status: 200, session: null, user: null,
  };
  const reply = (status, body, extra = {}) => {
    const headers = { ...ctx.headers, ...extra };
    if (ctx.cookies.length) headers['Set-Cookie'] = ctx.cookies;
    sendJson(res, status, body, headers);
  };
  try {
    rateLimit.check('api', ctx.ip);
    const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    const { route, params, pathMatched } = router.match(req.method, pathname);
    if (!route) {
      if (pathMatched) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Método não permitido.');
      throw E.notFound('Rota não encontrada.');
    }
    const opts = route.opts;
    ctx.params = params;
    if (opts.rate) rateLimit.check(opts.rate, ctx.ip);

    ctx.session = sessionService.resolve(req);
    if (opts.session === 'create' && !ctx.session) ctx.session = sessionService.start(ctx, null);
    ctx.user = ctx.session ? ctx.session.user : null;

    if (MUTATING.has(req.method) && opts.csrf === 'origin') {
      checkOrigin(req); // formulários públicos (sem login): confere a origem, não há sessão para proteger
    } else if (MUTATING.has(req.method) && opts.csrf !== false) {
      checkOrigin(req);
      const token = req.headers['x-csrf-token'];
      if (!ctx.session || typeof token !== 'string' || !safeEqual(token, ctx.session.csrf)) {
        throw E.forbidden('Sua sessão expirou. Recarregue a página e tente novamente.', 'CSRF_INVALID');
      }
    }
    if (opts.auth) {
      if (!ctx.user) throw E.unauthenticated();
      if (opts.auth === 'admin' && ctx.user.role !== 'admin') throw E.forbidden();
      if (opts.mod && !canAccess(ctx.user.role, opts.mod)) throw E.forbidden();
    }

    if (MUTATING.has(req.method) && !opts.stream) {
      if (opts.raw) {
        ctx.rawBody = await readBody(req, opts.raw);
      } else {
        const buf = await readBody(req, JSON_LIMIT);
        if (buf.length) {
          try { ctx.body = JSON.parse(buf.toString('utf8')); } catch (e) { throw E.badRequest('JSON inválido.'); }
        }
      }
    }

    const out = await route.handler(ctx);
    if (out && out.raw) {
      const headers = { 'Cache-Control': 'no-store', ...out.headers };
      if (ctx.cookies.length) headers['Set-Cookie'] = ctx.cookies;
      res.writeHead(out.status || 200, headers);
      res.end(out.body);
      return;
    }
    reply(ctx.status, out);
  } catch (err) {
    if (err instanceof HttpError) {
      reply(err.status, errorBody(err), err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : {});
    } else {
      logger.error(`Erro não tratado em ${req.method} ${url.pathname}`, err);
      reply(500, errorBody({ code: 'INTERNAL_ERROR', message: 'Ocorreu um erro inesperado. Tente novamente em instantes.' }));
    }
  }
}

/* ------------------------------ arquivos estáticos ------------------------------ */
/** Muda a cada inicialização: o navegador (e o cache da hospedagem) baixa JS/CSS novos após cada deploy. */
const ASSET_V = Date.now().toString(36);
const bust = (html) => html.replace(/(src|href)="(\/(?:js|css)\/[^"?]+)"/g, `$1="$2?v=${ASSET_V}"`);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};
// Somente estas pastas são públicas. backend/, database/, data/, docs/, tests/, .env e package.json NUNCA são servidos.
const PUBLIC_DIRS = new Set(['css', 'js', 'assets']);
const PUBLIC_PAGES = new Set(['index.html', 'denuncia.html', 'contato.html', 'privacidade.html', '404.html']);
const ADMIN_DIRS = new Set(['css', 'js']);

function send404(req, res, wantsHtml) {
  const file = path.join(config.root, '404.html');
  if (wantsHtml && fs.existsSync(file)) {
    const body = Buffer.from(bust(fs.readFileSync(file, 'utf8').replace(/\{\{BASE\}\}/g, config.baseUrl)));
    res.writeHead(404, { 'Content-Type': MIME['.html'], 'Content-Length': body.length, 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  sendJson(res, 404, errorBody({ code: 'NOT_FOUND', message: 'Não encontrado.' }));
}

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let ssrCache = { at: 0, html: '' };
/** Manchetes em HTML simples dentro da página inicial: aparecem para o Google e antes do JavaScript carregar. */
function headlinesHtml() {
  if (Date.now() - ssrCache.at < 60_000) return ssrCache.html;
  let html = '';
  try {
    const own = articles.list({ limit: 6 }).items;
    const { items } = news.list({ limit: 12 });
    html = (items.length || own.length) ? '<ul class="ssr-list">' + own.map((a) => `<li><a href="${a.path}">${esc(a.title)}</a> <span>Pulso67</span></li>`).join('') + items.map((n) => `<li><a href="/noticia/${n.id}">${esc(n.title)}</a> <span>${esc(n.source.short)}</span></li>`).join('') + '</ul>' : '';
  } catch (e) { html = ''; }
  ssrCache = { at: Date.now(), html };
  return html;
}
function serveIndex(req, res) {
  let body;
  try { body = fs.readFileSync(path.join(config.root, 'index.html'), 'utf8'); } catch (e) { return send404(req, res, true); }
  body = bust(body.replace('<!--HEADLINES-->', headlinesHtml()).replace(/\{\{BASE\}\}/g, config.baseUrl));
  const buf = Buffer.from(body);
  res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

/** Página de uma notícia: título, foto e resumo dentro do Pulso67 + botão para a matéria completa na fonte. */
function serveArticle(req, res, rawId) {
  const id = /^\d{1,9}$/.test(rawId) ? Number(rawId) : 0;
  const n = id ? news.getPublic(id) : null;
  let tpl;
  try { tpl = fs.readFileSync(path.join(config.root, 'noticia.html'), 'utf8'); } catch (e) { return send404(req, res, true); }
  if (!n) return send404(req, res, true);
  const when = new Date(n.published_at).toLocaleString('pt-BR', { timeZone: config.timezone, dateStyle: 'long', timeStyle: 'short' });
  const desc = n.summary.length > 200 ? n.summary.slice(0, 197) + '…' : n.summary;
  const article = `<nav class="crumbs" aria-label="Você está em"><a href="/">Início</a> › <a href="/?fonte=${n.source.id}">${esc(n.source.short)}</a></nav>
<div class="meta"><span class="badge">${esc(n.source.short)}</span><time class="time" datetime="${esc(n.published_at)}">${esc(when)}</time></div>
<h1>${esc(n.title)}</h1>
${n.image ? `<figure class="art-img"><img data-news="1" src="${esc(n.image)}" alt="" referrerpolicy="no-referrer"></figure>` : ''}
${n.summary ? `<p class="lead">${esc(n.summary)}</p>` : ''}
<div class="alert info">Este é o resumo divulgado pelo veículo de origem. A matéria completa, com todas as informações, está no <b>${esc(n.source.name)}</b>.</div>
<div class="art-actions"><a class="btn orange big" id="go-source" href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">Continuar lendo no ${esc(n.source.name)} ↗</a>
<a class="btn wa" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(n.title + ' ' + config.baseUrl + '/noticia/' + n.id)}">Compartilhar no WhatsApp</a></div>
<p class="small" style="margin-top:14px">Fonte: ${esc(n.source.name)}. Texto e foto pertencem ao veículo; o Pulso67 apenas divulga a manchete e leva você à matéria original.</p>`;
  const body = tpl.replace('<!--ARTICLE-->', article).replace(/\{\{TITLE\}\}/g, esc(n.title)).replace(/\{\{DESC\}\}/g, esc(desc || n.title))
    .replace(/\{\{IMG\}\}/g, esc(n.image || config.baseUrl + '/assets/img/logo.jpg')).replace(/\{\{ID\}\}/g, String(n.id)).replace(/\{\{BASE\}\}/g, config.baseUrl);
  const buf = Buffer.from(body);
  res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Length': buf.length, 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer-when-downgrade' });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

/** Matéria escrita pela equipe: /materia/ID-titulo */
function serveMateria(req, res, rawSlug) {
  const m = /^(\d{1,9})(?:-[a-z0-9-]*)?$/.exec(rawSlug);
  const a = m ? articles.getPublic(Number(m[1])) : null;
  let tpl;
  try { tpl = fs.readFileSync(path.join(config.root, 'materia.html'), 'utf8'); } catch (e) { return send404(req, res, true); }
  if (!a) return send404(req, res, true);
  if (rawSlug !== a.path.slice('/materia/'.length)) { res.writeHead(301, { Location: a.path }); return res.end(); }
  const canon = config.baseUrl + a.path;
  const when = new Date(a.published_at).toLocaleString('pt-BR', { timeZone: config.timezone, dateStyle: 'long', timeStyle: 'short' });
  const desc = articles.excerpt(a.subtitle || a.body, 200);
  const article = `<nav class="crumbs" aria-label="Você está em"><a href="/">Início</a> › <a href="/#materias">Matérias</a> › ${esc(a.category_label)}</nav>
<div class="meta"><span class="badge">${esc(a.category_label)}</span></div>
<h1>${esc(a.title)}</h1>
${a.subtitle ? `<p class="lead">${esc(a.subtitle)}</p>` : ''}
<p class="byline">Por <b>${esc(a.author)}</b> · <time datetime="${esc(a.published_at)}">${esc(when)}</time></p>
${a.image ? `<figure class="art-img"><img src="${esc(a.image)}" alt="${esc(a.title)}">${a.image_credit ? `<figcaption>Foto: ${esc(a.image_credit)}</figcaption>` : ''}</figure>` : ''}
<div class="art-body">${articles.bodyHtml(a.body, esc)}</div>
<div class="art-actions"><a class="btn wa" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(a.title + ' ' + canon)}">Compartilhar no WhatsApp</a>
<a class="btn orange" href="/contato.html">Comunicar erro ou enviar sugestão</a></div>`;
  const img = a.image ? config.baseUrl + a.image : config.baseUrl + '/assets/img/logo.jpg';
  const body = tpl.replace('<!--ARTICLE-->', article).replace(/\{\{TITLE\}\}/g, esc(a.title)).replace(/\{\{DESC\}\}/g, esc(desc || a.title))
    .replace(/\{\{IMG\}\}/g, esc(img)).replace(/\{\{CANON\}\}/g, esc(canon)).replace(/\{\{BASE\}\}/g, config.baseUrl);
  const buf = Buffer.from(bust(body));
  res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

/** Fotos enviadas pelo painel (ficam numa pasta fora do código). */
function serveUpload(req, res, name) {
  const f = uploads.fileOf(name);
  if (!f) return send404(req, res, false);
  const st = fs.statSync(f.full);
  res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': st.size, 'Cache-Control': 'public, max-age=31536000, immutable' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(f.full).pipe(res);
}

/** robots.txt e sitemap.xml gerados com o endereço público (BASE_URL). */
function serveSeo(req, res, pathname) {
  const base = config.baseUrl;
  let body, type;
  if (pathname === '/robots.txt') {
    type = 'text/plain; charset=utf-8';
    body = `User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/\n\nSitemap: ${base}/sitemap.xml\n`;
  } else {
    type = 'application/xml; charset=utf-8';
    const day = new Date().toISOString().slice(0, 10);
    const pages = [['/', 'hourly', '1.0'], ['/denuncia.html', 'monthly', '0.7'], ['/contato.html', 'monthly', '0.6'], ['/privacidade.html', 'yearly', '0.3']];
    body = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
      + pages.map(([p, ch, pr]) => `  <url><loc>${base}${p}</loc><lastmod>${day}</lastmod><changefreq>${ch}</changefreq><priority>${pr}</priority></url>`).join('\n')
      + '\n' + articles.recentIds(200).map((ap) => `  <url><loc>${base}${ap}</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>`).join('\n') + '\n' + news.recentIds(200).map((nid) => `  <url><loc>${base}/noticia/${nid}</loc><changefreq>never</changefreq><priority>0.5</priority></url>`).join('\n') + '\n</urlset>\n';
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'public, max-age=3600' });
  res.end(req.method === 'HEAD' ? undefined : body);
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }
  let p;
  try { p = decodeURIComponent(pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (p.includes('\0') || p.includes('\\')) { res.writeHead(400); return res.end(); }
  if (p === '/admin') { res.writeHead(301, { Location: '/admin/' }); return res.end(); }
  if (p === '/robots.txt' || p === '/sitemap.xml') return serveSeo(req, res, p);
  const mat = /^\/materia\/([^/]+)\/?$/.exec(p);
  if (mat) return serveMateria(req, res, mat[1]);
  const upl = /^\/uploads\/([^/]+)$/.exec(p);
  if (upl) return serveUpload(req, res, upl[1]);
  const art = /^\/noticia\/([^/]+)\/?$/.exec(p);
  if (art) return serveArticle(req, res, art[1]);
  if (p === '/' || p === '/index.html') return serveIndex(req, res);
  if (p.endsWith('/')) p += 'index.html';

  const parts = p.split('/').filter(Boolean);
  const ext = path.extname(p).toLowerCase();
  const wantsHtml = !ext || ext === '.html';
  if (parts.some((s) => s.startsWith('.') || s === '..') || !MIME[ext]) return send404(req, res, wantsHtml);
  const isAdmin = parts[0] === 'admin';
  let allowed;
  if (isAdmin) allowed = (parts.length === 2 && parts[1] === 'index.html') || (parts.length >= 3 && ADMIN_DIRS.has(parts[1]));
  else allowed = parts.length === 1 ? PUBLIC_PAGES.has(parts[0]) : PUBLIC_DIRS.has(parts[0]);
  if (!allowed) return send404(req, res, wantsHtml);

  const base = config.root;
  const full = path.join(base, ...parts);
  if (!full.startsWith(base + path.sep)) return send404(req, res, wantsHtml);

  let st;
  try { st = fs.statSync(full); } catch (e) { return send404(req, res, wantsHtml); }
  if (!st.isFile()) return send404(req, res, wantsHtml);

  const headers = { 'Content-Type': MIME[ext], 'Last-Modified': st.mtime.toUTCString() };
  headers['Cache-Control'] = ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=3600';
  if (isAdmin) headers['X-Robots-Tag'] = 'noindex, nofollow';

  const ims = Date.parse(req.headers['if-modified-since'] || '');
  if (Number.isFinite(ims) && ims >= Math.floor(st.mtimeMs / 1000) * 1000) { res.writeHead(304, headers); return res.end(); }
  if (ext === '.html' && !isAdmin) { // páginas públicas: troca {{BASE}} pelo endereço real do site (canonical, og:url)
    const buf = Buffer.from(bust(fs.readFileSync(full, 'utf8').replace(/\{\{BASE\}\}/g, config.baseUrl)));
    headers['Content-Length'] = buf.length;
    res.writeHead(parts[0] === '404.html' ? 404 : 200, headers);
    return res.end(req.method === 'HEAD' ? undefined : buf);
  }
  headers['Content-Length'] = st.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(full);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

/* ------------------------------ servidor ------------------------------ */
function handler(req, res) {
  securityHeaders(res);
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (e) { res.writeHead(400); return res.end(); }
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((e) => {
      logger.error('Falha inesperada na API', e);
      if (!res.headersSent) sendJson(res, 500, errorBody({ code: 'INTERNAL_ERROR', message: 'Erro interno.' }));
    });
    return;
  }
  serveStatic(req, res, url.pathname);
}

function createServer() {
  const server = http.createServer(handler);
  server.requestTimeout = 60_000;
  server.headersTimeout = 20_000;
  server.keepAliveTimeout = 5_000;
  return server;
}

module.exports = { createServer, handler };
