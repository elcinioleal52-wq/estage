# API backend

A API usa JSON, está sob `/api` e não habilita CORS. Sirva o cliente no mesmo
origin ou defina uma política CORS explícita antes de separar domínios.

## Autenticação e sessão

| Método | Caminho | Acesso |
|---|---|---|
| `GET` | `/api/auth/csrf` | Público; cria sessão e devolve `csrfToken`. |
| `POST` | `/api/auth/login` | Público com CSRF; recebe `email`, `password`. |
| `POST` | `/api/auth/login-status` | Público e read-only; recebe `email` e consulta o bloqueio para a origem atual, sem CSRF nem enumeração de contas. |
| `POST` | `/api/auth/logout` | Sessão autenticada e CSRF. |
| `GET` | `/api/auth/me` | Sessão autenticada. |

O cliente deve guardar o token CSRF em memória e enviá-lo em `X-CSRF-Token` em
todo pedido mutável `POST`, `PUT`, `PATCH` ou `DELETE`. A consulta read-only de
estado do login não exige token. O cookie de sessão é HttpOnly,
SameSite=Lax e Secure em produção. Login regenera o ID de sessão. O registo
inicial de administrador é exclusivamente CLI: `npm run db:create-admin`.

Por omissão, cinco autenticações falhadas para o mesmo par identidade-origem
ativam um bloqueio de 15 minutos. Configure `LOGIN_FAILURE_LIMIT` e
`LOGIN_LOCKOUT_MS` para alterar estes valores. O limite existente de 10 pedidos
de login por IP em 15 minutos continua ativo como proteção adicional. Os
identificadores persistidos são hashes HMAC e a origem usa `request.ip` do
Express; configure `TRUST_PROXY_HOPS` apenas para a topologia de proxy confiável
real. A migration `015_login_attempt_buckets.sql` é necessária.

Durante o bloqueio, `/api/auth/login` devolve `429` com código
`LOGIN_TEMPORARILY_LOCKED` e `error.details[0]` contendo `remaining_ms`,
`unlock_at` e `duration_ms`. O endpoint `/api/auth/login-status` devolve
`locked`, `remaining_ms`, `unlock_at` e `duration_ms`; a interface só permite
retomar o login após uma resposta do servidor confirmar `locked: false`.

## Recursos académicos

Os recursos exigem sessão e aplicam autorização por perfil server-side. As
rotas abaixo seguem a política do recurso; gestão de cursos e planos
curriculares permite `admin` e `institution_staff`, sem permissão de escrita
para formadores.

Cada coleção implementa:

| Método | Caminho | Ação |
|---|---|---|
| `GET` | `/api/{collection}` | Lista paginada; suporta `limit` (1-100), `offset`, `active_only=true` para opções utilizáveis em novas relações e filtros permitidos por recurso. |
| `POST` | `/api/{collection}` | Cria e devolve o registo (`201`), sujeito à política do recurso. |
| `GET` | `/api/{collection}/{id}` | Lê um registo. |
| `PATCH` | `/api/{collection}/{id}` | Atualiza campos permitidos e sujeito à política do recurso. |
| `DELETE` | `/api/{collection}/{id}` | Remove (`204`) apenas se não houver dependências; caso contrário devolve `409 DELETE_RESTRICTED` com tipos e quantidades, sem apagar dados associados. |

Coleções: `courses`, `trainers`, `students`, `classes`, `enrollments`,
`trainer-assignments`, `lessons`, `attendance`, `assessments` e `results`.
`trainer-assignments` usa chave composta e os caminhos
`/api/trainer-assignments/{classId}/{trainerId}` para leitura, atualização e
remoção.

Cursos e formadores/formandos têm o campo `is_active`; turmas têm
`is_archived`. Uma atualização `PATCH` pode desativar/arquivar ou reativar/
desarquivar o registo. O histórico permanece no banco. Cursos desativados não
aceitam novas turmas, formandos desativados não aceitam novas inscrições,
formadores desativados não aceitam novas atribuições/aulas e turmas arquivadas
não aceitam operações académicas. A filtragem `active_only=true` exclui cursos,
formadores e formandos inativos e turmas arquivadas/concluídas/canceladas de
listas usadas como opções. Relações históricas já existentes continuam
visíveis ao editar o registo que as contém.

