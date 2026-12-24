import { state, can, api, html, trust, icon, actions, formModal, confirmBox, chip, ago, fmtDate, isoDate, COLORS } from '../core.js';

const ART = trust('<svg class="art" viewBox="0 0 250 100" aria-hidden="true"><g fill="none" stroke="var(--accent)" stroke-width="1.5"><path d="M10 92h230M40 92V45h45v47M85 92V20h80v72M165 92V52h45v40"/><path d="M118 34h14M125 27v14" stroke="#e8686c" stroke-width="4"/><path d="M52 58h8M68 58h8M52 72h8M68 72h8M98 55h10M120 55h10M142 55h10M98 72h10M142 72h10M177 65h8M192 65h8M115 92V75h20v17" opacity=".7"/></g></svg>');
const card = (cls, title, body, extra = '') => html`<section class="card glass ${cls}"><div class="card-head"><h2>${title}</h2>${extra}</div>${body}</section>`;
const empty = text => html`<div class="empty">${text}</div>`;
const tools = (kind, id) => html`<button class="btn icon sm" data-act="edit" data-kind="${kind}" data-id="${id}" aria-label="Editar">${icon('edit')}</button><button class="btn icon sm danger" data-act="remove" data-kind="${kind}" data-id="${id}" aria-label="Excluir">${icon('trash')}</button>`;

const FORMS = {
  announcements: [['Novo comunicado', 'Editar comunicado'], [
    { name: 'title', label: 'Título', required: true, wide: true }, { name: 'priority', label: 'Prioridade', type: 'select', options: ['Normal', 'Importante', 'Urgente'], wide: true },
    { name: 'body', label: 'Mensagem', type: 'textarea', required: true, wide: true }]],
  missions: [['Nova missão', 'Editar missão'], [
    { name: 'title', label: 'Título', required: true, wide: true },
    { name: 'type', label: 'Tipo', type: 'select', options: ['Proteção Hospitalar', 'Patrulha Tática', 'Resposta Tática', 'Intervenção de Alto Risco', 'Operação de Apoio', 'Confronto Armado', 'Segurança da Cidade'] },
    { name: 'status', label: 'Status', type: 'select', options: ['Planejada', 'Em andamento', 'Concluída', 'Cancelada'] },
    { name: 'priority', label: 'Prioridade', type: 'select', options: ['Baixa', 'Média', 'Alta', 'Crítica'] },
    { name: 'location', label: 'Local' }, { name: 'details', label: 'Detalhes', type: 'textarea', wide: true }]],
};

function donut(data) {
  const total = data.reduce((n, d) => n + d.value, 0);
  if (!total) return empty('Sua função não tem acesso aos dados do efetivo.');
  const palette = ['#3b82f6', '#8b9cf7', '#46c08a', '#aab6ca', '#e0aa4e'];
  let used = 0;
  return html`<div class="donut"><svg viewBox="0 0 42 42">${data.map((d, i) => {
    const pct = d.value / total * 100, seg = trust(`<circle cx="21" cy="21" r="15.915" fill="none" stroke="${palette[i % 5]}" stroke-width="5" stroke-dasharray="${pct} ${100 - pct}" stroke-dashoffset="${-used}"/>`);
    used += pct;
    return seg;
  })}</svg><div class="legend">${data.map((d, i) => html`<div><span class="chip" style="--c:${palette[i % 5]}">${d.label || 'Sem divisão'}</span><strong>${d.value}</strong></div>`)}</div></div>`;
}

