# Acesso aos aplicativos e perfis do painel

Esta alteração separa Mobile/Desktop do tipo Operador/Administrador. Um usuário existente pode receber os dois aplicativos sem novo login, senha ou promoção administrativa. Usuários Mobile continuam exigindo filial e vaga disponível, inclusive administradores que também usem Mobile.

A aba **Perfis e permissões** configura nome, nível e consulta/edição por área do painel: Usuários, Filiais, Dispositivos, Licença e regras e Perfis. O Master atribui os perfis ao editar o usuário. A definição de perfis, os limites de filiais e as licenças continuam sob controle exclusivo do Master. O tipo Administrador e a autorização Desktop são necessários para entrar no painel; liberar Desktop a um Operador não o promove.

Os perfis iniciais são Operador (nível 1), Consulta (2) e Administrador (3). As permissões são verificadas no backend e os dados de áreas sem consulta são omitidos do dashboard. As filiais continuam limitando os usuários e dispositivos administráveis. Nenhum login é unificado ou removido automaticamente, inclusive contas diferentes pertencentes à mesma pessoa.

## Implantação

1. Aplicar `migrations/access_profiles.sql` e `migrations/device_platform_guard.sql`, nesta ordem, no projeto já usado pelo painel. A migração preserva as autorizações de plataformas existentes e atribui um perfil equivalente a cada tipo atual.
2. Executar `tests/access_profiles.sql`: os cenários revertem suas alterações em subtransação e conferem que os usuários reais permanecem idênticos.
3. Implantar `functions/georede-access-v2/index.ts` e `handler.ts`, preservando `verify_jwt=false`. O handler mantém a validação explícita de usuário e sessão no servidor.
4. Publicar `gneves-control/` na hospedagem existente somente após o backend estar disponível.

`npm run test:unit` em `gneves-control/` verifica o handler, as permissões da interface, os domínios de produção e os fluxos de publicação existentes. `npm test` acrescenta os testes de navegador existentes; exige Chromium instalado pelo Playwright.

O escopo das permissões desta versão são as áreas do painel administrativo. Elas não controlam botões nem edição de arquivos locais dentro dos aplicativos instalados. As autorizações Mobile/Desktop são conferidas na emissão da licença dos aplicativos. As regras de projeto e sincronização existentes são preservadas.
