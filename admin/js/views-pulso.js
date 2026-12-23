'use strict';
/* Telas do Pulso67: Início, Denúncias, Mensagens, Notícias e Fontes RSS. */
(function () {
  const { esc, $ } = UI;
  window.AdminViews = window.AdminViews || {};
  const then = (m, fn) => { const o = m.close; m.close = (r) => { o(r); if (r && fn) fn(r); }; return m; };
  const when = (iso) => UI.date(iso, true);
  const STATUS = { nova: ['Nova', 'danger'], em_analise: ['Em análise', 'warn'], apurada: ['Apurada', 'ok'], arquivada: ['Arquivada', 'muted'] };
  const CSTATUS = { nova: ['Nova', 'danger'], lida: ['Lida', 'warn'], respondida: ['Respondida', 'ok'] };
  const badge = (map, k) => (map[k] ? '<span class="badge ' + map[k][1] + '">' + esc(map[k][0]) + '</span>' : esc(k));
  const phone = (d) => { d = String(d || ''); return d.length === 11 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7) : d.length === 10 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6) : d; };
  const wa = (d) => 'https://wa.me/55' + String(d).replace(/\D/g, '');
  const textarea = (name, value, attrs) => '<textarea id="f-' + name + '" name="' + name + '" ' + (attrs || '') + '>' + esc(value || '') + '</textarea>';

  /* ------------------------------ início ------------------------------ */
  AdminViews.inicio = {
    async render(root) {
      const s = await Api.get('/api/admin/summary');
      const r = s.reports, n = s.news;
      const warn = n.feeds_err ? '<div class="alert warn"><b>' + n.feeds_err + ' fonte(s) de notícias com erro.</b> ' + (K.isAdmin() ? '<a href="#/fontes">Ver fontes RSS</a>' : 'Avise o administrador.') + '</div>' : '';
      root.innerHTML = UI.head('Bem-vindo' + (Api.user ? ', ' + esc(String(Api.user.name).split(' ')[0]) : ''), '<a class="btn btn-outline" href="/" target="_blank" rel="noopener">Ver o site</a>') + warn +
        '<div class="stats">' +
        '<a class="stat" href="#/denuncias?status=nova" style="text-decoration:none;color:inherit"><div class="l">Denúncias novas</div><div class="v">' + r.nova + '</div><div class="s">' + r.em_analise + ' em análise</div></a>' +
        '<a class="stat" href="#/mensagens" style="text-decoration:none;color:inherit"><div class="l">Mensagens novas</div><div class="v">' + s.contacts.nova + '</div><div class="s">' + s.contacts.total + ' no total</div></a>' +
        '<a class="stat" href="#/noticias" style="text-decoration:none;color:inherit"><div class="l">Notícias no site</div><div class="v">' + n.total + '</div><div class="s">' + n.hidden + ' ocultas</div></a>' +
        '<div class="stat"><div class="l">Última atualização RSS</div><div class="v" style="font-size:18px">' + (n.last_ok_at ? esc(when(n.last_ok_at)) : '—') + '</div><div class="s">' + n.feeds_ok + ' fonte(s) funcionando</div></div></div>' +
        '<div class="card"><h2>Denúncias mais recentes</h2>' + (s.latest.length ? UI.table(['Protocolo', 'Assunto', 'Tipo', 'Situação', 'Recebida em'], s.latest.map((d) => '<tr><td><a href="#/denuncias?open=' + d.id + '">' + esc(d.protocol) + '</a></td><td>' + esc(d.subject) + '</td><td>' + esc(d.category_label) + '</td><td>' + badge(STATUS, d.status) + '</td><td>' + esc(when(d.created_at)) + '</td></tr>').join('')) : UI.empty('Nenhuma denúncia recebida ainda.')) + '</div>';
    },
  };

  /* ------------------------------ denúncias ------------------------------ */
  function reportModal(id) {
    const m = UI.modal({ title: 'Denúncia', wide: true, body: UI.loading() });
    Api.get('/api/admin/reports/' + id).then((d) => {
      m.body.innerHTML = '<form novalidate id="rf">' +
        '<div class="kv"><p><b>Protocolo:</b> ' + esc(d.protocol) + ' · <b>Recebida em:</b> ' + esc(when(d.created_at)) + '</p>' +
        '<p><b>Tipo:</b> ' + esc(d.category_label) + (d.location ? ' · <b>Local:</b> ' + esc(d.location) : '') + (d.occurred_on ? ' · <b>Data do fato:</b> ' + esc(UI.date(d.occurred_on + 'T12:00:00')) : '') + '</p>' +
        '<p><b>Denunciante:</b> ' + (d.anonymous ? '<span class="badge muted">Anônimo</span>' : esc(d.reporter_name || 'Não informou o nome') + (d.reporter_contact ? ' · ' + (d.reporter_contact.includes('@') ? '<a href="mailto:' + esc(d.reporter_contact) + '">' + esc(d.reporter_contact) + '</a>' : '<a href="' + wa(d.reporter_contact) + '" target="_blank" rel="noopener">' + esc(phone(d.reporter_contact)) + '</a>') : ' · sem contato')) + '</p></div>' +
        '<h3 style="margin:10px 0 4px">' + esc(d.subject) + '</h3><div class="card" style="white-space:pre-wrap;margin:0 0 12px">' + esc(d.description) + '</div>' +
        UI.field('status', 'Situação', UI.select('status', Object.keys(STATUS).map((k) => [k, STATUS[k][0]]), d.status)) +
        UI.field('admin_notes', 'Anotações internas (só a equipe vê)', textarea('admin_notes', d.admin_notes, 'maxlength="4000"')) + '</form>';
      const form = $('#rf', m.body);
      m.addButton('Salvar', '', async (b) => {
        UI.clearErrors(form);
        await UI.busy(b, async () => { try { await Api.put('/api/admin/reports/' + id, K.read(form)); K.toastOk('Denúncia atualizada.'); m.close(true); } catch (e) { UI.showErrors(form, e); } });
      });
      if (K.isAdmin()) m.addButton('Excluir', 'btn-danger', async () => { if (await UI.confirm({ title: 'Excluir denúncia', message: 'Excluir definitivamente? Esta ação não pode ser desfeita.', danger: true, okText: 'Excluir' })) { await Api.del('/api/admin/reports/' + id); K.toastOk('Denúncia excluída.'); m.close(true); } });
      m.addButton('Fechar', 'btn-outline', () => m.close());
    }).catch((e) => { m.body.innerHTML = UI.errorBox(e); });
    return m;
  }
  AdminViews.denuncias = {
    async render(root, ctx) {
      const f = { status: (ctx.query && ctx.query.status) || '', q: '', page: 1 };
      root.innerHTML = UI.head('Denúncias') +
        '<div class="card"><div class="row" style="align-items:end">' +
        UI.field('status', 'Situação', UI.select('status', [['', 'Todas'], ['nova', 'Novas'], ['em_analise', 'Em análise'], ['apurada', 'Apuradas'], ['arquivada', 'Arquivadas']], f.status), { id: 'f-status' }) +
        UI.field('q', 'Buscar', UI.input('q', '', 'placeholder="assunto, local ou protocolo"', 'search')) + '</div><div id="list"></div><div class="pager" id="pg"></div></div>';
      const list = $('#list', root);
      async function load() {
        const r = await Api.get('/api/admin/reports' + Api.qs(f));
        list.innerHTML = r.items.length ? UI.table(['Protocolo', 'Assunto', 'Tipo', 'Local', 'Situação', 'Recebida em', ''], r.items.map((d) => '<tr' + (d.status === 'nova' ? ' style="font-weight:600"' : '') + '><td>' + esc(d.protocol) + '</td><td>' + esc(d.subject) + (d.anonymous ? ' <span class="badge muted">anônima</span>' : '') + '</td><td>' + esc(d.category_label) + '</td><td>' + esc(d.location || '—') + '</td><td>' + badge(STATUS, d.status) + '</td><td>' + esc(when(d.created_at)) + '</td><td class="num"><button class="btn btn-sm" data-o="' + d.id + '">Abrir</button></td></tr>').join('')) : UI.empty('Nenhuma denúncia encontrada.');
        UI.pager($('#pg', root), r, (p) => { f.page = p; load(); });
      }
      $('[name=status]', root).onchange = (ev) => { f.status = ev.target.value; f.page = 1; load(); };
      $('[name=q]', root).oninput = UI.debounce((ev) => { f.q = ev.target.value; f.page = 1; load(); }, 300);
      root.onclick = (ev) => { const b = ev.target.closest('[data-o]'); if (b) then(reportModal(b.dataset.o), load); };
      await load();
      if (ctx.query && ctx.query.open) then(reportModal(ctx.query.open), load);
    },
  };

  /* ------------------------------ mensagens ------------------------------ */
  AdminViews.mensagens = {
    async render(root) {
      const f = { status: '', page: 1 };
      root.innerHTML = UI.head('Mensagens de contato') + '<div class="card"><div class="row">' + UI.field('status', 'Situação', UI.select('status', [['', 'Todas'], ['nova', 'Novas'], ['lida', 'Lidas'], ['respondida', 'Respondidas']], '')) + '</div><div id="list"></div><div class="pager" id="pg"></div></div>';
      const list = $('#list', root);
      let items = [];
      async function load() {
        const r = await Api.get('/api/admin/contacts' + Api.qs(f)); items = r.items;
        list.innerHTML = r.items.length ? UI.table(['Quando', 'Nome', 'Contato', 'Assunto', 'Situação', ''], r.items.map((c) => '<tr' + (c.status === 'nova' ? ' style="font-weight:600"' : '') + '><td>' + esc(when(c.created_at)) + '</td><td>' + esc(c.name) + '</td><td>' + (c.email ? esc(c.email) : '') + (c.phone ? (c.email ? '<br>' : '') + esc(phone(c.phone)) : '') + '</td><td>' + esc(c.subject) + '</td><td>' + badge(CSTATUS, c.status) + '</td><td class="num"><button class="btn btn-sm" data-o="' + c.id + '">Ler</button></td></tr>').join('')) : UI.empty('Nenhuma mensagem.');
        UI.pager($('#pg', root), r, (p) => { f.page = p; load(); });
      }
      $('[name=status]', root).onchange = (ev) => { f.status = ev.target.value; f.page = 1; load(); };
      root.onclick = async (ev) => {
        const b = ev.target.closest('[data-o]'); if (!b) return;
        const c = items.find((x) => x.id === +b.dataset.o);
        const m = UI.modal({ title: c.subject, wide: true, body: '<p><b>' + esc(c.name) + '</b> · ' + esc(when(c.created_at)) + '</p><p>' + (c.email ? '<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a> ' : '') + (c.phone ? '<a href="' + wa(c.phone) + '" target="_blank" rel="noopener">' + esc(phone(c.phone)) + ' (WhatsApp)</a>' : '') + '</p><div class="card" style="white-space:pre-wrap;margin:0">' + esc(c.message) + '</div>' });
        const set = async (st) => { await Api.put('/api/admin/contacts/' + c.id, { status: st }); K.toastOk('Atualizado.'); m.close(true); };
        m.addButton('Marcar como respondida', '', () => set('respondida'));
        if (c.status === 'nova') m.addButton('Marcar como lida', 'btn-outline', () => set('lida'));
        if (K.isAdmin()) m.addButton('Excluir', 'btn-danger', async () => { if (await UI.confirm({ title: 'Excluir mensagem', message: 'Excluir definitivamente?', danger: true, okText: 'Excluir' })) { await Api.del('/api/admin/contacts/' + c.id); m.close(true); } });
        m.addButton('Fechar', 'btn-outline', () => m.close());
        then(m, load);
        if (c.status === 'nova') { try { await Api.put('/api/admin/contacts/' + c.id, { status: 'lida' }); } catch (e) { /* ignora */ } }
      };
      await load();
    },
  };

  /* ------------------------------ notícias ------------------------------ */
  AdminViews.noticias = {
    async render(root) {
      const f = { q: '', hidden: '', page: 1 };
      root.innerHTML = UI.head('Notícias do site', '<button class="btn" id="rf">Atualizar agora</button>') +
        '<p class="sub">O site busca as notícias dos feeds RSS sozinho. Aqui você pode <b>ocultar</b> uma manchete que não deve aparecer.</p>' +
        '<div class="card"><div class="row" style="align-items:end">' + UI.field('q', 'Buscar na manchete', UI.input('q', '', '', 'search')) + UI.field('hidden', 'Mostrar', UI.select('hidden', [['', 'Todas'], ['1', 'Só ocultas']], '')) + '</div><div id="list"></div><div class="pager" id="pg"></div></div>';
      const list = $('#list', root);
      async function load() {
        const r = await Api.get('/api/admin/news' + Api.qs(f));
        list.innerHTML = r.items.length ? UI.table(['Publicada', 'Fonte', 'Manchete', 'Situação', ''], r.items.map((n) => '<tr><td>' + esc(when(n.published_at)) + '</td><td>' + esc(n.source.short) + '</td><td><a href="' + esc(n.link) + '" target="_blank" rel="noopener noreferrer">' + esc(n.title) + '</a></td><td>' + (n.hidden ? '<span class="badge muted">Oculta</span>' : '<span class="badge ok">Visível</span>') + '</td><td class="num"><button class="btn btn-sm btn-outline" data-h="' + n.id + '" data-v="' + (n.hidden ? 0 : 1) + '">' + (n.hidden ? 'Mostrar' : 'Ocultar') + '</button></td></tr>').join('')) : UI.empty('Nenhuma notícia ainda. Aguarde a primeira atualização dos feeds ou clique em “Atualizar agora”.');
        UI.pager($('#pg', root), r, (p) => { f.page = p; load(); });
      }
      $('[name=q]', root).oninput = UI.debounce((ev) => { f.q = ev.target.value; f.page = 1; load(); }, 300);
      $('[name=hidden]', root).onchange = (ev) => { f.hidden = ev.target.value; f.page = 1; load(); };
      $('#rf', root).onclick = async (ev) => { await UI.busy(ev.currentTarget, async () => { try { const r = await Api.post('/api/admin/news/refresh'); const ok = r.results.filter((x) => x.ok).length; K.toastOk(ok + ' de ' + r.results.length + ' fonte(s) atualizada(s).'); await load(); } catch (e) { UI.toastErr(e); } }); };
      root.onclick = async (ev) => { const b = ev.target.closest('[data-h]'); if (!b) return; try { await Api.put('/api/admin/news/' + b.dataset.h, { hidden: b.dataset.v === '1' }); await load(); } catch (e) { UI.toastErr(e); } };
      await load();
    },
  };

  /* ------------------------------ matérias próprias ------------------------------ */
  const ACAT = [['geral', 'Geral'], ['cidades', 'Cidades'], ['policia', 'Polícia'], ['politica', 'Política'], ['economia', 'Economia'], ['esportes', 'Esportes'], ['entretenimento', 'Entretenimento'], ['educacao', 'Educação'], ['saude', 'Saúde'], ['mundo', 'Mundo'], ['tecnologia', 'Tecnologia']];
  function articleForm(x) {
    x = x || {};
    return K.formModal({
      title: x.id ? 'Editar matéria' : 'Nova matéria', wide: true,
      html: UI.field('title', 'Título', UI.input('title', x.title, 'maxlength="200"')) +
        UI.field('subtitle', 'Subtítulo (linha fina, opcional)', UI.input('subtitle', x.subtitle, 'maxlength="300"')) +
        '<div class="row">' + UI.field('category', 'Editoria', UI.select('category', ACAT, x.category || 'geral')) +
        UI.field('status', 'Situação', UI.select('status', [['publicada', 'Publicada (aparece no site)'], ['rascunho', 'Rascunho (só você vê)']], x.status || 'publicada')) + '</div>' +
        '<div class="f" data-field="image_url"><label for="f-photo">Foto de capa</label><input type="file" id="f-photo" accept="image/jpeg,image/png,image/webp,image/gif"><input type="hidden" name="image_url" value="' + esc(x.image || '') + '"><div id="photo-prev" style="margin-top:8px">' + (x.image ? '<img src="' + esc(x.image) + '" alt="" style="max-width:220px;border-radius:8px">' : '') + '</div><span class="hint">JPG, PNG, WEBP ou GIF, até 5 MB.</span></div>' +
        UI.field('image_credit', 'Crédito da foto (opcional)', UI.input('image_credit', x.image_credit, 'maxlength="120" placeholder="Divulgação / Nome do fotógrafo"')) +
        UI.field('body', 'Texto da matéria', '<textarea id="f-body" name="body" rows="14" maxlength="30000">' + esc(x.body || '') + '</textarea>', { hint: 'Separe os parágrafos com uma linha em branco. Para um intertítulo, comece a linha com ## (ex.: ## Quem assume?).' }) +
        '<div class="row">' + UI.field('author', 'Autor (vazio = seu nome)', UI.input('author', x.author, 'maxlength="80" placeholder="Redação"')) + '</div>' +
        UI.check('featured', 'Destaque (aparece primeiro na página inicial)', !!x.featured),
      afterRender: (form) => {
        const file = form.querySelector('#f-photo'), hid = form.querySelector('[name=image_url]'), prev = form.querySelector('#photo-prev');
        file.addEventListener('change', async () => {
          const f = file.files[0]; if (!f) return;
          if (f.size > 5 * 1024 * 1024) { UI.toastErr(new Error('A foto passa de 5 MB.')); file.value = ''; return; }
          try { const r = await Api.upload('/api/admin/uploads', f); hid.value = r.url; prev.innerHTML = '<img src="' + esc(r.url) + '" alt="" style="max-width:220px;border-radius:8px"> <button type="button" class="btn btn-sm btn-outline" id="rm-photo">Remover foto</button>'; K.toastOk('Foto enviada.'); } catch (e) { UI.toastErr(e); }
        });
        prev.addEventListener('click', (ev) => { if (ev.target.id === 'rm-photo') { hid.value = ''; prev.innerHTML = ''; file.value = ''; } });
      },
      onSubmit: async (d) => { const r = x.id ? await Api.put('/api/admin/articles/' + x.id, d) : await Api.post('/api/admin/articles', d); K.toastOk(d.status === 'publicada' ? 'Matéria publicada.' : 'Rascunho salvo.'); return r; },
    });
  }
  AdminViews.materias = {
    async render(root) {
      const f = { q: '', status: '', page: 1 };
      root.innerHTML = UI.head('Matérias escritas por você', '<button class="btn" id="na">+ Nova matéria</button>') +
        '<p class="sub">Aqui você escreve as matérias do Pulso67. As publicadas aparecem em <b>“Matérias do Pulso67”</b> na página inicial.</p>' +
        '<div class="card"><div class="row" style="align-items:end">' + UI.field('q', 'Buscar pelo título', UI.input('q', '', '', 'search')) + UI.field('status', 'Situação', UI.select('status', [['', 'Todas'], ['publicada', 'Publicadas'], ['rascunho', 'Rascunhos']], '')) + '</div><div id="list"></div><div class="pager" id="pg"></div></div>';
      const list = $('#list', root);
      async function load() {
        const r = await Api.get('/api/admin/articles' + Api.qs(f));
        list.innerHTML = r.items.length ? UI.table(['Título', 'Editoria', 'Situação', 'Publicada em', ''], r.items.map((a) => '<tr><td><b>' + esc(a.title) + '</b>' + (a.featured ? ' <span class="badge warn">destaque</span>' : '') + '<br><span class="muted">Por ' + esc(a.author) + '</span></td><td>' + esc(a.category_label) + '</td><td>' + (a.status === 'publicada' ? '<span class="badge ok">Publicada</span>' : '<span class="badge muted">Rascunho</span>') + '</td><td>' + esc(a.published_at ? when(a.published_at) : '—') + '</td><td class="num">' + (a.status === 'publicada' ? '<a class="btn btn-sm btn-outline" href="' + esc(a.path) + '" target="_blank" rel="noopener">Ver</a> ' : '') + '<button class="btn btn-sm btn-outline" data-e="' + a.id + '">Editar</button> <button class="btn btn-sm btn-danger" data-d="' + a.id + '">Excluir</button></td></tr>').join('')) : UI.empty('Nenhuma matéria ainda. Clique em “Nova matéria” para escrever a primeira.');
        UI.pager($('#pg', root), r, (p) => { f.page = p; load(); });
      }
      $('[name=q]', root).oninput = UI.debounce((ev) => { f.q = ev.target.value; f.page = 1; load(); }, 300);
      $('[name=status]', root).onchange = (ev) => { f.status = ev.target.value; f.page = 1; load(); };
      $('#na', root).onclick = () => then(articleForm(), load);
      root.onclick = async (ev) => {
        const e = ev.target.closest('[data-e]'), d = ev.target.closest('[data-d]');
        try {
          if (e) then(articleForm(await Api.get('/api/admin/articles/' + e.dataset.e)), load);
          if (d && await UI.confirm({ title: 'Excluir matéria', message: 'Excluir esta matéria definitivamente?', danger: true, okText: 'Excluir' })) { await Api.del('/api/admin/articles/' + d.dataset.d); K.toastOk('Matéria excluída.'); await load(); }
        } catch (err) { UI.toastErr(err); }
      };
      await load();
    },
  };

  /* ------------------------------ fontes RSS ------------------------------ */
  function feedForm(x) {
    x = x || {};
    return K.formModal({
      title: x.id ? 'Editar fonte' : 'Nova fonte',
      html: UI.field('name', 'Nome (aparece no site)', UI.input('name', x.name, 'maxlength="60" placeholder="UOL Notícias"')) +
        UI.field('short_name', 'Rótulo curto (selo da notícia)', UI.input('short_name', x.short_name, 'maxlength="14" placeholder="UOL"')) +
        UI.field('region', 'Região', UI.select('region', [['ms', 'Mato Grosso do Sul'], ['brasil', 'Brasil'], ['mundo', 'Mundo']], x.region || 'brasil')) +
        UI.field('url', 'Endereço do feed RSS', UI.input('url', x.url, 'inputmode="url" placeholder="https://..."'), { hint: 'Precisa ser um endereço de feed RSS ou Atom público.' }) +
        UI.field('site_url', 'Site do veículo (opcional)', UI.input('site_url', x.site_url, 'inputmode="url"')) +
        UI.field('position', 'Ordem no menu', UI.input('position', x.position == null ? 99 : x.position, 'inputmode="numeric"')) + UI.check('active', 'Ativa (aparece no site)', x.id ? x.active : true),
      onSubmit: async (d) => { d.position = d.position === '' ? 99 : Number(d.position); const r = x.id ? await Api.put('/api/admin/feeds/' + x.id, d) : await Api.post('/api/admin/feeds', d); K.toastOk('Fonte salva.'); return r; },
    });
  }
  AdminViews.fontes = {
    async render(root) {
      async function load() {
        const r = await Api.get('/api/admin/feeds');
        root.innerHTML = UI.head('Fontes de notícias (RSS)', '<button class="btn" id="nf">+ Nova fonte</button><button class="btn btn-outline" id="ra">Atualizar todas</button>') +
          '<p class="sub">O site busca estes feeds automaticamente. Para trocar o endereço de um feed (se o veículo mudar), edite a fonte.</p><div class="card">' +
          UI.table(['Fonte', 'Endereço do feed', 'Situação', 'Última atualização', 'Notícias', ''], r.items.map((x) => '<tr><td><b>' + esc(x.name) + '</b><br><span class="muted">' + esc(x.short_name) + (x.active ? '' : ' · desativada') + '</span></td><td style="word-break:break-all"><a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.url) + '</a></td><td>' + (x.status === 'ok' ? '<span class="badge ok">Funcionando</span>' : x.status === 'erro' ? '<span class="badge danger">Erro</span><br><small>' + esc(x.error || '') + '</small>' : '<span class="badge muted">Aguardando</span>') + '</td><td>' + esc(x.last_ok_at ? when(x.last_ok_at) : '—') + '</td><td>' + x.stored + '</td><td class="num"><button class="btn btn-sm btn-outline" data-r="' + x.id + '">Atualizar</button> <button class="btn btn-sm btn-outline" data-e="' + x.id + '">Editar</button> <button class="btn btn-sm btn-danger" data-d="' + x.id + '">Excluir</button></td></tr>').join('')) + '</div>';
        $('#nf', root).onclick = () => then(feedForm(), load);
        $('#ra', root).onclick = async (ev) => { await UI.busy(ev.currentTarget, async () => { try { await Api.post('/api/admin/news/refresh'); K.toastOk('Fontes atualizadas.'); await load(); } catch (e) { UI.toastErr(e); } }); };
        root.onclick = async (ev) => {
          const e = ev.target.closest('[data-e]'), d = ev.target.closest('[data-d]'), rf = ev.target.closest('[data-r]');
          if (e) then(feedForm(r.items.find((x) => x.id === +e.dataset.e)), load);
          if (rf) await UI.busy(rf, async () => { try { const o = await Api.post('/api/admin/feeds/' + rf.dataset.r + '/refresh'); if (o.ok) K.toastOk(o.items + ' notícias lidas.'); else UI.toastErr(new Error(o.error)); await load(); } catch (er) { UI.toastErr(er); } });
          if (d && await UI.confirm({ title: 'Excluir fonte', message: 'Excluir esta fonte e todas as notícias dela?', danger: true, okText: 'Excluir' })) { try { await Api.del('/api/admin/feeds/' + d.dataset.d); await load(); } catch (er) { UI.toastErr(er); } }
        };
      }
      await load();
    },
  };
})();
