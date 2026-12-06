# Modelo relacional

## Diagrama lógico

```text
courses 1 ─── N course_modules
courses 1 ─── N classes
classes 1 ─── N enrollments N ─── 1 students
classes N ─── N trainers (trainer_assignments)
classes 1 ─── N lessons
classes 1 ─── N recurring_schedules N ─── 1 rooms
recurring_schedules 1 ─── N recurring_schedule_days
rooms 1 ─── N lessons
classes 1 ─── N assessments
lessons 1 ─── N attendance N ─── 1 enrollments
assessments 1 ─── N results N ─── 1 enrollments
users (admin, trainer, student accounts)
```

`attendance` e `results` guardam também `class_id`. Chaves estrangeiras
compostas asseguram que as duas referências associadas pertencem à mesma
turma. `lessons(class_id, trainer_id)` referencia a atribuição do formador,
impedindo aulas atribuídas a formadores não relacionados com a turma.
Cada curso deve ter pelo menos um módulo quando o plano é criado ou submetido,
sem máximo arbitrário definido pela aplicação. Cursos legados sem módulos
podem ter os dados gerais alterados sem criar módulos. A regra é validada pela
API; escritas diretas devem respeitá-la manualmente, pois não há trigger ou
constraint de banco para a cardinalidade mínima.

## Tabelas

| Tabela | Chave primária | Relações e garantias |
|---|---|---|
| `courses` | `id BIGINT UNSIGNED` | Curso; duração positiva quando indicada; `is_active=0` arquiva o catálogo sem apagar o plano ou o histórico. |
| `course_modules` | `id BIGINT UNSIGNED` | FK para curso; nome, descrição, horas teóricas e práticas não negativas, conteúdos e posição positiva única por curso. O plano pertence ao curso, não à turma. |
| `trainers` | `id BIGINT UNSIGNED` | Formador; índice por apelido/nome; `is_active=0` impede novas atribuições/aulas. |
| `students` | `id BIGINT UNSIGNED` | Formando; índice por apelido/nome; `is_active=0` impede novas inscrições. |
| `classes` | `id BIGINT UNSIGNED` | FK para curso; capacidade positiva, datas ordenadas, contador limitado e `is_archived=1` para preservar a turma sem novas operações académicas. |
| `enrollments` | `id BIGINT UNSIGNED` | FK para turma/formando; UNIQUE `(class_id, student_id)` e chave `(id, class_id)` para FKs compostas. Estados aprovados: `pending`, `confirmed`, `cancelled`, `completed`, `deserted`. |
| `student_academic_records` | `id BIGINT UNSIGNED` | Snapshot académico por inscrição; preserva dados de origem e evita que o mesmo perfil seja contabilizado como um novo formando diferente. |
| `waitlist_entries` | `id BIGINT UNSIGNED` | Candidatura por turma/formando; posição de entrada, estado, oferta provisória e decisão auditável. |
| `waitlist_history` | `id BIGINT UNSIGNED` | Estado anterior, novo estado, autor, data e motivo de alterações relevantes da lista de espera. |
| `trainer_assignments` | `(class_id, trainer_id)` | UNIQUE efetivo pela PK composta; uma atribuição por par turma/formador. |
| `lessons` | `id BIGINT UNSIGNED` | FK para turma e para atribuição `(class_id, trainer_id)`; fim posterior ao início. |
| `rooms` | `id BIGINT UNSIGNED` | Diretório de salas; nomes históricos são importados de `classes.location` e `lessons.location`; salas inativas não recebem novas sessões. |
| `room_session_reservations` | `lesson_id BIGINT UNSIGNED` | Projeção técnica das sessões ativas; o trigger bloqueia/verifica esta tabela para serializar reservas sem consultar `lessons` durante a escrita. A linha acompanha a sessão e não é histórico académico. |
| `recurring_schedules` | `id BIGINT UNSIGNED` | FK para turma, módulo, formador, sala e autor; define horas diárias, tipo de sessão e estado ativo. Não cria sessões até o operador indicar um período. |
| `recurring_schedule_days` | `(schedule_id, day_of_week)` | Dias ISO 1–7, sem duplicação por horário. Domingo é permitido. |
| `attendance` | `id BIGINT UNSIGNED` | UNIQUE `(lesson_id, enrollment_id)`; FKs compostas garantem turma igual. |
| `assessments` | `id BIGINT UNSIGNED` | FK para turma; máximo de pontos positivo. |
| `results` | `id BIGINT UNSIGNED` | UNIQUE `(assessment_id, enrollment_id)`; FKs compostas garantem turma igual. |
| `users` | `id BIGINT UNSIGNED` | Email único, hash bcrypt e perfil `admin`, `trainer` ou `student`; tabela aditiva para autenticação. |
| `sessions` | `session_id VARCHAR(128)` | Sessões persistentes, expiradas por `expires_at`; dados serializados pelo middleware. |

Todas as tabelas usam InnoDB, `utf8mb4`, timestamps com microssegundos e
exclusão/atualização referencial `RESTRICT`. Dados académicos não são
removidos implicitamente por cascata. Emails são opcionais e não têm UNIQUE,
pois a unicidade não foi definida como regra.

## Integridade no banco de dados

