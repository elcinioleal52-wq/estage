# Auditoria de conformidade ESTAGE — 2026-12-06

## Âmbito e método

Leitura das migrations 001–011, módulos, repositories, services, routes, middleware, frontend e testes existentes. A suite `npm test` foi executada nesta auditoria. Os testes HTTP, de integridade e da lista de espera que dependem da MariaDB foram omitidos pela suite quando não há `TEST_DB_*` configurado. Uma tentativa explícita de executar o teste HTTP contra a base descartável anteriormente aprovada falhou porque não havia MariaDB a escutar em `127.0.0.1:33417` (`ECONNREFUSED`). Não foram executadas migrations nem seeds.

Os estados descrevem a implementação encontrada, não a intenção declarada nos nomes de tabelas ou rotas. “Implementada e testada” refere-se à regra e ao caminho coberto por teste; não implica que todos os testes de integração do domínio tenham corrido nesta execução.

## Matriz

| Regra | Implementação encontrada | Evidência | Estado | Trabalho necessário |
|---|---|---|---|---|
| A — limite de 10 contas admin, incluindo inativas | Trigger serializado pelo `account_policy_lock`; conta-se todo o role `admin` | `database/migrations/005_account_policies.sql`; `test/sql-files.test.js` | Implementada, mas não testada em MariaDB nesta execução | Exercitar inserções concorrentes numa base descartável migrada |
| A — máximo de um operador e último admin ativo protegido | Trigger de insert/update, com bloqueio; não permite desativar/rebaixar o último admin ativo | `database/migrations/005_account_policies.sql`; `src/services/user-management.service.js` | Implementada, mas não testada em MariaDB nesta execução | Cobertura de integração dos limites e do último admin |
| A — apenas admin gere contas; limites de papel e ligação única do formador | Route de utilizadores admin-only; schema exclui `student`; serviço e FK/índice ligam conta de formador | `src/routes/user.routes.js`, `src/validators/auth.validator.js`, `src/services/user-management.service.js`, migration 005 | Implementada e testada parcialmente | Cobertura de integração de atribuição e unicidade |
| A — admin não executa operações académicas; operador gere definições de avaliação, confirma inscrições, encerra sessões, publica pautas e conclui | Política genérica bloqueia escrita académica por admin; formador pode consultar mas não alterar definições de avaliação; endpoints dedicados exigem `institution_staff` | `src/routes/resource.routes.js`, `src/routes/academic.routes.js`, `src/services/academic.service.js`, `test/role-policy.test.js`, `test/academic-guardrails.test.js` | Implementada e testada parcialmente | Acrescentar teste HTTP para cada ação reservada |
| A — treinador limitado às turmas atribuídas; aluno sem acesso | Escopo por atribuição nas consultas e operações; autenticação recusa role `student` | `src/repositories/resource.repository.js`, `src/services/academic.service.js`, `src/services/auth.service.js`, `test/security-guardrails.test.js` | Implementada e testada parcialmente | Exercitar leitura cruzada de turma por HTTP contra DB descartável |
| B — currículo por curso, módulos ordenados e preservação de histórico | CRUD de currículo com horas, conteúdo e posição; alterações estruturais são bloqueadas quando há histórico | migration 006; `src/services/course-curriculum.service.js`, `src/repositories/course-curriculum.repository.js`, `test/course-curriculum-history.test.js`, `test/course-curriculum-schema.test.js` | Implementada e testada | Nenhum defeito concreto encontrado |
| B — arquivo/restauro de cursos e turmas | Campos de ciclo de vida e triggers que bloqueiam novas relações com entidades arquivadas | migration 009; `src/services/resource.service.js`, `test/resource-deletion.test.js` | Implementada e testada parcialmente | Verificar ida e volta em MariaDB descartável |
| C — inscrição independente por frequência, estados e confirmação pelo operador | Snapshot académico por inscrição; estados aprovados; nova inscrição forçada a `pending`; confirmação por endpoint dedicado | migration 010; `src/services/resource.service.js`, `src/services/academic.service.js`, `test/workflow-guardrails.test.js`, `test/academic-guardrails.test.js` | Implementada e testada parcialmente | Testar criação repetida da mesma pessoa em turmas distintas na DB |
| C — sem módulo autónomo Formandos; consulta contextual | API de alunos continua disponível e seletor é usado em Inscrições. A navegação anterior expunha uma página independente; nesta auditoria passou a encaminhar para Inscrições e ganhou criação contextual pelo operador | `public/app.js`, `test/frontend-navigation.test.js` | Implementada parcialmente e testada por teste estático | Validar o diálogo aninhado no navegador e confirmar contexto de turma antes de criar |
| D — capacidade, FIFO, oferta provisória, concorrência e histórico da lista de espera | Triggers/procedures contabilizam reservas; service transacional oferece e promove FIFO; histórico e notificação | migration 011; `src/services/waitlist.service.js`, `test/waitlist.integration.test.js` | Implementada, mas não testada nesta execução | O teste de integração existente requer MariaDB descartável disponível |
| E — preço do curso/turma, snapshot financeiro por inscrição e pagamentos | Na auditoria inicial não havia domínio financeiro. A migration 013 cria preços e planos snapshot; serviços, autorização backend, operações de pagamento/reversão, recibos, relatórios e interface foram acrescentados | migration 013; `src/services/finance.service.js`; `src/routes/finance.routes.js`; `public/app.js`; [documentação financeira](../financial-management.md) | Implementada e validada em MariaDB descartável | Sem vencimentos automáticos; planos históricos sem preço são assinalados para regularização institucional |
| F — horários recorrentes e geração de sessões | Migration aditiva cria salas, horários e dias ISO; API permite CRUD pelo operador e geração idempotente para intervalo explícito; UI permite gerir e gerar | migration 012; `src/services/schedule.service.js`, `src/routes/academic.routes.js`, `public/app.js`, `test/schedule-service.test.js`, `test/backend.integration.test.js` | Implementada e testada parcialmente | Finalizar a repetição da suite HTTP/MariaDB desta execução |
| F — conflitos e concorrência de sala | Serviço serializa operações com advisory lock; trigger bloqueia a linha da sala e valida um ledger separado de reservas para sessão criada/alterada diretamente; a verificação de conflito da API e do banco abrange sessões ativas | migration 012; `src/services/schedule-lock.js`, `src/services/resource.service.js`, `src/services/schedule.service.js`, `test/backend.integration.test.js` | Implementada e testada parcialmente | Concluir a suite MariaDB, incluindo duas reservas concorrentes |
| F — conflitos entre sessões da mesma turma/formador | Não existe regra institucional aprovada para impedir essas sobreposições; o serviço não as bloqueia | `src/services/schedule.service.js`, `test/backend.integration.test.js` | Bloqueada por decisão pendente | Confirmar se esses conflitos devem ser impedidos |
| G — registo de presenças, encerramento e cálculo | Formador grava folha integral após início; operador encerra; resumo usa sessões concluídas/encerradas e conta `present`/`late` | `src/services/academic.service.js`, `src/routes/academic.routes.js`, `test/academic-guardrails.test.js` | Implementada e testada parcialmente | Verificar cálculo com canceladas/suspensas e denominador real em integração |
| G — contestação/correção de presenças com motivo e histórico | Não foi encontrado fluxo dedicado de correção/contestação ou tabela de auditoria de presenças | migration 007 (sem tabela de correções de presença); `src/services/academic.service.js` | Ausente | Implementar autorização do operador, motivo e valores anterior/novo em histórico |
| H — avaliação por módulo, pauta coletiva, submissão/publicação e correção auditável | Tipos e escala configuráveis; gradebook coletivo; submissão do formador; publicação do operador; correção com pedido, aprovação e histórico | migration 007; `src/services/academic.service.js`, `src/routes/academic.routes.js`, `test/workflow-guardrails.test.js`, `test/academic-guardrails.test.js` | Implementada e testada parcialmente | Validar todo o ciclo HTTP em DB descartável |
| H — média, pesos, recuperação | Não há cálculo de médias/ponderações/recurso encontrado | `src/services/academic.service.js`, migration 007 | Bloqueada por decisão pendente | Manter sem fórmulas enquanto não forem aprovadas |
| I — confirmar conclusão com módulos, horas e nota mínima por módulo | Relatório verifica horas concluídas e notas de avaliações publicadas; operador confirma; regra atual verifica avaliações individualmente | migration 007; `src/services/academic.service.js`, `test/academic-guardrails.test.js` | Implementada parcialmente | Confirmar se a nota mínima se refere a cada avaliação ou a um resultado final do módulo; não introduzir média implicitamente |
| I — certificado PDF com bloqueio por dívida e autorização especial | Não foi encontrado módulo, tabela ou endpoint de certificado nem estado financeiro para verificar dívida | migrations 001–011; `src/routes`, `src/services`, `public/app.js` | Ausente | Depende da implementação financeira e de definir autorização especial documentada |
| J — notificações internas | Notificações para transições pedagógicas e lista de espera; marcação de leitura | migration 007; `src/services/academic.service.js`, `src/services/waitlist.service.js`, `public/app.js` | Implementada e testada parcialmente | Cobrir fluxos de entrega e falha em DB descartável |
| J — relatórios com filtros e exportação PDF/XLSX | Dashboard e consultas de resumo existem; não há exportação PDF/XLSX nem conjunto de relatórios financeiros | `src/services/dashboard.service.js`, `src/routes/dashboard.routes.js`, `public/app.js` | Implementada parcialmente | Criar relatórios académicos/financeiros e exportações depois de existir o modelo financeiro |
| J — histórico de operações relevantes | Há históricos específicos de correção de nota e lista de espera; não há trilho geral e não foi encontrada auditoria de correções de presenças ou financeiras | migration 007, migration 011; `src/services/academic.service.js`, `src/services/waitlist.service.js` | Implementada parcialmente | Completar auditoria por domínio com ator, data, motivo e valores anteriores/novos |

