'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { hashPassword } = require('./auth');
const seed = require('./seed');

const PERMISSIONS = {
  'dashboard.view': 'Ver o painel',
  'schedule.view': 'Ver a agenda',
  'schedule.edit': 'Criar, editar e excluir eventos',
  'personnel.view': 'Ver fichas do efetivo',
  'personnel.edit': 'Adicionar e editar policiais',
  'personnel.delete': 'Remover policiais',
  'personnel.transfer': 'Importar e exportar efetivo',
  'hierarchy.view': 'Ver a hierarquia',
  'hierarchy.edit': 'Editar a hierarquia',
  'files.view': 'Ver e baixar arquivos',
  'files.edit': 'Enviar e organizar arquivos',
  'files.delete': 'Excluir arquivos e pastas',
  'announcements.edit': 'Publicar comunicados',
  'missions.edit': 'Gerenciar missões',
  'hospital.status': 'Alterar a situação do hospital',
  'settings.manage': 'Alterar configurações do sistema',
  'users.manage': 'Gerenciar contas de usuário',
  'permissions.manage': 'Configurar permissões de funções e patentes',
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS roles(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, level INTEGER NOT NULL, locked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS role_permissions(
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE, permission TEXT NOT NULL,
  PRIMARY KEY(role_id, permission));
CREATE TABLE IF NOT EXISTS ranks(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, parent_id INTEGER REFERENCES ranks(id) ON DELETE SET NULL,
  position INTEGER NOT NULL DEFAULT 0, description TEXT NOT NULL DEFAULT '', responsibilities TEXT NOT NULL DEFAULT '',
  icon TEXT, image TEXT);
CREATE TABLE IF NOT EXISTS rank_permissions(
  rank_id INTEGER NOT NULL REFERENCES ranks(id) ON DELETE CASCADE, permission TEXT NOT NULL,
  PRIMARY KEY(rank_id, permission));
CREATE TABLE IF NOT EXISTS officers(
  id INTEGER PRIMARY KEY, photo TEXT, full_name TEXT NOT NULL, rank_id INTEGER REFERENCES ranks(id) ON DELETE SET NULL,
  role TEXT NOT NULL DEFAULT '', division TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Ativo',
  shift TEXT NOT NULL DEFAULT 'Dia', badge TEXT NOT NULL UNIQUE, radio TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', hire_date TEXT NOT NULL DEFAULT '',
  specializations TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_officers_name ON officers(full_name);
CREATE INDEX IF NOT EXISTS ix_officers_rank ON officers(rank_id);
CREATE INDEX IF NOT EXISTS ix_officers_status ON officers(status);
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL,
  display_name TEXT NOT NULL, role_id INTEGER NOT NULL REFERENCES roles(id),
  officer_id INTEGER REFERENCES officers(id) ON DELETE SET NULL, active INTEGER NOT NULL DEFAULT 1,
  must_change INTEGER NOT NULL DEFAULT 0, seen_notification INTEGER NOT NULL DEFAULT 0, last_login TEXT);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ix_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS password_requests(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  lead_id INTEGER REFERENCES officers(id) ON DELETE SET NULL,
  repeat TEXT NOT NULL DEFAULT 'none', repeat_until TEXT NOT NULL DEFAULT '', CHECK(end > start));
CREATE INDEX IF NOT EXISTS ix_events_start ON events(start);
CREATE TABLE IF NOT EXISTS event_exceptions(
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, date TEXT NOT NULL,
  PRIMARY KEY(event_id, date));
CREATE TABLE IF NOT EXISTS folders(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS files(
  id INTEGER PRIMARY KEY, folder_id INTEGER REFERENCES folders(id) ON DELETE CASCADE, name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Geral', mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0, uploaded_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_files_folder ON files(folder_id);
CREATE TABLE IF NOT EXISTS favorites(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, PRIMARY KEY(user_id, file_id));
CREATE TABLE IF NOT EXISTS announcements(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, priority TEXT NOT NULL DEFAULT 'Normal',
  author TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS missions(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, type TEXT NOT NULL, status TEXT NOT NULL, priority TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), closed_at TEXT);
CREATE TABLE IF NOT EXISTS hospital_log(
  id INTEGER PRIMARY KEY, level TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', author TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS activity(
  id INTEGER PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, area TEXT NOT NULL, detail TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  raw.exec(SCHEMA);
  const db = {
    raw,
    all: (sql, ...p) => raw.prepare(sql).all(...p),
    get: (sql, ...p) => raw.prepare(sql).get(...p),
    run: (sql, ...p) => raw.prepare(sql).run(...p),
    insert(table, obj) {
      const keys = Object.keys(obj);
      return Number(db.run(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`,
        ...keys.map(k => obj[k])).lastInsertRowid);
    },
    update(table, id, obj) {
      const keys = Object.keys(obj);
      if (keys.length) db.run(`UPDATE ${table} SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`, ...keys.map(k => obj[k]), id);
    },
    tx(fn) {
      raw.exec('BEGIN');
      try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
  };
  if (!db.get('SELECT 1 FROM roles')) db.tx(() => seed(db, PERMISSIONS, hashPassword));
  return db;
}

module.exports = { openDatabase, PERMISSIONS };
