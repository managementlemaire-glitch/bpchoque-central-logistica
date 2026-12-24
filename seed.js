'use strict';
// Demonstration data. All people, numbers and incidents are fictional.
const pad = n => String(n).padStart(2, '0');
function day(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

module.exports = function seed(db, PERMISSIONS, hashPassword) {
  const all = Object.keys(PERMISSIONS);
  const views = ['dashboard.view', 'schedule.view', 'hierarchy.view'];
  const staff = [...views, 'personnel.view', 'files.view'];
  const roles = [
    ['Administrador', 100, 1, all],
    ['Líder', 80, 0, all.filter(p => !['permissions.manage', 'settings.manage'].includes(p))],
    ['Sublíder', 60, 0, [...staff, 'schedule.edit', 'personnel.edit', 'personnel.transfer', 'files.edit', 'announcements.edit', 'missions.edit', 'hospital.status']],
    ['Instrutor', 40, 0, [...staff, 'schedule.edit', 'files.edit']],
    ['Policial', 20, 0, staff],
    ['Visitante', 10, 0, views],
  ];
  const roleId = {};
  for (const [name, level, locked, perms] of roles) {
    roleId[name] = db.insert('roles', { name, level, locked });
    for (const p of perms) db.insert('role_permissions', { role_id: roleId[name], permission: p });
  }

  const ranks = [
    ['Coronel', null, 'Comandante da unidade, com autoridade final sobre o BPCHOQUE.', 'Definir a estratégia\nAprovar operações de alto risco\nReportar à liderança da cidade'],
    ['Major', 'Coronel', 'Subcomandante e diretor de operações.', 'Dirigir as operações diárias\nSupervisionar os capitães'],
    ['Capitão', 'Major', 'Comanda uma divisão.', 'Planejar as escalas da divisão\nRevisar relatórios de ocorrência'],
    ['Tenente', 'Capitão', 'Comandante de turno.', 'Conduzir as preleções de turno\nCoordenar os postos do hospital'],
    ['Sargento', 'Tenente', 'Chefe de equipe em campo.', 'Liderar equipes de patrulha\nConferir equipamentos e rádios'],
    ['Cabo', 'Sargento', 'Auxiliar do chefe de equipe.', 'Apoiar o sargento\nOrientar novos policiais'],
    ['Soldado', 'Cabo', 'Policial operacional.', 'Guarnecer os postos do hospital\nRealizar patrulhas táticas'],
    ['Cadete', 'Soldado', 'Policial em formação.', 'Concluir o curso tático básico\nAcompanhar um policial experiente'],
  ];
  const rankId = {};
  ranks.forEach(([name, parent, description, responsibilities], i) => {
    rankId[name] = db.insert('ranks', { name, parent_id: parent ? rankId[parent] : null, position: i, description, responsibilities });
  });

  const names = ['Marcus Almeida', 'Helena Duarte', 'Rafael Nogueira', 'Julia Ferraz', 'Bruno Tavares', 'Camila Rocha', 'Diego Sampaio', 'Larissa Moura',
    'Thiago Barros', 'Marina Lopes', 'Felipe Andrade', 'Beatriz Campos', 'Gustavo Reis', 'Renata Vieira', 'Lucas Pacheco', 'Aline Freitas',
    'Eduardo Prado', 'Patricia Siqueira', 'Vinicius Melo', 'Sofia Cardoso', 'Andre Queiroz', 'Isabela Nunes', 'Caio Monteiro', 'Fernanda Braga'];
  const rankList = ['Coronel', 'Major', 'Capitão', 'Capitão', 'Tenente', 'Tenente', 'Sargento', 'Sargento', 'Sargento', 'Cabo', 'Cabo', 'Cabo',
    'Soldado', 'Soldado', 'Soldado', 'Soldado', 'Soldado', 'Soldado', 'Soldado', 'Soldado', 'Soldado', 'Cadete', 'Cadete', 'Cadete'];
  const divisions = ['Proteção Hospitalar', 'G.A.T Tático', 'Treinamento', 'Apoio Operacional'];
  const specs = ['Combate em Ambiente Confinado, Arrombamento', 'Primeiros Socorros, Controle de Multidões', 'Tiro de Precisão', 'Negociação', 'Condução Tática', 'Comunicações, Canil'];
  const statuses = ['Ativo', 'Ativo', 'Ativo', 'Em serviço', 'Em serviço', 'Ativo', 'Licença', 'Treinamento'];
  const officers = names.map((full_name, i) => db.insert('officers', {
    full_name, rank_id: rankId[rankList[i]],
    role: i === 0 ? 'Comandante da Unidade' : i === 1 ? 'Diretor de Operações' : i < 4 ? 'Comandante de Divisão' : i < 9 ? 'Chefe de Equipe' : i > 20 ? 'Aluno' : 'Operador Tático',
    division: i < 2 ? 'G.A.T Tático' : divisions[i % 4], status: i > 20 ? 'Treinamento' : statuses[i % 8],
    shift: ['Dia', 'Tarde', 'Noite'][i % 3], badge: `BPC-${101 + i}`, radio: `C-${pad(i + 1)}`,
    phone: `555-${String(2100 + i * 7).padStart(4, '0')}`, email: full_name.toLowerCase().replace(' ', '.') + '@bpchoque.example',
    hire_date: `${2016 + Math.floor(i / 3)}-${pad((i * 5) % 12 + 1)}-${pad((i * 7) % 27 + 1)}`, specializations: specs[i % 6], notes: '',
  }));

  db.insert('users', { username: 'admin', password: hashPassword('BPCHOQUE2026'), display_name: 'Administrador da Unidade', role_id: roleId.Administrador, must_change: 1 });

  const events = [
    ['Reunião matinal do comando', 'Reunião', -14, '07:30', '08:00', 'Sala de comando', 'daily', 0],
    ['Plantão: entrada principal', 'Plantão Hospitalar', -14, '08:00', '14:00', 'Hospital de Lomita', 'daily', 4],
    ['Vigilância noturna do perímetro', 'Plantão Hospitalar', -14, '22:00', '23:59', 'Perímetro do hospital', 'daily', 5],
    ['Treino em ambiente confinado', 'Treinamento', -12, '15:00', '17:00', 'Sala de treinamento', 'weekly', 6],
    ['Patrulha tática G.A.T', 'Patrulha Tática', -13, '18:00', '21:00', 'Setor central', 'weekly', 7],
    ['Reunião de liderança', 'Reunião', -10, '10:00', '11:00', 'Sala de comando', 'weekly', 1],
    ['Qualificação de tiro', 'Treinamento', 2, '09:00', '12:00', 'Estande de tiro', 'none', 8],
    ['Simulado de evacuação da emergência', 'Operação', 4, '14:00', '16:00', 'Ala leste do hospital', 'none', 2],
    ['Escolta de insumos médicos', 'Operação', 1, '11:00', '13:00', 'Do porto ao hospital', 'none', 3],
    ['Avaliação de cadetes', 'Treinamento', 9, '08:30', '11:30', 'Sala de treinamento', 'none', 6],
    ['Patrulha no distrito norte', 'Patrulha Tática', 0, '19:00', '22:00', 'Distrito norte', 'none', 7],
  ];
  for (const [title, category, off, from, to, location, repeat, lead] of events)
    db.insert('events', { title, category, start: `${day(off)}T${from}`, end: `${day(off)}T${to}`, location, repeat, lead_id: officers[lead] });

  const announce = [
    ['Atualização dos canais de rádio', 'Equipes do hospital usam o canal 2 e equipes G.A.T usam o canal 5. Confira seu rádio antes de cada turno.', 'Importante'],
    ['Escala de fim de ano', 'A cobertura dos feriados está na agenda. Peça trocas ao tenente do turno com pelo menos 48 horas de antecedência.', 'Normal'],
    ['Inspeção de coletes', 'Todo operador deve apresentar o colete balístico ao sargento da equipe nesta semana.', 'Urgente'],
  ];
  for (const [title, body, priority] of announce) db.insert('announcements', { title, body, priority, author: 'Administrador da Unidade' });

  const missions = [
    ['Proteger a área das ambulâncias', 'Proteção Hospitalar', 'Em andamento', 'Alta', 'Hospital de Lomita'],
    ['Escoltar remessa do banco de sangue', 'Operação de Apoio', 'Planejada', 'Média', 'Estrada do porto'],
    ['Atender ocorrência armada', 'Confronto Armado', 'Concluída', 'Critical', 'Quadra Vinewood'],
    ['Patrulha ostensiva no centro', 'Patrulha Tática', 'Em andamento', 'Baixa', 'Centro'],
    ['Apoio a mandado dos investigadores', 'Intervenção de Alto Risco', 'Planejada', 'Alta', 'Zona leste'],
  ];
  for (const [title, type, status, priority, location] of missions)
    db.insert('missions', { title, type, status, priority, location, closed_at: status === 'Concluída' ? new Date().toISOString() : null });

  const ago = hours => new Date(Date.now() - hours * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
  for (const [level, note, h] of [['Estável', 'Passagem do turno da noite concluída sem ocorrências.', 50], ['Atenção', 'Aglomeração na entrada da emergência. Equipe extra posicionada.', 29], ['Estável', 'Todos os postos em condições normais.', 3]])
    db.insert('hospital_log', { level, note, author: 'Administrador da Unidade', created_at: ago(h) });

  const root = {};
  for (const n of ['Protocolos', 'Material de Treinamento', 'Relatórios', 'Formulários']) root[n] = db.insert('folders', { name: n });
  const docs = [
    ['Protocolos', 'Protocolo de Proteção Hospitalar.md', 'Protocolo', 1, '# Protocolo de Proteção Hospitalar\n\n1. Mantenha o posto até ser rendido.\n2. Deixe o acesso das ambulâncias sempre livre.\n3. Confira a identificação de visitantes nas alas restritas.\n4. Informe mudanças na situação do hospital ao tenente do turno.\n'],
    ['Protocolos', 'Protocolo Tático GAT.md', 'Protocolo', 1, '# Protocolo Tático G.A.T\n\nAtivo quando o hospital está Estável.\n\n- Patrulhe em equipes de no mínimo três.\n- Confirme o canal 5 antes de sair da base.\n- Intervenções de alto risco exigem um tenente ou superior.\n- Volte aos postos do hospital imediatamente se a situação mudar.\n'],
    ['Material de Treinamento', 'Curso de Cadetes.md', 'Treinamento', 0, '# Curso de cadetes\n\nSemana 1: disciplina de rádio\nSemana 2: primeiros socorros\nSemana 3: deslocamento em equipe\nSemana 4: avaliação\n'],
    ['Formulários', 'Formulário de Ocorrência.txt', 'Formulário', 0, 'RELATÓRIO DE OCORRÊNCIA\n\nData:\nLocal:\nPoliciais envolvidos:\nResumo:\nProvidências:\nSupervisor:\n'],
    ['Relatórios', 'Inventário de Equipamentos.csv', 'Relatório', 0, 'item;quantidade;estado\nColete balístico;28;Bom\nCapacete;26;Bom\nRádio portátil;30;Dois em reparo\nEscudo;8;Bom\n'],
  ];
  for (const [folder, name, category, pinned, text] of docs) {
    const data = Buffer.from(text);
    db.insert('files', { folder_id: root[folder], name, category, pinned, mime: name.endsWith('.csv') ? 'text/csv' : 'text/plain', size: data.length, data, uploaded_by: 'Administrador da Unidade' });
  }

  for (const [actor, action, area, detail, h] of [
    ['Sistema', 'criou', 'system', 'Central de Logística iniciada com dados de demonstração', 72],
    ['Helena Duarte', 'scheduled', 'schedule', 'Simulado de evacuação da emergência', 46],
    ['Rafael Nogueira', 'enviou', 'files', 'Curso de Cadetes.md', 31],
    ['Julia Ferraz', 'alterou', 'hospital', 'Situação do hospital: Atenção', 29],
    ['Bruno Tavares', 'atualizou', 'missions', 'Proteger a área das ambulâncias', 20],
    ['Camila Rocha', 'atualizou', 'personnel', 'Diego Sampaio', 8],
    ['Helena Duarte', 'publicou', 'announcements', 'Inspeção de coletes', 5],
    ['Julia Ferraz', 'alterou', 'hospital', 'Situação do hospital: Estável', 3],
  ]) db.insert('activity', { actor, action, area, detail, created_at: ago(h) });
  const settings = {
    appName: 'BPCHOQUE', subtitle: 'Central de Logística', logo: '', wallpaper: '', accent: '#3b82f6', glass: '18', theme: 'navy',
    animations: 'on', font: 'system', sidebar: 'expanded', sessionHours: '12', autoProtocol: 'on',
    city: 'Lomita City', latitude: '33.79', longitude: '-118.31',
  };
  for (const [key, value] of Object.entries(settings)) db.insert('settings', { key, value });
};
