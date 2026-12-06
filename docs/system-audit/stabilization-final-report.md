# ESTAGE - Relatório Final da Auditoria de Estabilização

As secções 1–10 abaixo preservam os resultados da execução anterior. Os resultados novos desta retoma estão separados na adenda datada de 2026-12-01.

## 1. Perfis autenticados

- Não foi possível autenticar administrador, operador ou formador no browser nesta execução.
- O login exigiria a palavra-passe comum fornecida pelo utilizador, mas o valor não estava disponível de forma segura nos ficheiros de recuperação e não foi impresso nem adivinhado.
- A página real de login respondeu e foi aberta no browser em `127.0.0.1:3104`.

## 2. Páginas efetivamente testadas

- Login: página real aberta e alcançada.
- Todos os outros módulos ficam sem validação browser nesta execução.
- Acesso direto à API: testes anteriores nesta conversa confirmaram ao formador acesso a Turmas, Formandos, Presenças, Avaliações e Resultados; e 403 em Cursos e Utilizadores.

## 3. CRUD e testes automatizados

- Teste integral `npm test`: 106 passaram, 0 falharam, 2 ignorados.
- Integração HTTP em MariaDB descartável:
  - Currículo, criação/atualização/reordenação e isolamento: aprovado.
  - Invalidação de sessão por alteração de papel: aprovado.
  - Corrida na remoção de atribuição de formador: aprovado.
  - CRUD completo: não concluído por gaps de fixture em schema vazio.
- Integridade da base: aprovado em 1/1 numa cópia descartável.

## 4. Autorização por perfil

- Não autenticado: `/api/auth/me` devolveu 401 no servidor de auditoria.
- Formador: autorização por API parcialmente confirmada em sessões anteriores.
- Administrador e operador: não autenticados no browser nesta execução.
- A autorização backend continua parcialmente coberta pelos testes HTTP executados, mas não foi integralmente validada nesta execução.

## 5. Isolamento entre formadores

- Não validado no browser por falta de credencial e de uma segunda sessão de formador.
- A corrida de remoção de atribuição do formador passou no clone HTTP descartável.

## 6. Erros encontrados

1. A primeira cópia de integração continha dados reais e foi rejeitada pela suite que exige schema vazio.
2. A fixture HTTP usava uma turma com início fixo já vencido; corrigida para amanhã em `Africa/Luanda`.
3. A fixture tentou cancelar e depois reativar uma inscrição, mas o backend proíbe a transição `cancelled -> enrolled`; fixture corrigida.
4. Login de teste excedia o limite por IP da aplicação; o harness passou a usar IPs diferentes via proxy de teste.
5. Schema vazio não continha tipos de avaliação; foi adicionada criação test-only no fixture.
6. O caso de sobreescala continuou a depender de configuração de nota máxima não carregada no schema vazio.

Nenhum destes erros exigiu alteração da aplicação.

## 7. Problemas corrigidos e ficheiros modificados

- [public/app.js](/home/leal/Projectos/estage/public/app.js): correções anteriores de overflow/lifecycle.
- [test/backend.integration.test.js](/home/leal/Projectos/estage/test/backend.integration.test.js): datas dinâmicas, transição válida, isolamento de login por IP e fallback de tipo de avaliação.
- [docs/system-audit/stabilization-tracker.md](/home/leal/Projectos/estage/docs/system-audit/stabilization-tracker.md): estado actualizado.

## 8. Funcionalidades sem validação

- Login/logout admin, operador e formador no browser.
- CRUD visual dos módulos.
- SearchableSelect em formulários reais.
- Datas hoje/amanhã/passado no browser.
- Arquivamento/restauro.
- Presenças e pautas completas.
- Isolamento real entre dois formadores.
- Permissões completas de todos os perfis no browser.

## 9. Integração e migração

- Não foram executadas migrações ou seeds na base habitual.
- Toda escrita de auditoria ocorreu em bases MariaDB privadas/recovery ou clones vazios.
- Migration 001 não foi modificada nesta sessão.

## 10. Integridade da base habitual