## Alteração desta auditoria

- A navegação já não apresenta “Formandos” como módulo próprio; a rota antiga encaminha para Inscrições.
- A criação de formando continua possível no ponto de inscrição, pelo operador, e seleciona o novo registo na inscrição em curso.
- O formador deixou de poder criar ou editar definições de avaliações; o administrador deixou de ver ações de escrita académica que a API já recusava.
- O formulário de inscrição deixa de oferecer um estado inicial inválido e apresenta apenas transições permitidas ao editar.
- Não foi criada migration. Nenhuma alteração de schema foi necessária para esta correção de frontend.

## Implementação de horários recorrentes — 2026-12-06

- A migration 012 cria diretório de salas, horários recorrentes e dias ISO, liga sessões existentes às salas importadas a partir dos locais legados e preserva os registos existentes.
- O operador pode criar, consultar, alterar e desativar horários e gerar sessões apenas para datas inicial/final explícitas. A combinação horário/data impede duplicados.
- As sessões novas são validadas contra os turnos institucionais e a respetiva sala. Um ledger auxiliar de reservas permite ao trigger bloquear e verificar sobreposições sem ler a própria tabela `lessons` durante uma escrita.
- A UI de Aulas oferece gestão de horários, salas e geração de sessões. Formadores consultam sessões apenas no escopo já aplicado pela rota de aulas; apenas o operador altera horários/gera sessões.
- A sala é o único conflito de agenda aplicado. Conflitos de turma e formador permanecem pendentes; domingos são aceites e não há lógica de feriados, cancelamento ou substituição automática.
- Uma primeira execução de integração detetou a limitação MariaDB que impede trigger de consultar `lessons` enquanto a instrução escreve nessa tabela. A migration foi corrigida com o ledger auxiliar e reaplicada numa base descartável limpa antes da segunda execução.

