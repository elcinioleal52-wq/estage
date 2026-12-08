# Plano técnico — aplicação Desktop ESTAGE

**Estado:** proposta; nenhuma integração Electron foi implementada.  
**Alvos:** Linux e Windows, mantendo Node.js 24, Express, HTML/CSS/JavaScript
existente e MariaDB/MySQL.

## 1. Arquitetura recomendada

Adotar Electron como shell, com processo principal responsável por iniciar e
encerrar um processo Node.js/Express empacotado. O frontend atual permanece
servido por HTTP local e continua a chamar a API same-origin. A janela não deve
usar `file://` para carregar a aplicação nem receber acesso Node.js direto.

No modo de computador único, o Express escuta apenas em loopback. A porta deve
ser alocada sem colisões ou escolhida por mecanismo controlado; o processo
principal aguarda prontidão via handshake local antes de abrir a janela e
termina o backend na saída. O endpoint atual `/api/health` é estático e não
serve como verificação de prontidão DB; a definição de readiness é pré-requisito
antes de depender dela.

No modo LAN, a instalação servidor continua a ser a instância backend/Express
central, e os clientes desktop conectam-se por HTTPS à origem configurada. Não
expor um Express local por cliente como substituto implícito de servidor
multiutilizador. Uma escolha de modo de conexão deve ser explícita.

## 2. Segurança do shell

- `contextIsolation: true`, `nodeIntegration: false` e `sandbox: true` sempre
  que compatível com as dependências e o preload.
- Preload mínimo; sem expor objetos genéricos `ipcRenderer`, filesystem ou
  shell ao renderer.
- IPC apenas para ações enumeradas, com validação de payload e origem/janela.
- CSP restritiva; manter chamadas API na origem local controlada ou no servidor
  HTTPS configurado. Não relaxar CSP globalmente para facilitar packaging.
- Abrir links externos por browser do sistema com allowlist de protocolos; não
  permitir navegação arbitrária no webview.
- Não guardar password MariaDB em `localStorage`, ficheiros de preferências sem
  proteção ou variáveis incluídas no instalador.
- Credenciais, quando inevitáveis no cliente, devem usar o armazenamento seguro
  do sistema operativo; preferir que o renderer nunca veja credenciais DB.
- Tratar XSS do renderer como acesso à sessão local; preservar CSRF, cookies e
  validação de origem. Testar a política `SameSite`/`Secure` no origin local.

## 3. Comparação da base de dados

| Modelo | Vantagens | Limitações e requisitos |
|---|---|---|
| MariaDB local no computador | Pode funcionar sem rede externa; dados e app no mesmo host; latência reduzida. | Instalação/serviço, atualizações, permissões e backups por máquina; risco de múltiplas bases divergentes; dados deixam de ser automaticamente partilhados. Um cliente desktop não deve instalar ou iniciar MariaDB com permissões elevadas sem um instalador/serviço deliberado. |
| MariaDB num servidor LAN | Uma única fonte de dados para vários postos; backups e administração centralizados; evita replicação/sincronização entre bases. | Requer rede e servidor disponível, DNS/IP estável, firewall restritiva, contas de privilégio mínimo e TLS; sem conectividade não há operação normal. Não oferecer modo offline com sincronização sem desenho separado de conflitos e reconciliação. |

**Recomendação inicial:** para instituição com vários utilizadores, usar MariaDB
central em LAN e cliente desktop como shell. Reservar DB local para instalação
individual validada, sem sincronização implícita. Não substituir MariaDB por
SQLite: triggers, locks, DDL, tipos, constraints, transações e serviços atuais
dependem de semântica MySQL/MariaDB; uma substituição exigiria análise de
compatibilidade, migração e concorrência.

Para ambos os modelos: migrações explícitas, backup antes de upgrades, contas
sem privilégios administrativos, TLS quando a conexão sair do host, restore
testado e nenhuma porta DB publicada diretamente na Internet.

## 4. Persistência, configuração e instalação

- **Dados institucionais:** fora da pasta de instalação e fora dos recursos
  somente de leitura do pacote. Definir caminhos por plataforma com diretórios
  de dados do utilizador/aplicação, permissões mínimas e política de backup.
- **Configuração:** guardar endpoint, modo e opções não secretas em ficheiro de
  configuração de utilizador, com validação e migração de versão.
- **Segredos:** usar keychain/credential store do sistema; não empacotar
  `.env`, password, `SESSION_SECRET` ou credencial de demonstração.
- **Uploads/documentos:** definir diretório persistente próprio, quota,
  validação de tipo/tamanho, backup e migração entre versões antes de ativar
  qualquer futura funcionalidade de importação.
