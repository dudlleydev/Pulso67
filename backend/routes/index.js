'use strict';
/**
 * API.  Pública: /api/site, /api/news, /api/sources, /api/reports, /api/contact (sem login).
 *       Painel: /api/admin/* (exige login; 'admin' acessa tudo, 'staff' só denúncias, mensagens e notícias).
 */
const { Router } = require('../lib/router');
const auth = require('../services/authService');
const settings = require('../services/settingsService');
const news = require('../services/newsService');
const reports = require('../services/reportService');
const articles = require('../services/articleService');
const uploads = require('../services/uploadService');
const admin = require('../services/adminService');
const users = require('../repositories/userRepository');
const { E } = require('../lib/errors');
const rateLimit = require('../lib/rateLimit');

const id = (ctx) => { const n = Number(ctx.params.id); if (!Number.isInteger(n) || n < 1) throw E.notFound(); return n; };

function buildRouter() {
  const r = new Router();
  const audit = (ctx, action, entity, entityId) => users.audit(ctx.user && ctx.user.id, action, entity, entityId, null, ctx.ip);
  const A = { auth: 'user' };
  const pub = (ctx) => rateLimit.check('public', ctx.ip);

  /* ---------------- sessão / login (painel) ---------------- */
  r.get('/api/session', { session: 'create' }, (ctx) => ({ csrfToken: ctx.session.csrf, user: ctx.user ? auth.toUser(ctx.user) : null }));
  r.post('/api/auth/login', { rate: 'auth' }, (ctx) => auth.login(ctx, ctx.body));
  r.post('/api/auth/logout', (ctx) => auth.logout(ctx));
  r.post('/api/auth/change-password', { auth: 'user', rate: 'auth' }, (ctx) => auth.changePassword(ctx, ctx.body));

  /* ---------------- público ---------------- */
  r.get('/api/health', () => ({ ok: true }));
  r.get('/api/site', () => ({ settings: settings.getAll(), categories: reports.CATEGORIES.map(([value, label]) => ({ value, label })) }));
  r.get('/api/sources', () => ({ items: news.publicSources() }));
  r.get('/api/news', (ctx) => { pub(ctx); return news.list(ctx.query); });
  r.get('/api/news/status', (ctx) => { pub(ctx); return news.status(ctx.query.after_id); });
  r.get('/api/news/:id', (ctx) => { pub(ctx); const n = news.getPublic(id(ctx)); if (!n) throw E.notFound('Notícia não encontrada.'); return n; });
  r.get('/api/articles', (ctx) => { pub(ctx); return articles.list(ctx.query); });
  r.get('/api/articles/:id', (ctx) => { pub(ctx); const a = articles.getPublic(id(ctx)); if (!a) throw E.notFound('Matéria não encontrada.'); return a; });
  r.post('/api/reports', { csrf: 'origin', rate: 'report' }, (ctx) => { ctx.status = 201; return reports.create(ctx.body); });
  r.post('/api/contact', { csrf: 'origin', rate: 'contact' }, (ctx) => { ctx.status = 201; return reports.createContact(ctx.body); });

  /* ---------------- painel: resumo ---------------- */
  r.get('/api/admin/summary', { ...A }, () => ({
    reports: reports.reportCounts(), contacts: reports.contactCounts(), news: news.counts(),
    latest: reports.list({ limit: 5 }).items,
  }));

  /* ---------------- denúncias ---------------- */
  const D = { auth: 'user', mod: 'denuncias' };
  r.get('/api/admin/reports', D, (ctx) => reports.list(ctx.query));
  r.get('/api/admin/reports/:id', D, (ctx) => reports.get(id(ctx)));
  r.put('/api/admin/reports/:id', D, (ctx) => { const out = reports.update(id(ctx), ctx.body, ctx.user.id); audit(ctx, 'report.update', 'report', ctx.params.id); return out; });
  r.del('/api/admin/reports/:id', { auth: 'admin' }, (ctx) => { reports.remove(id(ctx)); audit(ctx, 'report.delete', 'report', ctx.params.id); return { ok: true }; });

  /* ---------------- mensagens de contato ---------------- */
  const M = { auth: 'user', mod: 'mensagens' };
  r.get('/api/admin/contacts', M, (ctx) => reports.listContacts(ctx.query));
  r.put('/api/admin/contacts/:id', M, (ctx) => { reports.setContactStatus(id(ctx), ctx.body && ctx.body.status); return { ok: true }; });
  r.del('/api/admin/contacts/:id', { auth: 'admin' }, (ctx) => { reports.removeContact(id(ctx)); audit(ctx, 'contact.delete', 'contact', ctx.params.id); return { ok: true }; });

  /* ---------------- notícias e fontes ---------------- */
  const N = { auth: 'user', mod: 'noticias' };
  r.get('/api/admin/news', N, (ctx) => news.adminList(ctx.query));
  r.put('/api/admin/news/:id', N, (ctx) => { news.setHidden(id(ctx), !!(ctx.body && ctx.body.hidden)); audit(ctx, ctx.body && ctx.body.hidden ? 'news.hide' : 'news.show', 'news', ctx.params.id); return { ok: true }; });
  r.post('/api/admin/news/refresh', { ...N, rate: 'backup' }, async (ctx) => { const out = await news.refreshAll(); audit(ctx, 'news.refresh', 'feed', null); return { results: out }; });
  r.get('/api/admin/articles', N, (ctx) => articles.adminList(ctx.query));
  r.get('/api/admin/articles/:id', N, (ctx) => articles.adminGet(id(ctx)));
  r.post('/api/admin/articles', N, (ctx) => { const nid = articles.save(null, ctx.body, ctx.user); audit(ctx, 'article.create', 'article', nid); ctx.status = 201; return { id: nid }; });
  r.put('/api/admin/articles/:id', N, (ctx) => { articles.save(id(ctx), ctx.body, ctx.user); audit(ctx, 'article.update', 'article', ctx.params.id); return { id: id(ctx) }; });
  r.del('/api/admin/articles/:id', N, (ctx) => { articles.remove(id(ctx)); audit(ctx, 'article.delete', 'article', ctx.params.id); return { ok: true }; });
  r.post('/api/admin/uploads', { ...N, raw: uploads.MAX, rate: 'upload' }, (ctx) => { ctx.status = 201; return uploads.saveImage(ctx.rawBody); });
  r.get('/api/admin/feeds', { auth: 'admin' }, () => ({ items: news.listFeeds() }));
  r.post('/api/admin/feeds', { auth: 'admin' }, (ctx) => { const nid = news.saveFeed(null, ctx.body); audit(ctx, 'feed.create', 'feed', nid); ctx.status = 201; return { id: nid }; });
  r.put('/api/admin/feeds/:id', { auth: 'admin' }, (ctx) => { news.saveFeed(id(ctx), ctx.body); audit(ctx, 'feed.update', 'feed', ctx.params.id); return { id: id(ctx) }; });
  r.del('/api/admin/feeds/:id', { auth: 'admin' }, (ctx) => { news.deleteFeed(id(ctx)); audit(ctx, 'feed.delete', 'feed', ctx.params.id); return { ok: true }; });
  r.post('/api/admin/feeds/:id/refresh', { auth: 'admin', rate: 'backup' }, async (ctx) => news.refreshOne(id(ctx)));

  /* ---------------- configurações, equipe, backup ---------------- */
  r.get('/api/admin/settings', { auth: 'admin' }, () => settings.getAll());
  r.put('/api/admin/settings', { auth: 'admin' }, (ctx) => { const out = settings.save(ctx.body); audit(ctx, 'settings.update', 'settings', null); return out; });
  r.get('/api/admin/users', { auth: 'admin' }, () => ({ items: admin.listUsers() }));
  r.post('/api/admin/users', { auth: 'admin' }, (ctx) => admin.saveUser(null, ctx.body, ctx.user));
  r.put('/api/admin/users/:id', { auth: 'admin' }, (ctx) => admin.saveUser(id(ctx), ctx.body, ctx.user));
  r.get('/api/admin/audit', { auth: 'admin' }, () => ({ items: users.recentAudit(100) }));
  r.get('/api/admin/backup', { auth: 'admin', rate: 'backup' }, (ctx) => { audit(ctx, 'backup.download', 'system', null); return admin.backup(); });
  return r;
}
module.exports = { buildRouter };