export default async function dashboard(el, { reload }) {
  const today = isoDate(new Date());
  const d = await api('dashboard?today=' + today);
  state.hospital = d.hospital;
  const count = (list, label) => list.find(x => x.label === label)?.value || 0;
  const total = d.byStatus.reduce((n, x) => n + x.value, 0);
  const weekTotal = d.week.reduce((n, x) => n + x.events.length, 0);
  const peak = Math.max(1, ...d.week.map(x => x.events.length));
  const hour = new Date().getHours();
  const stat = (label, value, sub, href) => html`<a class="card glass stat s3" href="${href}"><div class="muted">${label}</div><div class="num" data-count="${value}">${value}</div><div class="small muted">${sub}</div></a>`;
  const eventRow = e => html`<a class="item" href="#/schedule/${e.occurrence}"><span class="pulse" style="--c:${COLORS[e.category]};animation:none"></span><div class="body">${e.title}<div class="small muted">${fmtDate(e.start, { weekday: 'short', day: '2-digit', month: 'short' })} · ${e.start.slice(11)}–${e.end.slice(11)} · ${e.location}</div></div></a>`;
  const shortcuts = [['schedule', 'Agenda', 'schedule.view'], ['personnel', 'Efetivo', 'personnel.view'], ['hierarchy', 'Hierarquia', 'hierarchy.view'], ['files', 'Documentos', 'files.view']].filter(s => can(s[2]));

  el.innerHTML = html`
    <section class="card glass hero"><div class="stack">
      <div><p class="muted">${hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'}, ${state.user.display_name}</p><h1>${d.hospital.protocol}</h1>
      <p class="muted">Hospital: ${d.hospital.level.toLowerCase()}. ${d.hospital.note}</p></div>
      <div class="row">${shortcuts.map(([k, label]) => html`<a class="btn" href="#/${k}">${icon(k)}${label}</a>`)}
        ${can('hospital.status') ? html`<button class="btn primary" data-act="status">${icon('shield')}Atualizar situação do hospital</button>` : ''}</div>
    </div>${ART}</section>
    <div class="grid">
      ${stat('Policiais em serviço', count(d.byStatus, 'Em serviço'), `${total} no efetivo`, '#/personnel')}
      ${stat('Eventos na semana', weekTotal, `${d.week.find(x => x.date === today)?.events.length || 0} hoje`, '#/schedule')}
      ${stat('Missões em andamento', count(d.missionStats, 'Em andamento'), `Planejadas: ${count(d.missionStats, 'Planejada')}`, '#/dashboard')}
      ${stat('Em treinamento', count(d.byStatus, 'Treinamento'), `${count(d.byStatus, 'Licença')} de licença`, '#/personnel')}

      ${card('s8', 'Escala semanal', html`<div class="bars">${d.week.map(x => html`<a class="bar ${x.date === today ? 'today' : ''}" href="#/schedule/${x.date}"><span>${x.events.length}</span><i style="height:${x.events.length / peak * 100}px"></i><span>${fmtDate(x.date, { weekday: 'short' })}</span></a>`)}</div>`)}
      ${card('s4', 'Efetivo por divisão', donut(d.byDivision))}

      ${card('s6', 'Comunicados', html`<div class="list">${d.announcements.length ? d.announcements.map(a => html`<div class="item"><div class="body"><div class="row">${chip(a.priority)}<strong>${a.title}</strong></div><p>${a.body}</p><div class="small muted">${a.author} · ${ago(a.created_at)}</div></div>${can('announcements.edit') ? tools('announcements', a.id) : ''}</div>`) : empty('Nenhum comunicado.')}</div>`,
        can('announcements.edit') ? html`<button class="btn sm" data-act="create" data-kind="announcements">${icon('plus')}Publicar</button>` : '')}
      ${card('s6', 'Missões', html`<div class="list">${d.missions.length ? d.missions.map(m => html`<div class="item"><div class="body"><strong>${m.title}</strong><div class="small muted">${m.type} · ${m.location}</div>${m.details ? html`<div class="small">${m.details}</div>` : ''}<div class="row">${chip(m.status)}${chip(m.priority)}</div></div>${can('missions.edit') ? tools('missions', m.id) : ''}</div>`) : empty('Nenhuma missão.')}</div>`,
        can('missions.edit') ? html`<button class="btn sm" data-act="create" data-kind="missions">${icon('plus')}Nova missão</button>` : '')}

      ${card('s4', 'Próximos eventos', d.upcoming.length ? html`<div class="list">${d.upcoming.map(eventRow)}</div>` : empty('Nada agendado nos próximos 30 dias.'))}
      ${card('s4', 'Lembretes de treinamento', d.training.length ? html`<div class="list">${d.training.map(eventRow)}</div>` : empty('Nenhum treinamento agendado.'))}
      ${card('s4', 'Situação do hospital', html`<div class="list">${d.hospitalHistory.map(h => html`<div class="item"><div class="body">${chip(h.level)}<div class="small">${h.note}</div><div class="small muted">${h.author} · ${ago(h.created_at)}</div></div></div>`)}</div>`)}

      ${card('s6', 'Situação da equipe', d.byStatus.length ? html`<div class="list">${d.byStatus.map(s => html`<div class="item">${chip(s.label)}<div class="body"></div><strong>${s.value}</strong></div>`)}</div>` : empty('Sua função não tem acesso aos dados do efetivo.'))}
      ${card('s6', 'Atividade recente', html`<div class="list">${d.activity.map(a => html`<div class="item"><div class="body"><strong>${a.actor}</strong> ${a.action}: ${a.detail}<div class="small muted">${ago(a.created_at)}</div></div></div>`)}</div>`)}
    </div>`;

  const save = (kind, row) => {
    const [noun, fields] = FORMS[kind];
    formModal(noun[row.id ? 1 : 0], fields, row, async data => {
      await api(kind + (row.id ? '/' + row.id : ''), { method: row.id ? 'PATCH' : 'POST', body: data });
      await reload();
    });
  };
  const find = b => d[b.dataset.kind].find(r => r.id === Number(b.dataset.id));
  actions(el, {
    create: b => save(b.dataset.kind, { priority: b.dataset.kind === 'missions' ? 'Média' : 'Normal', status: 'Planejada', type: 'Patrulha Tática' }),
    edit: b => save(b.dataset.kind, find(b)),
    remove: async b => {
      if (await confirmBox(`Excluir "${find(b).title}"?`)) { await api(`${b.dataset.kind}/${b.dataset.id}`, { method: 'DELETE' }); await reload(); }
    },
    status: () => formModal('Situação do hospital', [
      { name: 'level', label: 'Situação', type: 'select', options: ['Estável', 'Atenção', 'Crítico'], wide: true },
      { name: 'note', label: 'Observação', type: 'textarea', wide: true }], { level: d.hospital.level }, async data => {
      state.hospital = await api('hospital', { method: 'POST', body: data });
      await reload();
    }),
  });
}
