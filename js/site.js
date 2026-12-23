'use strict';
/* Pulso67 — utilitários compartilhados. Global: P */
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s, r) => (r || document).querySelector(s);

  async function api(path, opts) {
    let res;
    try { res = await fetch(path, Object.assign({ credentials: 'same-origin', headers: { Accept: 'application/json' } }, opts || {})); }
    catch (e) { const err = new Error('Sem conexão com o servidor. Verifique sua internet e tente de novo.'); err.code = 'NETWORK'; throw err; }
    let data = null;
    try { data = await res.json(); } catch (e) { /* sem corpo */ }
    if (!res.ok) {
      const e = (data && data.error) || {};
      const err = new Error(e.message || 'Não foi possível concluir. Tente novamente.');
      err.code = e.code; err.fields = e.fields || null; err.status = res.status;
      throw err;
    }
    return data;
  }
  const post = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });

  function ago(iso) {
    const t = Date.parse(iso); if (!Number.isFinite(t)) return '';
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return 'agora mesmo';
    if (m < 60) return 'há ' + m + ' min';
    const h = Math.round(m / 60);
    if (h < 24) return 'há ' + h + (h === 1 ? ' hora' : ' horas');
    const d = Math.round(h / 24);
    if (d === 1) return 'ontem';
    if (d < 7) return 'há ' + d + ' dias';
    return new Date(t).toLocaleDateString('pt-BR');
  }
  const hm = (d) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  /** Foto que falhou ao carregar: mostra o fundo azul com a marca (sem ícone quebrado). */
  document.addEventListener('error', (ev) => {
    const el = ev.target;
    if (el && el.tagName === 'IMG' && el.dataset.news) { const th = el.closest('.thumb,.card-hl,.art-img'); if (th) th.classList.add('noimg'); el.remove(); }
  }, true);

  const digits = (s) => String(s || '').replace(/\D/g, '');
  const waLink = (phone, text) => 'https://wa.me/55' + digits(phone) + (text ? '?text=' + encodeURIComponent(text) : '');

  async function init() {
    const d = $('#today'); if (d) { const t = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Campo_Grande' }); d.textContent = t.charAt(0).toUpperCase() + t.slice(1); }
    const toggle = $('#nav-toggle');
    let site = null;
    try { site = await api('/api/site'); } catch (e) { return null; }
    const s = site.settings;
    document.querySelectorAll('[data-site="footer_note"]').forEach((el) => { el.textContent = s.footer_note; });
    document.querySelectorAll('[data-site="contact_text"]').forEach((el) => { el.textContent = s.contact_text; });
    const soc = $('#foot-social');
    if (soc) {
      const links = [];
      if (s.instagram) links.push('<a href="https://www.instagram.com/' + encodeURIComponent(s.instagram) + '" target="_blank" rel="noopener noreferrer">Instagram</a>');
      if (s.facebook) links.push('<a href="' + esc(s.facebook) + '" target="_blank" rel="noopener noreferrer">Facebook</a>');
      if (s.whatsapp) links.push('<a href="' + esc(waLink(s.whatsapp, 'Olá, Pulso67!')) + '" target="_blank" rel="noopener noreferrer">WhatsApp</a>');
      if (s.contact_email) links.push('<a href="mailto:' + esc(s.contact_email) + '">' + esc(s.contact_email) + '</a>');
      soc.innerHTML = links.join('') || '<a href="/contato.html">Fale conosco</a>';
    }
    if (s.whatsapp && !$('.wa-float')) {
      const a = document.createElement('a');
      a.className = 'wa-float'; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.href = waLink(s.whatsapp, 'Olá, Pulso67!');
      a.innerHTML = '💬 <span>Fale conosco no WhatsApp</span>'; a.setAttribute('aria-label', 'Falar com o Pulso67 pelo WhatsApp');
      document.body.appendChild(a);
    }
    return site;
  }
  window.P = { esc, $, api, post, ago, hm, init, waLink, digits };
})();
