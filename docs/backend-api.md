# API backend

A API usa JSON, está sob `/api` e não habilita CORS. Sirva o cliente no mesmo
origin ou defina uma política CORS explícita antes de separar domínios.

## Autenticação e sessão

| Método | Caminho | Acesso |
|---|---|---|
| `GET` | `/api/auth/csrf` | Público; cria sessão e devolve `csrfToken`. |
| `POST` | `/api/auth/login` | Público com CSRF; recebe `email`, `password`. |
| `POST` | `/api/auth/logout` | Sessão autenticada e CSRF. |
| `GET` | `/api/auth/me` | Sessão autenticada. |

O cliente deve guardar o token CSRF em memória e enviá-lo em `X-CSRF-Token` em
todo `POST`, `PUT`, `PATCH` ou `DELETE`. O cookie de sessão é HttpOnly,
SameSite=Lax e Secure em produção. Login regenera o ID de sessão. O registo
inicial de administrador é exclusivamente CLI: `npm run db:create-admin`.

## Recursos académicos

Todos os recursos exigem sessão `admin`. Cada coleção implementa:

| Método | Caminho | Ação |
|---|---|---|
| `GET` | `/api/{collection}` | Lista paginada; suporta `limit` (1-100), `offset` e filtros permitidos por recurso. |
| `POST` | `/api/{collection}` | Cria e devolve o registo (`201`). |
| `GET` | `/api/{collection}/{id}` | Lê um registo. |
| `PATCH` | `/api/{collection}/{id}` | Atualiza campos permitidos. |
| `DELETE` | `/api/{collection}/{id}` | Remove (`204`), sujeito a FKs/regras do banco. |

Coleções: `courses`, `trainers`, `students`, `classes`, `enrollments`,
`trainer-assignments`, `lessons`, `attendance`, `assessments` e `results`.
`trainer-assignments` usa chave composta e os caminhos
`/api/trainer-assignments/{classId}/{trainerId}` para leitura, atualização e
remoção.

Listas devolvem `{ "data": [], "pagination": { "limit": 25, "offset": 0, "total": 0 } }`.
IDs em parâmetros são strings decimais positivas. Campos não reconhecidos ou
payloads inválidos são rejeitados.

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
sem repetir os valores enviados.

## Limites pendentes

- Perfis `trainer` e `student` autenticam, mas ainda não têm matriz de acesso;
  por segurança, todas as rotas de gestão permanecem admin-only.
- Associação entre utilizadores e registos `trainers`/`students` não está
  definida no modelo atual.
- Fuso horário para valores `DATETIME`, transições de estado e políticas de
  auditoria ainda carecem de decisão.
- Fórmula de médias, pesos, nota mínima, recuperação e recurso não são
  implementados.
