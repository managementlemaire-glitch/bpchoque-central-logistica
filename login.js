import { state, api, html, trust, logo, $, formData, formModal } from '../core.js';

// Original night-time illustration of the hospital.
function scene() {
  let windows = '';
  const block = (x, y, cols, rows) => {
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++)
      windows += `<rect x="${x + c * 46}" y="${y + r * 46}" width="24" height="26" rx="3" fill="${(c * 7 + r * 5 + x) % 4 ? '#f3d9a0' : '#1b2a48'}" opacity=".85"/>`;
  };
  block(188, 470, 5, 7); block(478, 330, 10, 10); block(988, 500, 5, 6);
  const stars = Array.from({ length: 70 }, (_, i) => `<circle cx="${(i * 211) % 1440}" cy="${(i * 97) % 360}" r="${i % 5 ? 1.2 : 2.2}" fill="#cfe0ff" opacity=".6"/>`).join('');
  return trust(`<svg class="scene" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#040817"/><stop offset="1" stop-color="#173366"/></linearGradient></defs>
    <rect width="1440" height="900" fill="url(#sky)"/>${stars}<circle cx="1180" cy="150" r="52" fill="#dfe9ff" opacity=".85"/>
    <g fill="#0b1428"><rect x="160" y="440" width="290" height="380"/><rect x="450" y="290" width="500" height="530"/><rect x="950" y="470" width="270" height="350"/></g>
    ${windows}<g fill="#ff5d66"><rect x="697" y="215" width="24" height="70" rx="4"/><rect x="674" y="238" width="70" height="24" rx="4"/></g>
    <rect y="815" width="1440" height="85" fill="#050914"/><circle cx="90" cy="812" r="70" fill="#3b82f6" opacity=".35"/><circle cx="1340" cy="820" r="60" fill="#e8686c" opacity=".25"/></svg>`);
}

export default function login(root, onSuccess) {
  const s = state.settings;
  const offset = Date.parse(state.serverTime) - Date.now();
  root.innerHTML = html`<div class="login">${scene()}
    <form class="login-panel glass">
      ${logo()}<div><h1>${s.appName}</h1><p class="muted">${s.subtitle}</p></div>
      <label class="field">Usuário<input name="username" autocomplete="username" required></label>
      <label class="field">Senha<input name="password" type="password" autocomplete="current-password" required></label>
      <div class="row between small"><label class="check"><input type="checkbox" name="remember">Lembrar de mim</label><button type="button" class="btn sm" id="forgot">Esqueci a senha</button></div>
      <p class="error" role="alert"></p>
      <button class="btn primary">Entrar</button>
      <div class="login-foot">
        <div class="row between"><span id="status">Servidor: online</span><span>Versão ${state.version}</span></div>
        <div id="now"></div>
        <div>© ${new Date().getFullYear()} ${s.appName}. Acesso restrito a pessoal autorizado.</div>
      </div>
    </form></div>`;
  const form = $('form', root);
  const clock = () => {
    const d = new Date(Date.now() + offset);
    $('#now', form).textContent = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' + d.toLocaleTimeString('pt-BR');
  };
  clock();
  const timer = setInterval(clock, 1000);
  const health = setInterval(async () => {
    const ok = await api('public').then(() => true, () => false);
    $('#status', form).textContent = ok ? 'Servidor: online' : 'Servidor: sem resposta';
  }, 10000);
  form.onsubmit = async e => {
    e.preventDefault();
    const button = $('.primary', form);
    button.disabled = true;
    button.textContent = 'Entrando…';
    try {
      const data = formData(form);
      await api('login', { method: 'POST', body: { ...data, remember: !!data.remember } });
      clearInterval(timer); clearInterval(health);
      await onSuccess();
    } catch (err) {
      $('.error', form).textContent = err.message;
      button.disabled = false;
      button.textContent = 'Entrar';
    }
  };
  $('#forgot', form).onclick = () => formModal('Esqueci a senha', [{ name: 'username', label: 'Seu usuário', required: true, wide: true }],
    { username: form.username.value }, async data => {
      const r = await api('forgot', { method: 'POST', body: data });
      $('.error', form).textContent = r.message;
    }, 'Solicitar redefinição');
}