## Validação

- `npm test`: 128 testes descobertos, 123 aprovados, 0 falhas e 5 omitidos por falta de configuração de DB de teste.
- `node --test test/role-policy.test.js test/frontend-navigation.test.js test/workflow-guardrails.test.js`: 3 ficheiros, 3 passaram; inclui as políticas de papel e o fluxo contextual de formando.
- `node --test test/backend.integration.test.js` contra o identificador de base descartável já aprovado: falhou antes do caso de teste por `ECONNREFUSED` em `127.0.0.1:33417`; o serviço MariaDB não estava disponível.

## Pendências e próximo bloco

1. Primeiro, voltar a executar testes de integração quando o serviço MariaDB descartável estiver disponível, sem reutilizar a base habitual.
2. Implementar horários recorrentes e proteção de conflitos sob concorrência, na ordem de prioridade definida.
3. Implementar o domínio financeiro completo antes de relatórios financeiros ou certificados dependentes de dívida.
4. Confirmar apenas a interpretação de “nota mínima por módulo” caso seja necessária uma nota agregada; médias e ponderações continuam fora do sistema.

## Validação do bloco de horários — 2026-12-06

- Migration runner aplicou 001–012 em MariaDB descartável; nenhum seed foi executado e nenhuma migration foi aplicada à base habitual.
- A rota genérica de avaliações permite GET para admin, operador e formador; bloqueia POST/PATCH/DELETE para os três perfis. O formador continua sem poder alterar definições; os fluxos específicos de pauta mantêm submissão pelo formador e publicação pelo operador. A expectativa antiga de `400` foi corrigida para `403` sem alteração da autorização.
- Os fixtures de avaliações usados pelos fluxos de pauta são criados diretamente pelo teste, já que a rota genérica não autoriza escrita para nenhum perfil. A tentativa válida do operador também é testada e recebe `403`; falta esclarecer se a criação de definições deve ter um fluxo dedicado do operador.
- A auditoria confirmou que CRUD/geração de horários recorrentes e criação/edição de sessões usam a mesma ligação MariaDB que adquiriu o advisory lock. Criação e edição de sessão agora agrupam validações e escrita na mesma transação, evitando também bloqueio se o pool estiver limitado a uma ligação. Falhas fazem rollback; se o rollback falhar, a ligação é destruída. Uma falha em `RELEASE_LOCK` também destrói a ligação em vez de a devolver ao pool. Testes unitários cobrem sucesso, timeout, erro de aquisição, libertação idempotente e erro de libertação/rollback.
- A integração HTTP confirmou duas reservas concorrentes sobre a mesma sala produzem um sucesso e um conflito, apenas uma linha no ledger e uma nova reserva válida após o conflito. A geração usa transação, rollback e libertação em `finally`.
- O teste de integridade MariaDB foi atualizado para criar sala e sessão dentro de um turno permitido pela migration 012; as assertions de integridade originais foram preservadas.
- `npm test -- --test-concurrency=1`, com os testes MariaDB ativados na base descartável: 143 testes, 143 aprovados, 0 falhas, 0 ignorados.
- `node --check` nos ficheiros JavaScript alterados e `git diff --check`: aprovados.

