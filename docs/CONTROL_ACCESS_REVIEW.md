# GNEVES Control — atualização de acessos para revisão

Versão de desenvolvimento: **0.4.0**. Escopo solicitado por Gilmar em 15/12/2026. Esta versão está preparada em branch separada, sem publicação em produção, sem migração no banco hospedado e sem alteração de contas reais.

## O que foi implementado

- Interface escura azul petróleo/teal, navegação lateral, cabeçalhos compactos, filtros automáticos, tabelas com rolagem própria e adaptação a telas menores.
- Áreas de Usuários, Dispositivos, Sessões e Exclusões, preservando Filiais, Licença e regras, Perfis e permissões e o fluxo de atualizações existente.
- Pesquisa por nome/login e filtros de tipo, situação, origem e filial. Detalhes individuais de usuários e equipamentos, com navegação entre seus registros.
- `Criado por` contém o **login original** do responsável, gravado pelo servidor, e permanece estável após edição ou requisições antigas sem os novos campos. Dados antigos não comprovados mostram “Não informado”.
- Cadastro explícito de Operador ou Administrador. Um Administrador pode criar outro Administrador somente em filial atribuída, com o perfil administrativo predefinido e sem poderes Master. Alterar perfis e atribuir outras filiais continuam exclusivos do Master.
- Ações distintas Ativar, Inativar e Excluir. A exclusão mostra o nome e o login da conta e exige clicar em Confirmar exclusão, sem redigitação. Mantém evidência mínima separada. A conta em exclusão fica bloqueada até a conclusão, com possibilidade de retomar após falha.
- Exclusão definitiva pelo Auth Admin, com confirmação posterior no banco. Retentativas não duplicam evidências. Projetos, pontos e fotos preservam conteúdo e UUIDs de autoria histórica; contas criadas pelo usuário excluído conservam a identificação do criador original.
- Proteção contra recriar a identidade removida e contra repetir uma requisição de cadastro já excluída. Reutilizar um login exige uma nova solicitação e confirmação expressa de criar nova identidade, sem herdar sessões ou privilégios.
- Histórico de mudanças de autorização de dispositivos com login do responsável e horário. As autorizações e os vínculos de outras contas são preservados ao excluir um usuário.
- Sessões válidas e última atividade são mostradas sem presumir presença online. Os serviços atuais não comprovam o vínculo entre cada sessão Auth e seu aparelho: esses campos permanecem “Não informado”.
- Balões em botões e ícones após aproximadamente dois segundos, também por foco de teclado, com fechamento ao sair, navegar, pressionar Esc ou mudar a área visível. Controles desabilitados recebem foco por um invólucro e explicam sua indisponibilidade.

A autenticação foi preservada. Após a solicitação de Gilmar para aplicar a tela de login aprovada, o visual recebeu a marca clara sem caixa branca, composição em duas colunas, fundo geométrico, controle de senha por ícone de olho e botão Entrar no painel.

## Conferência do ambiente existente

| Item | Evidência conferida |
| --- | --- |
| Repositório do Control | `gnevesmt/GeoRedeAdmin`, base `main` no início do trabalho |
| Página publicada | `https://gneves-control.pages.dev`, configuração pública e `app.js` conferidos por leitura |
| Correspondência do frontend | `app.js` publicado idêntico ao da base do repositório; SHA-256 `d2c78d37faaf96780073a3187960ff051b92b9f44dbdedc51b9b54a2829be8db` |
| Serviço de dados/autenticação | Projeto Supabase `uzsmsecjgmzlfdafyjai` / `georede-cloud` |
| Serviço administrativo | `georede-access-v2` v6, código implantado conferido e correspondente ao handler da base |
| Login e autorização offline | `georede-access-login` e `georede-access-lease`; preservados |
| API antiga | `georede-admin` retorna 410; não foi reativada |
| Perfis existentes | `organization_members.role`: `member`, `admin`, `owner`; Master em `platform_admins` |
| Segurança do RPC | `georede_access_admin` executável por `service_role`, sem execução por `anon` ou `authenticated` |
| Office 1.27.124 | Branch `codex/office-1.27.124-jumper-pesquisa`, commit `362fe186f7c753427b273f3fcd1acc54c7a793d6`, leitura apenas |
| Office: comportamento encontrado | `ClientAdminService` mantém o caminho antigo; `BranchAdminService` usa v2 no lançador de homologação. Não afirmar que o executável instalado usa v2 sem teste |
| App inspecionado | Código 1.9.151, commit `f2f54b96a6620bdc8ec8d79e59ff7675a9e5abba`, com acesso v2 condicionado ao build |
| Versões observadas no serviço | Registros Mobile de 1.9.82, 1.9.114, 1.9.126, 1.9.141, 1.9.144 e 1.9.151, além de identificadores de teste; não provam quais instalações continuam em uso |

