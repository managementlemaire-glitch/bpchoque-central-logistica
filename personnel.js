import { can, api, html, icon, $, $$, actions, formModal, confirmBox, run, toast, chip, avatar, field, option, pickFile, imageData, download, fmtDate } from '../core.js';

const STATUSES = ['Ativo', 'Em serviço', 'Treinamento', 'Licença', 'Suspenso', 'Inativo'];
const SHIFTS = ['Dia', 'Tarde', 'Noite', 'Revezamento'];
const ui = { q: '', status: '', division: '', shift: '', rank_id: '', sort: 'rank', dir: 'asc', page: 1, size: 10 };

const officerFields = ranks => [
  { name: 'full_name', label: 'Nome completo', required: true },
  { name: 'badge', label: 'Número do distintivo', required: true },
  { name: 'rank_id', label: 'Patente', type: 'select', options: [['', 'Sem patente'], ...ranks.map(r => [r.id, r.name])] },
  { name: 'role', label: 'Função' }, { name: 'division', label: 'Divisão' },
  { name: 'status', label: 'Status', type: 'select', options: STATUSES },
  { name: 'shift', label: 'Turno', type: 'select', options: SHIFTS },
  { name: 'radio', label: 'Número do rádio' }, { name: 'phone', label: 'Telefone', type: 'tel' }, { name: 'email', label: 'E-mail', type: 'email' },
  { name: 'hire_date', label: 'Data de admissão', type: 'date' }, { name: 'specializations', label: 'Especializações (separadas por vírgula)' },
  { name: 'notes', label: 'Observações', type: 'textarea', wide: true },
];

export function parseCSV(text) {
  const rows = [[]];
  let cell = '', quoted = false, sep = null;
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (clean[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '\n' || (sep ? c === sep : c === ';' || c === ',')) {
      if (c !== '\n') sep = c; // o primeiro separador do cabeçalho vale para o arquivo todo
      rows.at(-1).push(cell); cell = ''; if (c === '\n') rows.push([]);
    }
    else cell += c;
  }
  rows.at(-1).push(cell);
  const [head, ...body] = rows.filter(r => r.some(v => v.trim()));
  if (!head) return [];
  // The leading apostrophe added on export to defuse spreadsheet formulas is removed again.
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').replace(/^'(?=[=+\-@])/, '')])));
}
const csvCell = v => `"${String(v).replace(/^(?=[=+\-@])/, "'").replace(/"/g, '""')}"`;

async function profile(el, id, reload) {
  const [o, opts] = await Promise.all([api('officers/' + id), api('officers/options')]);
  const edit = can('personnel.edit');
  el.innerHTML = html`<div class="page-head"><a class="btn" href="#/personnel">${icon('left')}Todo o efetivo</a><span class="muted" id="saved">${edit ? 'As alterações são salvas automaticamente' : 'Somente leitura'}</span></div>
    <div class="grid">
      <section class="card glass s4 stack" style="justify-items:center;text-align:center">
        ${avatar(o, 'lg')}<div><h1>${o.full_name}</h1><p class="muted">${o.rank || 'Sem patente'} · ${o.badge}</p></div>${chip(o.status)}
        <div class="row">${o.specializations.split(',').filter(s => s.trim()).map(s => html`<span class="chip">${s.trim()}</span>`)}</div>
        <p class="small muted">${o.hire_date ? 'Na unidade desde ' + fmtDate(o.hire_date, { month: 'long', year: 'numeric' }) : ''}</p>
        <div class="row">${edit ? html`<button class="btn" data-act="photo">${icon('upload')}Trocar foto</button>${o.photo ? html`<button class="btn" data-act="nophoto">Remover foto</button>` : ''}` : ''}
        ${can('personnel.delete') ? html`<button class="btn danger" data-act="remove">${icon('trash')}Remover policial</button>` : ''}</div>
      </section>
      <section class="card glass s8"><form class="form">${officerFields(opts.ranks).map(f => field({ ...f, readonly: !edit }, o[f.name]))}</form></section>
    </div>`;
  const form = $('form', el);
  form.onsubmit = e => e.preventDefault();
  form.addEventListener('change', async e => {
    const { name, value } = e.target;
    const note = $('#saved', el);
    note.textContent = 'Salvando…';
    try {
      Object.assign(o, await api('officers/' + id, { method: 'PATCH', body: { [name]: value } }));
      note.textContent = 'Salvo às ' + new Date().toLocaleTimeString('pt-BR');
    } catch (err) { note.textContent = 'Não salvo'; toast(err.message, true); e.target.value = o[name] ?? ''; }
  });
  const setPhoto = async photo => { await api('officers/' + id, { method: 'PATCH', body: { photo } }); await reload(); };
  actions(el, {
    photo: async () => { const f = await pickFile('image/*'); if (f) await setPhoto(await imageData(f, 320)); },
    nophoto: () => setPhoto(null),
    remove: async () => {
      if (!await confirmBox(`Remover ${o.full_name} do efetivo? Não é possível desfazer.`, { ok: 'Remover' })) return;
      await api('officers/' + id, { method: 'DELETE' });
      location.hash = '#/personnel';
    },
  });
}

