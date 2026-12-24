import { state, can, api, html, icon, $, $$, actions, formModal, confirmBox, run, toast, chip, field, formData, pickFile, imageData, ago, applyTheme } from '../core.js';

const onOff = [['on', 'Ativado'], ['off', 'Desativado']];
const APPEARANCE = [
  { name: 'appName', label: 'Nome do sistema' }, { name: 'subtitle', label: 'Subtítulo' },
  { name: 'accent', label: 'Cor de destaque', type: 'color' },
  { name: 'theme', label: 'Tema', type: 'select', options: [['navy', 'Azul-marinho'], ['graphite', 'Grafite'], ['black', 'Preto']] },
  { name: 'font', label: 'Fonte', type: 'select', options: [['system', 'Sistema'], ['humanist', 'Humanista'], ['serif', 'Com serifa'], ['mono', 'Monoespaçada']] },
  { name: 'sidebar', label: 'Menu lateral padrão', type: 'select', options: [['expanded', 'Expandido'], ['collapsed', 'Recolhido']] },
  { name: 'animations', label: 'Animações', type: 'select', options: onOff },
  { name: 'glass', label: 'Intensidade do vidro (desfoque)', type: 'range' },
];
const ADMIN = [
  { name: 'sessionHours', label: 'Duração da sessão (horas)', type: 'select', options: ['1', '4', '8', '12', '24', '72'] },
  { name: 'autoProtocol', label: 'Ativar G.A.T com o hospital estável', type: 'select', options: onOff },
  { name: 'city', label: 'Cidade do clima' }, { name: 'latitude', label: 'Latitude' }, { name: 'longitude', label: 'Longitude' },
];

