# ESTAGE — Stabilization tracker

**Início:** 2026-11-30

**Estado global:** EM EXECUÇÃO

**Regra:** APROVADO exige execução e evidência; PENDENTE não foi executado;
FALHOU regista uma falha observada; BLOQUEADO identifica dependência externa
e as tentativas feitas; NÃO APLICÁVEL exige justificação.

## Progresso

| ID | Etapa | Tarefa | Estado | Evidência | Ficheiros envolvidos |
|---|---|---|---|---|---|
| I-01 | Inventário | Inspecionar estado Git e preservar alterações preexistentes | APROVADO | `git status --short --branch`: branch `master`, muitas alterações modificadas e não rastreadas; nenhuma foi revertida | Worktree |
| I-02 | Inventário | Inventariar estrutura, documentação e testes existentes | APROVADO | Estrutura de `src/`, `public/`, `test/`, migrations, seeds e relatório existente inventariados | `docs/`, `src/`, `public/`, `test/`, `database/` |
| I-03 | Inventário | Rever rotas, controllers, services, repositories, middleware, validações e configuração | PENDENTE | — | `src/` |
| I-04 | Inventário | Rever migrations, seeds, dependências e compatibilidade de schema | APROVADO COM OBSERVAÇÕES | Instalação limpa aplicou 001–009; o snapshot isolado, que tinha 001–008, aplicou 009. O checksum de 001 coincide com o ledger. Uma chamada API no clone reportou um definer ausente; compatibilidade operacional do clone requer nova confirmação | `database/`, `package.json`, `package-lock.json` |
| I-05 | Inventário | Rever frontend, SearchableSelect, CSS, navegação e rendering | PENDENTE | — | `public/` |
| I-06 | Inventário | Classificar bugs conhecidos, suspeitas, incompletudes, limitações de schema e melhorias | PENDENTE | — | Este tracker; relatório final |
| E-01 | Ambiente | Identificar base habitual sem revelar configuração confidencial | APROVADO | Configuração carregada pelo runtime, sem revelar valores; consulta apenas de leitura confirmou `estage_dev`, 21 tabelas e MariaDB 11.8.9 | `src/config/env.js`, ambiente |
| E-02 | Ambiente | Verificar/criar instância MariaDB descartável e clone consistente | APROVADO | Evidência histórica preservada: snapshot consistente de `estage_dev` restaurado numa instância privada. Nesta execução, clone disponível em `/tmp/estage-functional-audit-20261201-7G01Bu`, MariaDB PID 510530 em `127.0.0.1:33491`; a aplicação confirmou o schema/base, utilizador e porta esperados antes de iniciar. As consultas de pesquisa foram somente de leitura. Instância encerrada e removida após a validação. A tentativa anterior de DB limpo migrado permanece distinguida e não foi tratada como clone | Ambiente temporário, `src/database/pool.js`, aplicação de auditoria |
| E-03 | Ambiente | Iniciar aplicação de teste exclusivamente ligada ao clone | APROVADO | Servidor isolado em `127.0.0.1:3106` (PID 531127) verificou identidade do DB e utilizador do clone antes de iniciar; `/api/health` devolveu HTTP 200. Processo encerrado depois dos testes | `src/app.js`, `src/database/pool.js`, aplicação de teste |
| E-04 | Ambiente | Encerrar processos e remover apenas recursos temporários criados nesta missão | BLOQUEADO | A aplicação desta execução (PID 531127), o MariaDB do clone (PID 510530) e as portas 3106/33491 foram encerrados/verificados; apenas `/tmp/estage-functional-audit-20261201-7G01Bu`, recurso cuja origem nesta auditoria foi confirmada, foi removido. Continuam preservados o MariaDB PID 661 em 3306 e diretórios/logs/PID preexistentes `.mariadb-etapa11-*`, `.phase5-*` e `.release-candidate-*`, por não ser possível confirmar propriedade/necessidade; o PID 691987 não está ativo. Bloqueio limita-se a esses recursos preexistentes | Ambiente local |
| B-01 | Browser | Confirmar ferramenta/browser disponível e páginas reais da aplicação | APROVADO | Browser integrado executou browser real contra aplicação atual no clone; Chromium/Firefox disponíveis. Pacotes npm de Playwright/Puppeteer/Selenium ausentes; não instalados | Browser, `public/` |
| B-02 | Browser | Testar layout, navegação, tabelas, modais, mensagens, scroll e consola | EM EXECUÇÃO | Evidência histórica preservada. Em 2026-12-01, páginas autorizadas de admin, operador e formador foram abertas no browser real; listas renderizaram sem carregamento persistente nem respostas API inesperadas. Testes detalhados e limites permanecem na atualização E2E de `2026-11-30.md`; screenshots completos não foram capturados nesta execução | `public/app.js`, `public/styles.css` |
| B-03 | Browser | Testar SearchableSelect em formulários reais de cursos, formadores, formandos, turmas e atribuições | APROVADO COM OBSERVAÇÕES | Pesquisa remota real aprovada em browser no clone: curso por `gestao` encontrou “Fundamentos de Gestão de Projetos” sem acento; seleção por Enter preservou a opção; procurando `zzz inexistente` mostrou estado vazio; Escape fechou; clique fora fechou; o campo de curso e o modal renderizaram sem corte. Formando por `messi`, turma por `turma bc` e formador por `rui` devolveram o resultado correto e aceitaram Enter. A duplicação Lionel Messi/turma BC devolveu HTTP 409 e apresentou “Já existe um registo com estes dados.” sem limpar os valores. Pesquisa de 10/100/1.000 no repository: 3,2/3,7/36,9 ms e 1/1/10 pedidos. Estado de erro/repetição e scroll amplo ainda requerem cenário induzido e não foram declarados aprovados | `public/app.js`, `public/searchable-select.js`, `src/repositories/resource.repository.js` |
| A-01 | Perfis | Autenticação, sessão e logout do administrador; módulos e limites de administração | APROVADO COM OBSERVAÇÕES | Login manual confirmado no clone, dashboard com indicadores reais carregado, logout redirecionou para `#/login` e `/api/auth/me` devolveu 401. Cursos, turmas, inscrições, formadores, formandos, atribuições e respetivos modais foram abertos e observados. Limites backend específicos do admin, CRUD completo e operações de escrita além da duplicação permanecem pendentes | Browser, `src/` |
| A-02 | Perfis | Autenticação e operações autorizadas do operador | EM EXECUÇÃO | Login/logout confirmados; páginas autorizadas carregaram. Criação de turma autorizada, `GET /api/users` e `POST /api/attendance` negados com 403; inscrição duplicada negada com 409 e contagem preservada. CRUD visual completo pendente | Browser, `src/` |
| A-03 | Perfis | Autenticação e escopo do primeiro formador | EM EXECUÇÃO | Login/logout confirmados; páginas e dados do perfil carregaram. Uma turma no âmbito; classe não atribuída devolve 404, leituras administrativas 403, criação de turma e escrita de presença noutra turma 403; formulários de avaliação e pedido de correção abriram/cancelaram sem gravação | Browser, `src/` |
| A-04 | Perfis | Autenticação e isolamento dos três formadores; pedidos HTTP diretos manipulados | EM EXECUÇÃO | O relatório prova 900003↔900001 e 900003→900002, mas não contém evidência por par para 900001↔900002 nem 900002→900003. A matriz atual também mostra que 900002/900006 são partilhadas por 900002 e 900003; falta criar um recurso exclusivo descartável para fechar essa direção | Browser, `src/` |
| F-01 | Funcional | Cursos, formadores e formandos: listagens, filtros, formulários, aliases e estados | EM EXECUÇÃO | Listas reais carregaram no browser (admin: cursos/formadores; operador: cursos 5, formadores 3, formandos 16; formador: 2 formandos no âmbito). CRUD, filtros abrangentes e estados ainda não exercitados | `public/app.js`, `src/repositories/` |
| F-02 | Funcional | Turmas: CRUD permitido, datas e preservação de histórico | APROVADO COM OBSERVAÇÕES | Criações reais hoje e amanhã aceites; ontem e fim antes do início rejeitados no formulário; início ontem devolveu 400 pela API. O relatório histórico confirma edição de turma histórica sem alterar a data. CRUD integral de todas as turmas e persistência de histórico em todos os fluxos não testados | `public/app.js`, `src/services/resource.service.js` |
| F-02A | Funcional | Turmas: conter overflow de página sem ocultar colunas nem informação | APROVADO | Antes: documento 896 px para viewport 827 px; span absoluto de cabeçalho excedia scrollport. Após remover span e manter `<th aria-label="Ações">`: reload real no clone mediu documento=viewport=827 px; wrapper 506 px e tabela 617 px, scroll horizontal continua interno, todas as colunas preservadas. Teste frontend cobre regresso | `public/app.js`, `public/styles.css`, `test/frontend-navigation.test.js` |
| F-03 | Funcional | Currículo, módulos e associações a aulas/avaliações | APROVADO COM OBSERVAÇÕES | A API autorizada devolveu módulos para turmas dos formadores 900001/900002. No clone, turma/curso 900003 tem 0 módulos e 1 formador atribuído, consistente com “Sem plano curricular”; não é evidência de falha de autorização. Avaliações antigas sem associação continuam a apresentar módulo/tipo como “—” | `src/modules/courses/`, `src/services/course-curriculum.service.js` |
| F-04 | Funcional | Inscrições, duplicação e transições suportadas pelo schema | EM EXECUÇÃO | Listagens reais carregaram para os três perfis autorizados. POST duplicado devolveu 409 e não alterou a contagem. Criação válida, edição e transições não foram testadas pela UI | `database/migrations/`, `src/modules/enrollments/` |
| F-05 | Funcional | Atribuições e transferência de aulas, incluindo falha/rollback | APROVADO COM OBSERVAÇÕES | Suite oficial cobre elegibilidade, transferência de uma/múltiplas aulas, conflitos, preservação de histórico e rollback; lista real de atribuições também foi visitada. Fluxo visual completo e consistência UI/BD não foram repetidos | `src/services/`, `src/repositories/` |
| F-06 | Funcional | Aulas, horários e suporte de recorrência existente | APROVADO COM OBSERVAÇÕES | API aceitou sobreposições antes da correção. Serviço agora bloqueia colisões de turma/formador/sala ao criar e editar; regressões HTTP verificam 409 para os três casos e preservação após PATCH recusado. Recorrência não está implementada; concorrência simultânea não foi testada | `src/modules/lessons/`, `src/services/`, `test/backend.integration.test.js` |
| F-07 | Funcional | Presenças, duplicação, alteração, fecho, permissões e histórico | APROVADO COM OBSERVAÇÕES | No clone, formador registou/corrigiu presença antes do fecho; operador fechou a sessão; resumo calculou 100% para 1 sessão e estado `late`; UI/API recusaram escrita após fecho com 409. Não existe fluxo separado de contestação; semântica de `excused`/`justified` continua ambígua | `src/services/academic.service.js`, migrations existentes |
| F-08 | Funcional | Avaliações, resultados, submissão/publicação e correções/histórico | APROVADO COM OBSERVAÇÕES | Nota 83 numa avaliação com máximo 100 foi submetida/publicada; ressubmissão e edição após publicação recusadas; correção excecional foi autorizada e o histórico confirmado na BD. Um erro de definer na restauração do clone limita a repetição de um POST; ver adenda | `src/services/academic.service.js`, migrations existentes |
| F-09 | Funcional | Relatórios, certificados e respetivas limitações existentes | NÃO IMPLEMENTADO | A conclusão existe como relatório de requisitos; inspeção de rotas/UI/docs não encontrou geração/download de certificados PDF nem exportação geral PDF/XLSX. Não foram criadas funcionalidades | `src/`, `public/`, documentação |
| F-10 | Funcional | Arquivar/restaurar e impedir uso de entidades arquivadas, apenas onde há suporte | APROVADO COM OBSERVAÇÕES | Migration 009 aplicada apenas ao clone. Suite verifica proteção para novas relações com entidades inativas/arquivadas. UI/API de arquivo, consulta de arquivo, detalhe/histórico e restauro não foram percorridos ponta a ponta. Cursos/turmas têm ações de arquivo; formadores/formandos têm ativação, não se presume arquivo | `src/database/lifecycle-columns.js`, `src/repositories/`, `src/services/` |
| F-10A | Funcional | Representar lifecycle indisponível sem migration 009 sem inventar estado | APROVADO | Browser clone apresentou inicialmente “Ativa” sem suporte; depois da correção, reload mostrou “Não disponível” e nenhuma ação. `test/frontend-navigation.test.js` e `test/resource-presentation.test.js`: 19/19 passam | `public/app.js`, `src/repositories/resource.repository.js`, `test/` |
| T-01 | Testes | Testes direcionados de cada correção e testes relacionados | APROVADO | Histórico anterior preservado. Nesta continuação: `node --test test/resource-deletion.test.js test/frontend-navigation.test.js` passou 30/30; verificações `node --check` e `git diff --check` passaram. Testes cobrem consulta de inscrição por formando/turma/curso e pesquisa de nome completo; não substituem browser/API autenticada | `test/resource-deletion.test.js`, `test/frontend-navigation.test.js`, `src/repositories/resource.repository.js` |
| T-02 | Testes | Suite automatizada completa; registar aprovados, falhados e ignorados | APROVADO | Execução oficial final `npm test`, com `TEST_DB_*` separado de `DB_NAME` e DB migrada descartável: 121 testes, 121 aprovados, 0 falhados, 0 ignorados. Uma execução anterior com nomes de DB iguais foi corretamente ignorada pelo guard; não é contabilizada como suite completa | `package.json`, `test/` |
| T-03 | Testes | Testes de integração/endpoints com base descartável | APROVADO COM OBSERVAÇÕES | Suite HTTP cobre CRUD, isolamento de trainers, submissão/publicação, correções, fecho, conflitos de horários e arquivo; regressões de PATCH com colisões também passaram. A matriz real dos três perfis e o fluxo visual de arquivo/restauro não foram integralmente reproduzidos nesta reconciliação | `test/backend.integration.test.js`, `test/` |
| T-04 | Testes | Sintaxe, regressões, diff, ficheiros removidos e migrations inalteradas | APROVADO | `node --check` nos ficheiros JavaScript alterados e `git diff --check` passaram; a suite final passou. Nenhuma migration/seed foi executada ou alterada nesta continuação; ficheiros preexistentes foram preservados | Worktree |
| R-01 | Relatório | Criar relatório final baseado nos resultados e bloqueios observados | APROVADO | Adenda de pesquisa remota acrescentada a este tracker e ao relatório final; resultados browser bloqueados e testes SQL/automatizados são distinguidos. Estado global permanece EM EXECUÇÃO | `docs/system-audit/stabilization-final-report.md` |

