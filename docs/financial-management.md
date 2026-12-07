# Gestão financeira

## Auditoria anterior à implementação

As migrations 001–012, os módulos académicos, os serviços, as rotas e os testes não continham preços de cursos/turmas, planos por inscrição, prestações, pagamentos, recibos ou relatórios financeiros. Existiam snapshots académicos de inscrição e históricos de workflows, mas não um ledger financeiro. A migration 013 acrescenta o domínio financeiro sem alterar essas estruturas académicas.

## Modelo e regras

- `courses.default_price` guarda o preço padrão; `classes.price` recebe uma cópia no momento da criação. Alterar o curso não altera turmas existentes; o operador pode alterar o preço de uma turma.
- Cada inscrição recebe um plano com snapshots do preço, taxa e limites vigentes. O limite específico do curso prevalece sobre o limite global.
- O total é calculado em cêntimos com `base_price × (1 + rate × installment_count)`. As prestações são distribuídas em Kz e a última absorve a diferença de arredondamento.
- A confirmação da inscrição congela o plano. Antes da confirmação, o operador pode alterar a quantidade de prestações desde que não haja pagamentos.
- Pagamentos e alocações são gravados numa transação. O operador indica e confirma a distribuição; não existe alocação automática porque o sistema não define datas de vencimento.
- A chave de idempotência e o bloqueio transacional da inscrição protegem os registos concorrentes. Pagamentos, alocações, reversões, recibos e auditoria não podem ser apagados ou alterados; a reversão é integral e conserva o pagamento original.
- Os saldos são derivados das prestações e alocações não revertidas. Relatórios aceitam filtros por curso, turma, inscrição e período; exports disponibilizam PDF e XLSX.
- Recibos guardam snapshots dos dados identificativos disponíveis e referenciam o pagamento existente. Emitir novamente o recibo não cria outro pagamento.
- Só `admin` consulta/altera configurações e preços padrão do curso. Só `institution_staff` acede a preços de turma, planos, pagamentos, reversões, recibos e relatórios. Os formadores não têm acesso financeiro.

## Rotas

Base: `/api/finance`.

| Perfil | Operações |
|---|---|
| Administrador | `GET/PATCH /settings`, `GET /courses`, `PATCH /courses/:id` |
| Operador | `GET /classes`, `PATCH /classes/:id/price`, `GET /historical-plans`, `POST /historical-plans/:id/regularization`, `GET /reports`, `GET /reports.pdf`, `GET /reports.xlsx`, `GET /enrollments/:id`, `PUT /enrollments/:id/plan`, `POST /enrollments/:id/payments`, `POST /payments/:id/reversal`, `POST /payments/:id/receipt`, `GET /receipts/:id`, `GET /receipts/:id/pdf` |
| Formador | Nenhuma rota financeira |

Todas as operações de escrita exigem motivo onde há alteração de preço, configuração, plano ou reversão. A proteção por perfil é aplicada no backend.

## Limitações e migração de dados existentes

Antes da migration 013 não havia preços financeiros históricos que pudessem ser migrados com fidelidade. Para preservar cada inscrição existente e não inventar um preço, a migration cria planos de uma prestação com preço `0,00 Kz`, taxa inicial `0%` e marca-os como `is_migration_backfill`. O placeholder não é mostrado como preço, saldo ou dívida; os relatórios omitem o plano até à regularização.

A regularização controlada preserva snapshots imutáveis do plano e da prestação antigos, exige valor efetivamente confirmado, origem da informação e motivo, e grava ator, data/hora e valores anteriores/posteriores no histórico. O novo plano mantém o marcador de backfill, fica congelado e usa uma prestação sem acréscimo; essa configuração representa o valor confirmado como total, não uma política de prestações. Pagamentos ou recibos existentes bloqueiam a operação; não são apagados nem transferidos. A repetição da regularização é rejeitada.

O backend exige a concessão explícita e verificável `financial.backfill.regularize` a um utilizador `institution_staff`. Não há concessão automática por papel nem interface para conceder a permissão. A tabela de concessões é imutável; até decisão institucional sobre quem pode conceder esta permissão e como o fará, a operação permanece bloqueada. A instituição também deve confirmar que o valor recolhido na origem significa o total do plano de uma prestação; nenhum valor é calculado automaticamente para os casos históricos.

Não são criadas datas ou periodicidade de vencimento. Sem vencimentos, o sistema não classifica prestações como vencidas e não escolhe automaticamente a prestação a pagar. A distribuição é explícita pelo operador. As reversões são integrais; não foi criada alteração direta do valor de um pagamento.
