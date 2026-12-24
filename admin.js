'use strict';
// Settings, profile, user accounts, roles and weather.
const { validate, text, image, fail } = require('../validate');
const auth = require('../auth');

const SETTINGS = {
  appName: text(40, { required: true }), subtitle: text(60), logo: image(400_000), wallpaper: image(2_800_000),
  accent: text(7, { pattern: /^#[0-9a-f]{6}$/i, required: true }), glass: text(2, { pattern: /^([0-9]|[1-3][0-9]|40)$/ }),
  theme: text(10, { values: ['navy', 'graphite', 'black'] }), animations: text(3, { values: ['on', 'off'] }),
  font: text(10, { values: ['system', 'humanist', 'serif', 'mono'] }), sidebar: text(10, { values: ['expanded', 'collapsed'] }),
  sessionHours: text(3, { values: ['1', '4', '8', '12', '24', '72'] }), autoProtocol: text(3, { values: ['on', 'off'] }),
  city: text(60, { required: true }), latitude: text(12, { pattern: /^-?\d{1,2}(\.\d+)?$/ }), longitude: text(12, { pattern: /^-?\d{1,3}(\.\d+)?$/ }),
};
const password = p => (typeof p === 'string' && p.length >= 10 && p.length <= 200 ? p : fail('A senha deve ter pelo menos 10 caracteres'));
let weatherCache = { key: '', at: 0, value: null };

module.exports = function register(route, { db, settings, PERMISSIONS }) {
  route('GET', '/api/settings', 'settings.manage', () => settings());
  route('PATCH', '/api/settings', 'settings.manage', ({ body, log }) => {
    const data = validate(SETTINGS, body, { partial: true });
    for (const [k, v] of Object.entries(data)) db.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v ?? '');
    log('alterou', 'system', 'Configurações do sistema');
    return settings();
  });

  route('GET', '/api/weather', 'auth', async () => {
    const { latitude, longitude, city } = settings();
    const key = `${latitude},${longitude}`;
    if (weatherCache.key !== key || Date.now() - weatherCache.at > 15 * 60e3) {
      let value = null;
      try {
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code,wind_speed_10m`, { signal: AbortSignal.timeout(4000) });
        if (r.ok) value = (await r.json()).current;
      } catch { /* offline: the interface reports weather as unavailable */ }
      weatherCache = { key, at: Date.now(), value };
    }
    return { city, current: weatherCache.value };
  });

  route('PATCH', '/api/profile', 'auth', ({ body, user }) => {
    const data = validate({ display_name: text(80, { required: true }) }, body);
    db.update('users', user.id, data);
    return data;
  });
  route('POST', '/api/profile/password', 'auth', ({ body, user, req }) => {
    const row = db.get('SELECT password FROM users WHERE id=?', user.id);
    if (!auth.verifyPassword(String(body.current || ''), row.password)) fail('A senha atual está incorreta');
    const next = password(body.next);
    if (next === body.current) fail('Escolha uma senha diferente');
    db.update('users', user.id, { password: auth.hashPassword(next), must_change: 0 });
    db.run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', user.id, auth.sha(auth.readToken(req)));
    return { ok: true };
  });

  const role = id => db.get('SELECT * FROM roles WHERE id=?', id) || fail('Função não encontrada', 404);
  const rolePerms = id => db.all('SELECT permission FROM role_permissions WHERE role_id=?', id).map(r => r.permission);
  route('GET', '/api/roles', 'auth', ({ user }) => {
    if (!['users.manage', 'permissions.manage'].some(p => user.permissions.includes(p))) fail('Permissão negada', 403);
    return { permissions: PERMISSIONS, roles: db.all('SELECT * FROM roles ORDER BY level DESC').map(r => ({ ...r, permissions: rolePerms(r.id) })) };
  });
  route('PUT', '/api/roles/:id/permissions', 'permissions.manage', ({ params, body, log }) => {
    const r = role(params.id);
    if (r.locked) fail('A função Administrador sempre tem todas as permissões');
    const list = [...new Set(body.permissions)].filter(p => p in PERMISSIONS);
    db.tx(() => {
      db.run('DELETE FROM role_permissions WHERE role_id=?', r.id);
      list.forEach(permission => db.insert('role_permissions', { role_id: r.id, permission }));
    });
    log('alterou as permissões da função', 'system', r.name);
    return { ok: true };
  });

  const USER = { username: text(40, { required: true, pattern: /^[\w.-]{3,40}$/ }), display_name: text(80, { required: true }), role_id: { type: 'ref', required: true }, officer_id: { type: 'ref' } };
  // Without permissions.manage, an account manager only controls accounts below their own role.
  const guard = (actor, roleId) => {
    const r = role(roleId);
    if (!actor.permissions.includes('permissions.manage') && r.level >= actor.level) fail('Você só pode gerenciar contas abaixo da sua função', 403);
  };
  const target = id => db.get('SELECT * FROM users WHERE id=?', id) || fail('Usuário não encontrado', 404);
  // Linking an officer whose rank grants permissions is itself a grant.
  const guardLink = (actor, officerId) => {
    if (officerId && !actor.permissions.includes('permissions.manage')
      && db.get('SELECT 1 FROM officers o JOIN rank_permissions p ON p.rank_id=o.rank_id WHERE o.id=?', officerId)) fail('A patente desse policial concede permissões. Fale com um administrador.', 403);
  };

  route('GET', '/api/users', 'users.manage', () => ({
    users: db.all(`SELECT u.id,u.username,u.display_name,u.role_id,u.officer_id,u.active,u.last_login,r.name AS role,
      EXISTS(SELECT 1 FROM password_requests p WHERE p.user_id=u.id) AS reset_requested
      FROM users u JOIN roles r ON r.id=u.role_id ORDER BY r.level DESC, u.username`),
    roles: db.all('SELECT id,name,level FROM roles ORDER BY level DESC'),
  }));
  route('POST', '/api/users', 'users.manage', ({ body, user, log }) => {
    const data = validate(USER, body);
    guard(user, data.role_id);
    guardLink(user, data.officer_id);
    if (db.get('SELECT 1 FROM users WHERE username=?', data.username)) fail('Esse nome de usuário já está em uso', 409);
    const id = db.insert('users', { ...data, password: auth.hashPassword(password(body.password)), must_change: 1 });
    log('criou a conta', 'system', data.username);
    return { id };
  });
  route('PATCH', '/api/users/:id', 'users.manage', ({ params, body, user, log }) => {
    const t = target(params.id);
    if (t.id === user.id) fail('Use a página de perfil para alterar sua própria conta');
    guard(user, t.role_id);
    const data = validate(USER, body, { partial: true });
    if (data.role_id) guard(user, data.role_id);
    if ('officer_id' in data && data.officer_id !== t.officer_id) guardLink(user, data.officer_id);
    if (data.username && db.get('SELECT 1 FROM users WHERE username=? AND id<>?', data.username, t.id)) fail('Esse nome de usuário já está em uso', 409);
    if ('active' in body) data.active = body.active ? 1 : 0;
    if (body.password) Object.assign(data, { password: auth.hashPassword(password(body.password)), must_change: 1 });
    db.update('users', t.id, data);
    if (body.password || data.active === 0) db.run('DELETE FROM sessions WHERE user_id=?', t.id);
    if (body.password) db.run('DELETE FROM password_requests WHERE user_id=?', t.id);
    log('atualizou a conta', 'system', t.username);
    return { ok: true };
  });
  route('DELETE', '/api/users/:id', 'users.manage', ({ params, user, log }) => {
    const t = target(params.id);
    if (t.id === user.id) fail('Você não pode excluir a própria conta');
    guard(user, t.role_id);
    db.run('DELETE FROM users WHERE id=?', t.id);
    log('excluiu a conta', 'system', t.username);
    return { ok: true };
  });
};
