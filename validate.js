'use strict';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (message, status = 400) => { throw new HttpError(status, message); };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const realDate = s => { const d = new Date(s.slice(0, 10) + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().startsWith(s.slice(0, 10)); };
const image = (max = 700_000) => ({ type: 'image', max });
const text = (max = 200, extra = {}) => ({ type: 'text', max, ...extra });

const LABELS = {
  title: 'Título', category: 'Categoria', start: 'Início', end: 'Término', location: 'Local', description: 'Descrição', repeat: 'Repetição', repeat_until: 'Repetir até', lead_id: 'Responsável',
  from: 'Data inicial', to: 'Data final', full_name: 'Nome completo', badge: 'Distintivo', rank_id: 'Patente', role: 'Função', division: 'Divisão', status: 'Status', shift: 'Turno', radio: 'Rádio', phone: 'Telefone', email: 'E-mail',
  hire_date: 'Data de admissão', specializations: 'Especializações', notes: 'Observações', photo: 'Foto', name: 'Nome', responsibilities: 'Responsabilidades', icon: 'Ícone', image: 'Imagem', body: 'Mensagem', priority: 'Prioridade', type: 'Tipo', details: 'Detalhes',
  level: 'Situação', note: 'Observação', appName: 'Nome do sistema', subtitle: 'Subtítulo', logo: 'Logotipo', wallpaper: 'Papel de parede', accent: 'Cor de destaque', city: 'Cidade', latitude: 'Latitude', longitude: 'Longitude',
  display_name: 'Nome de exibição', username: 'Usuário', role_id: 'Função', officer_id: 'Policial vinculado',
};

/** Returns a clean copy of `input` holding only the fields declared in `schema`. */
function validate(schema, input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Requisição inválida');
  const out = {};
  for (const [key, rule] of Object.entries(schema)) {
    let v = input[key];
    if (v === undefined) {
      if (!partial && rule.required) fail(`Campo obrigatório: ${LABELS[key] || key}`);
      continue;
    }
    const label = LABELS[key] || key;
    if (rule.type === 'ref') {
      v = v === null || v === '' ? null : Number(v);
      if (v !== null && !Number.isInteger(v)) fail(`${label}: valor inválido`);
    } else if (rule.type === 'image') {
      v = v || null;
      if (v && (typeof v !== 'string' || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v))) fail(`${label}: use uma imagem PNG, JPEG, WebP ou GIF`);
      if (v && v.length > rule.max) fail(`${label}: imagem grande demais`);
    } else {
      v = String(v ?? '').trim();
      if (rule.required && !v) fail(`Campo obrigatório: ${label}`);
      if (v.length > (rule.max || 200)) fail(`${label}: texto longo demais`);
      if (v && rule.type === 'date' && !(DATE.test(v) && realDate(v))) fail(`${label}: informe uma data válida`);
      if (rule.type === 'datetime' && !(DATETIME.test(v) && realDate(v))) fail(`${label}: informe data e hora válidas`);
      if (rule.values && !rule.values.includes(v)) fail(`${label}: escolha uma destas opções: ${rule.values.join(', ')}`);
      if (v && rule.pattern && !rule.pattern.test(v)) fail(`${label}: formato inválido`);
    }
    out[key] = v;
  }
  return out;
}

module.exports = { validate, text, image, HttpError, fail };
