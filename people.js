'use strict';
// Personnel and hierarchy.
const { validate, text, image, fail } = require('../validate');

const STATUSES = ['Ativo', 'Em serviço', 'Treinamento', 'Licença', 'Suspenso', 'Inativo'];
const OFFICER = {
  photo: image(), full_name: text(100, { required: true }), rank_id: { type: 'ref' }, role: text(80), division: text(80),
  status: text(20, { values: STATUSES }), shift: text(20, { values: ['Dia', 'Tarde', 'Noite', 'Revezamento'] }),
  badge: text(20, { required: true }), radio: text(20), phone: text(30, { pattern: /^[+\d ()-]+$/ }),
  email: text(120, { pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ }), hire_date: { type: 'date', max: 10 },
  specializations: text(300), notes: text(4000),
};
const RANK = { name: text(60, { required: true }), description: text(1000), responsibilities: text(2000), icon: image(200_000), image: image() };
// Cabeçalho do CSV em português -> campo interno. A importação aceita qualquer um dos dois.
const CSV = { nome: 'full_name', patente: 'rank', 'função': 'role', 'divisão': 'division', status: 'status', turno: 'shift', distintivo: 'badge', 'rádio': 'radio', telefone: 'phone', email: 'email', 'data de admissão': 'hire_date', 'especializações': 'specializations', 'observações': 'notes' };
const fromCsv = row => Object.fromEntries(Object.entries(row).map(([k, v]) => [CSV[k.trim().toLowerCase()] || k.trim().toLowerCase(), v]));

const SENIORITY = `(WITH RECURSIVE tree(id, depth) AS (
  SELECT id, 0 FROM ranks WHERE parent_id IS NULL
  UNION ALL SELECT c.id, tree.depth + 1 FROM ranks c JOIN tree ON c.parent_id = tree.id)
  SELECT depth * 10000 + r.position FROM tree WHERE tree.id = r.id)`;