- **Logs:** diretório de logs de utilizador/serviço, rotação e retenção
  documentadas, IDs de correlação e redação de dados pessoais.
- **Desinstalação:** remover executáveis/atalhos apenas; preservar base de dados,
  documentos, configurações e backups por omissão. Se for oferecida remoção de
  dados, exigir ação explícita e confirmação separada, com aviso claro.

### Empacotamento

**Linux**

- AppImage: distribuição portátil; testar dependências nativas, integração de
  desktop e atualização/assinatura. Não instala nem administra MariaDB por si.
- `.deb`: integração com Debian/Ubuntu, dependências e atalhos; testar upgrades
  e remoção sem apagar dados. Builds devem ser gerados em ambiente Linux
  compatível com a distribuição alvo.

**Windows**

- Instalador `.exe` (por exemplo, NSIS através de Electron Builder/Forge):
  instalação por utilizador ou máquina, atalhos, assinatura Authenticode e
  atualização. Testar Windows Defender/SmartScreen e instalação sem privilégios
  desnecessários.
- MSIX pode ser avaliado se a distribuição/gestão institucional exigir
  identidade de pacote; validar restrições de escrita, serviços e atualização.

Compilar e assinar artefactos em runners/hosts próprios de cada sistema; testar
instalação e upgrade em máquinas limpas. Módulos nativos Node (ex. `bcrypt`)
exigem binários compatíveis com versão Electron/ABI e arquitetura de destino.

## 5. Plano faseado

| Fase | Objetivo e prováveis ficheiros | Dependências e riscos | Testes e critério de conclusão |
|---|---|---|---|
| 1. Preparar backend | Separar criação/inicialização do servidor de `src/server.js`; tornar configuração e lifecycle injetáveis. | Preservar modo CLI/LAN; não quebrar `npm start` ou testes. | Testes de startup, config inválida, API/health; servidor web existente continua a arrancar da mesma forma. |
| 2. Integrar Electron | Adicionar processo main, janela e preload mínimo; novos ficheiros `desktop/main.*`, `desktop/preload.*`. | Dependência e ciclo de release Electron; evitar Node no renderer. | Testar políticas da BrowserWindow, preload API permitida, navegação e API same-origin em Linux/Windows. |
| 3. Processos e portas | Main inicia backend, escolhe endpoint controlado, aguarda prontidão, encerra filhos e gere falhas. | Porta ocupada, startup lento, crash, shutdown pendente. | Testes de porta em uso, readiness com DB indisponível, timeout, restart e ausência de processos órfãos. |
| 4. Configuração DB | UI segura para endpoint local/LAN, validação da conexão e gestão de modo. | Credenciais, firewall, certificados e erros de rede. | Testes sem segredos em logs; conexão recusada, timeout, TLS e recuperação de conexão. |
| 5. Segurança | CSP, isolamento, IPC allowlist, links externos e revisão de sessão/CSRF. | Origin local e secure cookies diferem de deployment HTTPS. | Testes de CSP, IPC inválido, navegação externa, renderer sem Node e teste de segurança estático. |
| 6. Persistência | Definir paths de dados, config, logs, documents/backups. | Permissões Linux/Windows, upgrades e diretórios protegidos. | Migração de paths, permissões mínimas, dados sobrevivem a upgrade/desinstalação e cópia de segurança restaurada. |
| 7. Instalador Linux | Produzir AppImage e `.deb` assinado/publicável. | ABI, bibliotecas nativas e distribuição alvo. | Instalação limpa, upgrade, execução sem root e remoção que preserva dados em cada alvo suportado. |
| 8. Instalador Windows | Produzir `.exe` e avaliar MSIX se necessário. | Assinatura, SmartScreen, antivírus, arquitetura e ABI nativa. | Instalação por utilizador, upgrade, desinstalação e validação em Windows suportado limpo. |
| 9. Instalação e atualização | Definir versionamento, migrações e atualização de aplicação separada da DB. | Atualização interrompida e incompatibilidade de schema. | Testar versões anterior/atual, rollback da aplicação, backup pré-schema e upgrade sem perda de dados. |
| 10. Desinstalação e recuperação | Documentar retenção de dados, backup/restore e recuperação. | Eliminação acidental ou dados órfãos. | Provar que uninstall mantém DB/documentos; restore completo e exercício de desastre com RPO/RTO aprovados. |

**Critério de aprovação global:** funcionamento validado em Linux e Windows,
sem privilégios desnecessários, processo backend gerido sem órfãos, acesso LAN
explícito, dados preservados fora do instalador, upgrade/restauro testados e
segurança Electron revista antes da distribuição.
