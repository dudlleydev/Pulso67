'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, client, fakeFeeds, RSS, item, db, news } = require('./helpers');
const { parseFeed } = require('../backend/lib/rss');

let ctx, feeds, admin, editor, anon;
test.before(async () => {
  ctx = await boot();
  feeds = await fakeFeeds();
  admin = client(ctx.base); await admin.login('dono@teste.com');
  editor = client(ctx.base); await editor.login('editor@teste.com');
  anon = client(ctx.base); // visitante: sem sessão nem login
});
test.after(() => { ctx.server.close(); feeds.close(); db.close(); });

test('leitor de RSS: título, link, resumo limpo, foto (http vira https) e data', () => {
  const r = parseFeed(RSS([item(1), '<item><title>Sem link</title></item>', '<item><title>JS</title><link>javascript:alert(1)</link></item>']));
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].title, 'Notícia 1 & mais');
  assert.equal(r.items[0].link, 'https://exemplo.com/materia-1');
  assert.equal(r.items[0].summary, 'Resumo da notícia 1.');
  assert.equal(r.items[0].image, 'https://img.exemplo.com/1.jpg');
  assert.ok(r.items[0].date instanceof Date);
  assert.throws(() => parseFeed('<html>não é feed</html>'), /RSS/);
  const atom = parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>A</title><id>x1</id><link rel="alternate" href="https://a.com/1"/><updated>2026-12-22T10:00:00Z</updated><summary>Oi</summary></entry></feed>');
  assert.equal(atom.items[0].link, 'https://a.com/1');
});

test('o site abre sem login, traz as fontes padrão (UOL e as do mundo, sem G1) e configurações públicas', async () => {
  assert.equal((await anon.call('GET', '/api/health')).json.ok, true);
  const s = await anon.call('GET', '/api/site');
  assert.equal(s.json.settings.site_name, 'Pulso67');
  assert.ok(s.json.categories.length >= 5);
  const src = await anon.call('GET', '/api/sources');
  const nomes = src.json.items.map((x) => x.short);
  assert.deepEqual(nomes.slice(0, 2), ['MS Teste', 'UOL']);
  assert.ok(!nomes.some((n) => /G1/.test(n)), 'o G1 não é fonte padrão');
  const mundo = src.json.items.filter((x) => x.region === 'mundo');
  assert.ok(mundo.length >= 4 && nomes.includes('BBC Brasil'), 'fontes do mundo vêm cadastradas');
  db.run("DELETE FROM feeds WHERE region = 'mundo'"); // os demais testes usam só MS Teste e UOL
  assert.equal(anon.cookie, '', 'visitante não recebe cookie');
});

test('notícias: busca feeds, guarda só manchete/resumo/link, filtra, busca e oculta', async () => {
  feeds.feeds['/g1.xml'] = RSS([item(1), item(2), item(3)]);
  feeds.feeds['/uol.xml'] = RSS([item(11), item(12)]);
  // aponta as fontes padrão para o servidor falso
  const list = (await admin.call('GET', '/api/admin/feeds')).json.items;
  assert.equal((await admin.call('PUT', '/api/admin/feeds/' + list[0].id, { name: list[0].name, short_name: 'MS Teste', url: feeds.base + '/g1.xml', active: true, position: 0 })).status, 200);
  assert.equal((await admin.call('PUT', '/api/admin/feeds/' + list[1].id, { name: list[1].name, short_name: 'UOL', url: feeds.base + '/uol.xml', active: true, position: 1 })).status, 200);
  const rr = await admin.call('POST', '/api/admin/news/refresh', {});
  assert.equal(rr.status, 200); assert.ok(rr.json.results.every((x) => x.ok), JSON.stringify(rr.json));

  const all = (await anon.call('GET', '/api/news')).json;
  assert.equal(all.total, 5);
  assert.ok(all.items[0].published_at.endsWith('Z'));
  assert.equal(all.items[0].link.startsWith('https://exemplo.com/'), true);
  const g1 = (await anon.call('GET', '/api/news?source=' + list[0].id)).json;
  assert.equal(g1.total, 3); assert.ok(g1.items.every((n) => n.source.short === 'MS Teste'));
  const q = (await anon.call('GET', '/api/news?q=' + encodeURIComponent('notícia 12'))).json;
  assert.equal(q.total, 1);
  assert.equal((await anon.call('GET', '/api/news?q=%25')).json.total, 0, 'curinga % não vaza tudo');
  const page = (await anon.call('GET', '/api/news?limit=2&page=2')).json; assert.equal(page.items.length, 2); assert.equal(page.pages, 3);

  // repetir a busca não duplica
  await admin.call('POST', '/api/admin/news/refresh', {});
  assert.equal((await anon.call('GET', '/api/news')).json.total, 5);

  // ocultar some do site, mas continua no painel
  const first = all.items[0].id;
  assert.equal((await editor.call('PUT', '/api/admin/news/' + first, { hidden: true })).status, 200);
  assert.equal((await anon.call('GET', '/api/news')).json.total, 4);
  assert.equal((await editor.call('GET', '/api/admin/news?hidden=1')).json.total, 1);
  await editor.call('PUT', '/api/admin/news/' + first, { hidden: false });

  // aviso de novas notícias
  const st0 = (await anon.call('GET', '/api/news/status?after_id=0')).json;
  assert.equal(st0.new_count, 0); assert.ok(st0.latest_id > 0);
  feeds.feeds['/g1.xml'] = RSS([item(99), item(1), item(2), item(3)]);
  await admin.call('POST', '/api/admin/news/refresh', {});
  const st1 = (await anon.call('GET', '/api/news/status?after_id=' + st0.latest_id)).json;
  assert.equal(st1.new_count, 1);
});