export default async function personnel(el, { param, reload }) {
  if (param) return profile(el, param, reload);
  const query = () => new URLSearchParams(Object.entries(ui).filter(([, v]) => v !== ''));
  const [data, opts] = await Promise.all([api('officers?' + query()), api('officers/options')]);
  const select = (key, label, list) => html`<select data-filter="${key}" aria-label="${label}">${option('', label, ui[key])}${list.map(([v, l]) => option(v, l, ui[key]))}</select>`;
  const th = (key, label) => html`<th><button data-act="sort" data-key="${key}">${label} ${ui.sort === key ? (ui.dir === 'asc' ? '↑' : '↓') : ''}</button></th>`;
  const table = d => html`<div class="scroll-x"><table><thead><tr>${th('name', 'Policial')}${th('rank', 'Patente')}${th('division', 'Divisão')}${th('status', 'Status')}<th>Turno</th>${th('badge', 'Distintivo')}<th>Rádio</th>${th('hired', 'Admissão')}<th></th></tr></thead>
    <tbody>${d.rows.map(o => html`<tr class="link" data-id="${o.id}"><td><div class="row" style="flex-wrap:nowrap">${avatar(o)}<div>${o.full_name}<div class="small muted">${o.role}</div></div></div></td><td>${o.rank || '—'}</td><td>${o.division}</td><td>${chip(o.status)}</td><td>${o.shift}</td><td>${o.badge}</td><td>${o.radio}</td><td>${o.hire_date ? fmtDate(o.hire_date, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'}</td>
      <td><a class="btn icon sm" href="#/personnel/${o.id}" aria-label="Abrir ficha">${icon('edit')}</a>${can('personnel.delete') ? html` <button class="btn icon sm danger" data-act="remove" data-id="${o.id}" aria-label="Remover policial">${icon('trash')}</button>` : ''}</td></tr>`)}</tbody></table></div>
    ${d.rows.length ? '' : html`<div class="empty">Nenhum policial com esses filtros.</div>`}
    <div class="row between" style="margin-top:12px"><span class="muted">Policiais: ${d.total} · página ${d.page} de ${d.pages}</span><div class="row">
      <select data-filter="size" aria-label="Linhas por página" style="width:auto">${[10, 25, 50].map(n => option(n, n + ' por página', ui.size))}</select>
      <button class="btn" data-act="page" data-n="-1" ${d.page <= 1 ? 'disabled' : ''}>Anterior</button><button class="btn" data-act="page" data-n="1" ${d.page >= d.pages ? 'disabled' : ''}>Próxima</button></div></div>`;

  el.innerHTML = html`<div class="page-head"><div><h1>Efetivo</h1><p class="muted">Quadro e fichas dos policiais</p></div><div class="row">
      ${can('personnel.transfer') ? html`${can('personnel.edit') ? html`<button class="btn" data-act="import">${icon('upload')}Importar CSV</button>` : ''}<button class="btn" data-act="export">${icon('download')}Exportar CSV</button>` : ''}
      ${can('personnel.edit') ? html`<button class="btn primary" data-act="add">${icon('plus')}Adicionar policial</button>` : ''}</div></div>
    <div class="card glass stack"><div class="filters">
      <input type="search" data-filter="q" placeholder="Buscar nome, distintivo, rádio ou especialização" aria-label="Buscar policiais" value="${ui.q}">
      ${select('rank_id', 'Todas as patentes', opts.ranks.map(r => [r.id, r.name]))}${select('division', 'Todas as divisões', opts.divisions.map(d => [d, d]))}
      ${select('status', 'Todos os status', STATUSES.map(s => [s, s]))}${select('shift', 'Todos os turnos', SHIFTS.map(s => [s, s]))}</div>
      <div id="table">${table(data)}</div></div>`;

  let current = data, seq = 0, timer;
  const refresh = () => run(async () => {
    const mine = ++seq;
    const next = await api('officers?' + query());
    if (mine !== seq) return;
    current = next;
    ui.page = next.page;
    $('#table', el).innerHTML = table(next);
  });
  el.addEventListener('input', e => {
    const key = e.target.dataset.filter;
    if (!key) return;
    ui[key] = e.target.value; ui.page = 1;
    clearTimeout(timer);
    timer = setTimeout(refresh, key === 'q' ? 200 : 0);
  });
  el.addEventListener('click', e => {
    const row = e.target.closest('tr[data-id]');
    if (row && !e.target.closest('a,button')) location.hash = '#/personnel/' + row.dataset.id;
  });
  actions(el, {
    sort: b => { ui.dir = ui.sort === b.dataset.key && ui.dir === 'asc' ? 'desc' : 'asc'; ui.sort = b.dataset.key; return refresh(); },
    page: b => { ui.page += Number(b.dataset.n); return refresh(); },
    add: () => formModal('Adicionar policial', officerFields(opts.ranks), { status: 'Ativo', shift: 'Dia' }, async values => {
      const o = await api('officers', { method: 'POST', body: values });
      location.hash = '#/personnel/' + o.id;
    }, 'Adicionar'),
    remove: async b => {
      const o = current.rows.find(r => r.id === Number(b.dataset.id));
      if (!await confirmBox(`Remover ${o.full_name} do efetivo? Não é possível desfazer.`, { ok: 'Remover' })) return;
      await api('officers/' + o.id, { method: 'DELETE' });
      await refresh();
    },
    export: async () => {
      const { columns, rows } = await api('officers/export');
      download('bpchoque-efetivo.csv', '\uFEFF' + [columns.join(';'), ...rows.map(r => columns.map(c => csvCell(r[c])).join(';'))].join('\r\n'), 'text/csv');
    },
    import: async () => {
      const file = await pickFile('.csv,text/csv');
      if (!file) return;
      const rows = parseCSV(await file.text());
      if (!await confirmBox(`Importar ${rows.length} linha(s)? Policiais com o mesmo distintivo serão atualizados.`, { ok: 'Importar' })) return;
      const r = await api('officers/import', { method: 'POST', body: { rows } });
      toast(`Adicionados: ${r.added} · Atualizados: ${r.updated}`);
      await reload();
    },
  });
}