## Observações históricas da auditoria anterior

- O worktree já contém numerosas alterações e ficheiros não rastreados,
  incluindo artefactos locais de auditorias anteriores. São preexistentes e
  devem ser preservados.
- O relatório `2026-11-30.md` documenta uma auditoria parcial anterior; serve
  como evidência histórica, não como resultado dos testes desta missão.
- As correções anteriores de projeção de campos de lifecycle e de
  `min-width: 0` ainda necessitam de validação nesta missão.
- No início da auditoria anterior, a aplicação e testes com escrita estavam
  bloqueados até confirmar uma base descartável. Nesta retoma, só os testes de
  integração foram executados após criar uma DB MariaDB privada; o clone
  consistente necessário para a futura auditoria browser continua indisponível.
- A aplicação e páginas partilhadas mostram conteúdo de contas existentes;
  os identificadores pessoais não são transcritos para este tracker. Nenhum
  controlo de escrita foi acionado.
- Medição preliminar na página de turmas retida no browser em `:3103` (servidor
  atualmente indisponível): viewport 870 px, largura de documento 902 px,
  scroll da tabela 691/537 px e `min-width: auto`. Isto é uma observação de
  página antiga; não valida a correção CSS atual e requer reprodução fresca.
- Histórico da suite base: 107 testes, 105 aprovados e 2 ignorados. O resultado
  desta retoma (108/106/0/2) está registado em T-02 e no relatório aditado.

