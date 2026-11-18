# Modelo relacional

## Diagrama lógico

```text
courses 1 ─── N classes
classes 1 ─── N enrollments N ─── 1 students
classes N ─── N trainers (trainer_assignments)
classes 1 ─── N lessons
classes 1 ─── N assessments
lessons 1 ─── N attendance N ─── 1 enrollments
assessments 1 ─── N results N ─── 1 enrollments
users (admin, trainer, student accounts)
```

`attendance` e `results` guardam também `class_id`. Chaves estrangeiras
compostas asseguram que as duas referências associadas pertencem à mesma
turma. `lessons(class_id, trainer_id)` referencia a atribuição do formador,
impedindo aulas atribuídas a formadores não relacionados com a turma.

## Tabelas

| Tabela | Chave primária | Relações e garantias |
|---|---|---|
| `courses` | `id BIGINT UNSIGNED` | Curso; duração positiva quando indicada. |
| `trainers` | `id BIGINT UNSIGNED` | Formador; índice por apelido/nome. |
| `students` | `id BIGINT UNSIGNED` | Formando; índice por apelido/nome. |
| `classes` | `id BIGINT UNSIGNED` | FK para curso; capacidade positiva, datas ordenadas e contador de inscrições limitado à capacidade. |
| `enrollments` | `id BIGINT UNSIGNED` | FK para turma/formando; UNIQUE `(class_id, student_id)` e chave `(id, class_id)` para FKs compostas. |
| `trainer_assignments` | `(class_id, trainer_id)` | UNIQUE efetivo pela PK composta; uma atribuição por par turma/formador. |
| `lessons` | `id BIGINT UNSIGNED` | FK para turma e para atribuição `(class_id, trainer_id)`; fim posterior ao início. |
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
  a reserva no registo da turma. Só inscrições com estado `enrolled` contam.
- Triggers impedem inserir, alterar ou remover registos académicos em turmas
  `completed` ou `cancelled`.
- A aula referencia a atribuição `(class_id, trainer_id)` e uma validação
  transacional garante `assigned_at <= starts_at`. Alterar a data da
  atribuição também é impedido se invalidar uma aula existente.
- Triggers impedem resultados acima de `assessments.max_score` e reduções do
  máximo que invalidem resultados já registados.
- FKs usam `RESTRICT`; não há exclusões em cascata de histórico académico.

## Estados e decisões a confirmar

Foram modelados estados técnicos iniciais para turmas (`planned`, `active`,
`completed`, `cancelled`), inscrições (`enrolled`, `cancelled`, `completed`),
aulas (`scheduled`, `completed`, `cancelled`) e presenças (`present`, `absent`,
`late`, `excused`). Confirmar os estados e transições antes de implementar os
fluxos de negócio. Uma inscrição cancelada mantém a chave única e não pode ser
duplicada; a política de reativação ainda carece de decisão.

Não foi definida nem implementada qualquer fórmula de média, ponderação,
nota mínima de aprovação, recuperação ou recurso. `results.score` representa
apenas uma nota numa escala individual limitada por `max_score`.

## Migrations e seeds

- `database/migrations/001_initial_schema.sql`: tabelas, índices, FKs e CHECKs.
- `database/migrations/002_academic_integrity.sql`: procedimentos e triggers
  para integridade transacional.
- `database/migrations/003_users.sql`: contas de utilizador, perfil e estado.
- `database/migrations/004_sessions.sql`: armazenamento de sessões de login.
- `database/seeds/001_demo_data.sql`: dados exclusivamente fictícios.

O executor suporta MySQL 8.0.16+ e MariaDB 10.6+. DDL não é transacional em
MySQL/MariaDB; em caso de falha parcial, o executor para e exige inspeção
manual. As migrations não apagam tabelas nem dados. Seeds correm uma vez por
ficheiro dentro de transação, com histórico e checksum.

## Testes de integração

`npm test` executa testes do parser SQL e tenta os testes reais de integridade
quando `TEST_DB_*` aponta para uma base dedicada, já migrada, e distinta de
`DB_NAME`. Os testes de integração fazem fixtures dentro de uma transação e
revertem-nas. Sem uma base de teste, ficam explicitamente ignorados.
