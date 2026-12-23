'use strict';
/** Esquema do banco (SQLite) embutido em JS: a hospedagem pode não copiar arquivos .sql. Idempotente. */
module.exports = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone         TEXT,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','staff')),
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until  TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  id           TEXT PRIMARY KEY,
  user_id      INTEGER REFERENCES users(id) ON DELETE CASCADE,
  csrf_token   TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  ip           TEXT,
  user_agent   TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action     TEXT NOT NULL,
  entity     TEXT,
  entity_id  TEXT,
  details    TEXT,
  ip         TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS feeds (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  short_name      TEXT NOT NULL DEFAULT '',
  url             TEXT NOT NULL UNIQUE,
  site_url        TEXT NOT NULL DEFAULT '',
  region          TEXT NOT NULL DEFAULT 'brasil',
  position        INTEGER NOT NULL DEFAULT 0,
  active          INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  last_fetched_at TEXT,
  last_ok_at      TEXT,
  last_status     TEXT NOT NULL DEFAULT 'pendente',
  last_error      TEXT,
  last_count      INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS articles (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  title        TEXT NOT NULL,
  subtitle     TEXT NOT NULL DEFAULT '',
  category     TEXT NOT NULL DEFAULT 'geral',
  body         TEXT NOT NULL DEFAULT '',
  image_url    TEXT NOT NULL DEFAULT '',
  image_credit TEXT NOT NULL DEFAULT '',
  author       TEXT NOT NULL DEFAULT 'Redação',
  status       TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','publicada')),
  featured     INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0,1)),
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  published_at TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_articles_pub ON articles(status, published_at);

CREATE TABLE IF NOT EXISTS news (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  feed_id      INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
  guid         TEXT NOT NULL,
  title        TEXT NOT NULL,
  link         TEXT NOT NULL,
  summary      TEXT NOT NULL DEFAULT '',
  image_url    TEXT,
  published_at TEXT NOT NULL,
  fetched_at   TEXT NOT NULL DEFAULT (datetime('now')),
  hidden       INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0,1)),
  UNIQUE (feed_id, guid)
);
CREATE INDEX IF NOT EXISTS idx_news_pub ON news(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_news_feed ON news(feed_id, published_at DESC);

CREATE TABLE IF NOT EXISTS reports (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  protocol         TEXT NOT NULL UNIQUE,
  category         TEXT NOT NULL,
  subject          TEXT NOT NULL,
  description      TEXT NOT NULL,
  location         TEXT,
  occurred_on      TEXT,
  anonymous        INTEGER NOT NULL DEFAULT 1 CHECK (anonymous IN (0,1)),
  reporter_name    TEXT,
  reporter_contact TEXT,
  status           TEXT NOT NULL DEFAULT 'nova' CHECK (status IN ('nova','em_analise','apurada','arquivada')),
  admin_notes      TEXT,
  handled_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at DESC);
CREATE TABLE IF NOT EXISTS contacts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  email      TEXT,
  phone      TEXT,
  subject    TEXT NOT NULL,
  message    TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'nova' CHECK (status IN ('nova','lida','respondida')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_contacts_status ON contacts(status, created_at DESC);
`;
