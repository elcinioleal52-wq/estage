# ESTAGE — Gestão de Cursos e Formações

O ESTAGE gere a atividade académica de uma instituição de formação, desde a
organização de cursos até ao acompanhamento de sessões, presenças, avaliações
e resultados. O frontend e a API são servidos pela mesma aplicação Express.

## Funcionalidades e perfis

- **Administrador (`admin`):** gere utilizadores, parâmetros académicos e
  recursos da instituição.
- **Operador (`institution_staff`):** gere cursos, módulos, formadores,
  formandos, turmas, inscrições, atribuições e definições de avaliação;
  acompanha sessões, corrige presenças enquanto a sessão estiver aberta,
  encerra sessões, valida e publica pautas e confirma conclusões elegíveis.
- **Formador (`trainer`):** consulta as turmas e definições de avaliação que
  lhe estão atribuídas, regista/corrige presenças da turma atribuída enquanto
  a sessão estiver aberta, regista resultados e submete pautas para validação;
  não cria nem altera definições de avaliação.
- **Formando:** não tem conta nem portal de acesso nesta versão. Os seus dados
  académicos são geridos por operadores e formadores.

O sistema inclui dashboard, notificações internas, gestão de currículo por
módulo, operações de criação/consulta/edição e arquivo ou desativação,
controlo de sessões, presenças, avaliações, submissão/publicação de resultados,
pedidos de correção e verificação de conclusão. A emissão de certificados não
está implementada.

## Tecnologias e requisitos

- Frontend: HTML, CSS e JavaScript sem framework.
- Backend: Node.js 24.x, ES modules e Express 5.
- Validação: Zod 4.
- Sessões: `express-session` com store MariaDB/MySQL.
- Base de dados: MariaDB 10.6+ ou MySQL 8.0.16+ (InnoDB).
- Dependências: instaladas a partir de `package.json` com npm.
- Requisitos adicionais: acesso local à base de dados e uma porta TCP livre
  para a aplicação (por omissão, 3000).

## Instalação no Linux

1. Instale Node.js 24.x e npm através do repositório oficial da distribuição
   ou do instalador oficial do Node.js. Instale MariaDB 10.6+ ou MySQL 8.0.16+.
2. Obtenha o projeto e entre na pasta:

   ```sh
   git clone <URL-DO-REPOSITORIO>
   cd estage
   ```

3. Instale as dependências:

   ```sh
   npm install
   ```

4. Crie uma base de dados e um utilizador dedicado. No cliente MariaDB/MySQL,
   autenticado como administrador da base de dados:

   ```sql
   CREATE DATABASE cursos_formacoes
     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'app_user'@'127.0.0.1' IDENTIFIED BY 'SUBSTITUA-POR-UMA-PASSWORD-FORTE';
   GRANT ALL PRIVILEGES ON cursos_formacoes.* TO 'app_user'@'127.0.0.1';
   ```

5. Copie `.env.example` para `.env` e preencha `DB_HOST`, `DB_PORT`, `DB_NAME`,
   `DB_USER`, `DB_PASSWORD` e `SESSION_SECRET`. Gere um `SESSION_SECRET` aleatório
   com pelo menos 32 bytes. O ficheiro `.env` é local e não deve ser partilhado.
   Para desenvolvimento, `SESSION_SECURE_COOKIE=false`; use HTTPS e cookie
   seguro quando publicar a aplicação.

   Gere um segredo aleatório com Node.js:

   ```sh
   node --input-type=module -e "import { randomBytes } from 'node:crypto'; console.log(randomBytes(48).toString('hex'))"
   ```
6. Aplique as migrations na base configurada:

   ```sh
   npm run db:migrate
   ```

   Numa base existente, crie e verifique um backup restaurável antes de aplicar
   a migration 009. Confirme cuidadosamente que `.env` aponta para a base
   pretendida; migrations são forward-only e não têm rollback automático.

7. Para uma demonstração, aplique as seeds fictícias:

   ```sh
   npm run db:seed
   ```

   Não execute seeds numa base com dados que não sejam de demonstração. As
   migrations são forward-only e o runner recusa checksums divergentes.
8. Crie o administrador inicial. Use uma password de 12 a 72 bytes UTF-8,
   defina os valores no ambiente do terminal, execute o comando e remova-os
   da sessão:

   ```sh
   export INITIAL_ADMIN_EMAIL='admin@exemplo.invalid'
   export INITIAL_ADMIN_PASSWORD='DEFINA-UMA-PASSWORD-FORTE'
   npm run db:create-admin
   unset INITIAL_ADMIN_EMAIL INITIAL_ADMIN_PASSWORD
   ```

9. Inicie o servidor e abra a aplicação:

   ```sh
   npm start
   ```

   A interface fica em `http://localhost:3000`; o health check é
   `http://localhost:3000/api/health`. Para desenvolvimento com reinício
   automático, use `npm run dev`.

## Instalação no Windows (PowerShell)

1. Instale Node.js 24.x (inclui npm) através do instalador oficial do Node.js.
   Instale MariaDB 10.6+ ou MySQL 8.0.16+ e confirme que o serviço está ativo.
2. Obtenha o projeto e entre na pasta:

   ```powershell
   git clone <URL-DO-REPOSITORIO>
   Set-Location estage
   ```

3. Instale as dependências:

   ```powershell
   npm install
   ```

