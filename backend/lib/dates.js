'use strict';
/**
 * Datas e horas.
 *  - Datas de AUDITORIA (created_at etc.) ficam em UTC: 'YYYY-MM-DD HH:MM:SS'.
 *  - Datas de NEGÓCIO (agendamentos, pagamentos, despesas) ficam no horário do site (TIMEZONE do .env):
 *    data como 'YYYY-MM-DD' e hora como minutos desde 00:00 (ex.: 14:30 = 870). Assim não há conversão de fuso
 *    em consultas e relatórios.
 */
const config = require('../config');

const pad = (n) => String(n).padStart(2, '0');

function sqlDate(d = new Date()) {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
const sqlNow = () => sqlDate(new Date());
const sqlIn = (ms) => sqlDate(new Date(Date.now() + ms));
const sqlAgo = (ms) => sqlDate(new Date(Date.now() - ms));
const iso = (s) => (s ? String(s).replace(' ', 'T') + 'Z' : null);

let fmt = null;
/** Agora no fuso do site: { date: 'YYYY-MM-DD', minutes: 0..1439 }. */
function nowLocal(at = new Date()) {
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
  }
  const p = {};
  for (const x of fmt.formatToParts(at)) p[x.type] = x.value;
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
const todayLocal = () => nowLocal().date;

const isYmd = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const toUtc = (ymd) => new Date(`${ymd}T00:00:00Z`);
const fromUtc = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (ymd, n) => fromUtc(new Date(toUtc(ymd).getTime() + n * 86400000));
const weekday = (ymd) => toUtc(ymd).getUTCDay(); // 0 = domingo
const diffDays = (a, b) => Math.round((toUtc(b) - toUtc(a)) / 86400000);
const monthStart = (ymd) => `${ymd.slice(0, 7)}-01`;
const monthEnd = (ymd) => { const d = toUtc(monthStart(ymd)); return fromUtc(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };
const addMonths = (ymd, n) => {
  const d = toUtc(ymd);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return fromUtc(new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d.getUTCDate(), last))));
};

const minToHm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
function hmToMin(s) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(s || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 'YYYY-MM-DD' + minutos -> instante UTC (para agendar lembretes). Resolve o fuso testando o deslocamento real. */
function localToUtc(ymd, minutes) {
  const guess = new Date(toUtc(ymd).getTime() + minutes * 60000);
  const seen = nowLocal(guess);
  const seenMs = toUtc(seen.date).getTime() + seen.minutes * 60000;
  return new Date(guess.getTime() - (seenMs - guess.getTime()));
}

module.exports = {
  sqlDate, sqlNow, sqlIn, sqlAgo, iso, nowLocal, todayLocal, isYmd, addDays, weekday, diffDays,
  monthStart, monthEnd, addMonths, minToHm, hmToMin, localToUtc,
};
