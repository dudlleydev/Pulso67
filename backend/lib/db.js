'use strict';
/**
 * Acesso ao banco SQLite (módulo nativo node:sqlite, Node >= 22.5). Todas as consultas usam
 * parâmetros (`?`) — nunca concatene entrada do usuário no SQL (proteção contra SQL Injection).
 * Como o driver é síncrono, transações NÃO podem atravessar `await`: faça I/O externo antes/depois.
 */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config');

let db = null;
const stmts = new Map();
let depth = 0;

function open() {
  if (db) return db;
  if (config.dbPath !== ':memory:') fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
  db = new DatabaseSync(config.dbPath);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  return db;
}

function init() {
  open();
  db.exec(require('./schema'));
  return db;
}

function norm(params) {
  return params.map((p) => {
    if (p === undefined) return null;
    if (p === true) return 1;
    if (p === false) return 0;
    return p;
  });
}

function prep(sql) {
  let s = stmts.get(sql);
  if (!s) { s = open().prepare(sql); stmts.set(sql, s); }
  return s;
}

/** INSERT/UPDATE/DELETE -> { changes, lastInsertRowid } */
const run = (sql, ...params) => {
  const r = prep(sql).run(...norm(params));
  return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
};
/** Uma linha ou undefined */
const get = (sql, ...params) => prep(sql).get(...norm(params));
/** Várias linhas */
const all = (sql, ...params) => prep(sql).all(...norm(params));
const exec = (sql) => open().exec(sql);

/** Executa fn em transação (BEGIN IMMEDIATE). Reentrante: transações internas reaproveitam a externa. */
function tx(fn) {
  if (depth > 0) return fn();
  open();
  db.exec('BEGIN IMMEDIATE');
  depth = 1;
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch (e2) { /* ignora */ }
    throw e;
  } finally {
    depth = 0;
  }
}

function close() {
  if (db) { stmts.clear(); db.close(); db = null; }
}

module.exports = { init, open, run, get, all, exec, tx, close };
