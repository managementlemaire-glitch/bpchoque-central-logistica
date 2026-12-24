'use strict';
// Session, dashboard, search, announcements, missions and hospital status.
const { validate, text, fail } = require('../validate');
const auth = require('../auth');
const { expand, iso, addDays } = require('./schedule');

const ANNOUNCEMENT = { title: text(120, { required: true }), body: text(2000, { required: true }), priority: text(20, { values: ['Normal', 'Importante', 'Urgente'] }) };
const MISSION = {
  title: text(120, { required: true }),
  type: text(40, { values: ['Proteção Hospitalar', 'Patrulha Tática', 'Resposta Tática', 'Intervenção de Alto Risco', 'Operação de Apoio', 'Confronto Armado', 'Segurança da Cidade'] }),
  status: text(20, { values: ['Planejada', 'Em andamento', 'Concluída', 'Cancelada'] }),
  priority: text(20, { values: ['Baixa', 'Média', 'Alta', 'Crítica'] }),
  location: text(120), details: text(2000),
};
const attempts = new Map();

function throttle(key, limit = 8, windowMs = 10 * 60e3) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter(t => now - t < windowMs);
  if (list.length >= limit) fail('Muitas tentativas. Tente novamente em alguns minutos.', 429);
  list.push(now);
  attempts.set(key, list);
}