- As UNIQUE impedem inscrições repetidas na mesma turma, atribuições
  repetidas, presenças duplicadas por aula/inscrição e resultados duplicados
  por avaliação/inscrição.
- As FKs compostas de presença e resultado obrigam a igualdade de `class_id`
  entre aula/avaliação e inscrição.
- Triggers mantêm `classes.enrolled_count` dentro de `capacity`, serializando
  a reserva no registo da turma. Só inscrições com estado `confirmed` contam.
- Triggers impedem inserir, alterar ou remover registos académicos em turmas
  `completed` ou `cancelled`.
- A aula referencia a atribuição `(class_id, trainer_id)` e uma validação
  transacional garante `assigned_at <= starts_at`. Alterar a data da
  atribuição também é impedido se invalidar uma aula existente.
- As sessões novas têm sala registada e cabem num turno institucional (08:00–12:00,
  13:00–17:00 ou 18:00–22:00). A chave da sala é bloqueada no trigger durante
  a reserva e a sobreposição é verificada sob leitura de bloqueio. O serviço
  serializa também as operações de agenda com um advisory lock MariaDB/MySQL.
- Horários recorrentes guardam dias ISO 1–7 e são expandidos apenas para o
  período inclusivo explicitamente indicado pelo operador. `(recurring_schedule_id,
  scheduled_on)` impede gerar duas sessões para o mesmo horário e dia.
- A sala é o único conflito de agenda imposto. A tabela auxiliar
  `room_session_reservations` mantém as reservas ativas sincronizadas por
  triggers; a sua linha é removida quando a sessão deixa de ocupar sala. A
  API também serializa operações com advisory lock. Sobreposição da mesma
  turma ou do mesmo formador continua pendente de decisão institucional.
- Triggers impedem resultados acima de `assessments.max_score` e reduções do
  máximo que invalidem resultados já registados.
- FKs usam `RESTRICT`; não há exclusões em cascata de histórico académico.
- Eliminações de cursos, turmas, formandos e formadores verificam as relações
  sob transação e bloqueio do registo; quando há dependências, a API devolve
  quantidades por tipo e não executa `DELETE`.
- Cursos, formandos e formadores são arquivados/desativados; turmas são
  arquivadas. Cursos inativos não aceitam novas turmas, formandos inativos não
  aceitam novas inscrições e formadores inativos não aceitam novas atribuições
  ou aulas. Turmas arquivadas e cursos inativos bloqueiam alterações
  académicas, mantendo os registos já existentes.
- `result_corrections.result_id` usa `RESTRICT`, para uma eliminação de
  resultado não remover automaticamente o histórico de correções.

## Estados e decisões a confirmar

Foram modelados estados técnicos iniciais para turmas (`planned`, `active`,
`completed`, `cancelled`), inscrições (`pending`, `confirmed`, `cancelled`,
`completed`, `deserted`),
aulas (`scheduled`, `completed`, `cancelled`) e presenças (`present`, `absent`,
`late`, `excused`). Uma inscrição começa em `pending`, só pode ser confirmada
pela operadora e confirmações ocupam capacidade. Uma inscrição cancelada mantém
a chave única e não pode ser reativada.

Não foi definida nem implementada qualquer fórmula de média, ponderação,
nota mínima de aprovação, recuperação ou recurso. `results.score` representa
apenas uma nota numa escala individual limitada por `max_score`.

## Migrations e seeds

- `database/migrations/001_initial_schema.sql`: tabelas, índices, FKs e CHECKs.
- `database/migrations/002_academic_integrity.sql`: procedimentos e triggers
  para integridade transacional.
- `database/migrations/003_users.sql`: contas de utilizador, perfil e estado.
- `database/migrations/004_sessions.sql`: armazenamento de sessões de login.
- `database/migrations/006_course_modules.sql`: módulos curriculares por curso.
- `database/migrations/009_safe_archival.sql`: estados de arquivo/desativação,
  verificações para novas relações e restrição de eliminação do histórico de
  correções.
- `database/migrations/010_enrollment_states_academic_records.sql`: estados
  aprovados de inscrição, snapshots acadêmicos por inscrição e capacidade
  baseada apenas em inscrições confirmadas.
- `database/migrations/012_recurring_schedules_and_rooms.sql`: salas, horários
  recorrentes, dias ISO, origem de geração das sessões e integridade de sala/turno.
- `database/seeds/001_demo_data.sql`: dados exclusivamente fictícios.

O executor suporta MySQL 8.0.16+ e MariaDB 10.6+. DDL não é transacional em
MySQL/MariaDB; em caso de falha parcial, o executor para e exige inspeção
manual. As migrations não apagam tabelas nem dados. Seeds correm uma vez por
ficheiro dentro de transação, com histórico e checksum.
Antes de aplicar a migration 009, criar e validar um backup restaurável; a
migration não foi executada como parte desta alteração.
O executor não suporta rollback; a migration 006 é aditiva e não preenche
planos de cursos existentes sem dados de origem.

## Testes de integração

`npm test` executa testes do parser SQL e tenta os testes reais de integridade
quando `TEST_DB_*` aponta para uma base dedicada, já migrada, e distinta de
`DB_NAME`. Os testes de integração fazem fixtures dentro de uma transação e
revertem-nas. Sem uma base de teste, ficam explicitamente ignorados.
