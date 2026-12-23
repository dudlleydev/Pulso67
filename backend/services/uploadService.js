'use strict';
/** Fotos enviadas pelo painel. Só imagens reais (confere os primeiros bytes, não confia no nome nem no Content-Type). */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../config');
const { E } = require('../lib/errors');

const MAX = 5 * 1024 * 1024;
function sniff(b) {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (b.length > 12 && /^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1'))) return 'gif';
  return null;
}
function saveImage(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw E.badRequest('Nenhum arquivo recebido.');
  const ext = sniff(buf);
  if (!ext) throw E.validation({ image: 'Envie uma foto JPG, PNG, WEBP ou GIF.' });
  fs.mkdirSync(config.uploadDir, { recursive: true });
  const name = crypto.randomBytes(16).toString('hex') + '.' + ext;
  fs.writeFileSync(path.join(config.uploadDir, name), buf, { mode: 0o644 });
  return { url: '/uploads/' + name };
}
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
/** Caminho de um arquivo enviado, ou null (nome só aceita 32 hex + extensão: sem "../"). */
function fileOf(name) {
  const m = /^([a-f0-9]{32})\.(jpg|png|webp|gif)$/.exec(name || '');
  if (!m) return null;
  const full = path.join(config.uploadDir, name);
  return fs.existsSync(full) ? { full, type: MIME[m[2]] } : null;
}
module.exports = { MAX, saveImage, fileOf };
