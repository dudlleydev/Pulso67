'use strict';
/**
 * Criptografia e tokens.
 *  - Senhas: scrypt com salt aleatório por usuário (formato scrypt$N$r$p$salt$hash).
 *  - Tokens (sessão, e-mail, reset): aleatórios; só o SHA-256 vai para o banco.
 */
const crypto = require('node:crypto');
const config = require('../config');

const scrypt = (pw, salt, keylen, opts) => new Promise((resolve, reject) => {
  crypto.scrypt(pw, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key)));
});

const R = 8, P = 1, KEYLEN = 64;

async function hashPassword(password) {
  const N = config.security.scryptN;
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, KEYLEN, { N, r: R, p: P, maxmem: 128 * N * R * 2 });
  return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}

async function verifyPassword(password, stored) {
  try {
    const [alg, n, r, p, saltB64, hashB64] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const N = Number(n), rr = Number(r), pp = Number(p);
    const expected = Buffer.from(hashB64, 'base64');
    const key = await scrypt(String(password).normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length,
      { N, r: rr, p: pp, maxmem: 128 * N * rr * 2 });
    return crypto.timingSafeEqual(key, expected);
  } catch (e) {
    return false;
  }
}

/** Hash "isca" para igualar o tempo de resposta quando o e-mail não existe (evita enumeração por tempo). */
let dummyHash = null;
async function burnPasswordCheck(password) {
  if (!dummyHash) dummyHash = await hashPassword('dummy-password-1');
  await verifyPassword(password, dummyHash);
}

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

/** Token do link do cliente para ver/cancelar o próprio agendamento: HMAC(segredo do app, código). Nada é guardado. */
const signCode = (code) => crypto.createHmac('sha256', config.keys.secret).update('appt:' + code).digest('base64url').slice(0, 32);
const verifyCode = (code, token) => typeof token === 'string' && safeEqual(signCode(String(code)), token);

module.exports = { signCode, verifyCode, hashPassword, verifyPassword, burnPasswordCheck, sha256, randomToken, safeEqual };
