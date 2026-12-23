'use strict';
(async function () {
  const site = await P.init();
  const s = site && site.settings;
  Forms.contato(P.$('#con-form'));
  const d = P.$('#direct'), out = [];
  if (s && s.whatsapp) out.push('<a class="btn wa block" style="margin-bottom:8px" target="_blank" rel="noopener noreferrer" href="' + P.esc(P.waLink(s.whatsapp, 'Olá, Pulso67!')) + '">Chamar no WhatsApp</a>');
  if (s && s.contact_email) out.push('<a class="btn block" style="margin-bottom:8px" href="mailto:' + P.esc(s.contact_email) + '">' + P.esc(s.contact_email) + '</a>');
  if (s && s.instagram) out.push('<a class="btn block" style="margin-bottom:8px" target="_blank" rel="noopener noreferrer" href="https://www.instagram.com/' + encodeURIComponent(s.instagram) + '">Instagram @' + P.esc(s.instagram) + '</a>');
  d.innerHTML = out.join('') || '<p class="small" style="margin:0">Use o formulário ao lado para falar com a redação.</p>';
})();
