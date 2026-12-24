'use strict';
const { validate, text, fail } = require('../validate');

const CATEGORIES = ['Treinamento', 'Operação', 'Reunião', 'Plantão Hospitalar', 'Patrulha Tática'];
const EVENT = {
  title: text(120, { required: true }), category: text(30, { required: true, values: CATEGORIES }),
  start: { type: 'datetime', required: true }, end: { type: 'datetime', required: true },
  location: text(120), description: text(2000), lead_id: { type: 'ref' },
  repeat: text(10, { values: ['none', 'daily', 'weekly', 'monthly'] }), repeat_until: { type: 'date', max: 10 },
};

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const utc = s => Date.parse(s.length === 10 ? s + 'T00:00Z' : s + 'Z');
const fromUtc = ms => new Date(ms).toISOString().slice(0, 16);
const addDays = (date, n) => fromUtc(utc(date) + n * 864e5).slice(0, 10);

/** Dates on which a series occurs, limited to [from, to]. */
function occurrences(e, from, to) {
  const first = e.start.slice(0, 10);
  const last = e.repeat_until && e.repeat_until < to ? e.repeat_until : to;
  if (e.repeat === 'none') return first >= from && first <= to ? [first] : [];
  const out = [];
  if (e.repeat === 'monthly') {
    const [y, m, d] = first.split('-').map(Number);
    for (let i = 0; i < 600; i++) {
      const date = new Date(Date.UTC(y, m - 1 + i, d));
      const s = date.toISOString().slice(0, 10);
      if (s > last) break;
      if (date.getUTCDate() === d && s >= from) out.push(s); // skip months lacking that day
    }
    return out;
  }
  const step = e.repeat === 'daily' ? 1 : 7;
  const skip = Math.max(0, Math.floor((utc(from) - utc(first)) / 864e5 / step));
  for (let s = addDays(first, skip * step); s <= last; s = addDays(s, step)) if (s >= from) out.push(s);
  return out;
}

function expand(db, from, to) {
  const rows = db.all(`SELECT e.*, o.full_name AS lead FROM events e LEFT JOIN officers o ON o.id=e.lead_id
    WHERE substr(e.start,1,10) <= ?`, to);
  const skipped = new Set(db.all('SELECT * FROM event_exceptions').map(x => `${x.event_id}|${x.date}`));
  return rows.flatMap(e => {
    const length = utc(e.end) - utc(e.start);
    return occurrences(e, from, to).filter(d => !skipped.has(`${e.id}|${d}`)).map(d => {
      const start = d + e.start.slice(10);
      return { ...e, start, end: fromUtc(utc(start) + length), occurrence: d, series_start: e.start };
    });
  }).sort((a, b) => a.start.localeCompare(b.start));
}

function register(route, { db }) {
  const find = id => db.get('SELECT * FROM events WHERE id=?', id) || fail('Evento não encontrado', 404);
  const check = e => {
    if (e.end <= e.start) fail('O término deve ser depois do início');
    if (utc(e.end) - utc(e.start) > 7 * 864e5) fail('Um evento pode durar no máximo 7 dias');
    if (e.repeat !== 'none' && e.repeat_until && e.repeat_until < e.start.slice(0, 10)) fail('A data final da repetição é anterior ao primeiro evento');
    if (e.lead_id && !db.get('SELECT 1 FROM officers WHERE id=?', e.lead_id)) fail('Policial responsável não encontrado');
  };
  const create = data => { check(data); return db.insert('events', data); };
  const occurrenceOf = (e, date) => {
    if (e.repeat === 'none' || !occurrences(e, date, date).length || db.get('SELECT 1 FROM event_exceptions WHERE event_id=? AND date=?', e.id, date))
      fail('Essa ocorrência não existe');
    return date;
  };

  route('GET', '/api/events', 'schedule.view', ({ query }) => {
    const { from, to } = validate({ from: { type: 'date', required: true }, to: { type: 'date', required: true } }, query);
    if (utc(to) - utc(from) > 400 * 864e5) fail('O intervalo de datas é grande demais');
    return expand(db, from, to);
  });
  route('POST', '/api/events', 'schedule.edit', ({ body, log }) => {
    const data = validate(EVENT, { repeat: 'none', ...body });
    const id = create(data);
    log('agendou', 'schedule', data.title);
    return find(id);
  });
  // Body may carry `occurrence` to change only one date of a series.
  route('PATCH', '/api/events/:id', 'schedule.edit', ({ params, body, log }) => {
    const e = find(params.id);
    const data = validate(EVENT, body, { partial: true });
    let id = e.id;
    if (body.occurrence) {
      const date = occurrenceOf(e, String(body.occurrence));
      const start = date + e.start.slice(10);
      const { id: _, ...base } = e;
      const single = { ...base, start, end: fromUtc(utc(start) + utc(e.end) - utc(e.start)), ...data, repeat: 'none', repeat_until: '' };
      db.tx(() => { id = create(single); db.insert('event_exceptions', { event_id: e.id, date }); });
    } else {
      check({ ...e, ...data });
      db.tx(() => {
        db.update('events', e.id, data);
        // Skipped dates belong to the old pattern; keep them only while the pattern is unchanged.
        if ((data.start && data.start.slice(0, 10) !== e.start.slice(0, 10)) || (data.repeat && data.repeat !== e.repeat))
          db.run('DELETE FROM event_exceptions WHERE event_id=?', e.id);
      });
    }
    log('atualizou', 'schedule', find(id).title);
    return find(id);
  });
  route('DELETE', '/api/events/:id', 'schedule.edit', ({ params, query, log }) => {
    const e = find(params.id);
    if (query.occurrence) db.insert('event_exceptions', { event_id: e.id, date: occurrenceOf(e, query.occurrence) });
    else db.run('DELETE FROM events WHERE id=?', e.id);
    log('removeu', 'schedule', e.title);
    return { ok: true };
  });
}

module.exports = Object.assign(register, { expand, occurrences, iso, addDays, CATEGORIES });