As configurações de implantação da conta Cloudflare não foram auditadas. A correspondência foi confirmada pelo conteúdo servido. Nenhum arquivo do Office ou App foi alterado.

## Contagens e diferenças que exigem atenção

| Informação | Tratamento nesta versão |
| --- | --- |
| Administradores do cliente | Contas `admin`/`owner` do escopo; limite específico de administradores não identificado nas regras vigentes, portanto “—”, sem assumir a cota de Desktop como cota de administradores |
| Vagas Mobile | Mesmo consumo da função vigente `private.access_seats`: membros ativos Mobile e reservas válidas, por filial. Inativos não consomem essa cota segundo a regra já existente |
| Contas Mobile cadastradas | Contagem de cadastros com `mobile_allowed`, separada do consumo das vagas |
| Equipamentos | Identificadores estáveis distintos autorizados, removendo apenas o prefixo de usuário usado pelo serviço. Não utiliza sessões como aparelhos |
| Sessões | Registros válidos de `auth.sessions`, com conta e vínculo ativos. Não representam presença online confirmada |
| Prazo offline | Mantido. Não há promessa de bloqueio instantâneo em equipamento sem comunicação |
| Origem Office | Requisições nativas antigas sem canal comprovado mostram “Não informado”. O contrato descreve a dependência de adaptação do Office; não se aceita `_source` ou criador enviados pelo usuário como verdade |
| Histórico antigo | Não foi reconstruído por suposição. Eventos novos passam a registrar o responsável autenticado |

## Testes executados