- Foram usadas leitura, dump consistente e uma cópia/restauração privada.
- Não foram alterados dados, credenciais, passwords ou schema da base habitual.
- O servidor de aplicação habitual não foi utilizado para escrita de auditoria.

## Adenda — auditoria de consistência e retoma (2026-12-01)

Esta adenda regista apenas resultados verificados nesta retoma. A auditoria funcional/browser maior permanece **EM EXECUÇÃO**.

### Estado Git inicial e final

- Inicial: branch `master`; 39 ficheiros rastreados modificados; 45 entradas `??` no `git status`; `git ls-files --others --exclude-standard` listou 966 ficheiros não rastreados; nenhum ficheiro rastreado eliminado.
- Final: mesmos totais e nenhuma eliminação. `git diff --check` passou.
- O diff rastreado passou de 39 ficheiros, 7.243 inserções/612 remoções, para 39 ficheiros, 7.259 inserções/615 remoções.
- Alterações feitas nesta retoma: [test/backend.integration.test.js](../../test/backend.integration.test.js), [stabilization-tracker.md](./stabilization-tracker.md) e este relatório. Os três já existiam no worktree no início (o teste estava modificado e os documentos estavam não rastreados); os outros ficheiros foram preservados.
- As alterações preexistentes em `src/`, `public/`, documentação e migrations/seeds não rastreadas não foram revistas como auditoria geral nem alteradas nesta retoma. Diretórios `.mariadb-etapa11-*`, `.phase5-*` e `.release-candidate-*` também foram preservados por terem origem preexistente.

### Verificações das fixtures

| Verificação | Estado | Evidência desta retoma |
|---|---|---|
| Datas dinâmicas | CORRIGIDO E VALIDADO | Datas de criação de turma derivam da data em `Africa/Luanda`; fim e aula futura derivam do início. A sequência inválida usa duas datas futuras em ordem invertida. O teste HTTP passou. Timestamps restantes são históricos/de atribuição ou não têm validação relativa à data corrente; inserts SQL diretos mantêm somente a ordem início/fim. |
| Transições de inscrição | CORRIGIDO E VALIDADO | A transição permitida `enrolled -> cancelled` é exercitada numa inscrição separada; a inscrição principal permanece `enrolled` e aparece no livro de notas. A suite passou. Nenhuma regra do backend foi alterada. |
| Rate limiting | CORRIGIDO E VALIDADO | Logins do harness usam IPs sequenciais distintos via `X-Forwarded-For`; `trustedProxyHops: 1` é passado apenas às instâncias de app criadas no teste. Nenhuma configuração/limite de produção foi alterada. |
| Tipos de avaliação | CORRIGIDO E VALIDADO | Em DB migrada com os quatro tipos de referência, suite passou. Numa segunda DB descartável migrada, removi as linhas de `assessment_types` e o fallback do teste criou um tipo; a suite passou e a consulta posterior confirmou uma linha criada. Repetido após reconstrução limpa, não na mesma DB persistida. |
| Sobreescala | CORRIGIDO E VALIDADO | Migration 007 insere `academic_settings` id=1 com máximo 20.00. A fixture agora confirma esse pré-requisito antes do teste; máximo 21 é rejeitado. A tentativa anterior que aceitou 21 usou um schema-only dump sem dados de inicialização, não uma instalação migrada. Sem linha de configuração, o serviço atualmente não aplica esse limite; não houve mudança na aplicação. |

### Testes executados

- Primeira execução direcionada, em DB limpa e migrada: três subtestes passaram; `all ten modules...` falhou porque o livro de notas retornou zero formandos ativos. Causa: a fixture cancelava a única inscrição antes dos fluxos académicos. Corrigi somente a fixture.
- `node --test test/backend.integration.test.js`, DB nova com nove migrations: 5 testes reportados, 5 passaram, 0 falharam.
- Repetição direcionada, DB nova com nove migrations mas sem tipos de avaliação: 5 reportados, 5 passaram, 0 falharam; fallback confirmado por consulta.
- `node --test test/database-integrity.test.js` contra DB descartável migrada: 1 passou, 0 falhou.
- `npm test`: 108 testes, 106 passaram, 0 falharam, 2 ignorados. A suite completa, sem `TEST_DB_*`, ignorou os testes de integração configuráveis; estes foram executados separadamente contra a DB isolada.
- `node --check test/backend.integration.test.js` e `git diff --check`: passaram. `git ls-files --deleted`: vazio.
- Uma etapa auxiliar de confirmação do fallback terminou com `TypeError` ao ler stdout que estava intencionalmente configurado como ignorado; a execução da suite passou e uma consulta SQL direta posterior confirmou a linha de fallback e o setting 20.00.

