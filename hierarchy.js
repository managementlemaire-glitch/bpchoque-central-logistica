import { can, api, html, icon, $, $$, actions, modal, formModal, confirmBox, run, toast, pickFile, imageData } from '../core.js';

const FIELDS = [
  { name: 'name', label: 'Nome da patente', required: true, wide: true },
  { name: 'description', label: 'Descrição', type: 'textarea', wide: true },
  { name: 'responsibilities', label: 'Responsabilidades (uma por linha)', type: 'textarea', wide: true },
];

export default async function hierarchy(el, { reload }) {
  const ranks = await api('ranks');
  const edit = can('hierarchy.edit'), grant = can('permissions.manage');
  const byId = id => ranks.find(r => r.id === Number(id));
  const children = parent => ranks.filter(r => r.parent_id === parent);
  const move = async (id, parent_id, index) => { await api(`ranks/${id}/move`, { method: 'POST', body: { parent_id, index } }); await reload(); };
  const save = async (id, body) => { await api('ranks/' + id, { method: 'PATCH', body }); await reload(); };

  const tree = parent => {
    const list = children(parent);
    if (!list.length) return '';
    return html`<div class="tree">${list.map((r, i) => html`<div><div class="node glass card" draggable="${edit}" data-id="${r.id}">
      ${r.icon ? html`<img class="rank-icon" src="${r.icon}" alt="">` : html`<span class="rank-icon">${icon('shield')}</span>`}
      <div class="body"><strong>${r.name}</strong><div class="small muted">Policiais: ${r.members} · ${r.description}</div></div>
      <div class="row"><button class="btn sm" data-act="view" data-id="${r.id}">Detalhes</button>
      ${edit ? html`<button class="btn icon sm" data-act="up" data-id="${r.id}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button class="btn icon sm" data-act="down" data-id="${r.id}" aria-label="Descer" ${i === list.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
        <button class="btn icon sm" data-act="parent" data-id="${r.id}" aria-label="Trocar superior">${icon('move')}</button>
        <button class="btn icon sm" data-act="edit" data-id="${r.id}" aria-label="Editar patente">${icon('edit')}</button>
        <button class="btn icon sm danger" data-act="remove" data-id="${r.id}" aria-label="Excluir patente">${icon('trash')}</button>` : ''}</div>
    </div>${tree(r.id)}</div>`)}</div>`;
  };

  const details = async r => {
    const labels = grant ? (await api('roles')).permissions : null;
    const d = modal(r.name, html`<div class="stack">
      ${r.image ? html`<img class="preview" src="${r.image}" alt="Insígnia de ${r.name}">` : ''}
      <p>${r.description || 'Sem descrição.'}</p>
      <div><h3>Responsabilidades</h3><ul>${r.responsibilities.split('\n').filter(Boolean).map(x => html`<li>${x}</li>`)}</ul></div>
      ${edit ? html`<div class="row"><button class="btn" data-upload="icon">${icon('upload')}Enviar ícone</button><button class="btn" data-upload="image">${icon('upload')}Enviar imagem</button>
        ${r.icon ? html`<button class="btn" data-clear="icon">Remover ícone</button>` : ''}${r.image ? html`<button class="btn" data-clear="image">Remover imagem</button>` : ''}</div>` : ''}
      ${grant ? html`<form><h3>Permissões concedidas por esta patente</h3><p class="small muted">Somadas à função de toda conta vinculada a um policial desta patente.</p>
        <div class="perms">${Object.entries(labels).map(([k, v]) => html`<label class="check"><input type="checkbox" value="${k}" ${r.permissions.includes(k) ? 'checked' : ''}>${v}</label>`)}</div>
        <footer><button class="btn primary">Salvar permissões</button></footer></form>`
      : r.permissions.length ? html`<p class="small muted">Esta patente concede permissões adicionais.</p>` : ''}
    </div>`);
    $$('[data-upload]', d).forEach(b => b.onclick = () => run(async () => {
      const f = await pickFile('image/*');
      if (!f) return;
      const key = b.dataset.upload;
      await save(r.id, { [key]: await imageData(f, key === 'icon' ? 128 : 640) });
      d.close(); toast('Salvo');
    }));
    $$('[data-clear]', d).forEach(b => b.onclick = () => run(async () => { await save(r.id, { [b.dataset.clear]: null }); d.close(); }));
    const form = $('form', d);
    if (form) form.onsubmit = e => {
      e.preventDefault();
      run(async () => {
        await api(`ranks/${r.id}/permissions`, { method: 'PUT', body: { permissions: $$('input:checked', form).map(i => i.value) } });
        d.close(); toast('Permissões salvas'); await reload();
      });
    };
  };

  el.innerHTML = html`<div class="page-head"><div><h1>Hierarquia</h1><p class="muted">Cadeia de comando${edit ? '. Arraste uma patente sobre outra: nas bordas muda a ordem, no centro fica subordinada.' : ''}</p></div>
    ${edit ? html`<button class="btn primary" data-act="add">${icon('plus')}Adicionar patente</button>` : ''}</div>
    ${ranks.length ? tree(null) : html`<div class="card glass empty">Nenhuma patente. Adicione a primeira para montar a cadeia de comando.</div>`}`;

  const shift = (b, delta) => {
    const r = byId(b.dataset.id);
    return move(r.id, r.parent_id, children(r.parent_id).indexOf(r) + delta);
  };
  actions(el, {
    add: () => formModal('Adicionar patente', FIELDS, {}, async data => { await api('ranks', { method: 'POST', body: data }); await reload(); }, 'Adicionar'),
    view: b => details(byId(b.dataset.id)),
    edit: b => formModal('Editar patente', FIELDS, byId(b.dataset.id), data => save(b.dataset.id, data)),
    up: b => shift(b, -1), down: b => shift(b, 1),
    parent: b => {
      const r = byId(b.dataset.id);
      const below = x => { for (let p = x; p; p = byId(p.parent_id)) if (p.id === r.id) return true; return false; };
      formModal(`Mover ${r.name}`, [{ name: 'parent_id', label: 'Subordinada a', type: 'select', wide: true, options: [['', 'Nenhuma (topo da hierarquia)'], ...ranks.filter(x => !below(x)).map(x => [x.id, x.name])] }],
        r, data => move(r.id, Number(data.parent_id) || null), 'Mover');
    },
    remove: async b => {
      const r = byId(b.dataset.id);
      if (!await confirmBox(`Excluir a patente "${r.name}"? Policiais afetados: ${r.members}. Eles ficarão sem patente e as subordinadas sobem um nível.`)) return;
      await api('ranks/' + r.id, { method: 'DELETE' });
      await reload();
    },
  });

  let dragged = null;
  const node = e => e.target.closest('.node');
  const zone = e => {
    const box = node(e).getBoundingClientRect(), y = (e.clientY - box.top) / box.height;
    return y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'into';
  };
  const clear = () => $$('.node', el).forEach(n => n.classList.remove('before', 'after', 'into'));
  el.addEventListener('dragstart', e => { if (edit && node(e)) { dragged = byId(node(e).dataset.id); e.dataTransfer.setData('text/plain', dragged.id); } });
  el.addEventListener('dragend', () => { dragged = null; clear(); });
  el.addEventListener('dragover', e => { if (dragged && node(e)) { e.preventDefault(); clear(); node(e).classList.add(zone(e)); } });
  el.addEventListener('drop', e => {
    if (!dragged || !node(e)) return;
    e.preventDefault();
    const target = byId(node(e).dataset.id), where = zone(e), id = dragged.id;
    if (target.id === id) return clear();
    const siblings = children(target.parent_id).filter(r => r.id !== id);
    run(() => where === 'into' ? move(id, target.id) : move(id, target.parent_id, siblings.indexOf(target) + (where === 'after' ? 1 : 0)));
  });
}