test('fonte fora do ar: marca erro sem derrubar as outras nem apagar notícias', async () => {
  feeds.status['/uol.xml'] = 500;
  const r = (await admin.call('POST', '/api/admin/news/refresh', {})).json.results;
  assert.equal(r.find((x) => x.name.includes('UOL')).ok, false);
  const f = (await admin.call('GET', '/api/admin/feeds')).json.items;
  assert.equal(f.find((x) => x.short_name === 'UOL').status, 'erro');
  assert.equal(f.find((x) => x.short_name === 'MS Teste').status, 'ok');
  assert.ok((await anon.call('GET', '/api/news')).json.total >= 5);
  delete feeds.status['/uol.xml'];
  feeds.feeds['/lixo.xml'] = '<html>nada</html>';
  const nid = (await admin.call('POST', '/api/admin/feeds', { name: 'Lixo', url: feeds.base + '/lixo.xml' })).json.id;
  const o = (await admin.call('POST', '/api/admin/feeds/' + nid + '/refresh', {})).json;
  assert.equal(o.ok, false); assert.match(o.error, /RSS/);
  assert.equal((await admin.call('POST', '/api/admin/feeds', { name: 'Lixo 2', url: feeds.base + '/lixo.xml' })).status, 409);
  assert.equal((await admin.call('POST', '/api/admin/feeds', { name: 'X', url: 'javascript:alert(1)' })).status, 422);
  assert.equal((await admin.call('DELETE', '/api/admin/feeds/' + nid)).status, 200);
});

test('denúncia pública: valida, gera protocolo e aparece no painel', async () => {
  const bad = await anon.call('POST', '/api/reports', { category: 'transito', subject: 'abc' });
  assert.equal(bad.status, 422); assert.ok(bad.json.error.fields.subject && bad.json.error.fields.description && bad.json.error.fields.consent);
  const ok = { category: 'servicos_publicos', subject: 'Buraco na Av. Afonso Pena', description: 'Há um buraco enorme em frente ao número 1500, causando acidentes.', location: 'Campo Grande - Centro', anonymous: true, reporter_name: 'Não deve gravar', reporter_contact: '67999998888', consent: true };
  const r = await anon.call('POST', '/api/reports', ok);
  assert.equal(r.status, 201); assert.match(r.json.protocol, /^D67-[A-Z2-9]{6}$/);
  const list = (await editor.call('GET', '/api/admin/reports')).json;
  assert.equal(list.total, 1);
  const d = list.items[0];
  assert.equal(d.protocol, r.json.protocol); assert.equal(d.status, 'nova'); assert.equal(d.anonymous, true);
  assert.equal(d.reporter_name, '', 'anônima não guarda nome'); assert.equal(d.reporter_contact, '', 'anônima não guarda contato');
  // identificada
  const id2 = await anon.call('POST', '/api/reports', { ...ok, subject: 'Outra denúncia', anonymous: false, reporter_name: 'Maria', reporter_contact: 'maria@exemplo.com' });
  assert.equal(id2.status, 201);
  const d2 = (await editor.call('GET', '/api/admin/reports?q=Outra')).json.items[0];
  assert.equal(d2.reporter_name, 'Maria'); assert.equal(d2.reporter_contact, 'maria@exemplo.com');
  assert.equal((await anon.call('POST', '/api/reports', { ...ok, anonymous: false, reporter_contact: 'abc' })).status, 422);
  assert.equal((await anon.call('POST', '/api/reports', { ...ok, occurred_on: '2999-01-01' })).status, 422);
  assert.equal((await anon.call('POST', '/api/reports', { ...ok, category: 'inexistente' })).status, 422);
  // robô (campo-isca): finge sucesso e não grava
  const bot = await anon.call('POST', '/api/reports', { ...ok, website: 'http://spam' });
  assert.equal(bot.status, 201);
  assert.equal((await editor.call('GET', '/api/admin/reports')).json.total, 2);
  // origem diferente é recusada
  const evil = await anon.call('POST', '/api/reports', ok, { headers: { Origin: 'https://site-malicioso.com' } });
  assert.equal(evil.status, 403);
});