### Processos, temporários e base habitual

- No início, não havia listeners nas portas 3101, 3102, 3103, 3104, 33317 ou 33488. Os caminhos históricos `/tmp/estage-stabilization*` não existiam.
- Para os testes, criei o MariaDB privado em 127.0.0.1:33489. O PID 428221, comando, datadir e socket foram confirmados como pertencentes ao diretório criado nesta retoma. O daemon foi encerrado graciosamente; processo e porta foram confirmados inativos; apenas `/tmp/estage-consistency-20261201` foi removido.
- Permanece ativo um processo `mariadbd` PID 661 na porta 3306, utilizador `mysql`; diretório de trabalho não confirmado. Não foi parado nem usado pelos testes. O PID 691987 registado em `.phase5-account-validation-20261121.pid` não está ativo. Os ficheiros/diretórios preexistentes de auditorias anteriores não foram apagados.
- `estage_dev` não recebeu conexões de teste, migrations, seeds ou operações de escrita nesta retoma. Todas as escritas dos testes ocorreram no MariaDB privado na porta 33489, posteriormente removido. A execução normal de `npm test` ignorou a integração por falta de `TEST_DB_*`.

### Pendências

- E-02 continua em execução: a instância histórica que continha cópia consistente da base habitual já não existe; a instância desta retoma era um DB limpo migrado, não clone de dados.
- E-04 está bloqueado para recursos preexistentes sem propriedade confirmada; foram preservados.
- A auditoria browser, os perfis e os fluxos visuais não foram retomados, conforme o escopo desta missão.
- Próxima etapa recomendada: confirmar a propriedade/necessidade dos recursos preexistentes sem removê-los e, numa fase posterior explicitamente autorizada, provisionar uma nova cópia descartável consistente antes de retomar testes browser. A missão global não está concluída.

## Continuação — pesquisa remota de seleções (2026-12-01)

### Implementação verificada

- [public/searchable-select.js](../../public/searchable-select.js): pesquisa remota com debounce de 250 ms, proteção contra respostas obsoletas, estado de carregamento, estado vazio, estado de erro com repetição e preservação da seleção/ID.
- [public/app.js](../../public/app.js): pesquisa remota limitada a relações de grande volume; pedidos usam `limit: 100`, pesquisa, `active_only: true` e `offset: 0`.
- [src/repositories/resource.repository.js](../../src/repositories/resource.repository.js): pesquisa parametrizada de nomes completos de formandos/formadores e de inscrições por nome de formando, turma ou curso.
- [public/styles.css](../../public/styles.css): estado visual do botão de repetição dentro do estado de erro.
- [test/frontend-navigation.test.js](../../test/frontend-navigation.test.js) e [test/resource-deletion.test.js](../../test/resource-deletion.test.js): regressões estáticas e unitárias da pesquisa remota.

### Evidência executada

- `node --test test/resource-deletion.test.js test/frontend-navigation.test.js`: 30/30 passaram.
- `npm test`: 113 testes executados, 111 aprovados, 0 falhados e 2 ignorados.
- Num clone MariaDB isolado já removido: 1.110 correspondências sintéticas foram confirmadas no endpoint de repositório de formandos.
- Um registo no offset 999 foi encontrado por nome completo.
- Escala por repositório: 10 resultados em 3,2 ms/1 pedido; 100 em 3,7 ms/1 pedido; 1.000 em 36,9 ms/10 pedidos.
- A collation `utf8mb4_unicode_ci` confirmou pesquisa insensível a maiúsculas/minúsculas e à ausência de acentos.
- Nenhuma migration ou seed foi executada nesta continuação e nenhuma escrita foi feita na base habitual.

