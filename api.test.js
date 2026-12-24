'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/app');

let base, server;
function client() {
  let cookie = '';
  return async (method, url, body, { raw, headers } = {}) => {
    const res = await fetch(base + url, {
      method, headers: headers || { 'X-Requested-With': 'bpchoque', cookie },
      body: raw ?? (body ? JSON.stringify(body) : undefined),
    });
    cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
}
const admin = client();

test.before(async () => {
  server = createApp({ dbFile: ':memory:' }).server;
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  const r = await admin('POST', '/api/login', { username: 'admin', password: 'BPCHOQUE2026' });
  assert.equal(r.status, 200);
});
test.after(() => { server.closeAllConnections(); server.close(); });

test('authentication and CSRF protection', async () => {
  const anon = client();
  assert.equal((await anon('GET', '/api/me')).status, 401);
  assert.equal((await anon('POST', '/api/login', { username: 'admin', password: 'wrong' })).status, 401);
  assert.equal((await anon('POST', '/api/login', { username: 'admin' }, { headers: {} })).status, 403);
  assert.equal((await admin('GET', '/api/me')).data.user.role, 'Administrador');
});

test('officers: create, validate, update, filter, delete', async () => {
  const created = await admin('POST', '/api/officers', { full_name: 'Test Person', badge: 'T-1', email: 't@x.example' });
  assert.equal(created.status, 200);
  assert.equal((await admin('POST', '/api/officers', { full_name: 'Dup', badge: 'T-1' })).status, 409);
  assert.equal((await admin('PATCH', `/api/officers/${created.data.id}`, { email: 'nope' })).status, 400);
  assert.equal((await admin('PATCH', `/api/officers/${created.data.id}`, { status: 'Licença' })).data.status, 'Licença');
  assert.equal((await admin('GET', '/api/officers?q=Test%20Person')).data.total, 1);
  assert.equal((await admin('POST', '/api/officers/import', { rows: [{ full_name: 'New', badge: 'T-2', rank: 'Sargento' }, { badge: 'T-3' }] })).status, 400);
  assert.equal((await admin('GET', '/api/officers?q=T-2')).data.total, 0, 'failed import rolls back');
  assert.equal((await admin('DELETE', `/api/officers/${created.data.id}`)).status, 200);
});

test('recurring events: single occurrence edit and delete', async () => {
  const e = (await admin('POST', '/api/events', { title: 'Series', category: 'Reunião', start: '2030-01-07T09:00', end: '2030-01-07T10:00', repeat: 'weekly' })).data;
  const list = async () => (await admin('GET', '/api/events?from=2030-01-01&to=2030-01-31')).data.filter(x => x.title.startsWith('Series'));
  assert.equal((await list()).length, 4);
  await admin('PATCH', `/api/events/${e.id}`, { occurrence: '2030-01-14', title: 'Series moved', start: '2030-01-15T11:00', end: '2030-01-15T12:00' });
  await admin('DELETE', `/api/events/${e.id}?occurrence=2030-01-21`);
  assert.deepEqual((await list()).map(x => x.start), ['2030-01-07T09:00', '2030-01-15T11:00', '2030-01-28T09:00']);
  assert.equal((await admin('POST', '/api/events', { title: 'Bad', category: 'Reunião', start: '2030-02-30T09:00', end: '2030-03-01T10:00' })).status, 400);
});

test('sorting by rank follows the chain of command after reorganising', async () => {
  const id = async name => (await admin('GET', '/api/ranks')).data.find(r => r.name === name).id;
  await admin('POST', '/api/ranks', { name: 'Inspetor' });
  await admin('POST', `/api/ranks/${await id('Inspetor')}/move`, { parent_id: await id('Major'), index: 0 });
  const rows = (await admin('GET', '/api/officers?sort=rank&size=3')).data.rows;
  assert.deepEqual(rows.map(o => o.rank), ['Coronel', 'Major', 'Capitão']);
  await admin('DELETE', `/api/ranks/${await id('Inspetor')}`);
});

test('hierarchy rejects cycles and keeps subordinates on delete', async () => {
  const ranks = (await admin('GET', '/api/ranks')).data;
  const colonel = ranks.find(r => r.name === 'Coronel'), major = ranks.find(r => r.name === 'Major'), captain = ranks.find(r => r.name === 'Capitão');
  assert.equal((await admin('POST', `/api/ranks/${colonel.id}/move`, { parent_id: captain.id })).status, 400);
  await admin('DELETE', `/api/ranks/${major.id}`);
  assert.equal((await admin('GET', '/api/ranks')).data.find(r => r.id === captain.id).parent_id, colonel.id);
});

test('files: upload, safe delivery, edit, folder cycle', async () => {
  const up = await admin('POST', '/api/files?name=page.html&mime=text%2Fhtml', null, { raw: '<script>1</script>' });
  assert.equal(up.status, 200);
  const got = await admin('GET', `/api/files/${up.data.id}/content`);
  assert.match(got.headers.get('content-type'), /text\/plain/);
  const a = (await admin('POST', '/api/folders', { name: 'A' })).data;
  const b = (await admin('POST', '/api/folders', { name: 'B', parent_id: a.id })).data;
  assert.equal((await admin('PATCH', `/api/folders/${a.id}`, { parent_id: b.id })).status, 400);
});

test('roles limit what an account can see and do', async () => {
  const roles = (await admin('GET', '/api/roles')).data.roles;
  const id = name => roles.find(r => r.name === name).id;
  await admin('POST', '/api/users', { username: 'visitor1', display_name: 'V', role_id: id('Visitante'), password: 'temporary-pass-1' });
  const visitor = client();
  await visitor('POST', '/api/login', { username: 'visitor1', password: 'temporary-pass-1' });
  assert.equal((await visitor('GET', '/api/officers')).status, 403);
  assert.equal((await visitor('POST', '/api/events', {})).status, 403);
  const dash = (await visitor('GET', '/api/dashboard')).data;
  assert.equal(dash.byStatus.length, 0);

  await admin('POST', '/api/users', { username: 'leader1', display_name: 'L', role_id: id('Líder'), password: 'temporary-pass-2' });
  const leader = client();
  await leader('POST', '/api/login', { username: 'leader1', password: 'temporary-pass-2' });
  assert.equal((await leader('POST', '/api/users', { username: 'sneaky', display_name: 'S', role_id: id('Administrador'), password: 'temporary-pass-3' })).status, 403);
  assert.equal((await leader('PUT', `/api/roles/${id('Líder')}/permissions`, { permissions: [] })).status, 403);
});
