'use strict';
/* Página de matéria própria: lista "Mais matérias". O conteúdo principal já vem pronto do servidor. */
(async function () {
  const { esc, $, api, ago } = P;
  P.init();
  const m = /\/materia\/(\d+)/.exec(location.pathname);
  const box = $('#related');
  try {
    const r = await api('/api/articles?limit=8');
    const items = r.items.filter((a) => !m || String(a.id) !== m[1]).slice(0, 6);
    box.innerHTML = items.length ? items.map((a) => '<li><a href="' + esc(a.path) + '">' + esc(a.title) + '</a><span class="time"> ' + esc(a.category_label) + ' · ' + esc(ago(a.published_at)) + '</span></li>').join('') : '<li class="small">Sem outras matérias agora.</li>';
  } catch (e) { box.innerHTML = '<li class="small">Não foi possível carregar.</li>'; }
})();