module.exports = function register(route, { db, settings, VERSION }) {
  const publicBrand = () => {
    const s = settings();
    return Object.fromEntries(['appName', 'subtitle', 'logo', 'wallpaper', 'accent', 'glass', 'theme', 'animations', 'font', 'sidebar'].map(k => [k, s[k]]));
  };
  const hospital = () => {
    const h = db.get('SELECT * FROM hospital_log ORDER BY id DESC LIMIT 1');
    const protocol = h.level === 'Estável' && settings().autoProtocol === 'on' ? 'Protocolo Tático G.A.T' : 'Proteção Hospitalar';
    return { ...h, protocol };
  };

  route('GET', '/api/public', null, () => ({ settings: publicBrand(), version: VERSION, serverTime: new Date().toISOString() }));

  route('POST', '/api/login', null, ({ body, req, setCookie }) => {
    const username = String(body.username || '').slice(0, 60);
    const key = `${req.socket.remoteAddress}|${username.toLowerCase()}`;
    throttle(key);
    const u = db.get('SELECT * FROM users WHERE username=? AND active=1', username);
    if (!u || !auth.verifyPassword(String(body.password || ''), u.password)) fail('Usuário ou senha incorretos', 401);
    attempts.delete(key);
    const hours = body.remember ? 24 * 30 : Number(settings().sessionHours);
    setCookie(auth.createSession(db, u.id, hours), body.remember ? hours * 3600 : null);
    db.run("UPDATE users SET last_login=datetime('now') WHERE id=?", u.id);
    return { ok: true };
  });

  route('POST', '/api/forgot', null, ({ body, req }) => {
    throttle(`forgot|${req.socket.remoteAddress}`, 5);
    const u = db.get('SELECT id FROM users WHERE username=? AND active=1', String(body.username || ''));
    if (u) db.run('INSERT OR IGNORE INTO password_requests(user_id) VALUES(?)', u.id);
    return { message: 'Se a conta existir, um administrador foi avisado para redefinir a senha.' };
  });

  route('POST', '/api/logout', 'auth', ({ req, setCookie }) => { auth.destroySession(db, req); setCookie('', 0); return { ok: true }; });

  route('GET', '/api/me', 'auth', ({ user }) => ({ user, settings: publicBrand(), hospital: hospital(), version: VERSION }));

  route('GET', '/api/notifications', 'auth', ({ user }) => {
    const can = p => user.permissions.includes(p);
    const areas = ['system', 'hospital', 'announcements', ...['schedule', 'personnel', 'hierarchy', 'files'].filter(a => can(a + '.view'))];
    if (can('dashboard.view')) areas.push('missions');
    const items = db.all(`SELECT * FROM activity WHERE area IN (${areas.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 25`, ...areas);
    const requests = can('users.manage')
      ? db.all('SELECT p.id,u.username,p.created_at FROM password_requests p JOIN users u ON u.id=p.user_id') : [];
    return { items, requests, unread: items.filter(i => i.id > user.seen_notification).length + requests.length };
  });
  route('POST', '/api/notifications/read', 'auth', ({ user }) => {
    db.run('UPDATE users SET seen_notification=(SELECT COALESCE(MAX(id),0) FROM activity) WHERE id=?', user.id);
    return { ok: true };
  });

  route('GET', '/api/dashboard', 'dashboard.view', ({ user, query }) => {
    const can = p => user.permissions.includes(p);
    const today = /^\d{4}-\d{2}-\d{2}$/.test(query.today) ? query.today : iso(new Date());
    const monday = addDays(today, -((new Date(today + 'T12:00Z').getUTCDay() + 6) % 7));
    const events = can('schedule.view') ? expand(db, addDays(today, -7), addDays(today, 30)) : [];
    const week = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      return { date, events: events.filter(e => e.start.startsWith(date)) };
    });
    const group = col => can('personnel.view')
      ? db.all(`SELECT ${col} AS label, COUNT(*) AS value FROM officers GROUP BY ${col} ORDER BY value DESC`) : [];
    return {
      hospital: hospital(),
      hospitalHistory: db.all('SELECT * FROM hospital_log ORDER BY id DESC LIMIT 5'),
      byStatus: group('status'), byDivision: group('division'), week,
      upcoming: events.filter(e => e.start.slice(0, 10) >= today).slice(0, 6),
      training: events.filter(e => e.category === 'Treinamento' && e.start.slice(0, 10) >= today).slice(0, 4),
      announcements: db.all("SELECT * FROM announcements ORDER BY (priority='Urgente') DESC, id DESC LIMIT 8"),
      missions: db.all("SELECT * FROM missions ORDER BY (status IN ('Concluída','Cancelada')), id DESC LIMIT 8"),
      missionStats: db.all('SELECT status AS label, COUNT(*) AS value FROM missions GROUP BY status'),
      activity: db.all('SELECT * FROM activity ORDER BY id DESC LIMIT 40').filter(a => ['system', 'hospital', 'announcements', 'missions'].includes(a.area) || can(a.area + '.view')).slice(0, 8),
    };
  });

  route('POST', '/api/hospital', 'hospital.status', ({ body, user, log }) => {
    const data = validate({ level: text(20, { required: true, values: ['Estável', 'Atenção', 'Crítico'] }), note: text(300) }, body);
    db.insert('hospital_log', { ...data, author: user.display_name });
    log('alterou', 'hospital', `Situação do hospital: ${data.level}`);
    return hospital();
  });

  for (const [name, schema, perm] of [['announcements', ANNOUNCEMENT, 'announcements.edit'], ['missions', MISSION, 'missions.edit']]) {
    const extra = data => (name === 'missions' && data.status ? { closed_at: ['Concluída', 'Cancelada'].includes(data.status) ? new Date().toISOString() : null } : {});
    const find = id => db.get(`SELECT * FROM ${name} WHERE id=?`, id) || fail('Registro não encontrado', 404);
    route('POST', `/api/${name}`, perm, ({ body, user, log }) => {
      const data = validate(schema, { priority: name === 'missions' ? 'Média' : 'Normal', type: 'Patrulha Tática', status: 'Planejada', ...body });
      const id = db.insert(name, { ...data, ...extra(data), ...(name === 'announcements' ? { author: user.display_name } : {}) });
      log('publicou', name, data.title);
      return find(id);
    });
    route('PATCH', `/api/${name}/:id`, perm, ({ params, body, log }) => {
      find(params.id);
      const data = validate(schema, body, { partial: true });
      db.update(name, params.id, { ...data, ...extra(data) });
      log('atualizou', name, find(params.id).title);
      return find(params.id);
    });
    route('DELETE', `/api/${name}/:id`, perm, ({ params, log }) => {
      const row = find(params.id);
      db.run(`DELETE FROM ${name} WHERE id=?`, params.id);
      log('excluiu', name, row.title);
      return { ok: true };
    });
  }

  route('GET', '/api/search', 'auth', ({ query, user }) => {
    const q = String(query.q || '').trim().slice(0, 60);
    if (q.length < 2) return [];
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const sources = [
      ['personnel.view', 'Policial', 'personnel', "SELECT id, full_name AS title, badge AS sub FROM officers WHERE full_name LIKE ?1 ESCAPE '\\' OR badge LIKE ?1 ESCAPE '\\' LIMIT 6"],
      ['schedule.view', 'Evento', 'schedule', "SELECT id, title, substr(start,1,10) AS sub FROM events WHERE title LIKE ?1 ESCAPE '\\' LIMIT 6"],
      ['files.view', 'Arquivo', 'files', "SELECT id, name AS title, category AS sub FROM files WHERE name LIKE ?1 ESCAPE '\\' LIMIT 6"],
      ['hierarchy.view', 'Patente', 'hierarchy', "SELECT id, name AS title, description AS sub FROM ranks WHERE name LIKE ?1 ESCAPE '\\' LIMIT 4"],
    ];
    return sources.filter(s => user.permissions.includes(s[0]))
      .flatMap(([, type, area, sql]) => db.all(sql, like).map(r => ({ ...r, type, area })));
  });
};