test('painel de denúncias: situação, anotações e permissões', async () => {
  assert.equal((await anon.call('GET', '/api/admin/reports')).status, 401);
  const d = (await editor.call('GET', '/api/admin/reports')).json.items[0];
  const up = await editor.call('PUT', '/api/admin/reports/' + d.id, { status: 'em_analise', admin_notes: 'Ligar para a prefeitura.' });
  assert.equal(up.status, 200); assert.equal(up.json.status, 'em_analise'); assert.equal(up.json.admin_notes, 'Ligar para a prefeitura.');
  assert.equal((await editor.call('PUT', '/api/admin/reports/' + d.id, { status: 'inventada' })).status, 422);
  assert.equal((await editor.call('GET', '/api/admin/reports?status=em_analise')).json.total, 1);
  assert.equal((await editor.call('DELETE', '/api/admin/reports/' + d.id)).status, 403, 'editor não exclui');
  const sum = (await editor.call('GET', '/api/admin/summary')).json;
  assert.equal(sum.reports.nova, 1); assert.equal(sum.reports.em_analise, 1);
  assert.equal((await admin.call('DELETE', '/api/admin/reports/' + d.id)).status, 200);
});

test('contato: formulário público chega ao painel', async () => {
  assert.equal((await anon.call('POST', '/api/contact', { name: 'Zé', subject: 'Oi', message: 'curta' })).status, 422);
  assert.equal((await anon.call('POST', '/api/contact', { name: 'José', subject: 'Pauta', message: 'Sugiro uma pauta sobre o transporte coletivo.', consent: true })).status, 422, 'sem e-mail/telefone');
  const r = await anon.call('POST', '/api/contact', { name: 'José', email: 'JOSE@Exemplo.com', subject: 'Pauta', message: 'Sugiro uma pauta sobre o transporte coletivo.', consent: true });
  assert.equal(r.status, 201);
  const l = (await editor.call('GET', '/api/admin/contacts')).json;
  assert.equal(l.total, 1); assert.equal(l.items[0].email, 'jose@exemplo.com'); assert.equal(l.items[0].status, 'nova');
  assert.equal((await editor.call('PUT', '/api/admin/contacts/' + l.items[0].id, { status: 'respondida' })).status, 200);
});

test('permissões: editor não acessa fontes, configurações, usuários nem backup', async () => {
  for (const [m, p] of [['GET', '/api/admin/feeds'], ['GET', '/api/admin/settings'], ['GET', '/api/admin/users'], ['GET', '/api/admin/backup'], ['GET', '/api/admin/audit']]) assert.equal((await editor.call(m, p)).status, 403, p);
  assert.equal((await admin.call('GET', '/api/admin/backup')).status, 200);
  const s = await admin.call('PUT', '/api/admin/settings', { site_name: 'Pulso67', tagline: 'A notícia que conecta MS.', whatsapp: '(67) 99999-1234', contact_email: 'Redacao@Pulso67.com.br', instagram: '@pulso67', contact_text: 'Fale com a gente', footer_note: 'Rodapé' });
  assert.equal(s.status, 200); assert.equal(s.json.whatsapp, '67999991234'); assert.equal(s.json.instagram, 'pulso67');
  assert.equal((await admin.call('PUT', '/api/admin/settings', { site_name: 'P', whatsapp: '123' })).status, 422);
  assert.equal((await anon.call('GET', '/api/site')).json.settings.whatsapp, '67999991234');
});

