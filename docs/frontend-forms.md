# Campos dos formulários administrativos

Fonte: schemas Zod em `src/modules/resource-definition.js` e definições
registadas em `src/modules/*/index.js`. Campo com asterisco é obrigatório na
criação; campos opcionais podem ser omitidos. Emails, textos opcionais,
duração, descrição, local e prazo nullable podem ser enviados como `null` para
limpar. IDs são strings numéricas positivas. Estados enumerados são enviados
com os valores técnicos abaixo. Os IDs relacionais são chaves internas enviadas
à API; a interface apresenta nomes e designações obtidos das relações do
registo, incluindo inscrições e sessões.

| Recurso | Obrigatórios | Opcionais aceites |
|---|---|---|
| Cursos | `name` (até 150) | `description` (texto), `duration_hours` (decimal positivo) |
| Formadores | `first_name` (100), `last_name` (100) | `email` (254), `phone` (32) |
| Formandos | `first_name` (100), `last_name` (100) | `email` (254), `phone` (32) |
| Turmas | `course_id`, `name` (150), `starts_on`, `ends_on`, `capacity` (1-65535) | `status`: `planned`, `active`, `completed`, `cancelled`; `location` (200) |
| Inscrições | `class_id`, `student_id` | `status`: `pending`, `confirmed`, `cancelled`, `completed`, `deserted` |
| Atribuições | `class_id`, `trainer_id` | `assigned_at` (datetime local); atualização só aceita `assigned_at` pois a chave é composta |
| Aulas | `class_id`, `trainer_id`, `title` (180), `starts_at`, `ends_at` | `location` (200), `status`: `scheduled`, `completed`, `cancelled` |
| Presenças | `class_id`, `lesson_id`, `enrollment_id`, `status` | Sem campos opcionais |
| Avaliações | `class_id`, `title` (180), `max_score` (>0) | `description`, `due_at` |
| Resultados | `class_id`, `assessment_id`, `enrollment_id`, `score` (0-99999.99) | Sem campos opcionais |

O formulário de curso cria/edita o plano curricular no mesmo pedido
transacional: cada módulo exige nome, descrição, horas teóricas e práticas
(não negativas) e conteúdos programáticos. Os planos criados ou substituídos
devem conter pelo menos um módulo. A ordem é definida pelos controlos de
reordenação e persistida como posição começando em 1. Cursos existentes não
recebem módulos fictícios; um plano pode ser preenchido ao editar o curso.
Quando um curso antigo não possui módulos, a alteração apenas dos dados gerais
não exige nem cria módulos. Escritas diretas na base de dados devem respeitar
o mínimo de um módulo nos planos submetidos; a aplicação não cria triggers ou
outras constraints para aplicar essa regra.

Datas civis usam `YYYY-MM-DD`; datetimes aceitam ISO local
`YYYY-MM-DDTHH:mm[:ss[.ffffff]]`. O backend ainda não define timezone. IDs
relacionais são escolhidos a partir de listas consultadas à API, nunca de dados
embutidos na interface. As listas de seleção consultam até 100 registos, o
limite máximo da API.

Listagem oferece pesquisa apenas para recursos cujos schemas definem campos
pesquisáveis; filtros de estado só são apresentados onde a API aceita o filtro.
Campos internos (`id`, timestamps geridos, `enrolled_count`) não são editáveis.
