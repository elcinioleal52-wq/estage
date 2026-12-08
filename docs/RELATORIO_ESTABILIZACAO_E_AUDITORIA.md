# Relatório de estabilização e auditoria do ESTAGE

**Data:** 2026-12-08  
**Âmbito:** execução integral da suite, revisão estática de backend/segurança,
base de dados, frontend e operação. A auditoria não incluiu teste de intrusão,
teste visual em navegador nem alteração da aplicação para desktop.

## 1. Estado da suite

| Resultado | Valor |
|---|---:|
| Testes | 161 |
| Aprovados | 161 |
| Falhados | 0 |
| Ignorados | 0 |
| Cancelados | 0 |
| Duração reportada pelo Node.js | 28 569,57 ms |

O comando de suite usado foi:

```sh
DB_HOST=127.0.0.1 DB_PORT=43961 DB_NAME=application_not_used \
DB_USER=estage_suite DB_PASSWORD='<omitida>' \
TEST_DB_HOST=127.0.0.1 TEST_DB_PORT=43961 \
TEST_DB_NAME=estage_audit_suite TEST_DB_USER=estage_suite \
TEST_DB_PASSWORD='<omitida>' TEST_DB_EPHEMERAL=true \
npm test -- --test-concurrency=1
```

As credenciais acima foram intencionalmente omitidas. A base usada pelos testes
foi criada especificamente para esta execução; `DB_NAME` não apontava para ela,
e todas as suites de integração usaram as variáveis `TEST_DB_*`. A MariaDB
descartável tinha diretório, socket e porta próprios, recebeu as migrations
001–016 e foi encerrada normalmente. Não foram executadas seeds. A pasta de
dados temporária foi deixada em `/tmp`, com o serviço parado.

Comando usado para aplicar migrations:

```sh
DB_HOST=127.0.0.1 DB_PORT=43961 DB_NAME=estage_audit_suite \
DB_USER=estage_suite DB_PASSWORD='<omitida>' \
node src/database/run-migrations.js
```

Foi também tentado `node --test --list-tests`, opção não suportada pela versão
Node.js instalada (`v24.21.0`); os 24 ficheiros de teste foram inventariados
diretamente. As tentativas de `npm ls --depth=0` e `npm audit --offline
--omit=dev` não produziram saída em tempo útil e foram interrompidas. Portanto,
**não há resultado de auditoria de vulnerabilidades de dependências** nesta
execução.

## 2. Defeito corrigido e regressões

O único ficheiro de código alterado nesta tarefa foi
[`test/backend.integration.test.js`](../test/backend.integration.test.js).

### EST-TEST-01 — fixture/limpeza do operador de integração

- **Severidade:** P2 antes da correção; **estado: corrigido**.
- **Evidência:** o CRUD de integração cria o operador usado nos fluxos
  financeiros e de assiduidade; a eliminação falhava quando a conta era
  referenciada por `attendance_corrections`, `financial_audit_log` ou
  `financial_user_permissions`.
- **Causa:** a limpeza tratava uma conta com histórico restrito como descartável.
- **Correção:** o teste consulta essas referências e verifica explicitamente
  que a FK rejeita a eliminação quando há histórico; sem referências, elimina a
  conta como antes. Nenhuma FK foi removida ou enfraquecida.
- **Regressão:** coberta pela execução integral, incluindo a integração HTTP.

### EST-TEST-02 — bloqueio de eliminação genérica de assiduidade

- **Severidade:** P2 antes da correção; **estado: corrigido**.
- **Evidência:** a rota genérica responde `403`, por desenho; o teste só
  verificava a resposta.
- **Correção:** depois do `403`, o teste consulta a BD e confirma que o registo
  continua existente, com estado `present`.
- **Regressão:** coberta pela execução integral; a política de escrita
  controlada pela pauta da sessão não foi alterada.

## 3. Achados da auditoria

Os itens abaixo são limitações operacionais ou riscos observáveis. Não foram
implementados nesta tarefa; não são apresentados como vulnerabilidades
exploráveis confirmadas.

### AUD-DB-01 — estado parcial após falha de migration

