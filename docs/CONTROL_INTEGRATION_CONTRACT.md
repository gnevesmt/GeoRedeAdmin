# Contrato de integração — GNEVES Control, Office e App

Contrato de desenvolvimento da versão 0.4.0. Não representa implantação em produção. Mesma fonte oficial, mesmo `auth.users.id`/`profiles.id`/`organization_members.user_id`; não há cadastro paralelo. Os nomes legados são preservados por compatibilidade.

## Serviços existentes e autenticação

| Serviço | Uso |
| --- | --- |
| `POST /functions/v1/georede-access-login` | Login existente; preservado |
| `POST /functions/v1/georede-access-v2` | Administração autenticada; resposta JSON com `ok` ou `error` |
| `POST /functions/v1/georede-access-lease` | Autorização offline assinada existente; preservada |
| `/auth/v1/token?grant_type=refresh_token`, `/auth/v1/logout` | Renovação/saída existentes |
| `georede-admin` | Endpoint aposentado: 410. Não utilizar para novos trabalhos |

Usar `apikey` pública e `Authorization: Bearer <access_token>`; nunca incluir `service_role` no Office, App ou navegador. O serviço obtém o ator por `auth.getUser`, confere `session_id` com `georede_access_session_valid` e aplica escopo/permissões no banco. Não confia em ator, perfil Master, criador ou origem fornecidos no JSON.

## Cadastro e repetição

`create_user`: manter `organization_id`, `branch_id`, `username`, `full_name`, `password`, `member_role`, `mobile_allowed`, `desktop_allowed` e, quando o Master estiver autorizado, `permission_profile_id`.

Novos clientes devem gerar e persistir um UUID `request_id` por tentativa lógica de cadastro, reutilizando o mesmo UUID ao repetir após timeout. Não gerar um novo UUID em cada retentativa. A requisição canônica deve permanecer a mesma. A senha não é persistida nas reservas e não é redefinida ao repetir um cadastro já concluído. O retorno contém `user_id`, sempre a mesma identidade quando se repete a solicitação concluída.

| Rótulo | Código existente |
| --- | --- |
| Operador | `member` |
| Administrador | `admin`; preservar `owner` ao editar o proprietário protegido |
| Master | Registro em `platform_admins`; não é opção de cadastro |

Administrador delega somente a uma filial que administra e usa o perfil administrativo predefinido. Não pode atribuir perfis personalizados, conceder outras filiais, criar Master, administrar outro cliente ou alterar contas administrativas protegidas. O acesso Mobile/Desktop é independente do tipo. A cota usa o bloqueio da organização e reservas válidas; Mobile respeita a mesma função `private.access_seats` vigente.

`request_id` é opcional para preservar chamadas antigas válidas. Chamadas antigas continuam sujeitas à unicidade e à cota, mas não dispõem da mesma retomada idempotente de um novo cliente que persiste a chave. Elas não podem sobrescrever metadados de autoria.

Se um login já pertenceu a uma conta excluída, `recreate_deleted:true` e uma nova `request_id` são necessários, após confirmação explícita do operador administrativo no formulário. Retentativas antigas com chave vinculada à conta excluída são recusadas. O novo cadastro recebe um UUID novo e não herda acesso, projetos, dispositivos ou sessões.

## Leitura do dashboard

Os campos antigos são preservados. `access_audit_version:1` identifica a extensão; sua ausência indica servidor anterior e a interface não inventa os dados ausentes.

| Bloco / campo | Semântica |
| --- | --- |
| `users[].user_id`, `username`, `full_name`, `role`, `active`, `profile_active`, `branch_id` | Cadastro oficial e situação efetiva |
| `users[].creator_id`, `creator_login` | Criador original; a coluna mostra o login, não o tipo Master/Administrador |
| `users[].creation_source` | `control` → Painel de Controle; `office` → PontoGeo Office; nulo → Não informado |
| `users[].created_at` | Data original disponível; para antigos sem trilha, data comprovada do perfil |
| `users[].deletion_pending` | Remoção iniciada e ainda não confirmada; não oferecer reativação |
| `devices[].id`, `device_key`, `kind`, `user_id` | Vínculo existente de aparelho e conta. `mobile`/`desktop` exibem App/Office |
| `devices[].status` | `active`: Autorizado; `revoked`: Revogado; `pending`: Pendente |
| `devices[].approved_login`, `revoked_login` | Responsáveis registrados; nulo quando não comprovados |
| `devices[].activated_at`, `revoked_at`, `last_seen_at` | Datas reais disponíveis, sem presumir presença |
| `devices[].device_history[]` | Transições de autorização com UUID/login de ator, data e origem comprovada |
| `sessions[]` | Sessão Auth, usuário, data e última atividade; `valid`/`expired`, com `presence:'unconfirmed'` |
| `sessions[].device_id`, `application` | Nulos no serviço atual: não existe vínculo comprovado entre Auth e aparelho |
| `deletions[]` | Evidência mínima de remoção ou operação pendente, visível ao Master |
| `account_counts` | Contagens separadas de administradores, contas Mobile, identificadores autorizados e sessões |