## Retoma — 2026-12-01

- Estado geral continua **EM EXECUÇÃO**; esta retoma não executou testes browser nem completou a auditoria funcional.
- `test/backend.integration.test.js`: início da retoma falhou porque a única inscrição era cancelada antes dos testes de pauta. A fixture agora usa uma segunda inscrição descartável para validar `enrolled -> cancelled`, preservando a inscrição académica ativa.
- Datas de criação de turma usam data Luanda calculada e datas futuras relativas; o cenário de sequência inválida também usa duas datas futuras em ordem invertida. A aula explicitamente futura é relativa ao início da turma. Datas fixas restantes são timestamps de atribuição anteriores às aulas, aulas históricas usadas para presenças/períodos, datas de avaliação sem regra temporal de rejeição, ou inserts SQL cuja restrição é apenas `ends_on >= starts_on`; não dependem de a data corrente permanecer em 2026/2027.
- Rate limit: o harness gera endereços de encaminhamento sequenciais distintos e configura `trustedProxyHops: 1` apenas nos servidores criados pelo teste. A configuração de produção e o limite não foram alterados.
- Tipos de avaliação: com as linhas de referência removidas apenas na DB de teste, o fallback HTTP criou um tipo e a suite voltou a passar. Na DB migrada normal, a migration 007 cria os quatro tipos de referência.
- Sobreescala: a falha histórica de 201 ocorreu porque um dump schema-only omitiu as linhas de inicialização da migration 007. A aplicação lê `academic_settings.default_assessment_max_score`; sem linha id=1 a validação é ignorada. Com migrations aplicadas, a linha id=1 tem máximo 20.00, a fixture confirma esse pré-requisito e a criação de máximo 21 é rejeitada.
- Ver resultados e inventário de Git desta execução na adenda do [relatório final](./stabilization-final-report.md).