### Estado da validação browser

- Uma página browser real foi aberta em `127.0.0.1:3107` exclusivamente ligada ao clone MariaDB isolado em `127.0.0.1:33492`.
- Login manual como administrador confirmado; dashboard, cursos, turmas, inscrições, formadores, formandos e atribuições foram abertos.
- Pesquisa remota aprovada no browser: curso por `gestao` sem acento encontrou “Fundamentos de Gestão de Projetos”; Enter selecionou; `zzz inexistente` mostrou estado vazio; Escape fechou; clique fora fechou; o modal permaneceu visível sem corte.
- Formando `messi`, turma `turma bc` e formador `rui` foram encontrados por pesquisa remota e selecionados por Enter.
- Tentativa duplicada Lionel Messi/turma BC: HTTP 409, mensagem “Já existe um registo com estes dados.”, valores preservados no modal.
- Logout redirecionou para `#/login`; `/api/auth/me` devolveu HTTP 401.
- Rato em lista remota, scroll em volume elevado, estado de erro/repetição induzido e isolamento entre formadores ainda não tiveram evidência suficiente nesta execução.

### Recursos temporários

- Processo da aplicação de auditoria PID 531127 em `127.0.0.1:3106` confirmado e encerrado.
- MariaDB do clone PID 510530 em `127.0.0.1:33491` confirmado e encerrado.
- Diretório criado para esta auditoria `/tmp/estage-functional-audit-20261201-7G01Bu` removido após a verificação.
- Portas 3106 e 33491 ficaram sem listener.
- Recursos preexistentes e a base habitual não foram removidos ou alterados.

## Continuação E2E — operador e formadores (2026-12-01)

### Ambiente e preservação

- Snapshot atualizado de `estage_dev` restaurado numa instância MariaDB
  descartável em `127.0.0.1:33493`; aplicação em `127.0.0.1:3108`.
  A identidade `estage_dev` e a porta 33493 foram confirmadas por SQL antes
  dos testes. Nenhuma migration/seed foi executada. As credenciais foram
  introduzidas apenas pelo utilizador no browser e não são registadas aqui.
- As alterações temporárias de dados, incluindo o curso/módulo do operador e
  a submissão de uma pauta do trainer 900002, ocorreram apenas no clone.
  Nenhuma conta de formador foi criada, editada ou eliminada.

### Matriz de funcionalidades