Não importar os arrays de volta como se fossem cadastros novos. A sincronização de trabalho não é um mecanismo de reconstrução de contas ausentes. Preservar UUIDs oficiais e nunca recriar localmente uma conta que o serviço informou como removida ou bloqueada.

## Origem e responsabilidade

O login do ator é resolvido pelo servidor e registrado no momento da criação ou autorização. A coluna não deve ser substituída pelo usuário que editou ou sincronizou por último. O nome pode complementar nos detalhes.

A chamada do painel web é identificada pelo canal permitido de administração. O handler ignora `_source`, `creator_login` e outros campos de auditoria enviados pelo cliente. Chamadas nativas antigas sem canal confirmado permanecem com origem nula, mesmo que o login do criador tenha sido registrado.

O handler possui contexto interno opcional `source:'office'`, configurável exclusivamente no servidor para um canal Office validado, nunca por um parâmetro público. **Esse canal ainda não foi implantado nem atribuído a uma URL nesta entrega.** Não ativar essa opção globalmente no endpoint compartilhado, pois classificaria cadastros web como Office. A próxima integração deve definir e validar o canal Office, documentar sua URL real e exercitá-lo com o executável; até lá, a origem permanece “Não informado”. Não inferir a origem apenas pela falta de `Origin`, User-Agent ou um campo livre do cliente.

## Ativar, inativar e excluir

| Ação | Corpo adicional | Resultado |
| --- | --- | --- |
| `set_user_state` | `user_id`, `active` booleano, `organization_id` | Habilita ou bloqueia conforme permissões/cota. Inativar também remove sessões da conta; preserva o cadastro |
| `save_user` | Campos existentes de edição | Continua compatível; não apaga autoria/origem. Conta em exclusão não pode ser alterada |
| `delete_user` | `user_id`, `confirm_login`, UUID `request_id`, `organization_id` | Inicia ou retoma a exclusão autenticada. O painel obtém `confirm_login` da conta selecionada após o clique explícito em Confirmar exclusão, sem pedir redigitação. Sucesso somente após remoção confirmada |
| `approve_device` / `revoke_device` | `device_id`, `organization_id` | Regras existentes de autorização/substituição e nova auditoria |
| `reset_password` | `user_id`, `password`, `organization_id` | Fluxo existente preservado |

`delete_user` faz `prepare_delete` no RPC privado, bloqueia a conta, invalida sessões, prepara vínculos operacionais, chama Auth Admin `deleteUser(user_id,false)` e faz `finish_delete`. Estes nomes são passos internos do serviço; não são ações públicas adicionais para clientes finais.

Se houver falha após bloquear ou após remover Auth, o serviço não informa sucesso. Repetir a operação com a mesma conta/chave retoma o processo; a verificação final do banco impede sucesso antes da remoção. O registro é único por identidade. A evidência não contém senha, hash, token nem cópia integral do perfil.

O catálogo `private.access_identity_refs` preserva somente UUIDs necessários a referências históricas; não é cadastro ativo. `private.access_deleted_requests` conserva somente a associação mínima de requisição/ator/identidade para bloquear retentativas atrasadas. Evidências não consomem licenças.

A remoção Auth pode ser recusada por dependências adicionais, inclusive Storage no ambiente hospedado. Nesse caso a operação fica pendente e a conta bloqueada. O fluxo não apaga arquivos para contornar o erro. Validar essa situação com dados descartáveis antes de qualquer liberação oficial.

## Erros e compatibilidade