module.exports = function register(route, { db, PERMISSIONS }) {
  const officer = id => db.get('SELECT o.*, r.name AS rank FROM officers o LEFT JOIN ranks r ON r.id=o.rank_id WHERE o.id=?', id) || fail('Policial não encontrado', 404);
  const checkOfficer = (data, id = 0) => {
    if (data.badge && db.get('SELECT 1 FROM officers WHERE badge=? AND id<>?', data.badge, id)) fail(`O distintivo ${data.badge} já está em uso`, 409);
    if (data.rank_id && !db.get('SELECT 1 FROM ranks WHERE id=?', data.rank_id)) fail('Patente não encontrada');
  };

  route('GET', '/api/officers', 'personnel.view', ({ query }) => {
    const where = [], args = [];
    if (query.q) {
      where.push('(o.full_name LIKE ? OR o.badge LIKE ? OR o.radio LIKE ? OR o.specializations LIKE ?)');
      args.push(...Array(4).fill(`%${query.q}%`));
    }
    for (const f of ['status', 'division', 'shift', 'rank_id']) if (query[f]) { where.push(`o.${f}=?`); args.push(query[f]); }
    const cond = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const sort = { name: 'o.full_name', badge: 'o.badge', rank: SENIORITY, status: 'o.status', hired: 'o.hire_date', division: 'o.division' }[query.sort] || 'o.full_name';
    const size = Math.min(Math.max(parseInt(query.size) || 10, 1), 100);
    const total = db.get(`SELECT COUNT(*) AS n FROM officers o ${cond}`, ...args).n;
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.min(Math.max(parseInt(query.page) || 1, 1), pages);
    const rows = db.all(`SELECT o.*, r.name AS rank FROM officers o LEFT JOIN ranks r ON r.id=o.rank_id ${cond}
      ORDER BY ${sort} ${query.dir === 'desc' ? 'DESC' : 'ASC'}, o.id LIMIT ? OFFSET ?`, ...args, size, (page - 1) * size);
    return { rows, total, page, pages };
  });
  route('GET', '/api/officers/options', 'auth', ({ user }) => {
    const see = user.permissions.includes('personnel.view');
    return {
      officers: see || user.permissions.includes('schedule.edit') ? db.all('SELECT id, full_name FROM officers ORDER BY full_name') : [],
      ranks: db.all('SELECT id, name FROM ranks ORDER BY position'),
      divisions: see ? db.all("SELECT DISTINCT division FROM officers WHERE division<>'' ORDER BY 1").map(r => r.division) : [],
    };
  });
  route('GET', '/api/officers/export', 'personnel.transfer', () => ({
    columns: Object.keys(CSV),
    rows: db.all('SELECT o.*, r.name AS rank FROM officers o LEFT JOIN ranks r ON r.id=o.rank_id ORDER BY o.full_name')
      .map(o => Object.fromEntries(Object.entries(CSV).map(([head, field]) => [head, o[field] ?? '']))),
  }));
  route('POST', '/api/officers/import', 'personnel.transfer', ({ body, user, log }) => {
    if (!user.permissions.includes('personnel.edit')) fail('Você também precisa de permissão para editar policiais', 403);
    if (!Array.isArray(body.rows) || !body.rows.length || body.rows.length > 1000) fail('Envie entre 1 e 1000 linhas');
    let added = 0, updated = 0;
    db.tx(() => body.rows.forEach((source, i) => {
      const row = fromCsv(source);
      try {
        const existing = db.get('SELECT id FROM officers WHERE badge=?', String(row.badge || '').trim());
        // Blank cells in a new row fall back to the column defaults.
        const clean = existing ? row : Object.fromEntries(Object.entries(row).filter(([, v]) => String(v).trim() !== ''));
        const data = validate(OFFICER, clean, { partial: !!existing });
        if (row.rank) data.rank_id = db.get('SELECT id FROM ranks WHERE name=? COLLATE NOCASE', String(row.rank).trim())?.id ?? fail(`Patente desconhecida "${row.rank}"`);
        if (existing) { db.update('officers', existing.id, data); updated++; } else { db.insert('officers', data); added++; }
      } catch (e) { fail(`Linha ${i + 2}: ${e.message}`); }
    }));
    log('importou', 'personnel', `${added} adicionados, ${updated} atualizados`);
    return { added, updated };
  });
  route('GET', '/api/officers/:id', 'personnel.view', ({ params }) => officer(params.id));
  route('POST', '/api/officers', 'personnel.edit', ({ body, log }) => {
    const data = validate(OFFICER, body);
    checkOfficer(data);
    const id = db.insert('officers', data);
    log('adicionou', 'personnel', data.full_name);
    return officer(id);
  });
  route('PATCH', '/api/officers/:id', 'personnel.edit', ({ params, body, user, log }) => {
    const before = officer(params.id);
    const data = validate(OFFICER, body, { partial: true });
    checkOfficer(data, before.id);
    // A rank can grant permissions, so changing it for a linked account needs authority over permissions.
    if ('rank_id' in data && data.rank_id !== before.rank_id && !user.permissions.includes('permissions.manage')
      && db.get('SELECT 1 FROM users WHERE officer_id=?', before.id)
      && db.get('SELECT 1 FROM rank_permissions WHERE rank_id=?', data.rank_id)) fail('Esta patente concede permissões. Peça a um administrador para atribuí-la.', 403);
    db.update('officers', before.id, data);
    db.run("UPDATE officers SET updated_at=datetime('now') WHERE id=?", before.id);
    log('atualizou', 'personnel', officer(before.id).full_name);
    return officer(before.id);
  });
  route('DELETE', '/api/officers/:id', 'personnel.delete', ({ params, log }) => {
    const o = officer(params.id);
    db.run('DELETE FROM officers WHERE id=?', o.id);
    log('removeu', 'personnel', o.full_name);
    return { ok: true };
  });

  const rank = id => db.get('SELECT * FROM ranks WHERE id=?', id) || fail('Patente não encontrada', 404);
  const uniqueName = (name, id = 0) => { if (db.get('SELECT 1 FROM ranks WHERE name=? COLLATE NOCASE AND id<>?', name, id)) fail('Já existe uma patente com esse nome', 409); };
  const siblings = (parent, except) => db.all('SELECT id FROM ranks WHERE parent_id IS ? AND id<>? ORDER BY position, id', parent, except).map(r => r.id);

  route('GET', '/api/ranks', 'hierarchy.view', () => {
    const perms = db.all('SELECT * FROM rank_permissions');
    return db.all('SELECT r.*, (SELECT COUNT(*) FROM officers WHERE rank_id=r.id) AS members FROM ranks r ORDER BY position, id')
      .map(r => ({ ...r, permissions: perms.filter(p => p.rank_id === r.id).map(p => p.permission) }));
  });
  route('POST', '/api/ranks', 'hierarchy.edit', ({ body, log }) => {
    const data = validate(RANK, body);
    uniqueName(data.name);
    const position = db.get('SELECT COALESCE(MAX(position),-1)+1 AS n FROM ranks').n;
    const id = db.insert('ranks', { ...data, position });
    log('criou a patente', 'hierarchy', data.name);
    return rank(id);
  });
  route('PATCH', '/api/ranks/:id', 'hierarchy.edit', ({ params, body, log }) => {
    const r = rank(params.id);
    const data = validate(RANK, body, { partial: true });
    if (data.name) uniqueName(data.name, r.id);
    db.update('ranks', r.id, data);
    log('atualizou a patente', 'hierarchy', rank(r.id).name);
    return rank(r.id);
  });
  route('POST', '/api/ranks/:id/move', 'hierarchy.edit', ({ params, body, log }) => {
    const r = rank(params.id);
    const parent = body.parent_id ? rank(body.parent_id).id : null;
    for (let p = parent; p; p = rank(p).parent_id) if (p === r.id) fail('Uma patente não pode ficar abaixo dela mesma');
    const list = siblings(parent, r.id);
    const index = Math.min(Math.max(Number.isInteger(body.index) ? body.index : list.length, 0), list.length);
    list.splice(index, 0, r.id);
    db.tx(() => {
      db.update('ranks', r.id, { parent_id: parent });
      list.forEach((id, i) => db.update('ranks', id, { position: i }));
    });
    log('moveu a patente', 'hierarchy', r.name);
    return { ok: true };
  });
  route('PUT', '/api/ranks/:id/permissions', 'permissions.manage', ({ params, body, log }) => {
    const r = rank(params.id);
    const list = [...new Set(body.permissions)].filter(p => p in PERMISSIONS);
    db.tx(() => {
      db.run('DELETE FROM rank_permissions WHERE rank_id=?', r.id);
      list.forEach(permission => db.insert('rank_permissions', { rank_id: r.id, permission }));
    });
    log('alterou as permissões de', 'hierarchy', r.name);
    return { ok: true };
  });
  route('DELETE', '/api/ranks/:id', 'hierarchy.edit', ({ params, log }) => {
    const r = rank(params.id);
    db.tx(() => {
      // Subordinate ranks move up to the deleted rank's superior.
      db.run('UPDATE ranks SET parent_id=? WHERE parent_id=?', r.parent_id, r.id);
      db.run('DELETE FROM ranks WHERE id=?', r.id);
    });
    log('excluiu a patente', 'hierarchy', r.name);
    return { ok: true };
  });
};