| Perfil/fluxo | Estado | Tipo de evidência e observação |
|---|---|---|
| Operador — dashboard | APROVADO COM OBSERVAÇÕES | UI aberta e contadores consultados; não equivale a CRUD completo. |
| Operador — cursos e módulos | APROVADO COM OBSERVAÇÕES | Curso temporário criado, consultado e editado no clone; módulos visitados. |
| Operador — turmas | APROVADO COM OBSERVAÇÕES | Turma temporária criada, editada e eliminada; GET posterior confirmou ausência. |
| Operador — formadores, formandos, inscrições e atribuições | APROVADO COM OBSERVAÇÕES | Páginas e APIs consultadas; não foi feito CRUD integral de cada entidade nesta fase. |
| Operador — presenças e avaliações | APROVADO COM OBSERVAÇÕES | Endpoints consultados; POST não autorizado de presenças devolveu 403. Fluxos completos de publicação/correção pendentes. |
| Operador — relatórios e certificados | NÃO TESTADO | Sem evidência suficiente nesta fase. |
| Formadores — dashboard, turmas, formandos, inscrições | APROVADO COM OBSERVAÇÕES | As páginas abriram e os dados de lista/API ficaram limitados à turma atribuída. |
| Formadores — horários/sessões e módulos | APROVADO COM OBSERVAÇÕES | Sessões visíveis em Presenças; o endpoint de módulos devolveu 200 para trainers 900001/900002. Para 900003, a conclusão mostrou “Sem plano curricular”; endpoint não consultado. Não existe página de horários exposta na navegação do perfil. |
| Formadores — presenças | APROVADO COM OBSERVAÇÕES | Pauta aberta em UI. PUT para sessão futura devolveu 409 `SESSION_NOT_STARTED`; uma contagem/estado pré-existente foi comparada e permaneceu igual. Presença positiva após sessão terminada NÃO TESTADO. |
| Formadores — avaliação antes/depois de submissão | APROVADO | Trainer 900002 alterou uma nota em rascunho e submeteu; toast de sucesso, estado/valor confirmados na BD descartável. Tentativa de re-submissão com valor diferente devolveu 409 `GRADEBOOK_SUBMITTED`, sem alteração posterior. |
| Formadores — bloqueio após publicação | APROVADO COM OBSERVAÇÕES | Pauta submetida e publicada do trainer 900003 ficou desativada na UI. Escrita direta API no caso publicado NÃO TESTADO. |
| Formadores — pedido de correção | NÃO TESTADO | Formulário de pedido aberto e cancelado; pedido não foi submetido nem resolvido. |
| Formadores — conclusão | APROVADO COM OBSERVAÇÕES | Consulta mostrou “Requisitos pendentes” e “Sem plano curricular”; conclusão efetiva não foi tentada. |
| Isolamento entre 900003 e 900001 | APROVADO | Leitura direta alheia: 404; endpoints académicos de leitura e escritas de presenças/pauta: 403. Evidência bidirecional abaixo. |
| Isolamento envolvendo 900002 | APROVADO COM OBSERVAÇÕES | Recursos próprios validados. Trainer 900003 recebeu 404/403 ao tentar aceder ao escopo 900002; cruzamento completo bidirecional entre 900002 e os outros dois NÃO TESTADO. |
| Logout dos três formadores e do operador | APROVADO | Após cada logout, browser em `#/login` e GET `/api/auth/me` devolveu 401. |

### Isolamento entre formadores — evidência API e BD

Perfis internos do clone: user 4/trainer 900003; user 7/trainer 900001;
user 8/trainer 900002. Não se incluem emails nem credenciais.

| Sentido | Tentativa | Resultado |
|---|---|---|
| 900003 → 900001/900002 | GET direto de classes, inscrições, aulas, avaliações e resultados fora do escopo | HTTP 404 `NOT_FOUND`. |
| 900003 → 900001/900002 | GET académico de módulos/pautas e PUT de presenças/POST de submissão de pauta alheios | HTTP 403 `FORBIDDEN`. |
| 900001 → 900003 | GET direto de classe 900003, inscrição 900004, aula 900003 e avaliação 900003 | HTTP 404 `NOT_FOUND`. |
| 900001 → 900003 | GET de módulos, pauta de sessão, pauta de avaliação e conclusão; PUT de presenças e POST de submissão de pauta | HTTP 403 `FORBIDDEN`. |
| Verificação de integridade após as escritas negadas | Registos de presença e contagens/estados de resultados consultados antes/depois no clone | Sem alteração observada. |

Nota de evidência: também foi tentado GET `/api/results/900004` e recebeu 404,
mas não foi confirmada a identidade desse valor como ID de resultado. Esse
pedido não é contado como prova de isolamento de resultados.

### Workflows académicos e dados

- Trainer 900003 abriu uma pauta com resultados em estados submetido e
  publicado; os campos estavam desativados e a interface explicou o bloqueio.
  O pedido de correção foi apenas aberto e cancelado.
- Trainer 900002 viu uma pauta em rascunho, alterou a nota de 82 para 83 e
  submeteu pela UI. A mensagem foi “Pauta submetida: 1 notas.”. A leitura SQL
  do clone confirmou estado `submitted` e score 83. Uma tentativa de reenvio
  via API com outro score recebeu HTTP 409 `GRADEBOOK_SUBMITTED`; a verificação
  posterior confirmou que estado e score continuaram iguais.
- PUT de presenças antes de sessões futuras recebeu HTTP 409
  `SESSION_NOT_STARTED`. No caso do lesson 900002, o estado existente continuou
  `present`; no lesson 900003, continuou sem registos. Não foi testado um
  registo de presença bem-sucedido após a sessão.