## Seguimento E2E autenticado — 2026-12-01

- Resultados do browser real, datas, SearchableSelect, autorização, inscrição
  duplicada e bloqueios foram acrescentados à atualização E2E de
  [2026-11-30.md](./2026-11-30.md). A auditoria permanece parcial.
- O utilizador confirmou que não há segunda conta ativa de formador disponível;
  A-04 fica BLOQUEADO e não se declara isolamento entre duas contas validado.
- A aplicação local da auditoria e o MariaDB descartável foram confirmados por
  PID/porta/diretório, terminados graciosamente e removidos apenas no caminho
  criado para esta execução. A base habitual e os recursos preexistentes não
  foram usados nem limpos.
- O estado global continua **EM EXECUÇÃO**; CRUD abrangente, arquivo e outras
  pendências listadas no relatório permanecem por validar.

## Continuação E2E — operador e formadores (2026-12-01)

- O bloqueio histórico de A-04 foi ultrapassado após confirmação do utilizador:
  o snapshot atualizado de `estage_dev` foi restaurado no MariaDB descartável
  `127.0.0.1:33493`; a aplicação correu em `127.0.0.1:3108`. A ligação da
  aplicação foi confirmada como `estage_dev`/33493 antes dos testes. Nenhuma
  migration ou seed foi executada; não foram usadas credenciais no relatório.