Os campos e operações de arquivo/desativação dependem da migration
`009_safe_archival.sql`. Se esta migration ainda não estiver aplicada, as
edições normais e listas de opções continuam funcionais, as ações de arquivo
não são apresentadas e uma tentativa explícita de alterar o estado devolve
`409 SCHEMA_MIGRATION_REQUIRED`. A migration não é aplicada automaticamente.

## Sessões e horários

Cada sessão é criada como um registo individual; não existe criação de séries
ou regra de recorrência. A criação e a alteração de sessões recusam sobreposição
temporal com outra sessão não cancelada/suspensa da mesma turma ou do mesmo
formador. Uma sala com nome não vazio também não pode ser reservada por sessões
sobrepostas; a comparação ignora maiúsculas/minúsculas e espaços periféricos.
Os conflitos devolvem HTTP `409` com `CLASS_SCHEDULE_CONFLICT`,
`TRAINER_SCHEDULE_CONFLICT` ou `ROOM_SCHEDULE_CONFLICT`. Sessões adjacentes,
em que uma termina exatamente quando a outra começa, não se sobrepõem.

## Planos curriculares

Os planos curriculares são partilhados por todas as turmas do mesmo curso.
Todas as rotas abaixo permitem acesso apenas a `admin` e
`institution_staff`; os formadores não recebem permissões de currículo.

| Método | Caminho | Ação |
|---|---|---|
| `POST` | `/api/courses` | Cria o curso e o plano com pelo menos um módulo na mesma transação; o corpo contém os campos do curso e `modules`. |
| `PATCH` | `/api/courses/{courseId}` | Atualiza dados gerais e, se `modules` for enviado, substitui o plano atomicamente; IDs existentes são mantidos, entradas sem ID são criadas e módulos omitidos são removidos. |
| `DELETE` | `/api/courses/{courseId}` | Remove apenas o curso sem turmas nem módulos; caso contrário devolve `409 COURSE_HAS_DEPENDENCIES` com contagens e recomenda arquivamento. Não elimina módulos automaticamente. |
| `GET` | `/api/courses/{courseId}/curriculum` | Consulta os módulos ordenados pela posição. |
| `GET` | `/api/courses/{courseId}/curriculum/{moduleId}` | Consulta um módulo pertencente ao curso. |
| `POST` | `/api/courses/{courseId}/curriculum` | Acrescenta um ou vários módulos; o total final tem de permanecer em pelo menos um módulo, sem máximo arbitrário. |
| `PUT` | `/api/courses/{courseId}/curriculum` | Substitui o plano atomicamente; IDs existentes são mantidos, entradas sem ID são criadas e módulos omitidos só são removidos se não tiverem aulas ou avaliações associadas. |
| `PUT` | `/api/courses/{courseId}/curriculum/order` | Reordena todos os módulos com `moduleIds`, sem permitir omissões ou IDs de outro curso. |
| `PATCH` | `/api/courses/{courseId}/curriculum/{moduleId}` | Atualiza campos de um módulo. |
| `DELETE` | `/api/courses/{courseId}/curriculum/{moduleId}` | Remove e compacta as posições apenas quando o módulo não tem aulas ou avaliações associadas; caso contrário devolve `409 MODULE_HAS_DEPENDENCIES` com contagens. Não permite deixar o plano sem módulos. |

Cada módulo exige nome, descrição, horas teóricas, horas práticas e conteúdos
programáticos. As horas são decimais não negativas com até duas casas
decimais. Os planos novos e substituídos exigem pelo menos um módulo, sem
limite máximo definido pela aplicação. Cursos
antigos sem módulos podem atualizar os dados gerais sem submeter um plano; uma
substituição explícita não pode deixar o plano vazio. A remoção do último
módulo é recusada. Escritas diretas na base de dados devem respeitar o mínimo
de um módulo em planos submetidos; não existe trigger para essa regra. As
respostas de recursos relacionais incluem campos de apresentação com nomes e
designações para a interface; as chaves permanecem disponíveis para operações
internas e relações.
Migrations não inventam módulos para cursos existentes.

Listas devolvem `{ "data": [], "pagination": { "limit": 25, "offset": 0, "total": 0 } }`.
IDs em parâmetros são strings decimais positivas. Campos não reconhecidos ou
payloads inválidos são rejeitados.

## Horários, salas e sessões

`institution_staff` gere salas, horários recorrentes e geração de sessões.
Admin pode consultar o diretório de salas e horários. Formadores consultam
sessões pela rota de aulas, que fica limitada às turmas atribuídas.

