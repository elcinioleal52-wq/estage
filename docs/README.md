# Sistema de Gestão de Cursos e Formações

## Estado

O projeto contém uma API modular em Express, um endpoint de saúde, pool
MySQL/MariaDB, migrations versionadas e seeds fictícios. Os módulos incluem
gestão académica, planos curriculares por curso, autenticação e dashboard.
Consulte o [modelo relacional](./data-model.md).

## Requisitos

- Node.js 24.x
- MySQL ou MariaDB compatível com `mysql2`

## Configuração e execução

1. Copie `.env.example` para `.env` e configure a ligação à base de dados.
2. Configure `SESSION_SECRET` com pelo menos 32 bytes aleatórios. Em produção,
   configure também `SESSION_SECURE_COOKIE=true` e sirva a API por HTTPS.
3. Instale as dependências com `npm install`.
4. Execute `npm run db:migrate` e, apenas em desenvolvimento,
   `npm run db:seed`.
5. Crie a primeira conta administrativa de forma não pública usando
   `INITIAL_ADMIN_EMAIL` e `INITIAL_ADMIN_PASSWORD` no ambiente e execute
   `npm run db:create-admin`. A password deve ter 12-72 bytes UTF-8.
6. Execute `npm test` para os testes.
7. Inicie a API com `npm start` ou, em desenvolvimento, `npm run dev`.

O servidor HTTP pode iniciar sem uma base de dados disponível. Migrations,
seeds, bootstrap de administrador e endpoints de sessão requerem uma
configuração de base de dados válida. Não existe endpoint público de registo.

## API

Consulte [endpoints, autenticação e exemplos](./backend-api.md) e os
[campos dos formulários](./frontend-forms.md). Gestão de currículo e cursos
está autorizada para `admin` e `institution_staff`; não são concedidas
permissões curriculares a formadores. Todo pedido mutável exige token CSRF
emitido por `/api/auth/csrf` e enviado em `X-CSRF-Token`.

Para executar testes de integração, configure `TEST_DB_*` para uma base de
teste dedicada, separada de `DB_NAME`. Aplique as migrations também à base de
teste com `DB_NAME` apontando para ela antes de executar a suite.

## Estrutura

- `src/routes`: definição dos endpoints.
- `src/controllers`: adaptação HTTP e respostas.
- `src/services`: lógica de aplicação.
- `src/repositories`: acesso a dados.
- `src/middlewares`: tratamento de erros e middleware HTTP.
- `src/validators`: validação de entrada.
- `src/config`: configuração de ambiente.
- `src/database`: pool, executor de migrations e parser SQL.
- `database/migrations`: migrations SQL.
- `database/seeds`: dados fictícios de demonstração.
- `test`: testes automatizados.

## Decisões de negócio e limitações pendentes

As áreas seguintes continuam por confirmar ou não estão implementadas; consulte
o [README principal](../README.md) para as funcionalidades disponíveis na
versão atual:

1. Matriz de permissões dos perfis `trainer` e `student`, associação entre
   contas e registos académicos; a criação da primeira conta admin é CLI.
2. Ciclo de vida de inscrições canceladas/concluídas e se uma inscrição pode
   ser reativada; a capacidade conta apenas inscrições com estado `enrolled`.
3. Estados finais e fluxo de transição de turmas e aulas.
4. Valores e regras finais dos estados de presença e avaliação.
5. Fórmula de cálculo das médias, pesos, nota mínima, recuperação/recurso.
6. Regras de sobreposição de horário, fuso horário e política de alteração de
   presenças/resultados após fecho.
7. Retenção/auditoria, idioma e política de eliminação ou anonimização.

Também é necessário decidir a política de origem do frontend se este vier a
ser servido noutro domínio. Até lá, não se ativa CORS; servir UI e API no mesmo
origin evita ampliar desnecessariamente a superfície de confiança.

## Estado da implementação

Autenticação por sessão, CSRF, CRUD administrativo, gestão de utilizadores,
planos curriculares e dashboard estão implementados. A migration 006 adiciona
os módulos curriculares sem criar módulos automaticamente para cursos já
existentes. O executor é forward-only e não suporta rollback automático.