- Operador: dashboard e módulos administrativos visitados; criado e editado um
  curso/módulo temporário no clone; turma temporária criada, editada e eliminada.
  GET `/api/users` e POSTs não autorizados a `/api/users` e `/api/attendance`
  devolveram 403. Logout seguido de `/api/auth/me` devolveu 401. Relatórios,
  certificados, horários como módulo próprio e CRUD completo de todos os
  recursos não ficam aprovados por esta passagem.
- Formadores (browser): os três perfis autenticaram separadamente e visitaram
  dashboard, turmas, formandos, inscrições, presenças, avaliações, resultados,
  conclusão e notificações; cada sessão terminou e `/api/auth/me` devolveu
  401. Mapeamento de teste interno, sem credenciais: user 4/trainer 900003,
  user 7/trainer 900001, user 8/trainer 900002.
- Acesso próprio: as APIs filtraram cada perfil para uma turma atribuída.
  `/api/academic/classes/:id/modules` devolveu 200 para as turmas dos trainers
  900001 e 900002; o trainer 900003 viu “Sem plano curricular” na conclusão.
  Sessões, avaliações e resultados próprios estavam acessíveis. O UI do
  trainer 900003 mostrou uma pauta submetida e outra publicada, ambas sem
  edição; o trainer 900001 mostrou pauta em rascunho editável; o trainer 900002
  submeteu a pauta em rascunho no clone.
- Isolamento bidirecional entre 900003 e 900001: tentativas de leitura direta
  de turma, inscrição, aula, avaliação e resultado alheios devolveram 404
  `NOT_FOUND`; endpoints académicos de módulos, pautas e conclusão devolveram
  403 `FORBIDDEN`. Escritas cross-scope de presenças e submissão de pautas
  devolveram 403. Contagens/estados de presenças e resultados foram comparados
  antes/depois e permaneceram inalterados. 900003 também não acedeu a recursos
  de 900002. Não foi feita uma matriz completa de cruzamento envolvendo 900002.