Comando completo em `gneves-control/`: `npm ci`, instalar o Chromium suportado pelo Playwright e executar `npm test`. Quando necessário, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` seleciona um Chromium instalado. Neste ambiente foi usado um Chromium obtido do pacote oficial do registro npm `@sparticuz/chromium`, somente como ferramenta temporária de teste, sem adicionar essa dependência ao produto.

| Camada | Resultado |
| --- | --- |
| Testes unitários já existentes | 21 aprovados, incluindo permissões, login, visibilidade de senha e publicação de APK |
| PostgreSQL local e HTTP | 13 testes aprovados, executando a migração e as funções SQL reais em PGlite, com autenticação simulada |
| Fluxos existentes no navegador | 26 fluxos aprovados com respostas HTTP de teste |
| Nova interface com SQL e handler reais locais | 41 verificações aprovadas: cadastros dos dois tipos, login do criador, filtros, detalhes, estados, exclusão com confirmação/cancelamento, histórico de dispositivos, sessão sem presença presumida e balões |
| Responsividade | 1536, 1365, 1024, 760 e 390 px; zoom CSS 100%, 125% e 150%; rolagem das tabelas e navegação móvel sem sobreposição |
| Evidências | Capturas das telas efetivamente implementadas, com contas exclusivamente sintéticas |

Os testes de SQL verificam cota da última vaga, restrições por filial, proibição de Master, repetição de cadastro, autoria estável, invalidação de sessões, remoção de Auth/perfil, preservação dos dados de trabalho, compartilhamento de equipamento e histórico de outra conta, reaproveitamento explícito de login com nova identidade, RLS e negação de leitura das tabelas privadas. O teste HTTP também simula perda da resposta após completar cadastro e após remover Auth, retomando sem duplicação ou falso sucesso.

**Limites da validação:** PGlite executa PostgreSQL local, mas não é o GoTrue hospedado nem um teste de concorrência entre conexões de rede independentes. As duas reservas da última vaga foram verificadas com requisições concorrentes serializadas pelo banco local. O bloqueio `FOR UPDATE` do cliente também está presente na implementação; sua concorrência real ainda deve ser ensaiada em uma homologação isolada do Supabase. Os testes de zoom usaram zoom CSS, não o zoom nativo de todos os navegadores. Não houve teste em celulares físicos, execução do Office instalado, autenticação GoTrue real ou exercício da remoção com objetos Storage pertencentes a um usuário real. Esses testes continuam pendentes e nenhum deles foi substituído por uma afirmação de sincronização completa.

## Arquivos e migração

| Arquivo | Finalidade |
| --- | --- |
| `gneves-control/index.html`, `access.css` | Organização do painel e estilos responsivos |
| `gneves-control/app.js`, `access-view.js` | Filtros, detalhes, indicadores, formulários e ações de conta |
| `gneves-control/help.js` | Balões de ajuda por mouse e teclado |
| `backend/functions/georede-access-v2/handler.ts`, `index.ts` | Orquestração idempotente, exclusão recuperável e opção de servidor somente consulta |
| `backend/migrations/20261216010857_control_access_audit.sql` | Auditoria privada, referências históricas, proteções e extensões compatíveis das funções existentes |
| `backend/tests/fixtures/live-schema.sql` | Snapshot **somente de esquema**, com Auth reduzido simulado. Não contém dados reais |
| `backend/tests/access-audit.test.mjs`, `access-http.test.mjs`, `test-service.mjs`, `check-schema.mjs` | Testes de banco e serviço em ambiente local descartável |
| `gneves-control/tests/audit-ui.test.mjs` | Testes do painel sobre o handler e o banco locais |
| `docs/CONTROL_INTEGRATION_CONTRACT.md` | Contrato para as próximas atualizações de Office/App |
| `backend/rollback/README.md` | Reversão segura sem apagar evidências nem dados de trabalho |

A migração mantém assinaturas públicas e códigos existentes. Cria tabelas privadas com RLS e sem acesso para clientes públicos; a leitura continua mediada pelo serviço administrativo. Redireciona somente as FKs de autoria histórica para um catálogo mínimo de UUIDs, permitindo remover a conta sem alterar o conteúdo de projetos/fotos/pontos. Esse ajuste precisa de homologação antes de aplicar no banco oficial.

## Ordem de liberação proposta

1. Revisar esta branch e as capturas. Não mesclar nem publicar ainda.
2. Preparar uma homologação isolada com o esquema equivalente, contas descartáveis e credenciais próprias. Nunca reutilizar a conexão de produção para testar exclusões. Atualizar a configuração pública da cópia de homologação, mantendo a conexão oficial intacta.
3. Conferir o esquema e as funções contra a base capturada, duplicidades de reservas e dependências Auth/Storage. Aplicar a migração somente nessa homologação. Não aplicar novamente as migrações antigas já existentes.
4. Implantar o handler compatível na homologação; `GNEVES_CONTROL_READ_ONLY=true` bloqueia gravações no servidor quando se deseja somente consulta. Não ativar essa variável no serviço de produção compartilhado para testar uma prévia.
5. Exercitar GoTrue, falhas parciais, concorrência real e exclusão de contas descartáveis com arquivos Storage. Se o Auth negar a remoção por dependências, a conta permanece bloqueada e a operação pendente; não há sucesso falso.
6. Coordenar as adaptações do Office/App pelo contrato, sem bloquear versões antigas válidas. Validar Office 1.27.124 e as versões Mobile realmente em operação, mantendo os limites contratados.
7. Somente após autorização explícita de Gilmar, agendar a migração oficial, o serviço e o frontend, nessa ordem, com plano de contingência.

Esta entrega é revisável e testada localmente. A homologação hospedada e os testes com clientes reais continuam pendentes; produção permanece intacta.
