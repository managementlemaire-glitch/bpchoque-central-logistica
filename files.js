'use strict';
const { validate, text, fail } = require('../validate');

const CATEGORIES = ['Geral', 'Protocolo', 'Treinamento', 'Relatório', 'Formulário', 'Evidência', 'Mídia'];
const MAX_UPLOAD = 15 * 1024 * 1024;
// Only these types are ever rendered by the browser; everything else downloads.
const INLINE = /^(image\/(png|jpeg|gif|webp)|application\/pdf|audio\/(mpeg|wav|ogg)|video\/(mp4|webm))$/;
const TEXT = /\.(txt|md|csv|log|json)$/i;
const META = 'id, folder_id, name, category, mime, size, pinned, uploaded_by, updated_at';

module.exports = function register(route, { db }) {
  const file = id => db.get(`SELECT ${META} FROM files WHERE id=?`, id) || fail('Arquivo não encontrado', 404);
  const folder = id => db.get('SELECT * FROM folders WHERE id=?', id) || fail('Pasta não encontrada', 404);
  const optionalFolder = id => (id ? folder(id).id : null);
  const cleanName = n => String(n || '').replace(/[\\/\x00-\x1f"]/g, '_').trim().slice(0, 150) || fail('O nome é obrigatório');

  route('GET', '/api/files', 'files.view', ({ user }) => ({
    categories: CATEGORIES,
    folders: db.all('SELECT * FROM folders ORDER BY name COLLATE NOCASE'),
    files: db.all(`SELECT ${META}, EXISTS(SELECT 1 FROM favorites WHERE file_id=files.id AND user_id=?) AS favorite
      FROM files ORDER BY name COLLATE NOCASE`, user.id),
  }));
  route('POST', '/api/files', 'files.edit', ({ query, raw, user, log }) => {
    const name = cleanName(query.name);
    if (!raw.length) fail('O arquivo está vazio');
    const mime = TEXT.test(name) ? 'text/plain' : /^[\w.+-]+\/[\w.+-]+$/.test(query.mime) ? query.mime : 'application/octet-stream';
    const id = db.insert('files', {
      name, mime, size: raw.length, data: raw, folder_id: optionalFolder(query.folder),
      category: CATEGORIES.includes(query.category) ? query.category : 'Geral', uploaded_by: user.display_name,
    });
    log('enviou', 'files', name);
    return file(id);
  }, { binary: MAX_UPLOAD });
  route('GET', '/api/files/:id/content', 'files.view', ({ params, query, res }) => {
    const f = db.get('SELECT name, mime, data FROM files WHERE id=?', params.id) || fail('Arquivo não encontrado', 404);
    const isText = f.mime.startsWith('text/');
    const inline = !query.download && (isText || INLINE.test(f.mime));
    // The browser's PDF viewer is blocked by the page policy; only allow-listed types reach it.
    if (inline && f.mime === 'application/pdf') res.removeHeader('Content-Security-Policy');
    res.writeHead(200, {
      'Content-Type': isText ? 'text/plain; charset=utf-8' : f.mime,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'X-Frame-Options': 'SAMEORIGIN',
    });
    res.end(Buffer.from(f.data));
  });
  route('PUT', '/api/files/:id/content', 'files.edit', ({ params, body, log }) => {
    const f = file(params.id);
    if (!f.mime.startsWith('text/')) fail('Somente arquivos de texto podem ser editados aqui');
    const data = Buffer.from(String(body.text ?? ''));
    db.run("UPDATE files SET data=?, size=?, updated_at=datetime('now') WHERE id=?", data, data.length, f.id);
    log('editou', 'files', f.name);
    return file(f.id);
  });
  route('PATCH', '/api/files/:id', 'files.edit', ({ params, body, log }) => {
    const f = file(params.id);
    const data = validate({ category: text(20, { values: CATEGORIES }) }, body, { partial: true });
    if ('name' in body) data.name = cleanName(body.name);
    if ('folder_id' in body) data.folder_id = optionalFolder(body.folder_id);
    if ('pinned' in body) data.pinned = body.pinned ? 1 : 0;
    db.update('files', f.id, data);
    db.run("UPDATE files SET updated_at=datetime('now') WHERE id=?", f.id);
    log('atualizou', 'files', file(f.id).name);
    return file(f.id);
  });
  route('POST', '/api/files/:id/favorite', 'files.view', ({ params, body, user }) => {
    const f = file(params.id);
    if (body.favorite) db.run('INSERT OR IGNORE INTO favorites VALUES(?,?)', user.id, f.id);
    else db.run('DELETE FROM favorites WHERE user_id=? AND file_id=?', user.id, f.id);
    return { ok: true };
  });
  route('DELETE', '/api/files/:id', 'files.delete', ({ params, log }) => {
    const f = file(params.id);
    db.run('DELETE FROM files WHERE id=?', f.id);
    log('excluiu', 'files', f.name);
    return { ok: true };
  });

  route('POST', '/api/folders', 'files.edit', ({ body, log }) => {
    const name = cleanName(body.name);
    const id = db.insert('folders', { name, parent_id: optionalFolder(body.parent_id) });
    log('criou a pasta', 'files', name);
    return folder(id);
  });
  route('PATCH', '/api/folders/:id', 'files.edit', ({ params, body, log }) => {
    const f = folder(params.id);
    const data = {};
    if ('name' in body) data.name = cleanName(body.name);
    if ('parent_id' in body) {
      data.parent_id = optionalFolder(body.parent_id);
      for (let p = data.parent_id; p; p = folder(p).parent_id) if (p === f.id) fail('Uma pasta não pode ser movida para dentro dela mesma');
    }
    db.update('folders', f.id, data);
    log('atualizou a pasta', 'files', folder(f.id).name);
    return folder(f.id);
  });
  route('DELETE', '/api/folders/:id', 'files.delete', ({ params, log }) => {
    const f = folder(params.id);
    db.run('DELETE FROM folders WHERE id=?', f.id);
    log('excluiu a pasta', 'files', f.name);
    return { ok: true };
  });
};
