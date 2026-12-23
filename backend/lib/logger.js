'use strict';
/** Logger mínimo. Nunca registre senhas, tokens, dados de cartão ou corpo de requisições. */
const config = require('../config');

const ts = () => new Date().toISOString();
const fmt = (level, msg, extra) => {
  const tail = extra === undefined ? '' : ' ' + (extra instanceof Error ? (extra.stack || extra.message) : JSON.stringify(extra));
  return `${ts()} ${level} ${msg}${tail}`;
};

module.exports = {
  info: (m, x) => console.log(fmt('INFO ', m, x)),
  warn: (m, x) => console.warn(fmt('WARN ', m, x)),
  error: (m, x) => console.error(fmt('ERROR', m, x)),
  debug: (m, x) => { if (!config.isProd && process.env.LOG_DEBUG) console.log(fmt('DEBUG', m, x)); },
};