- Em pautas de avaliações, módulo/tipo são exibidos como “—” em registos onde
  não foi apresentada associação. A conclusão de uma turma do trainer 900003
  indicou “Sem plano curricular”. Os dados observados não permitem decidir se
  é falta de configuração do clone ou defeito de associação; não se alteraram
  regras nem dados para esconder a observação.

### Problemas UI/UX observados

- Reproduzida duplicação visual da opção de presença “Justificada”: os estados
  `excused` e `justified` são apresentados com o mesmo rótulo. O modelo
  documenta `excused`, mas não explica a distinção funcional de `justified`;
  alteração adiada até esclarecimento de negócio.
- Pesquisa/paginação foram apenas observadas nas páginas com os dados do clone;
  esta fase não repetiu o teste de escala de 10/100/1.000, já documentado na
  adenda de pesquisa remota.
- Uma captura do browser mostra a pauta submetida desativada com a mensagem de
  bloqueio. Não foi feita revisão geral de acessibilidade nesta fase.

### Encerramento e estado geral

- As sessões dos perfis terminaram com HTTP 401 em `/api/auth/me`.
- A instância de aplicação e o MariaDB descartável desta fase foram encerrados;
  o diretório criado para o clone e o apontador temporário foram removidos.
  Portas 3108/33493 verificadas sem listeners. A base habitual não recebeu
  escritas; foi usada exclusivamente a cópia isolada.
- Não houve alterações de código nesta fase. A auditoria global continua
  **EM EXECUÇÃO**: publicação de pauta por operador, bloqueio API após
  publicação, correções de pauta ponta a ponta, presença após sessão, resolução
  de conflitos de horários, relatórios/certificados, CRUD/arquivo completos e
  revisão UI/UX integral ainda carecem de evidência.

## Adenda — reconciliação e fluxos pendentes (2026-12-01)

Esta adenda prevalece sobre estados contraditórios das secções históricas,
sem os apagar. A auditoria global continua **EM EXECUÇÃO**.

### Preparação, migrations e testes automatizados

| Fluxo | Perfil/ambiente | Esperado | Observado e evidência | Problema/gravidade | Correção/estado |
|---|---|---|---|---|---|
| Migração de instalação nova | MariaDB descartável | Aplicar todas as migrations | Schema vazio aplicado de 001 a 009 sem erro | Nenhum observado | APROVADO |
| Upgrade de instalação existente | Snapshot descartável `estage_dev`, porta 33513 | Aplicar a migration pendente sem alterar migrations antigas | Ledger tinha 001–008; `npm run db:migrate` aplicou 009. SHA-256 local de 001 coincide com o checksum registado. A migration 001 não foi alterada nesta execução | O sucesso do DDL não prova sozinho a operação de todos os objetos restaurados | APROVADO COM OBSERVAÇÕES |
| Suite oficial | `npm test`, `TEST_DB_*` numa DB separada e descartável | Executar testes unitários e HTTP sem ignorados | 121 testes, 121 aprovados, 0 falhados, 0 ignorados. Uma execução anterior usou `DB_NAME` igual a `TEST_DB_NAME` e foi corretamente ignorada pelo guard; a execução válida separou os nomes | Nenhum após corrigir a configuração do teste | APROVADO |
| Identidade e isolamento de dados | Clone snapshot e schema de teste no MariaDB da porta 33513 | Nenhuma escrita em `estage_dev` habitual | Todas as conexões e migrations desta retoma foram guardadas por consulta `SELECT DATABASE(), @@port`; alvo foi a instância descartável 33513. A porta habitual 3306 não foi usada para escrita | Não foi feita comparação de logs de escrita da instância habitual | APROVADO COM OBSERVAÇÕES |

### Pontuação 83, presença e plano curricular

