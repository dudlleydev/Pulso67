'use strict';
/**
 * Leitor mínimo de RSS 2.0 / Atom, sem dependências. Extrai só o necessário de cada item:
 * título, link, resumo (texto puro e curto), imagem e data. Nunca copia o texto completo da matéria.
 */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', bull: '•' };

function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }
    const v = ENT[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}
const cdata = (s) => String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');

function tag(block, name) {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? m[1] : '';
}
function attr(block, name, attrName, mustMatch) {
  const re = new RegExp(`<${name}\\s([^>]*)>`, 'gi');
  let m;
  while ((m = re.exec(block))) {
    if (mustMatch && !mustMatch.test(m[1])) continue;
    const a = new RegExp(`${attrName}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(m[1]);
    if (a) return decodeEntities(a[2] !== undefined ? a[2] : a[3]);
  }
  return '';
}
function toText(html) {
  return decodeEntities(cdata(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}
function truncate(s, n) {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–-]+$/, '') + '…';
}
/** Só http/https; http vira https quando upgrade=true (evita conteúdo misto). null se inválido. */
function safeUrl(u, { upgrade = false } = {}) {
  if (!u) return null;
  let s = decodeEntities(cdata(u)).trim();
  if (s.startsWith('//')) s = 'https:' + s;
  if (!/^https?:\/\//i.test(s) || /[\s<>"']/.test(s) || s.length > 2000) return null;
  try {
    const url = new URL(s);
    if (upgrade && url.protocol === 'http:') url.protocol = 'https:';
    return url.toString();
  } catch (e) { return null; }
}
function firstImage(block, rawDesc) {
  const cands = [
    attr(block, 'media:content', 'url', /type\s*=\s*["']image|medium\s*=\s*["']image|^(?![^>]*type)/i),
    attr(block, 'media:thumbnail', 'url'),
    attr(block, 'enclosure', 'url', /type\s*=\s*["']image/i),
  ];
  const html = cdata(rawDesc) + ' ' + cdata(tag(block, 'content:encoded'));
  const img = /<img\s[^>]*?src\s*=\s*("([^"]+)"|'([^']+)')/i.exec(html);
  if (img) cands.push(decodeEntities(img[2] || img[3]));
  for (const c of cands) { const u = safeUrl(c, { upgrade: true }); if (u && !/\.(mp4|mp3|webm)(\?|$)/i.test(u)) return u; }
  return null;
}
function parseDate(s) {
  if (!s) return null;
  const t = Date.parse(decodeEntities(cdata(s)).trim());
  return Number.isFinite(t) ? new Date(t) : null;
}

function parseFeed(xml) {
  const text = String(xml);
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(text)) throw new Error('O endereço não devolveu um feed RSS/Atom válido.');
  const isAtom = /<feed[\s>]/i.test(text) && !/<rss[\s>]/i.test(text);
  const blocks = text.match(isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi) || [];
  const items = [];
  for (const b of blocks) {
    const title = truncate(toText(tag(b, 'title')), 300);
    let linkRaw = isAtom ? (attr(b, 'link', 'href', /rel\s*=\s*["']alternate["']/i) || attr(b, 'link', 'href')) : toText(tag(b, 'link'));
    if (!linkRaw && !isAtom) linkRaw = toText(tag(b, 'guid'));
    const link = safeUrl(linkRaw);
    if (!title || !link) continue;
    const rawDesc = tag(b, isAtom ? 'summary' : 'description') || tag(b, 'content');
    items.push({
      guid: (toText(tag(b, isAtom ? 'id' : 'guid')) || link).slice(0, 500), title, link,
      summary: truncate(toText(rawDesc), 700), image: firstImage(b, rawDesc),
      date: parseDate(tag(b, isAtom ? 'updated' : 'pubDate') || tag(b, 'published') || tag(b, 'dc:date')),
    });
  }
  return { items };
}
module.exports = { parseFeed, decodeEntities, toText, truncate, safeUrl };
