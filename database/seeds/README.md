# Seeds de demonstração

Execute `npm run db:seed` apenas numa base de dados de desenvolvimento ou
demonstração, depois de aplicar todas as migrations. Os ficheiros são aplicados
por ordem e o runner regista os respetivos checksums; voltar a executar uma
seed já registada não repete as inserções.

`001_demo_data.sql` cria cursos, formadores, formandos, turmas, inscrições,
atribuições, sessões, presenças e avaliações fictícias. `002_demo_curriculum.sql`
acrescenta módulos, sessões teóricas e práticas e avaliações por módulo para
demonstrar os workflows académicos. Todos os registos usam IDs reservados de
demonstração.

As seeds não criam contas de utilizador nem passwords. Crie o administrador
inicial através de `npm run db:create-admin`; depois, como administrador,
crie a conta do operador e as contas de formador na interface de gestão de
utilizadores, associando cada formador ao respetivo registo de demonstração.
Não existe conta de formando nesta versão.

Execute seeds apenas numa base própria. Se um ID reservado já existir, a
transação dessa seed falha sem substituir os dados existentes. O runner recusa
alterações em ficheiros de seed já aplicados.