| Fluxo | Perfil | Esperado | Observado e evidência | Problema/gravidade | Correção/estado |
|---|---|---|---|---|---|
| Nota 83 e limites | Formador/API/BD | Usar o máximo configurado para a avaliação, não presumir escala 20 | No clone, avaliação 900002 tem `max_score=100`; resultado 83 está `published`. `academic_settings.default_assessment_max_score=20`. A validação de resultados e a publicação comparam com `assessments.max_score`; a execução E2E anterior submeteu 83 e rejeitou 101 | `assessment_type_id` está NULL, pelo que o tipo nominal da avaliação não pode ser identificado a partir deste registo; o payload/status HTTP exatos da submissão 83 não ficaram preservados no relatório histórico | APROVADO COM OBSERVAÇÕES; sem alteração de escala ou histórico |
| Estados de presença | Formador/UI/serviço | Estados diferentes devem ter significado e cálculo coerentes | `excused` já existe em 001; 007 acrescenta `justified`. São códigos distintos, mas ambos aparecem como “Justificada”. A folha permite ambos; o cálculo de assiduidade só conta `present` e `late`, portanto ambos ficam fora de `attended` e entram no valor calculado como não-presença | Distinção de negócio não documentada; potencial impacto médio nos totais | APROVADO COM OBSERVAÇÕES; não renomeado nem removido sem decisão de negócio |
| Plano curricular | Formador 900003/BD | Distinguir dados inexistentes de falha de autorização/consulta | A turma 900003 pertence ao curso 900003, tem 1 formador atribuído e 0 módulos em `course_modules`; a UI mostrou “Sem plano curricular” | O clone não contém plano para esse curso; a leitura autenticada desse endpoint não foi repetida nesta reconciliação | APROVADO COM OBSERVAÇÕES; problema de configuração de dados confirmado |

### Isolamento, presenças e pautas

| Fluxo | Perfil | Esperado | Observado e evidência | Problema/gravidade | Correção/estado |
|---|---|---|---|---|---|
| Isolamento 900003 ↔ 900001 | Dois formadores/API | Leituras fora do âmbito 404; endpoints académicos e escritas recusados | O relatório E2E anterior regista 404 em leituras de turma/inscrição/aula/avaliação/resultado e 403 em endpoints académicos/escritas nas duas direções; contagens consultadas permaneceram iguais | Nenhum acesso indevido documentado | APROVADO |
| Isolamento envolvendo 900002 | Três formadores/API | Evidência por direção, com recursos exclusivos de cada perfil | O histórico prova tentativas 900003→900002; não prova 900001↔900002 nem 900002→900003. O snapshot atual atribui classes 900002 e 900006 simultaneamente a 900002 e 900003; não existe classe exclusiva atual para 900002 | Matriz completa A↔B↔C não pode ser certificada com a evidência arquivada/dados atuais | NÃO TESTADO para direções em falta; requer recurso exclusivo de teste no clone |
| Presença, correção e fecho | Formador 900002 e operador/API/UI | Permitir registo em sessão terminada; fechar e tornar leitura apenas | No clone, presença foi gravada como `late`, corrigida antes do fecho; operador fechou a sessão. O resumo mostrou 1 sessão, 100%. Após fecho, UI ficou só de leitura e a API recusou escrita com 409 `LESSON_CLOSED` | Não existe workflow separado de contestação identificado nas rotas | APROVADO COM OBSERVAÇÕES |
| Submissão, publicação e correção excecional | Formadores e operador/API/BD | Bloquear ressubmissão/edição após publicação; manter histórico de correção | Nota 83 foi submetida/publicada; ressubmissão recebeu 409 `GRADEBOOK_SUBMITTED`; edição de publicada recebeu 409 `GRADEBOOK_LOCKED`. Correção do resultado 6 foi aprovada pelo operador (14→15); histórico e estado publicado confirmados no clone | Um pedido POST de submissão no clone também registou `ER_NO_SUCH_USER` para um definer antigo. A conta já aparecia presente numa consulta posterior; a chamada não foi repetida após essa observação | APROVADO COM OBSERVAÇÕES; verificar/restaurar definers na preparação do clone antes de nova execução |

### Horários, CRUD, arquivo e exportações