### Decisão pendente

A política impede escrita genérica de definições de avaliação para todos os perfis, embora a mensagem do middleware diga que só o operador pode geri-las. Não foi criada nem alterada uma permissão nesta tarefa; confirmar se a criação/edição deve ser oferecida ao operador por rota própria.

## Validação do módulo financeiro

- Migrations 001–013 aplicadas em bases MariaDB temporárias separadas; a migration 013 também foi exercitada após criar uma inscrição confirmada com o esquema legado 001–012. O backfill resultou em preço explícito `0,00 Kz`, uma prestação e marcador `is_migration_backfill`, sem apresentar esse valor como histórico confirmado.
- Testes HTTP verificaram permissões de admin, operador e formador; herança e isolamento de preços; snapshots e limites; congelamento; pagamentos parciais/sucessivos; repetição concorrente idempotente; conflito de sobrealocação sem saldo inconsistente; reversão; recibo sem pagamento duplicado; relatórios PDF/XLSX e filtros de período.
- Testes de concorrência da lista de espera e testes de integridade MariaDB também passaram. A remoção de inscrições sem pagamentos preserva a compatibilidade das operações académicas, enquanto pagamentos impedem a eliminação do respetivo plano.
- `npm test -- --test-concurrency=1`: 151 testes, 151 aprovados, 0 falhas, 0 ignorados. A base descartável foi verificada como distinta da base configurada da aplicação; não foram executados seeds.
- `node --check` nos ficheiros JavaScript alterados e `git diff --check`: aprovados.
- `npm audit --omit=dev` reportou 7 vulnerabilidades moderadas transitivas no caminho do ExcelJS (incluindo `archiver`, `glob` e `uuid`); nenhuma crítica ou alta. A atualização sugerida pelo audit exige downgrade major do ExcelJS e não foi aplicada sem validação de compatibilidade.