- Guardas académicas exercitadas: registo de presença numa sessão futura
  devolveu 409 `SESSION_NOT_STARTED`; o estado pré-existente permaneceu igual.
  A pauta própria 900002 foi alterada de 82 para 83 e submetida no clone; a UI
  passou a bloquear edição. Re-submissão direta com valor diferente devolveu
  409 `GRADEBOOK_SUBMITTED`, e a BD descartável continuou com estado submetido
  e nota 83. Esta alteração existiu apenas no clone, posteriormente removido.
- Observações UI reproduzidas: a pauta de presenças apresenta duas opções
  visualmente iguais “Justificada” (`excused` e `justified`); a distinção de
  negócio não está documentada, por isso não foi alterada. Em avaliações, os
  campos módulo/tipo aparecem como “—” em registos sem associação visível.
  A conclusão de uma turma do trainer 900003 indicou “Sem plano curricular”.
- Estado global continua **EM EXECUÇÃO**. Permanecem por testar o registo
  positivo de presenças após uma sessão terminada, publicação via operador e
  bloqueio de escrita da API após publicação, correções de pauta ponta a ponta,
  resolução de conflitos/horários, certificados/exportações e CRUD/arquivo
  abrangentes. A inspeção dos três perfis não substitui esses testes.

## Reconciliação — 2026-12-01

Esta secção e a adenda do relatório final atualizam estados contraditórios
anteriores; o histórico acima foi preservado.

- **Preparação:** snapshot `estage_dev` executado só na instância descartável
  MariaDB da porta 33513; aplicação ligada ao clone em `127.0.0.2:3117`.
  A identidade SQL foi verificada antes de migrations/testes. A base habitual
  na porta 3306 não recebeu escritas.
- **Migrations:** clone existente tinha 001–008 e aplicou 009; SHA-256 de 001
  corresponde ao ledger. Schema limpo também executou 001–009.
- **Suite oficial:** `npm test` com `TEST_DB_*` separado de `DB_NAME`: 121
  testes, 121 aprovados, 0 falhados, 0 ignorados. A execução inicial com os
  nomes de DB iguais foi ignorada pelos guards e não é contada como válida.
- **Nota 83:** avaliação 900002 tem máximo 100 e resultado publicado 83; escala
  default da configuração é 20. `assessment_type_id` está NULL. O backend
  valida contra o máximo da avaliação; 101 foi rejeitado no teste anterior.
- **Presenças:** códigos `excused` e `justified` são distintos, mas têm rótulo
  igual e o cálculo só conta `present`/`late` como presença. Significado de
  negócio e tratamento de justificadas requerem decisão; sem alteração.
- **Currículo:** curso/turma 900003 tem 0 módulos e 1 formador atribuído,
  compatível com “Sem plano curricular”.
- **Workflows:** presença `late` registada/corrigida antes do fecho, fecho pelo
  operador, resumo 100% e escrita posterior recusada com 409. Nota submetida e
  publicada; ressubmissão/edição posterior recusadas; correção excecional
  autorizada e histórico preservado.
- **Horários:** sobreposições de turma/formador/sala, antes aceites, agora
  recebem 409 na criação e edição; testes HTTP e de preservação no PATCH passam.
  Recorrência não está implementada; concorrência simultânea não testada.
- **Isolamento:** evidência documentada cobre 900003↔900001 e 900003→900002.
  Não há evidência arquivada de 900001↔900002 nem 900002→900003; as turmas
  900002/900006 são partilhadas, portanto falta criar recurso exclusivo
  descartável para completar a matriz sem alterar contas reais.
- **Arquivo/exportação:** migration 009 e guardas contra relações novas com
  entidades inativas foram testadas. Arquivo, consulta do histórico e restauro
  visual/API não foram testados ponta a ponta. Certificados PDF e exportações
  PDF/XLSX não foram encontrados implementados.
- **Bloqueio do clone:** uma submissão API reportou `ER_NO_SUCH_USER` num
  definer legado; consulta posterior encontrou a conta no clone, mas a chamada
  não foi repetida. Repetir após confirmar definers no ambiente descartável.
- **Encerramento:** browser em `#/login`, `/api/auth/me` 401 e aplicação
  terminada. Auditoria global continua **EM EXECUÇÃO**; consultar a lista de
  pendências no relatório final antes de declarar prontidão.