4. Abra o cliente MariaDB/MySQL, por exemplo `mariadb -u root -p`, e execute:

   ```sql
   CREATE DATABASE cursos_formacoes
     CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'app_user'@'127.0.0.1' IDENTIFIED BY 'SUBSTITUA-POR-UMA-PASSWORD-FORTE';
   GRANT ALL PRIVILEGES ON cursos_formacoes.* TO 'app_user'@'127.0.0.1';
   ```

5. Crie a configuração local e edite `.env` com os valores da ligação e um
   `SESSION_SECRET` aleatório de pelo menos 32 bytes:

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

   Gere um segredo aleatório com Node.js:

   ```powershell
   node --input-type=module -e "import { randomBytes } from 'node:crypto'; console.log(randomBytes(48).toString('hex'))"
   ```

6. Aplique as migrations:

   ```powershell
   npm run db:migrate
   ```

   Para uma base exclusiva de demonstração, aplique também as seeds:

   ```powershell
   npm run db:seed
   ```

7. Crie o administrador inicial com uma password de 12 a 72 bytes UTF-8.
   Estes valores existem apenas no ambiente desta sessão do PowerShell:

   ```powershell
   $env:INITIAL_ADMIN_EMAIL = 'admin@exemplo.invalid'
   $env:INITIAL_ADMIN_PASSWORD = 'DEFINA-UMA-PASSWORD-FORTE'
   npm run db:create-admin
   Remove-Item Env:INITIAL_ADMIN_EMAIL
   Remove-Item Env:INITIAL_ADMIN_PASSWORD
   ```

8. Inicie o servidor:

   ```powershell
   npm start
   ```

   Abra `http://localhost:3000`. O endpoint de saúde é
   `http://localhost:3000/api/health`; para desenvolvimento, use `npm run dev`.

## Preparar e executar uma demonstração

1. Siga os passos de instalação, aplique migrations e execute
   `npm run db:seed`. As seeds criam dois cursos, dois formadores, três
   formandos, duas turmas com inscrições e atribuições distintas, presenças,
   sessões em módulos teóricos/práticos e avaliações/resultados de rascunho.
2. Crie a conta de administrador com `npm run db:create-admin` e inicie sessão
   em `http://localhost:3000`.
3. Na gestão de utilizadores, crie até 10 contas `admin`, uma conta
   `institution_staff` e contas
   `trainer`, associando cada conta de formador a um dos formadores de
   demonstração. Defina passwords localmente; não as guarde no repositório.
4. Percurso recomendado:
   - Como administrador, consulte o dashboard e crie as contas de operador e
     formadores.
   - Como operador, consulte cursos e módulos, turmas, inscrições e atribuições;
     corrija presenças com justificação enquanto a sessão estiver aberta e
     encerre-a após confirmar a pauta.
   - Como formador A, consulte a turma atribuída, registe/corrija presenças
     com justificação quando alterar registos e submeta uma pauta.
   - Como operador, publique a pauta e verifique a elegibilidade de conclusão.
     Repita com o formador B para demonstrar o isolamento entre turmas.
   - Consulte notificações e resultados após as transições.
   - As correções de presenças guardam o estado anterior e novo, o responsável,
     a data e a justificação. O histórico é imutável; alterações genéricas de
     presenças não são permitidas. Não existe ainda um fluxo institucional de
     contestação de assiduidade definido.
5. Os dados seed são fictícios e não criam utilizadores nem passwords. Não
   existe autenticação de formando nesta versão. As seeds usam IDs reservados
   e o runner recusa reaplicações com conteúdo divergente.

## Testes

Execute os testes automatizados:

```sh
npm test
```

As suites que escrevem na base de dados requerem uma base descartável
configurada pelas variáveis `TEST_DB_*` e `TEST_DB_EPHEMERAL=true`. **Não
aponte essas variáveis à base de demonstração ou a uma base com dados
importantes.** Consulte [o guia da equipa](./docs/GUIA_DA_EQUIPE.md) para o
exemplo de preparação de uma base de teste. A análise estática ou os testes
unitários, por si sós, não confirmam os fluxos completos no navegador.

## Problemas comuns

- **Porta da aplicação ocupada:** defina `PORT` no `.env` para uma porta livre
  e reinicie `npm start`.
- **Servidor não inicia:** confirme `node --version` (24.x), execute
  `npm install` e verifique se as variáveis obrigatórias estão configuradas.
- **Erro de ligação à base de dados:** confirme que o serviço MariaDB/MySQL
  está ativo e que host, porta, nome da base, utilizador, password e permissões
  correspondem ao `.env`.
- **Base de dados inexistente:** crie a base e o utilizador dedicados seguindo
  as instruções acima; o servidor e o runner não criam a base por si.
- **Migrations pendentes:** execute `npm run db:migrate` apenas depois de
  confirmar que `.env` aponta para a base pretendida. Se o runner reportar
  checksum divergente ou uma migration parcial, pare e investigue; não altere
  o histórico nem repita a migration às cegas.
- **Credenciais inválidas:** confirme o email e a password definidos para a
  conta; o projeto não disponibiliza endpoint público de registo ou recuperação.

## Estrutura

- `public/`: interface SPA.
- `src/routes`, `src/controllers`, `src/services`, `src/repositories`: API e
  regras de negócio.
- `src/middlewares`, `src/validators`: autenticação, autorização, CSRF e
  validação de entradas.
- `database/migrations`: evolução versionada do schema.
- `database/seeds`: dados fictícios de demonstração.
- `test/`: testes unitários, HTTP e de integração.
- `docs/`: documentação técnica complementar.