export default async function settings(el, { param, reload, refreshSession }) {
  const tabs = [['profile', 'Perfil', true], ['password', 'Senha', true], ['appearance', 'Aparência', can('settings.manage')],
    ['admin', 'Administração', can('settings.manage')], ['users', 'Contas', can('users.manage')], ['roles', 'Permissões', can('permissions.manage')]].filter(t => t[2]);
  const tab = tabs.some(t => t[0] === param) ? param : 'profile';
  el.innerHTML = html`<div class="page-head"><div><h1>Configurações</h1><p class="muted">Sua conta e a configuração da unidade</p></div></div>
    <div class="tabs">${tabs.map(([k, label]) => html`<a class="btn ${k === tab ? 'active' : ''}" href="#/settings/${k}">${label}</a>`)}</div><div id="panel" class="stack"></div>`;
  const panel = $('#panel', el);
  const simpleForm = (fields, values, submit, extra = '') => {
    panel.innerHTML = html`<form class="card glass stack" style="max-width:760px"><div class="form">${fields.map(f => field(f, values[f.name]))}</div>${extra}<p class="error" role="alert"></p><div class="row"><button class="btn primary">Salvar alterações</button></div></form>`;
    const form = $('form', panel);
    form.onsubmit = async e => {
      e.preventDefault();
      $('.error', form).textContent = '';
      try { await submit(formData(form), form); toast('Salvo'); } catch (err) { $('.error', form).textContent = err.message; }
    };
    return form;
  };

  if (tab === 'profile') {
    simpleForm([{ name: 'display_name', label: 'Nome de exibição', required: true }, { name: 'username', label: 'Usuário', readonly: true }, { name: 'role', label: 'Função', readonly: true }],
      state.user, async data => { await api('profile', { method: 'PATCH', body: data }); await refreshSession(); });
  } else if (tab === 'password') {
    simpleForm([{ name: 'current', label: 'Senha atual', type: 'password', required: true, wide: true }, { name: 'next', label: 'Nova senha (mínimo de 10 caracteres)', type: 'password', required: true }, { name: 'repeat', label: 'Repita a nova senha', type: 'password', required: true }],
      {}, async (data, form) => {
        if (data.next !== data.repeat) throw new Error('As novas senhas não conferem');
        await api('profile/password', { method: 'POST', body: data });
        state.user.must_change = 0;
        form.reset();
      });
  } else if (tab === 'appearance' || tab === 'admin') {
    const values = await api('settings');
    const pictures = tab === 'appearance' ? html`<div class="row">
      <button type="button" class="btn" data-act="upload" data-key="logo">${icon('upload')}Enviar logotipo</button>
      <button type="button" class="btn" data-act="upload" data-key="wallpaper">${icon('upload')}Enviar papel de parede</button>
      ${values.logo ? html`<button type="button" class="btn" data-act="clear" data-key="logo">Logotipo padrão</button>` : ''}
      ${values.wallpaper ? html`<button type="button" class="btn" data-act="clear" data-key="wallpaper">Papel de parede padrão</button>` : ''}</div>` : '';
    const form = simpleForm(tab === 'appearance' ? APPEARANCE : ADMIN, values, async data => { await api('settings', { method: 'PATCH', body: data }); await refreshSession(); }, pictures);
    if (tab === 'appearance') {
      const glass = form.glass;
      glass.min = 0; glass.max = 40; glass.value = values.glass;
      // Live preview; nothing is stored until "Save changes".
      form.addEventListener('input', () => applyTheme({ ...values, ...formData(form) }));
    }
    const set = async (key, value) => { await api('settings', { method: 'PATCH', body: { [key]: value } }); await refreshSession(); };
    actions(panel, {
      upload: async b => { const f = await pickFile('image/*'); if (f) await set(b.dataset.key, await imageData(f, b.dataset.key === 'logo' ? 256 : 1920)); },
      clear: b => set(b.dataset.key, ''),
    });
  } else if (tab === 'users') {
    const [{ users, roles }, opts] = await Promise.all([api('users'), api('officers/options')]);
    const fields = isNew => [
      { name: 'username', label: 'Usuário', required: true }, { name: 'display_name', label: 'Nome de exibição', required: true },
      { name: 'role_id', label: 'Função', type: 'select', options: roles.map(r => [r.id, r.name]) },
      { name: 'officer_id', label: 'Policial vinculado', type: 'select', options: [['', 'Nenhum'], ...opts.officers.map(o => [o.id, o.full_name])] },
      { name: 'password', label: isNew ? 'Senha temporária (mínimo de 10 caracteres)' : 'Redefinir senha (deixe em branco para manter)', type: 'password', required: isNew, wide: true },
    ];
    panel.innerHTML = html`<div class="card glass stack"><div class="row between"><h2>Contas</h2><button class="btn primary" data-act="add">${icon('plus')}Nova conta</button></div>
      <div class="scroll-x"><table><thead><tr><th>Usuário</th><th>Função</th><th>Situação</th><th>Último acesso</th><th></th></tr></thead><tbody>
      ${users.map(u => html`<tr><td>${u.display_name}<div class="small muted">${u.username}</div></td><td>${u.role}</td><td>${chip(u.active ? 'Ativo' : 'Inativo')} ${u.reset_requested ? chip('Urgente') : ''}${u.reset_requested ? ' pediu nova senha' : ''}</td><td>${u.last_login ? ago(u.last_login) : 'Nunca'}</td>
        <td>${u.id !== state.user.id ? html`<button class="btn sm" data-act="edit" data-id="${u.id}">Editar</button> <button class="btn sm" data-act="toggle" data-id="${u.id}">${u.active ? 'Desativar' : 'Ativar'}</button> <button class="btn sm danger" data-act="remove" data-id="${u.id}">Excluir</button>` : html`<span class="muted small">Você</span>`}</td></tr>`)}</tbody></table></div></div>`;
    const find = b => users.find(u => u.id === Number(b.dataset.id));
    actions(panel, {
      add: () => formModal('Nova conta', fields(true), { role_id: roles.at(-1).id }, async v => { await api('users', { method: 'POST', body: v }); await reload(); }, 'Criar conta'),
      edit: b => { const u = find(b); formModal('Editar conta', fields(false), { ...u, password: '' }, async v => { await api('users/' + u.id, { method: 'PATCH', body: v }); await reload(); }); },
      toggle: async b => { const u = find(b); await api('users/' + u.id, { method: 'PATCH', body: { active: !u.active } }); await reload(); },
      remove: async b => { const u = find(b); if (await confirmBox(`Excluir a conta "${u.username}"?`)) { await api('users/' + u.id, { method: 'DELETE' }); await reload(); } },
    });
  } else {
    const { roles, permissions } = await api('roles');
    panel.innerHTML = html`<div class="card glass scroll-x"><table class="matrix"><thead><tr><th>Permissão</th>${roles.map(r => html`<th>${r.name}</th>`)}</tr></thead><tbody>
      ${Object.entries(permissions).map(([key, label]) => html`<tr><td>${label}</td>${roles.map(r => html`<td><input type="checkbox" data-role="${r.id}" value="${key}" aria-label="${r.name}: ${label}" ${r.permissions.includes(key) ? 'checked' : ''} ${r.locked ? 'disabled' : ''}></td>`)}</tr>`)}</tbody></table>
      <p class="small muted">As mudanças valem imediatamente. A função Administrador não pode ser restringida.</p></div>`;
    panel.addEventListener('change', e => run(async () => {
      const role = e.target.dataset.role;
      const list = $$(`input[data-role="${role}"]:checked`, panel).map(i => i.value);
      await api(`roles/${role}/permissions`, { method: 'PUT', body: { permissions: list } });
      toast('Permissões salvas');
    }));
  }
}
