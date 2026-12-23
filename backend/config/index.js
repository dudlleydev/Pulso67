'use strict';
/**
 * Configuração central. Lê o arquivo .env (parser próprio, sem dependências) e variáveis
 * de ambiente (as variáveis de ambiente têm prioridade sobre o arquivo).
 * Nenhum segredo fica no código: tudo vem de .env / ambiente. Veja .env.example.
 * Dados do negócio (nome, endereço, horários, WhatsApp...) ficam no BANCO e são editados
 * no painel (Configurações) — o .env só guarda o que é técnico.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

function loadEnvFile() {
  const file = process.env.ENV_FILE ? path.resolve(process.env.ENV_FILE) : path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    else if (val.startsWith('#')) val = '';
    else { const h = val.indexOf(' #'); if (h !== -1) val = val.slice(0, h).trim(); }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

const str = (k, d = '') => { const v = process.env[k]; return v === undefined || v === '' ? d : String(v).trim(); };
const opt = (k) => str(k, '') || null;
const num = (k, d) => { const n = Number(process.env[k]); return Number.isFinite(n) && process.env[k] !== '' && process.env[k] !== undefined ? n : d; };
const bool = (k, d = false) => {
  const v = process.env[k];
  if (v === undefined || v === '') return d;
  return ['1', 'true', 'yes', 'sim', 'on'].includes(String(v).toLowerCase());
};
const crypto = require('node:crypto');
const abs = (p) => (p === ':memory:' || path.isAbsolute(p) ? p : path.resolve(ROOT, p));

function validTimezone(tz) {
  try { new Intl.DateTimeFormat('pt-BR', { timeZone: tz }); return true; } catch (e) { return false; }
}

function build() {
  loadEnvFile();
  const env = str('NODE_ENV', 'development');
  const isProd = env === 'production';
  const port = num('PORT', 3000);
  const baseUrl = str('BASE_URL', `http://localhost:${port}`).replace(/\/+$/, '');
  const timezone = str('TIMEZONE', 'America/Campo_Grande');
  if (!validTimezone(timezone)) throw new Error(`TIMEZONE inválido: "${timezone}". Exemplos: America/Campo_Grande, America/Cuiaba, America/Sao_Paulo.`);

  const cfg = {
    root: ROOT,
    env,
    isProd,
    port,
    host: str('HOST', isProd ? '0.0.0.0' : '127.0.0.1'),
    baseUrl,
    https: baseUrl.startsWith('https://'),
    trustProxy: bool('TRUST_PROXY', false),
    timezone,
    dbPath: abs(str('DATABASE_PATH', 'data/pulso67.db')),
    uploadDir: str('UPLOAD_DIR', '') ? abs(str('UPLOAD_DIR')) : (abs(str('DATABASE_PATH', 'data/pulso67.db')) === ':memory:' ? require('node:path').join(require('node:os').tmpdir(), 'pulso67-uploads-' + process.pid) : path.join(path.dirname(abs(str('DATABASE_PATH', 'data/pulso67.db'))), 'uploads')),
    news: {
      refreshMinutes: Math.max(1, num('NEWS_REFRESH_MINUTES', 5)),   // de quantos em quantos minutos busca os feeds
      keepDays: Math.max(1, num('NEWS_KEEP_DAYS', 30)),              // notícias mais antigas que isso são apagadas
      maxPerFeed: Math.min(200, Math.max(10, num('NEWS_MAX_PER_FEED', 60))),
      autoStart: bool('NEWS_AUTOSTART', true),                       // testes desligam
      allowPrivateHosts: bool('ALLOW_PRIVATE_FEEDS', false),         // só para testes locais
    },
    session: { cookieName: 'pulso_sid', ttlDays: num('SESSION_TTL_DAYS', 14), guestTtlDays: 1 },
    security: {
      maxFailedLogins: num('MAX_FAILED_LOGINS', 5),
      lockMinutes: num('LOCK_MINUTES', 15),
      scryptN: num('SCRYPT_N', 16384),
      rateLimitDisabled: bool('RATE_LIMIT_DISABLED', false),
    },
  };
  return cfg;
}

module.exports = build();
