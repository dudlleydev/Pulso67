'use strict';
/** Configurações editáveis do site (tabela settings). */
const db = require('../lib/db');
const { E } = require('../lib/errors');
const { Fields, digits, isValidPhone, isValidEmail } = require('../lib/validators');

const DEFAULTS = {
  site_name: 'Pulso67',
  tagline: 'A notícia que conecta MS.',
  whatsapp: '',            // só dígitos com DDD; vazio = o botão de WhatsApp não aparece
  contact_email: '',
  instagram: '',
  facebook: '',
  contact_text: 'Tem uma sugestão de pauta, quer anunciar ou falar com a redação? Escreva para a gente.',
  footer_note: 'O Pulso67 reúne manchetes de veículos de imprensa por RSS e recebe denúncias e sugestões da comunidade.',
};
const KEYS = Object.keys(DEFAULTS);

function getAll() {
  const out = { ...DEFAULTS };
  for (const r of db.all('SELECT key, value FROM settings')) if (r.key in DEFAULTS) out[r.key] = r.value;
  return out;
}
function save(body) {
  const f = new Fields(body);
  f.str('site_name', 'Nome do site', { max: 40 });
  f.str('tagline', 'Frase de apoio', { max: 120, required: false });
  f.str('whatsapp', 'WhatsApp', { max: 25, required: false });
  f.str('contact_email', 'E-mail de contato', { max: 120, required: false });
  f.str('instagram', 'Instagram', { max: 40, required: false, pattern: /^@?[A-Za-z0-9._]+$/, patternMsg: 'Use só o nome do perfil, sem link.' });
  f.str('facebook', 'Facebook (link)', { max: 200, required: false, pattern: /^https:\/\/[^\s]+$/, patternMsg: 'Use um link começando com https://' });
  f.str('contact_text', 'Texto da página de contato', { max: 400, required: false, multiline: true });
  f.str('footer_note', 'Texto do rodapé', { max: 240, required: false });
  const v = f.done();
  if (v.whatsapp && !isValidPhone(v.whatsapp)) throw E.validation({ whatsapp: 'Informe o WhatsApp com DDD (10 ou 11 dígitos).' });
  if (v.contact_email && !isValidEmail(v.contact_email.toLowerCase())) throw E.validation({ contact_email: 'E-mail inválido.' });
  const clean = { ...v, whatsapp: v.whatsapp ? digits(v.whatsapp) : '', instagram: (v.instagram || '').replace(/^@/, ''), contact_email: (v.contact_email || '').toLowerCase() };
  db.tx(() => {
    for (const k of KEYS) {
      db.run(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, k, clean[k] == null ? '' : String(clean[k]));
    }
  });
  return getAll();
}
module.exports = { getAll, publicView: getAll, save, DEFAULTS };
