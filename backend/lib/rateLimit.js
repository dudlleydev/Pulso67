'use strict';
/** Limitador de taxa em memória (janela fixa) por balde + IP. Para vários servidores, use um proxy/WAF ou Redis. */
const config = require('../config');
const { E } = require('./errors');

const LIMITS = {
  api: { max: 600, windowMs: 60_000 },
  auth: { max: 12, windowMs: 60_000 },
  upload: { max: 40, windowMs: 10 * 60_000 },
  backup: { max: 6, windowMs: 60_000 },
  report: { max: 6, windowMs: 10 * 60_000 },   // denúncias: 6 a cada 10 min por IP
  contact: { max: 6, windowMs: 10 * 60_000 },
  public: { max: 120, windowMs: 60_000 },
};

const hits = new Map();

function check(bucket, ip) {
  if (config.security.rateLimitDisabled) return;
  const lim = LIMITS[bucket] || LIMITS.api;
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  let h = hits.get(key);
  if (!h || h.reset <= now) { h = { count: 0, reset: now + lim.windowMs }; hits.set(key, h); }
  h.count += 1;
  if (h.count > lim.max) {
    const err = E.rateLimited();
    err.retryAfter = Math.ceil((h.reset - now) / 1000);
    throw err;
  }
}

const timer = setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
}, 60_000);
timer.unref();

module.exports = { check };