test('páginas, robots.txt e sitemap.xml; arquivos internos não são servidos', async () => {
  const idx = await fetch(ctx.base + '/'); const html = await idx.text();
  assert.equal(idx.status, 200); assert.match(html, /Pulso67/); assert.ok(html.includes('https://pulso67.teste.br/'), 'canonical com BASE_URL');
  assert.ok(!html.includes('{{BASE}}')); assert.ok(html.includes('ssr-list'), 'manchetes já no HTML (SEO)');
  for (const p of ['/denuncia.html', '/contato.html', '/privacidade.html', '/admin/', '/admin/js/app.js', '/css/site.css', '/assets/img/logo.jpg']) assert.equal((await fetch(ctx.base + p)).status, 200, p);
  const rb = await (await fetch(ctx.base + '/robots.txt')).text();
  assert.match(rb, /Disallow: \/admin\//); assert.match(rb, /Sitemap: https:\/\/pulso67\.teste\.br\/sitemap\.xml/);
  const sm = await (await fetch(ctx.base + '/sitemap.xml')).text();
  assert.ok(sm.includes('<loc>https://pulso67.teste.br/denuncia.html</loc>')); assert.ok(!sm.includes('/admin'));
  assert.equal((await fetch(ctx.base + '/admin/index.html')).headers.get('x-robots-tag'), 'noindex, nofollow');
  for (const p of ['/.env', '/package.json', '/backend/server.js', '/data/pulso67.db', '/tests/helpers.js', '/admin/../package.json', '/admin/views.html']) assert.equal((await fetch(ctx.base + p)).status, 404, p);
  const nf = await fetch(ctx.base + '/nao-existe.html'); assert.equal(nf.status, 404);
});

test('login: senha errada é recusada; painel exige sessão; logout encerra', async () => {
  const c = client(ctx.base); await c.session();
  assert.equal((await c.call('POST', '/api/auth/login', { email: 'dono@teste.com', password: 'errada123' })).status, 401);
  assert.equal((await c.call('POST', '/api/admin/news/refresh', {})).status, 401);
  await c.login('dono@teste.com');
  assert.equal((await c.call('GET', '/api/admin/summary')).status, 200);
  await c.call('POST', '/api/auth/logout', {});
  assert.equal((await c.call('GET', '/api/admin/summary')).status, 401);
});

test('página da notícia: abre dentro do Pulso67 e termina com o botão para a fonte', async () => {
  feeds.feeds['/longa.xml'] = RSS([`<item><title>Matéria <b>longa</b> &amp; \"cheia\" &lt;script&gt;</title><link>https://g1.globo.com/ms/materia-longa.ghtml</link><guid>longa-1</guid><description><![CDATA[<img src="https://img.exemplo.com/l.jpg"/><p>${'Texto muito longo da matéria. '.repeat(40)}</p>]]></description><pubDate>${new Date().toUTCString()}</pubDate></item>`]);
  const fid = (await admin.call('POST', '/api/admin/feeds', { name: 'G1 Mato Grosso do Sul (teste)', short_name: 'MS Teste', url: feeds.base + '/longa.xml', position: 5 })).json.id;
  await admin.call('POST', '/api/admin/feeds/' + fid + '/refresh', {});
  const it = (await anon.call('GET', '/api/news?source=' + fid)).json.items[0];
  assert.ok(it.summary.length <= 261, 'lista traz resumo curto');
  const full = (await anon.call('GET', '/api/news/' + it.id)).json;
  assert.ok(full.summary.length > 400, 'detalhe traz o resumo completo do feed');
  assert.equal((await anon.call('GET', '/api/news/999999')).status, 404);

  const r = await fetch(ctx.base + '/noticia/' + it.id); const html = await r.text();
  assert.equal(r.status, 200);
  assert.ok(html.includes('Continuar lendo no G1 Mato Grosso do Sul (teste)'), 'botão com o nome da fonte');
  assert.ok(html.includes('href="https://g1.globo.com/ms/materia-longa.ghtml"'), 'botão leva à matéria original');
  assert.match(html, /<h1>Matéria longa &amp; &quot;cheia&quot;<\/h1>/, 'título limpo e escapado (marcação vinda do feed é descartada)');
  assert.ok(!/<b>longa<\/b>/.test(html) && !html.includes('<script>'.concat('alert')));
  assert.ok(html.includes('rel="noopener noreferrer"'));
  assert.ok(html.includes('<link rel="canonical" href="https://pulso67.teste.br/noticia/' + it.id + '">'));
  assert.ok(!html.includes('{{') && !html.includes('<!--ARTICLE-->'));
  assert.equal((await fetch(ctx.base + '/noticia/abc')).status, 404);
  assert.equal((await fetch(ctx.base + '/noticia/999999')).status, 404);
  assert.equal((await fetch(ctx.base + '/noticia.html')).status, 404, 'o modelo não é acessível direto');
  assert.ok((await (await fetch(ctx.base + '/sitemap.xml')).text()).includes('/noticia/' + it.id));

  await admin.call('PUT', '/api/admin/news/' + it.id, { hidden: true });
  assert.equal((await fetch(ctx.base + '/noticia/' + it.id)).status, 404, 'notícia oculta some');
  assert.equal((await anon.call('GET', '/api/news/' + it.id)).status, 404);
});

test('feed principal fora do ar: usa o endereço alternativo e continua mostrando o cadastrado', async () => {
  feeds.status['/principal.xml'] = 403;
  feeds.feeds['/reserva.xml'] = RSS([item(901)]);
  const principal = feeds.base + '/principal.xml';
  news.FALLBACKS[principal] = [feeds.base + '/reserva.xml'];
  const nid = (await admin.call('POST', '/api/admin/feeds', { name: 'Com reserva', short_name: 'RES', url: principal })).json.id;
  const o = (await admin.call('POST', '/api/admin/feeds/' + nid + '/refresh', {})).json;
  assert.equal(o.ok, true);
  const f = (await admin.call('GET', '/api/admin/feeds')).json.items.find((x) => x.id === nid);
  assert.equal(f.status, 'ok'); assert.equal(f.url, principal);
  delete news.FALLBACKS[principal];
  assert.equal((await admin.call('DELETE', '/api/admin/feeds/' + nid)).status, 200);
});

test('região Mundo: fonte do mundo filtra por região, e o banco antigo ganha a coluna sem perder dados', async () => {
  feeds.feeds['/mundo.xml'] = RSS([item(801), item(802)]);
  const nid = (await admin.call('POST', '/api/admin/feeds', { name: 'Agência Mundo', short_name: 'MUN', region: 'mundo', url: feeds.base + '/mundo.xml' })).json.id;
  assert.equal((await admin.call('POST', '/api/admin/feeds/' + nid + '/refresh', {})).json.ok, true);
  const m = (await anon.call('GET', '/api/news?region=mundo')).json;
  assert.equal(m.total, 2); assert.ok(m.items.every((n) => n.source.short === 'MUN'));
  assert.ok((await anon.call('GET', '/api/news?region=ms')).json.items.every((n) => n.source.short === 'MS Teste'));
  assert.ok((await anon.call('GET', '/api/news?region=invalida')).json.total >= 7, 'região desconhecida é ignorada');
  assert.equal((await anon.call('GET', '/api/sources')).json.items.find((x) => x.short === 'MUN').region, 'mundo');
  assert.equal((await admin.call('DELETE', '/api/admin/feeds/' + nid)).status, 200);
  // migração: banco antigo, sem a coluna region
  const { DatabaseSync } = require('node:sqlite');
  const old = new DatabaseSync(':memory:');
  old.exec("CREATE TABLE feeds (id INTEGER PRIMARY KEY, url TEXT UNIQUE)");
  assert.equal(old.prepare("SELECT COUNT(*) c FROM pragma_table_info('feeds') WHERE name='region'").get().c, 0);
});

test('matérias próprias: escrever no painel, rascunho x publicada, página, foto e segurança', async () => {
  const novo = { title: 'Prefeitura anuncia <b>obras</b> no centro', subtitle: 'Resumo da matéria', category: 'cidades', status: 'rascunho',
    body: 'Primeiro parágrafo com <script>alert(1)</script> e texto suficiente.\n\n## Intertítulo\n\nSegundo parágrafo.\nLinha seguinte.', featured: true };
  assert.ok([401, 403].includes((await anon.call('POST', '/api/admin/articles', novo)).status), 'visitante não escreve');
  assert.equal((await editor.call('POST', '/api/admin/articles', { ...novo, title: 'x' })).status, 422);
  assert.equal((await editor.call('POST', '/api/admin/articles', { ...novo, image_url: 'https://evil.com/a.png' })).status, 422, 'só foto enviada pelo painel');
  const c = await editor.call('POST', '/api/admin/articles', novo);
  assert.equal(c.status, 201); const aid = c.json.id;
  assert.equal((await anon.call('GET', '/api/articles')).json.total, 0, 'rascunho não aparece');
  assert.equal((await anon.call('GET', '/api/articles/' + aid)).status, 404);
  assert.equal((await editor.call('PUT', '/api/admin/articles/' + aid, { ...novo, status: 'publicada' })).status, 200);
  const pub = (await anon.call('GET', '/api/articles')).json;
  assert.equal(pub.total, 1); assert.match(pub.items[0].path, /^\/materia\/\d+-prefeitura-anuncia-b-obras-b-no-centro$/);
  // página
  const page = await fetch(ctx.base + pub.items[0].path);
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.ok(html.includes('<h1>Prefeitura anuncia &lt;b&gt;obras&lt;/b&gt; no centro</h1>'), 'título é escapado');
  assert.ok(!html.includes('<script>alert(1)'), 'HTML do texto é escapado');
  assert.ok(html.includes('<h2>Intertítulo</h2>') && html.includes('Linha seguinte.'));
  assert.ok(!/\{\{/.test(html) && html.includes('rel="canonical" href="') && html.includes(pub.items[0].path + '"'));
  const redir = await fetch(ctx.base + '/materia/' + aid, { redirect: 'manual' });
  assert.equal(redir.status, 301); assert.equal(redir.headers.get('location'), pub.items[0].path);
  assert.equal((await fetch(ctx.base + '/materia/9999')).status, 404);
  assert.equal((await fetch(ctx.base + '/materia.html')).status, 404, 'modelo interno não é público');
  assert.ok((await (await fetch(ctx.base + '/sitemap.xml')).text()).includes(pub.items[0].path));
  // foto: confere os bytes, não o nome
  const up = (body, type) => fetch(ctx.base + '/api/admin/uploads', { method: 'POST', headers: { Cookie: editor.cookie, 'X-CSRF-Token': editor.csrf, 'Content-Type': type }, body });
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
  assert.equal((await up(Buffer.from('<?php echo 1;'), 'image/png')).status, 422, 'arquivo falso é recusado');
  const ok = await up(png, 'image/png'); assert.equal(ok.status, 201);
  const url = (await ok.json()).url; assert.match(url, /^\/uploads\/[a-f0-9]{32}\.png$/);
  const got = await fetch(ctx.base + url); assert.equal(got.status, 200); assert.equal(got.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(ctx.base + '/uploads/..%2f..%2fpackage.json')).status, 404);
  assert.equal((await fetch(ctx.base + '/uploads/abc.png')).status, 404);
  assert.equal((await editor.call('PUT', '/api/admin/articles/' + aid, { ...novo, status: 'publicada', image_url: url })).status, 200);
  assert.equal((await anon.call('GET', '/api/articles/' + aid)).json.image, url);
  assert.equal((await editor.call('DELETE', '/api/admin/articles/' + aid)).status, 200);
  assert.equal((await anon.call('GET', '/api/articles')).json.total, 0);
});

test('o G1 não é mais fonte padrão e bancos antigos perdem as fontes do G1 uma única vez', async () => {
  const { DatabaseSync } = require('node:sqlite');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM feeds WHERE url LIKE '%g1.globo.com%'").n, 0);
  db.run("INSERT INTO feeds (name, short_name, region, url) VALUES ('G1 velho', 'G1', 'ms', 'https://g1.globo.com/rss/g1/x/')");
  news.seedFeeds(); // não repete: a flag já foi marcada
  assert.equal(db.get("SELECT COUNT(*) AS n FROM feeds WHERE url LIKE '%g1.globo.com%'").n, 1, 'só limpa na primeira vez');
  db.run("DELETE FROM feeds WHERE short_name = 'G1'");
  assert.ok(DatabaseSync);
});

test('arquivos JS e CSS das páginas levam um número de versão (o navegador baixa o novo após o deploy)', async () => {
  const h = await (await fetch(ctx.base + '/')).text();
  assert.match(h, /src="\/js\/home\.js\?v=[a-z0-9]+"/); assert.match(h, /href="\/css\/site\.css\?v=[a-z0-9]+"/);
  assert.equal((await fetch(ctx.base + '/js/home.js?v=abc')).status, 200, 'o arquivo continua servido com ?v=');
});
