'use strict';
/** Ponto de entrada: `npm start`. Inicia o banco, a atualização automática das notícias e o servidor HTTP. */
// Diagnóstico claro se a hospedagem estiver com Node antigo (o banco usa node:sqlite, sem opções, a partir do Node 22.13; recomendado Node 24).
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) {
  console.error(`ERRO: Node ${process.versions.node} é antigo demais. O Pulso67 precisa do Node 22.13 ou mais novo (escolha 24.x na hospedagem).`);
  process.exit(1);
}
const config = require('./config');
const db = require('./lib/db');
const logger = require('./lib/logger');
const users = require('./repositories/userRepository');
const news = require('./services/newsService');
const { Fields } = require('./lib/validators');
const { hashPassword } = require('./lib/security');
const { createServer } = require('./app');

/**
 * Primeiro acesso SEM terminal: se ainda não existe nenhum usuário e FIRST_ADMIN_EMAIL / FIRST_ADMIN_PASSWORD estiverem
 * definidos, cria o administrador. Depois disso APAGUE essas variáveis da hospedagem.
 */
async function bootstrapAdmin() {
  if (db.get('SELECT 1 AS x FROM users LIMIT 1')) {
    if (process.env.FIRST_ADMIN_PASSWORD) logger.warn('FIRST_ADMIN_PASSWORD ainda está definida: apague essa variável da hospedagem (não é mais usada).');
    return;
  }
  const email = process.env.FIRST_ADMIN_EMAIL, password = process.env.FIRST_ADMIN_PASSWORD;
  if (!email || !password) { logger.warn('Nenhum administrador cadastrado. Defina FIRST_ADMIN_EMAIL e FIRST_ADMIN_PASSWORD (primeira vez) ou rode: npm run admin:create'); return; }
  try {
    const f = new Fields({ name: process.env.FIRST_ADMIN_NAME || 'Administrador', email, password });
    f.str('name', 'Nome', { min: 2, max: 100 }); f.email(); f.password();
    const v = f.done();
    const id = users.create({ name: v.name, email: v.email, phone: null, passwordHash: await hashPassword(v.password), role: 'admin' });
    users.audit(null, 'admin.bootstrap', 'user', id);
    logger.info(`Administrador criado (${v.email}). AGORA apague FIRST_ADMIN_EMAIL, FIRST_ADMIN_NAME e FIRST_ADMIN_PASSWORD da hospedagem.`);
  } catch (e) { logger.error(`Não foi possível criar o administrador inicial: ${e.message}${e.fields ? ' ' + JSON.stringify(e.fields) : ''}`); }
}

async function start() {
  process.on('uncaughtException', (e) => { console.error('ERRO FATAL:', e && e.stack || e); process.exit(1); });
  db.init();
  news.seedFeeds();
  await bootstrapAdmin();
  const server = createServer();

  server.listen(config.port, config.host, () => {
    logger.info(`Pulso67 no ar em ${config.baseUrl} (porta ${config.port}, ${config.env}, fuso ${config.timezone}). Painel em ${config.baseUrl}/admin/`);
    if (config.isProd && !config.https) logger.warn('BASE_URL sem https:// em produção. Use HTTPS (cookies Secure e HSTS exigem).');
    news.startScheduler();
  });

  const shutdown = (sig) => {
    logger.info(`${sig} recebido: encerrando...`);
    news.stopScheduler();
    server.close(() => { db.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (e) => logger.error('unhandledRejection', e));
  return server;
}

// Inicia sempre: algumas hospedagens (Hostinger/Passenger) carregam este arquivo via require(), e aí require.main !== module.
// Os testes não importam este arquivo (usam createServer de app.js).
start();
module.exports = { start };