## Fecho funcional da entrega — 2026-12-07

Esta validação atualiza os estados e resultados de teste anteriores deste documento. A instância MariaDB usada foi inicializada num diretório temporário, ligada apenas a `127.0.0.1:33317` e removida no fim. A base e o nome sentinela da aplicação eram distintos; não foram lidos valores de `.env`, usadas seeds, executadas migrations na base habitual ou alterados dados de produção.

| Módulo | Estado verificado | Evidência desta execução |
|---|---|---|
| Autenticação e autorização | Funcional | Login, sessão, CSRF, invalidação e separação admin/operador/formador na integração; login admin e operador no browser. |
| Cursos e módulos | Funcional | CRUD e validação na integração; criação de curso/módulo pela UI e leitura posterior do currículo na mesma base. |
| Formadores | Funcional | CRUD, associação de conta e escopo/autorização cobertos pela integração HTTP. |
| Turmas e inscrições | Funcional | CRUD, capacidade, estados, snapshots e confirmação testados contra MariaDB. |
| Lista de espera | Funcional | FIFO, reserva, histórico e confirmação concorrente testados contra MariaDB. |
| Horários e sessões | Funcional | Salas, horários, geração e proteção de conflitos e concorrência cobertos pelos testes de integração e unitários. |
| Presenças | Funcional | Validação de sessão, escrita e guardrails académicos cobertos pela suite; sem fluxo institucional de contestação/correção implementado. |
| Avaliações e resultados | Funcional | Pautas, submissão, publicação, correção autorizada, validação de escala e histórico cobertos pela suite. Médias/pesos não são inferidos. |
| Gestão financeira | Funcional para novos planos | Preços/snapshots, limites, congelamento, pagamentos idempotentes e concorrentes, reversão, recibo e autorização verificados em MariaDB; pagamento e recibo também executados pela UI. |
| Dashboard | Funcional | Resumo e ocupação consultados via integração e exibidos no browser com dados persistidos. |
| Relatórios e exportações | Funcional | Filtros e permissões testados; PDF e XLSX responderam HTTP 200 na sessão autenticada, com MIME e assinaturas de ficheiro válidos. |
| Interface e API | Funcional nos fluxos principais testados | UI servida pela aplicação; formulários de utilizadores, cursos/módulos e financeiro comunicaram com a API e persistiram na base descartável. |

### Limitações seguras mantidas

- Planos históricos sem preço conhecido continuam sem total ou dívida apresentada e são omitidos dos relatórios até confirmação institucional.
- A regularização histórica exige a concessão explícita `financial.backfill.regularize`; não existe concessão automática por perfil nem interface de concessão. Sem decisão sobre quem a concede, a regularização permanece bloqueada.
- Não existem datas de vencimento nem alocação automática de pagamentos; o operador distribui cada pagamento explicitamente. Não se classificam prestações como vencidas.
- Permanecem pendentes as decisões académicas documentadas sobre médias/ponderações, interpretação da nota mínima final por módulo e conflitos de agenda de turma/formador. Certificados e contestação de presenças não estão implementados.

### Verificação executada

- `npm test` contra MariaDB descartável migrada 001–014: 152 testes, 152 aprovados, zero falhas e zero ignorados. Incluiu autenticação/permissões, CRUD, fluxos académicos/financeiros, lista de espera e exports PDF/XLSX.
- Smoke test browser: login, dashboard, criação de curso/módulo, consulta curricular, pagamento parcial de 1,00 Kz e emissão de recibo; saldo atualizado de 1.560,00 para 1.559,00 Kz.
- PDF: HTTP 200, `application/pdf`, 2.106 bytes e assinatura `%PDF`. XLSX: HTTP 200, MIME OOXML e assinatura ZIP `PK`.
- `node --check` em todos os JavaScript alterados no worktree e `git diff --check`: aprovados.
- Não foi identificado bloqueador P0/P1 reproduzível nesta validação. Não foram alterados ficheiros de aplicação; esta adenda regista os resultados atuais sem reescrever o histórico.
