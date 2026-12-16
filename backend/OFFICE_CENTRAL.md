# Central PontoGeo Office

A aba Office é exclusiva do Master e consulta os usuários, computadores e licença oficiais do cliente selecionado. As contas e as senhas continuam compartilhadas com o App.

- **Usuários:** filtrar autorizados/todos/sem Office; cadastrar conta com Office selecionado; autorizar ou retirar apenas Desktop. Não altera Mobile, perfil, filial, situação global, senha, sessões Auth ou dispositivos Mobile. Alterações do Office renovam somente `desktop_generation`; reenvios idênticos não renovam novamente. Owner, Master, o próprio administrador e contas em exclusão são protegidos.
- **Computadores:** vínculos Desktop, nome, sistema, versão instalada, última atividade, autorização/revogação com confirmação e histórico. A presença online não é inferida da última atividade. Os limites e as validações existentes continuam vigentes.
- **Licença:** consulta da assinatura compartilhada, vencimento, prazo offline e limite Desktop quando definido. Nenhum contrato ou prazo existente é modificado pela implantação.
- **Versões:** catálogo global administrativo de links permanentes já hospedados em `pontogeo-updates/office/releases/<versão>/`. O servidor verifica por HEAD o destino exato, tipo e tamanho, sem redirecionamentos. Não aceita URL temporária, credenciais ou outro host. Situações Em testes/Publicada/Arquivada não alteram o canal de atualização de nenhum cliente instalado. Arquivos históricos são identificados como tal; a versão 1.27.109 foi conferida e importada como **Arquivada**, sem ser promovida como atual.
- **Histórico:** snapshot do login autenticado do responsável, data, ação e alvo. Autorização de computadores reutiliza a evidência oficial já existente. Contas antigas sem autoria comprovada continuam “Não informado”.

A retirada da autorização é reconhecida na próxima validação online; concessões offline já emitidas duram até seu prazo vigente. Upload de novos instaladores e atualização automática do Windows ficam para uma etapa futura. A nova central não modifica os executáveis, projetos, pontos ou fotos dos clientes.

## Implantação

1. Executar a suíte completa em `gneves-control` (Node 24, Chromium/Playwright).
2. Aplicar `backend/migrations/20261216022950_control_office_central.sql` via ferramenta de migrations do Supabase. Cria apenas duas tabelas privadas e uma camada administrativa; preserva os handlers antigos. EXECUTE da função chamada pelo RPC fica concedido ao `service_role`, nunca anon/authenticated.
3. Publicar `georede-access-v2` com `index.ts`, `handler.ts`, `office-download.ts`. A autenticação própria e a verificação de sessão permanecem obrigatórias.
4. Publicar `gneves-control`. Não publicar o cliente Office/App nem trocar suas configurações.
5. Conferir o dashboard com o papel SQL efetivo `service_role`, a autorização dos objetos privados, o status do deploy e os arquivos públicos.

## Validação

Testes isolados usam PostgreSQL/PGlite, o handler HTTP real e Auth simulado; não criam nem alteram contas reais. Incluem permissões, rejeição de destinos externos/HTML/redirect, limite Desktop, proteção de contas, geração Mobile preservada, transições Desktop e autoria não falsificável. Os testes de navegador cobrem navegação, filtros, cancelamento/confirmação, detalhes, licença, catálogo, histórico, retorno ao App e quatro larguras de tela. A regressão anterior de login, cadastro, exclusão e APK continua na mesma suíte.
