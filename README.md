# BPCHOQUE • Central de Logística

Internal management system for BPCHOQUE (Lomita City): dashboard, schedule, personnel, hierarchy, documents, settings and role-based permissions.

## Executar (Node.js 22.13 ou superior, sem dependências)

    npm start          # http://localhost:3000
    npm test           # testes da API

Primeiro acesso: `admin` / `BPCHOQUE2026`. **Troque a senha em Configurações → Senha.**

## Variáveis de ambiente

| Variável | Padrão | Uso |
|---|---|---|
| `PORT` | `3000` | Porta HTTP |
| `HOST` | `127.0.0.1` | Use `0.0.0.0` para aceitar acesso de outros computadores |
| `DB_FILE` | `data/bpchoque.db` | Arquivo SQLite |
| `SECURE_COOKIE` | vazio | `1` quando servido por HTTPS |

## Publicação

Coloque atrás de um proxy com HTTPS (Caddy ou Nginx) e defina `SECURE_COOKIE=1`.
Não exponha à internet com a senha padrão.

## Dados

Os policiais, eventos, missões e documentos iniciais são **fictícios**, para demonstração.
Para começar do zero, pare o servidor e apague a pasta `data/` (os dados de demonstração são recriados); depois edite ou remova pela interface.
Backup: pare o servidor e copie a pasta `data/`.

## Estrutura

    server.js              entrada
    server/app.js          HTTP, segurança, atualização ao vivo
    server/db.js           esquema relacional
    server/seed.js         dados iniciais
    server/routes/         API por módulo
    public/                interface (HTML, CSS e módulos JS)
    tests/                 testes da API

## Limites conhecidos

- Envio de arquivos: até 15 MB, armazenados no banco.
- O clima vem do Open-Meteo e exige internet no servidor.
- "Esqueci a senha" registra um pedido para o administrador; não há envio de e-mail.
- Se você rodou a versão em inglês, apague a pasta `data/` antes de iniciar esta.
