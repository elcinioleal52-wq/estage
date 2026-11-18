# Campos dos formulários administrativos

Fonte: schemas Zod em `src/modules/resource-definition.js` e definições
registadas em `src/modules/*/index.js`. Campo com asterisco é obrigatório na
criação; campos opcionais podem ser omitidos. Emails, textos opcionais,
duração, descrição, local e prazo nullable podem ser enviados como `null` para
limpar. IDs são strings numéricas positivas. Estados enumerados são enviados
com os valores técnicos abaixo.

| Recurso | Obrigatórios | Opcionais aceites |
|---|---|---|
| Cursos | `name` (até 150) | `description` (texto), `duration_hours` (decimal positivo) |
| Formadores | `first_name` (100), `last_name` (100) | `email` (254), `phone` (32) |
| Formandos | `first_name` (100), `last_name` (100) | `email` (254), `phone` (32) |
| Turmas | `course_id`, `name` (150), `starts_on`, `ends_on`, `capacity` (1-65535) | `status`: `planned`, `active`, `completed`, `cancelled`; `location` (200) |
| Inscrições | `class_id`, `student_id` | `status`: `enrolled`, `cancelled`, `completed` |
| Atribuições | `class_id`, `trainer_id` | `assigned_at` (datetime local); atualização só aceita `assigned_at` pois a chave é composta |
| Aulas | `class_id`, `trainer_id`, `title` (180), `starts_at`, `ends_at` | `location` (200), `status`: `scheduled`, `completed`, `cancelled` |
| Presenças | `class_id`, `lesson_id`, `enrollment_id`, `status` | Sem campos opcionais |
| Avaliações | `class_id`, `title` (180), `max_score` (>0) | `description`, `due_at` |
| Resultados | `class_id`, `assessment_id`, `enrollment_id`, `score` (0-99999.99) | Sem campos opcionais |

Datas civis usam `YYYY-MM-DD`; datetimes aceitam ISO local
`YYYY-MM-DDTHH:mm[:ss[.ffffff]]`. O backend ainda não define timezone. IDs
relacionais são escolhidos a partir de listas consultadas à API, nunca de dados
embutidos na interface. As listas de seleção consultam até 100 registos, o
limite máximo da API.

Listagem oferece pesquisa apenas para recursos cujos schemas definem campos
pesquisáveis; filtros de estado só são apresentados onde a API aceita o filtro.
Campos internos (`id`, timestamps geridos, `enrolled_count`) não são editáveis.
