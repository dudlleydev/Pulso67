'use strict';
/** Cria o banco e as tabelas (idempotente): npm run db:init */
const db = require('../lib/db');
const config = require('../config');
db.init();
console.log(`Banco pronto em ${config.dbPath}`);
db.close();
