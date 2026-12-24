'use strict';
/* Página inicial: manchetes por RSS, atualização automática, filtro por fonte e busca. */
(function () {
  const { esc, $, api, ago, hm } = P;
  const REG = { ms: 'Mato Grosso do Sul', brasil: 'Brasil', mundo: 'Mundo' };
  const state = { region: '', source: '', q: '', page: 1, pages: 1, topId: 0, items: [], sources: [] };
  const listEl = $('#list'), heroEl = $('#hero'), moreEl = $('#more'), chipsEl = $('#chips'), titleEl = $('#list-title');
  const POLL_MS = 60_000;

  const params = new URLSearchParams(location.search);
  state.source = /^\d+$/.test(params.get('fonte') || '') ? params.get('fonte') : '';
  state.region = REG[params.get('regiao')] ? params.get('regiao') : '';
  state.q = (params.get('q') || '').slice(0, 80);

  const img = (n) => (n.image ? '<img data-news="1" src="' + esc(n.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '');
  const out = (n) => 'href="/noticia/' + n.id + '"';   // abre a notícia dentro do Pulso67

  function hero(items) {
    const pick = items.filter((n) => n.image).slice(0, 5);
    if (pick.length < 3) { heroEl.hidden = true; return; }
    heroEl.hidden = false;
    heroEl.innerHTML = pick.map((n) => '<a class="card-hl" ' + out(n) + '>' + img(n) + '<div class="noimg-bg"></div><div class="txt"><span class="badge">' + esc(n.source.short) + '</span><h3>' + esc(n.title) + '</h3><span class="time">' + esc(ago(n.published_at)) + '</span></div></a>').join('');
    // a foto fica por cima do fundo azul; se falhar, o fundo aparece
  }
  function item(n) {
    return '<a class="news-item" ' + out(n) + '><div class="thumb' + (n.image ? '' : ' noimg') + '">' + img(n) + '</div><div><div class="meta"><span class="badge alt">' + esc(n.source.short) + '</span><span class="time">' + esc(ago(n.published_at)) + '</span></div><h3>' + esc(n.title) + '</h3>' + (n.summary ? '<p>' + esc(n.summary) + '</p>' : '') + '</div></a>';
  }
  function ticker(items) {
    const box = $('#ticker'); if (!box || !items.length) return;
    box.hidden = false;
    const t = $('#ticker-text'); const top = items.slice(0, 8); let i = 0;
    const show = () => { const n = top[i % top.length]; t.innerHTML = '<a ' + out(n) + '>' + esc(n.title) + ' <span class="time">— ' + esc(n.source.short) + '</span></a>'; i += 1; };
    show();
    if (!window.__tk) window.__tk = setInterval(() => { if (!document.hidden) show(); }, 6000);
    window.__tkShow = show;
  }

  async function load(reset) {
    if (reset) { state.page = 1; }
    const qs = new URLSearchParams({ page: state.page, limit: 20 });
    if (state.source) qs.set('source', state.source);
    if (state.region) qs.set('region', state.region);
    if (state.q) qs.set('q', state.q);
    let data;
    try { data = await api('/api/news?' + qs); }
    catch (e) { if (reset) listEl.innerHTML = '<div class="empty">Não foi possível carregar as notícias agora. Tente novamente em instantes.</div>'; return; }
    state.pages = data.pages;
    if (reset) { state.items = data.items; state.topId = data.items.length ? Math.max.apply(null, data.items.map((n) => n.id)) : state.topId; }
    else state.items = state.items.concat(data.items);
    const searching = !!state.q;
    if (reset) {
      const hl = !searching && !state.source && !state.region;
      if (hl) hero(data.items); else heroEl.hidden = true;
      if (hl) ticker(data.items); else { const t = $('#ticker'); if (t) t.hidden = true; }
      titleEl.textContent = searching ? 'Resultados para “' + state.q + '”' : state.region ? 'Notícias — ' + REG[state.region] : 'Últimas notícias';
    }
    const skip = (reset && !state.q && !state.source && !state.region) ? new Set(state.items.filter((n) => n.image).slice(0, 5).map((n) => n.id)) : new Set();
    const shown = reset ? state.items.filter((n) => !skip.has(n.id) || heroEl.hidden) : data.items;
    const html = shown.map(item).join('');
    if (reset) listEl.innerHTML = html || '<div class="empty">' + (state.q ? 'Nenhuma notícia encontrada para essa busca.' : 'As notícias aparecerão aqui em instantes. Volte em alguns minutos.') + '</div>';
    else listEl.insertAdjacentHTML('beforeend', html);
    moreEl.hidden = state.page >= state.pages;
    const up = $('#updated'); if (up) up.textContent = 'Atualizado às ' + hm(new Date());
  }

  async function poll() {
    if (document.hidden || !state.topId) return;
    try {
      const s = await api('/api/news/status?after_id=' + state.topId);
      const bar = $('#newbar');
      if (s.new_count > 0 && !state.q) { bar.hidden = false; $('button', bar).textContent = '↑ ' + s.new_count + (s.new_count === 1 ? ' nova notícia' : ' novas notícias') + ' — toque para atualizar'; }
    } catch (e) { /* tenta de novo no próximo ciclo */ }
  }

  function url() {
    const q = new URLSearchParams();
    if (state.region) q.set('regiao', state.region);
    if (state.source) q.set('fonte', state.source);
    return q.toString() ? '/?' + q : '/';
  }
  function buildChips() {
    if (!state.sources.length) { chipsEl.hidden = true; return; }
    const regs = Object.keys(REG).filter((r) => state.sources.some((s) => s.region === r));
    const btn = (attr, val, text, on) => '<button type="button" class="chip" ' + attr + '="' + esc(val) + '" aria-pressed="' + on + '">' + esc(text) + '</button>';
    let html = btn('data-r', '', 'Todas', !state.region && !state.source) + regs.map((r) => btn('data-r', r, REG[r], state.region === r && !state.source)).join('');
    const inReg = state.region ? state.sources.filter((s) => s.region === state.region) : [];
    if (inReg.length > 1) html += '<span class="chip-sep" aria-hidden="true">|</span>' + inReg.map((s) => btn('data-s', s.id, s.short, String(s.id) === String(state.source))).join('');
    chipsEl.innerHTML = html;
    chipsEl.onclick = (ev) => {
      const b = ev.target.closest('[data-r],[data-s]'); if (!b) return;
      if (b.hasAttribute('data-s')) state.source = b.dataset.s;
      else { state.region = b.dataset.r; state.source = ''; }
      state.q = '';
      history.replaceState(null, '', url());
      const si = $('#q'); if (si) si.value = '';
      buildChips(); loadOwn(); load(true);
    };
    const src = $('#src-list'); if (src) src.innerHTML = state.sources.map((s) => '<li>' + (s.site_url ? '<a href="' + esc(s.site_url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.name) + '</a>' : esc(s.name)) + '</li>').join('');
  }

  /* Matérias escritas pela equipe (só na home sem filtro) */
  async function loadOwn() {
    const box = $('#materias'), grid = $('#mat-grid');
    if (!box || !grid) return;
    if (state.region || state.source || state.q) { box.hidden = true; return; }
    try {
      const r = await api('/api/articles?limit=7');
      if (!r.items.length) { box.hidden = true; return; }
      const card = (a, big) => '<a class="mat-card' + (big ? ' big' : '') + '" href="' + esc(a.path) + '">' + (a.image ? '<img src="' + esc(a.image) + '" alt="" loading="' + (big ? 'eager' : 'lazy') + '">' : '<div class="noimg-bg"></div>') +
        '<div class="txt"><span class="badge">' + esc(a.category_label) + '</span><h3>' + esc(a.title) + '</h3>' + (big && a.summary ? '<p>' + esc(a.summary) + '</p>' : '') + '<span class="time">' + esc(ago(a.published_at)) + '</span></div></a>';
      grid.innerHTML = r.items.map((a, i) => card(a, i === 0)).join('');
      box.hidden = false;
    } catch (e) { box.hidden = true; }
  }

  (async function boot() {
    loadOwn(); // as matérias escritas no painel não dependem das notícias automáticas
    const site = await P.init();
    if (site) Forms.denuncia($('#side-denuncia'), site.categories, { id: 'sd' });
    const si = $('#q'); if (si) si.value = state.q;
    try { state.sources = (await api('/api/sources')).items; } catch (e) { /* segue sem filtro */ }
    if (state.source && !state.region) { const sf = state.sources.find((s) => String(s.id) === state.source); if (sf) state.region = sf.region; }
    buildChips();
    await load(true);
    moreEl.addEventListener('click', async () => { state.page += 1; moreEl.disabled = true; await load(false); moreEl.disabled = false; });
    $('#newbar button').addEventListener('click', () => { $('#newbar').hidden = true; window.scrollTo({ top: 0, behavior: 'smooth' }); load(true); });
    setInterval(poll, POLL_MS);
  })();
})();