| Fluxo | Perfil | Esperado | Observado e evidência | Problema/gravidade | Correção/estado |
|---|---|---|---|---|---|
| Conflito de horário na criação | Operador/API | Recusar sobreposição de turma, formador ou sala | A auditoria reproduziu três POSTs aceites com HTTP 201 antes da correção. A nova guarda devolve HTTP 409 com códigos específicos; regressões HTTP para os três conflitos passaram na suite | Falha reproduzível de integridade, gravidade média | CORRIGIDO E APROVADO nos cenários sequenciais |
| Conflito de horário na edição | Operador/API | Recusar PATCH que cria colisão sem alterar o registo | Regressões HTTP para colisão de turma, formador e sala devolvem 409; GET posterior confirma os valores originais | Concorrência simultânea entre pedidos não foi testada e não é serializada por lock de base de dados | APROVADO COM OBSERVAÇÕES |
| Recorrência de horários | Operador/UI/API | Criar sessões recorrentes se suportado | Formulário e API modelam sessões individuais; não foi encontrado controlo ou endpoint de recorrência | Funcionalidade ausente | NÃO IMPLEMENTADO |
| CRUD e dependências | API/testes | CRUD permitido; bloquear eliminações que apaguem histórico | A integração oficial cobre create/read/update/delete dos módulos; testes de exclusão verificam conflitos, preservação de dependências e rollback de transferências | CRUD visual completo e validação visual de cada módulo não repetidos | APROVADO COM OBSERVAÇÕES |
| Arquivo/restauro | Operador/API/UI | Arquivar apenas entidades suportadas, consultar histórico e restaurar se permitido | Migration 009 fornece `is_active` para cursos/pessoas e `is_archived` para turmas; testes cobrem bloqueio de novas relações. A UI oferece ações de arquivar/restaurar para cursos/turmas e ativar/desativar pessoas | Consulta de arquivo, detalhe/histórico e restauro ponta a ponta não testados; pessoas não são tratadas como arquiváveis | NÃO TESTADO |
| Certificados e PDF/XLSX | Operador/UI/API | Gerar e descarregar ficheiros se implementado | Inspeção de README, rotas, controllers e frontend não encontrou geração/download de certificados PDF nem exportação geral PDF/XLSX. Existe relatório de conclusão, sem fluxo de exportação comprovado | Funcionalidade solicitada não implementada | NÃO IMPLEMENTADO |

### Observação sobre restauração do clone e estado UI/UX

- Uma chamada `POST /api/academic/assessments/:id/submit` devolveu
  `ER_NO_SUCH_USER` por um definer referenciado em triggers/procedures do
  snapshot. A consulta posterior confirmou a presença da conta no MariaDB
  descartável, mas a chamada não foi repetida. Isto é evidência de configuração
  de restauração a confirmar, não prova de erro na regra de notas nem de
  incompatibilidade da migration 009. Solução segura: restaurar os utilizadores
  SQL necessários com privilégios limitados ao schema descartável, ou
  normalizar os definers no processo de dump/restauro; nunca conceder
  privilégios globais nem alterar a base habitual.
- O browser foi deixado em `#/login`; `/api/auth/me` devolveu 401. A aplicação
  foi terminada. Esta reconciliação não repetiu uma revisão visual integral.
  SearchableSelect, ecrãs de operador/formadores e bloqueios de pauta têm
  evidência histórica, mas acessibilidade, animações, arquivo visual e todos os
  fluxos CRUD continuam sem revisão global. As skills `apple-design` e
  `review-animations` não estavam disponíveis nesta sessão.
- Não foi alterada escala, histórico académico, conta criada pelo utilizador,
  seed ou migration 001. Nenhuma escrita foi dirigida à instância habitual;
  não houve commit.

### Pendências que impedem declarar o sistema pronto

1. Repetir e arquivar a matriz API A↔B↔C com recursos exclusivos, em especial
   900002→900003 e 900001↔900002.
2. Repetir a submissão no clone após confirmar a configuração dos definers.
3. Decidir/documentar a semântica de `excused` versus `justified` e confirmar
   como presenças justificadas devem afetar a assiduidade.
4. Testar UI, arquivo, consulta de histórico e restauro de ponta a ponta.
5. Confirmar se recorrência, certificados PDF e exportações PDF/XLSX fazem
   parte do âmbito; atualmente não foram encontrados implementados.
6. Completar a revisão UI/UX e testar colisões sob pedidos concorrentes.
