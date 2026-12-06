# Guia da equipa

## Para que serve o sistema

O sistema gere cursos, formadores, formandos, turmas, aulas, presenças, avaliações e resultados de uma instituição de formação.

## Perfis

- **Administrador:** gere utilizadores, parâmetros académicos e todas as áreas.
- **Operador:** gere cursos, turmas, inscrições, formadores e atribuições. Fecha sessões e publica resultados.
- **Formador:** trabalha apenas nas turmas atribuídas. Consulta formandos, regista presenças e cria avaliações e notas.

## Como funciona

- **Frontend:** ficheiros em `public/`. É a interface vista no navegador.
- **Backend:** ficheiros em `src/`. Recebe pedidos da interface e aplica permissões e regras.
- **Base de dados:** MariaDB/MySQL. Guarda utilizadores, cursos e dados académicos.

O frontend envia pedidos HTTP para `/api/...`. O backend valida o pedido, verifica a sessão e acede à base de dados. A base de dados devolve os dados ao backend e o frontend apresenta-os.

## Pastas principais

- `public/index.html`: página principal.
- `public/app.js`: navegação e chamadas à API.
- `public/styles.css`: aparência responsiva.
- `src/app.js`: configuração da aplicação Express.
- `src/routes/`: define os endereços da API.
- `src/controllers/`: liga pedidos HTTP aos serviços.
- `src/services/`: regras de negócio.
- `src/repositories/`: consultas à base de dados.
- `src/modules/`: definição dos campos e validações dos recursos.
- `src/middlewares/`: autenticação, autorização, CSRF e erros.
- `database/migrations/`: alterações estruturais da base de dados.
- `test/`: testes unitários e de integração.

As regras académicas adicionais estão nas migrações SQL e no serviço `src/services/resource.service.js`.

## Configuração

Não partilhe nem edite o ficheiro `.env` com credenciais reais. Use `.env.example` como modelo.

Instalar dependências:

```bash
npm install
```

Aplicar migrations:

```bash
npm run db:migrate
```

Criar o administrador inicial:

```bash
npm run db:create-admin
```

Iniciar o sistema:

```bash
npm start
```

Para desenvolvimento com reinício automático:

```bash
npm run dev
```

Por defeito, abra `http://localhost:3000` ou o endereço indicado pelo servidor.

## Testes

Executar os testes unitários e os testes que não precisam de uma base de dados:

```bash
npm test
```

O teste HTTP integrado só é executado quando `TEST_DB_HOST`, `TEST_DB_NAME`, `TEST_DB_USER` e `TEST_DB_EPHEMERAL=true` estão definidos. Prepare primeiro uma base MariaDB descartável e aplique-lhe as migrations. Por exemplo:

```bash
DB_HOST=127.0.0.1 DB_PORT=33317 DB_NAME=estage_test DB_USER=estage_test DB_PASSWORD='password-local' node src/database/run-migrations.js
```

Depois execute a suite contra essa base, indicando também um `DB_NAME` diferente para a aplicação habitual:

```bash
TEST_DB_HOST=127.0.0.1 TEST_DB_PORT=33317 TEST_DB_NAME=estage_test TEST_DB_USER=estage_test TEST_DB_PASSWORD='password-local' TEST_DB_EPHEMERAL=true DB_NAME=estage_application_not_used node --test
```

Não reutilize a base de dados habitual. O teste marcado como descartável não apaga os dados de teste; elimine a base temporária depois de terminar.

## Demonstração no navegador

1. Inicie sessão como administrador e configure os tipos de avaliação e a nota mínima.
2. Crie um curso com módulos e horas teóricas e práticas.
3. Crie formador, formando, turma e inscrição; atribua o formador à turma.
4. Entre como formador para consultar apenas as suas turmas, registar presenças e criar uma avaliação.
5. Lance as notas e submeta a pauta. Peça uma correção justificada para verificar o fluxo de autorização.
6. Entre como operador para fechar sessões, autorizar correções e publicar resultados.
7. Consulte a assiduidade e os requisitos de conclusão; confirme a conclusão como operador quando todos os requisitos estiverem cumpridos.
8. Consulte as notificações internas e marque uma como lida.