| Método | Caminho | Ação |
|---|---|---|
| `GET` | `/api/academic/rooms` | Lista salas ativas; `include_inactive=true` inclui salas desativadas. |
| `POST` | `/api/academic/rooms` | Regista sala. Corpo: `name`. |
| `PATCH` | `/api/academic/rooms/{id}` | Altera `name` ou `is_active`; sala em uso por horário recorrente não pode ser desativada. |
| `GET` | `/api/academic/schedules` | Consulta horários recorrentes e dias ISO. Admin e operador. |
| `POST` | `/api/academic/schedules` | Cria horário com `class_id`, `module_id`, `session_type`, `trainer_id`, `room_id`, `days`, `starts_at`, `ends_at`. |
| `PATCH` | `/api/academic/schedules/{id}` | Atualiza configuração ou desativa o horário. Sessões já geradas preservam os seus dados. |
| `POST` | `/api/academic/schedules/{id}/generate` | Gera sessões para intervalo explícito `{ "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }`; repetir a operação não duplica sessões. |

Dias da semana seguem ISO: segunda=1 até domingo=7. Horários devem caber num
único turno: manhã 08:00–12:00, tarde 13:00–17:00 ou noite 18:00–22:00.
Não há geração indefinida, exclusão automática de feriados nem suspensão
automática de aulas. A API só impede sobreposições da mesma sala; conflitos de
formador e de turma continuam pendentes de decisão.

## Lista de espera

As operações seguintes são exclusivas de `institution_staff`. O formador e o
administrador recebem `403`.

| Método | Caminho | Ação |
|---|---|---|
| `GET` | `/api/academic/classes/{classId}/waitlist` | Lista candidatos por ordem de entrada, com posição e estado. |
| `POST` | `/api/academic/classes/{classId}/waitlist` | Coloca um candidato na lista quando não existe vaga confirmada. Corpo: `student_id`. |
| `POST` | `/api/academic/waitlist/{entryId}/accept` | Aceita uma oferta provisória e confirma a inscrição. |
| `POST` | `/api/academic/waitlist/{entryId}/reject` | Rejeita uma oferta e oferece a vaga ao candidato seguinte. Exige `reason`. |
| `POST` | `/api/academic/waitlist/{entryId}/withdraw` | Retira uma entrada aguardando ou uma oferta provisória. |

Estados: `waiting`, `offered`, `accepted`, `rejected`, `withdrawn`. Não existe
expiração automática porque o prazo não foi configurado. Cada estado novo é
preservado em `waitlist_history`, com utilizador responsável, data e motivo
quando aplicável.

Quando uma inscrição confirmada é cancelada, marcada como desistente ou
concluída, o sistema oferece a próxima vaga ao candidato mais antigo. A oferta
incrementa `classes.reserved_waitlist_count` e não altera `enrolled_count`.
Aceitar cria a confirmação e atualiza os dois contadores uma vez. Rejeitar
liberta a reserva e oferece ao candidato seguinte.

## Dashboard

| Método | Caminho | Acesso |
|---|---|---|
| `GET` | `/api/dashboard/summary` | Admin; totais de cursos, formadores, formandos, turmas, inscrições ativas e turmas em andamento. |
| `GET` | `/api/dashboard/classes` | Admin; capacidade e inscrições atuais por turma. |

## Respostas de erro

Erros usam `{ "error": { "code": "...", "message": "..." } }`. Validação
inválida retorna `400`, falta de autenticação `401`, perfil sem autorização
`403`, registo inexistente `404`, conflito/constraint académica `409` e erros
inesperados `500` sem detalhes internos.
Erros de validação incluem `error.details` com caminhos/campos e mensagens,
sem repetir os valores enviados. Conflitos de eliminação incluem `details`
com o tipo e a quantidade das dependências; a mensagem recomenda arquivar ou
desativar conforme a entidade. Referências inexistentes devolvem
`409 INVALID_REFERENCE`, separado dos conflitos de eliminação.

## Limites pendentes

- O perfil `student` autentica, mas não tem módulo académico próprio.
- Formadores não podem gerir cursos ou planos curriculares.
- Associação entre utilizadores e registos `trainers`/`students` não está
  definida no modelo atual.
- Fuso horário para valores `DATETIME`, transições de estado e políticas de
  auditoria ainda carecem de decisão.
- Fórmula de médias, pesos, nota mínima, recuperação e recurso não são
  implementados.