| HTTP / código | Comportamento do cliente |
| --- | --- |
| 400 | Corrigir formato, campos obrigatórios, UUIDs ou confirmação de login |
| 401 | Sessão inválida/revogada: interromper a operação e usar o login autorizado. Não insistir com token antigo |
| 403 | Fora do escopo, Master protegido, perfil sem permissão ou servidor somente consulta; não tentar outro ator/cliente |
| 409 | Unicidade, cota, chave reutilizada com outro cadastro ou exclusão pendente |
| 409 `code:'deletion_pending'` | Conta bloqueada, remoção não concluída. Manter a mesma operação e permitir retomar; não exibir “excluído” |
| 500 ou timeout | Estado pode ser incerto. Consultar e repetir com a mesma chave, sem criar outra conta automaticamente |

Não alterar limites, credenciais ou conexões existentes para adequar a tela. Não renomear códigos em uso. Os campos adicionais são aditivos. A ausência de metadados em clientes antigos não apaga a trilha existente.

## Dependências específicas dos clientes

- **Office 1.27.124:** o adaptador `BranchAdminService` já possui `clients`, `dashboard`, `create_user`, `save_user`, autorização/revogação e redefinição. O serviço padrão `ClientAdminService` continua no endpoint aposentado; conferir o lançador realmente usado antes de mudar qualquer fluxo. Adicionar seleção explícita de Operador/Administrador, persistência de `request_id`, suporte às três ações de conta e leitura dos novos detalhes. Manter a identidade da sessão oficial e selecionar a filial conforme o servidor. A origem Office depende do canal validado mencionado acima.
- **App:** continuar usando a sessão/lease já suportadas pelo build; não adicionar administração a perfis que não a possuem. Validar bloqueio online e validade offline, manter o mesmo `user_id` e não reconstruir contas removidas. Sem dados suficientes, mostrar última atividade e presença não confirmada. Há código v2 inspecionado na 1.9.151, mas builds e aparelhos em uso ainda precisam de validação.
- **Sessões por equipamento e presença.** A lista geral preserva os acessos das versões anteriores. O painel adicional considera apenas os vínculos verificados no piloto a seguir.

## Extensão de presença v1 em piloto restrito

O servidor admite uma instalação móvel e uma de desktop cadastradas em lista privada. Confere o cliente, a conta, a filial aplicável, a geração da autorização, a data de ativação e o dispositivo a cada sinal. Uma troca ou nova autorização do equipamento exige nova seleção. A lista pública do código não contém dados das instalações.

| Serviço autenticado | Operações |
| --- | --- |
| `POST /functions/v1/georede-access-presence` | `challenge`, `bind_session`, `heartbeat`, `offline`, `report_activity`, `report_offline_events`, `close_session` |
| `POST /functions/v1/georede-access-session-admin` | Apenas Master nas origens do Control. Aceita `list_sessions`, `session_history`, `approve_session_key` e `reject_session_key` com cliente explícito |

1. O cliente usa a sessão autenticada vigente e gera uma chave P-256 local. O servidor emite um desafio de uso único e verifica a prova assinada. A chave privada permanece no equipamento.
2. Antes de aprovar, o Master confere a conta, o equipamento e os 64 caracteres da impressão digital SHA-256 exibida localmente. A aprovação vale apenas para o piloto. O próximo vínculo assinado associa a sessão à instalação.
3. O servidor registra a hora da comunicação e preserva a hora original de cada atividade aceita. Uma repetição do mesmo evento não soma atividade. O monitor envia metadados de eventos sem coordenadas, fotos ou conteúdo de projetos.
4. A saída encerra o vínculo de presença e o cliente solicita separadamente a saída da sessão de autenticação. O painel do piloto não encerra sessões remotamente. A licença offline mantém suas próprias regras.

| Indicador | Interpretação |
| --- | --- |
| Online | Sessão válida e sinal recebido há menos de 180 segundos, sem aviso de modo offline |
| Offline informado | O servidor recebeu o aviso do aplicativo. A validade da licença offline depende do mecanismo existente |
| Sem comunicação | Passaram pelo menos 180 segundos sem sinal e sem aviso. O aplicativo pode estar suspenso ou sem rede |
| Expirada | Prazo de sessão vencido conforme a autenticação. A ausência de sinal por si só mantém a validade independente |
| Última atividade | Horário do último evento de uso conhecido. Sinais periódicos atualizam somente a comunicação |

O histórico exibe até 200 eventos recebidos nos últimos 90 dias. A desativação da seleção privada suspende os sinais sem alterar as licenças. Uma falha nessa extensão deve preservar o login, a operação local e a sincronização existente.
