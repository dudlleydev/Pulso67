'use strict';
/* Página da notícia: lista "Mais notícias" da mesma fonte. O conteúdo principal já vem pronto do servidor. */
(async function () {
  const { esc, $, api, ago } = P;
  P.init();
  const m = /\/noticia\/(\d+)/.exec(location.pathname);
  const box = $('#related');
  try {
    const src = $('.crumbs a[href^="/?fonte="]');
    const q = src ? '&source=' + encodeURIComponent((/fonte=(\d+)/.exec(src.getAttribute('href')) || [])[1] || '') : '';
    const r = await api('/api/news?limit=8' + q);
    const items = r.items.filter((n) => !m || String(n.id) !== m[1]).slice(0, 6);
    box.innerHTML = items.length ? items.map((n) => '<li><a href="/noticia/' + n.id + '">' + esc(n.title) + '</a><span class="time"> ' + esc(n.source.short) + ' · ' + esc(ago(n.published_at)) + '</span></li>').join('') : '<li class="small">Sem outras notícias agora.</li>';
  } catch (e) { box.innerHTML = '<li class="small">Não foi possível carregar.</li>'; }
})();