- **Severidade:** P1 — **pendente**.
- **Evidência:** [sql-runner.js](../src/database/sql-runner.js#L126-L159)
  grava o checksum depois de executar todas as instruções. A documentação
  confirma que DDL MariaDB/MySQL não é transacional e pode deixar alterações
  parciais ([migrations/README.md](../database/migrations/README.md#L1-L8)).
- **Causa:** execução de DDL e registo do checksum não são atómicos.
- **Impacto:** falha a meio de uma migration pode deixar objetos parcialmente
  instalados e exigir inspeção/reparação manual antes de nova tentativa.
- **Dependências:** processo de instalação/upgrade e todos os fluxos que usam
  as tabelas, índices ou triggers afetados.
- **Recomendação:** executar upgrades primeiro numa cópia restaurada, manter
  checklist por migration e impedir escritas concorrentes durante a alteração.
  Continuar a exigir backup restaurável antes de migrations de risco.

### AUD-OPS-01 — health check não verifica dependências

- **Severidade:** P2 — **pendente**.
- **Evidência:** [health.controller.js](../src/controllers/health.controller.js#L1-L5)
  responde sempre `200`; [health.service.js](../src/services/health.service.js#L1-L6)
  não recebe nem consulta a base de dados.
- **Causa:** o endpoint atual é uma indicação estática de vida do processo, não
  de prontidão do serviço.
- **Impacto:** monitorização pode considerar a API disponível enquanto sessões,
  autenticação e operações dependentes da BD falham.
- **Dependências:** monitorização, arranque supervisionado e deteção de falhas.
- **Recomendação:** preservar, se necessário, o endpoint de liveness e adicionar
  readiness com consulta DB limitada por timeout.

### AUD-OPS-02 — encerramento sem limite de tempo

- **Severidade:** P2 — **pendente**.
- **Evidência:** [server.js](../src/server.js#L23-L39) aguarda `server.close()`;
  chama `pool.end()` sem aguardar a Promise e não define limite máximo de
  encerramento.
- **Causa:** não existe orçamento de drain nem uma sequência de shutdown
  explicitamente aguardada.
- **Impacto:** ligações pendentes podem atrasar indefinidamente o encerramento;
  o supervisor pode não obter um resultado determinístico.
- **Dependências:** reinício/paragem do serviço e futura gestão do processo
  backend no Desktop.
- **Recomendação:** definir período de drain, parar novas ligações, aguardar
  encerramento da pool e terminar com código apropriado ao fim do prazo.

### AUD-OPS-03 — cópia de segurança e recuperação sem runbook verificável

- **Severidade:** P2 — **pendente**.
- **Evidência:** o [README](../README.md#L77-L94) recomenda backup manual antes de
  determinadas migrations; não há script ou processo versionado de backup,
  retenção, cifragem ou exercício de restauro. As instruções de recuperação
  também reconhecem intervenção manual
  ([migrations/README.md](../database/migrations/README.md#L56-L59)).
- **Causa:** a operação de backup/restauro está fora das ferramentas do projeto
  e não tem procedimento completo documentado.
- **Impacto:** não é possível inferir RPO/RTO ou garantir um restauro operacional
  a partir dos documentos atuais.
- **Dependências:** dados académicos, financeiros e históricos; recuperação após
  falha de migration ou perda de servidor.
- **Recomendação:** definir política institucional, cifragem, retenção, RPO/RTO,
  runbook e testes periódicos de restauro incluindo triggers e rotinas.

### AUD-OPS-04 — logs dependem da infraestrutura do processo

- **Severidade:** P2 — **pendente**.
- **Evidência:** [server.js](../src/server.js#L13-L20) e
  [error-handler.js](../src/middlewares/error-handler.js#L24-L52) escrevem em
  `console`; não existe configuração de rotação, retenção ou transporte
  persistente no projeto.
- **Causa:** retenção e correlação de logs são deixadas ao serviço que executa o
  processo.
- **Impacto:** sem um supervisor que capture stdout/stderr, a investigação após
  reinício é limitada.
- **Dependências:** diagnóstico, auditoria operacional e resposta a incidentes.
- **Recomendação:** documentar a configuração exigida para produção ou adotar
  logging estruturado com retenção e redação de dados sensíveis.

### AUD-DB-02 — testes de integração dependem de configuração externa

- **Severidade:** P2 — **pendente como controlo de CI**.
- **Evidência:** [database-integrity.test.js](../test/database-integrity.test.js#L4-L22),
  [backend.integration.test.js](../test/backend.integration.test.js#L14-L31) e
  [waitlist.integration.test.js](../test/waitlist.integration.test.js#L10-L22)
  podem ser ignorados sem configuração específica de BD descartável.
- **Causa:** a suite permite execução sem integração DB; não foi encontrado
  workflow versionado de CI que imponha essa configuração.
- **Impacto:** execução local sem ambiente não cobre integridade, triggers,
  concorrência e histórico em MariaDB.
- **Dependências:** assiduidade, inscrições, lista de espera, operações
  financeiras e migrations.
- **Evidência mitigadora:** nesta tarefa as variáveis de integração foram
  configuradas e a execução real terminou com zero ignorados.
- **Recomendação:** no CI, iniciar serviço MariaDB isolado, aplicar migrations e
  falhar o job se testes DB forem ignorados.

### AUD-UX-01 — menu móvel sem encerramento por Escape/foco restaurado

- **Severidade:** P2 — **pendente**.
- **Evidência:** [app.js](../public/app.js#L1212-L1234) abre/fecha o menu por
  clique e link; não há gestão visível de Escape nem devolução de foco ao botão
  ao fechar pelo overlay.
- **Causa:** o estado visual do menu não implementa o ciclo de teclado de um
  drawer.
- **Impacto:** utilização menos previsível por teclado e tecnologias assistivas
  em viewport móvel.
- **Dependências:** navegação principal em tablet/telemóvel.
- **Recomendação:** implementar Escape e gestão/restauro de foco; decidir se o
  drawer é modal e, se for, conter o foco enquanto aberto.

### AUD-UX-02 — confirmação não associa a descrição à caixa de diálogo

- **Severidade:** P3 — **pendente**.
- **Evidência:** [index.html](../public/index.html#L20-L28) define
  `aria-labelledby`, mas não associa `confirm-message` via `aria-describedby`.
- **Impacto:** leitores de ecrã podem não anunciar o aviso da confirmação.
- **Dependências:** ações destrutivas e confirmações.
- **Recomendação:** associar a descrição e verificar o texto dinâmico com
  tecnologia assistiva.

### AUD-DB-03 — conclusão guarda apenas o estado atual

- **Severidade:** P3 — **risco sujeito a decisão institucional**.
- **Evidência:** a tabela tem uma linha única por inscrição
  ([007_academic_workflows.sql](../database/migrations/007_academic_workflows.sql#L92-L109));
  [academic.service.js](../src/services/academic.service.js#L867-L882) usa
  `ON DUPLICATE KEY UPDATE` para substituir responsável, data e detalhes.
- **Causa:** não existe trilho separado de versões da conclusão.
- **Impacto:** se um fluxo futuro permitir reabrir e concluir novamente, a
  proveniência anterior será substituída. O fluxo normal atual exige estado
  `confirmed` antes da conclusão, limitando este cenário.
- **Dependências:** conclusão académica e relatório final.
- **Recomendação:** clarificar se uma correção/reabertura institucional é
  permitida; se for, definir histórico auditável antes de implementar o fluxo.

### Segurança e funcionalidades

A revisão estática limitada não confirmou falha P0–P3 de autenticação,
autorização, CSRF, validação, SQL parametrizado ou tratamento de erros. As
rotas verificadas mantêm controlo por papel, as mutações exigem token CSRF,
sessões verificam utilizador/estado/versão de autenticação, e as queries
dinâmicas observadas usam parâmetros ou identificadores provenientes de
definições internas. A suite também passou os guardrails de segurança e papéis.

Isto **não equivale a teste de intrusão nem a auditoria de dependências**. A
auditoria npm não foi concluída e deve ser repetida quando o acesso ao registry
estiver disponível.

Não foi encontrada implementação de upload/importação de ficheiros; sem requisito
aprovado, isso é ausência de funcionalidade, não defeito. Foram encontrados
exports e gestão de documentos conforme os fluxos existentes.

## 4. Estado do sistema

- **Validado pela suite:** 161 testes de unidade, integração, API, autorização,
  regras académicas/financeiras, frontend e migrations; sem falhas ou skips.
- **Corrigido nesta tarefa:** as duas expectativas/limpezas de teste descritas
  em EST-TEST-01 e EST-TEST-02.
- **Sem alterações de produção:** nenhum serviço, rota, permissão, schema ou
  comportamento de produto foi modificado nesta tarefa.
- **Pendente:** riscos operacionais e de acessibilidade listados acima; auditoria
  de dependências e validação visual em navegador não realizadas.
- **Risco conhecido:** as migrations são forward-only e falha parcial requer
  intervenção manual; o procedimento de recuperação deve ser exercitado antes
  de upgrades de produção.

## 5. Estado do repositório e dados

Antes dos documentos:

```text
## main...origin/main
 M test/backend.integration.test.js
```

`git diff --stat` antes dos documentos: `test/backend.integration.test.js |
24 +++++++++++++++++++++++-` (23 inserções, 1 remoção). `git diff --check` passou
sem saída. Não houve commit, reset, clean, restore ou stash.

As migrations e a suite usaram apenas a base descartável indicada acima; não
foram lidos nem apresentados valores de `.env`, passwords ou tokens. A base de
dados habitual e os dados institucionais não foram alvo de comandos.
