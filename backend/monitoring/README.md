# Servidor e armazenamento no GNEVES Control

Área global exclusiva do Master, independente do cliente selecionado. Mostra dados já recebidos na nuvem; não representa filas locais nem comprova sincronização integral.

## Implementação

- `public.gneves_server_overview()` é um wrapper SECURITY INVOKER sem argumentos, executável apenas por `authenticated`.
- A implementação fica em `private.control_server_overview()`. Ela exige `auth.uid()` Master ativo e `session_id` pertencente ao usuário, existente e não expirado em Auth. Não confia em parâmetros de ator, cliente ou papel enviados pelo navegador.
- A leitura retorna somente totais, pastas, quantidades e histórico. Não expõe nomes de usuários, caminhos das fotos, chaves ou conteúdo de arquivos.
- Projetos, pontos e registros de fotos excluídos logicamente não entram nas contagens. Arquivos são contados separadamente, pois originais, miniaturas e registros não têm relação de um para um.
- Um coletor interno, sem permissão de execução para usuários, grava o último total diário em São Paulo. A execução é horária, minuto 7, por `pg_cron`; retém 90 dias. Nenhum segredo de serviço nem chamada HTTP é necessário.
- O histórico começa na implantação. Consultar o painel não escreve amostras. O crescimento é a variação líquida entre os dias medidos, incluindo exclusões.
- A comparação com 100 GB e o simulador são informativos. Não consultam o plano, orçamento, câmbio, franquia restante, egress ou fatura oficiais. A simulação inclui apenas assinatura inicial e armazenamento constante por um mês inteiro.
- Backup e telemetria dos aparelhos ficam explicitamente como não monitorados ou pendentes. Nenhuma cópia foi criada por essa funcionalidade.

## Implantação e recuperação

1. Aplicar `../migrations/20261216024645_control_server_monitoring.sql` no projeto atual.
2. Executar `install_schedule.sql` como administrador PostgreSQL. A extensão pg_cron precisa estar disponível. O script agenda o coletor e grava a primeira medição.
3. Conferir a tabela de amostras e o job `gneves-server-monitor-hourly`; depois da próxima execução, conferir `cron.job_run_details`.
4. Publicar o frontend somente após a função existir. Entrar como Master e abrir **Servidor**. Testar também que outro perfil não pode consultar a RPC.
5. Em caso de reversão, restaurar somente os arquivos desta alteração e usar `rollback.sql`. O script remove somente as funções e o job desta funcionalidade; preserva os registros para diagnóstico.

## Pendências e procedimentos

| Prioridade | Pendência | Procedimento para concluir |
| --- | --- | --- |
| 1 | Plano e controle financeiro | Contratar o plano escolhido em conta do titular. Conferir as cotas e o limite de gastos no Supabase; definir orçamento e responsáveis. Nenhuma contratação foi feita nesta entrega. |
| 1 | Backup independente | Escolher armazenamento em outra conta/estrutura, periodicidade e retenção. Guardar credenciais apenas no servidor. Copiar banco e arquivos separadamente, verificar integridade e testar restauração completa com vínculos projeto/ponto/foto. |
| 1 | Registro de backups no Control | Integrar o executor das cópias com registros de início, conclusão, falha, volume e última recuperação testada. Só então mostrar sucesso ou falha de backup. |
| 2 | Uso oficial e alertas | Confirmar API e permissões disponíveis para consumo/faturamento da organização. Usar credencial restrita no servidor, coletar periodicamente e distinguir estimativa de fatura. Definir limites e canal autorizado para avisos; nenhum envio de mensagem foi configurado. |
| 2 | Telemetria de sincronização | Adaptar App e Office para enviar última sincronização, número de itens/fotos pendentes, erros e versão. Autenticar por usuário/dispositivo e separar clientes. Sem conexão, mostrar horário da última informação, sem presumir presença online. |
| 2 | Escala de 100 equipamentos | Preparar ambiente e massa de teste; simular retomada após perda de sinal, envio simultâneo, reenvio, duplicação e conflitos. Dimensionar recursos pelos resultados, sem testes de carga em produção. |
| 3 | Conferência de fotos | Reconciliar referências de originais e miniaturas com os objetos reais, incluindo exclusões e possíveis registros pendentes. Diferença de contagem não é prova de perda. |
| 3 | Limpeza e arquivamento | Definir retenção por cliente e arquivamento de versões. Excluir apenas após política aprovada e backup testado. Esta entrega não exclui projetos, fotos nem instaladores. |

## Testes

`npm test` em `gneves-control/` inclui controles de acesso e catálogo Office existentes, cálculos/escape/erros do monitor, permissões reais em PostgreSQL local e navegação responsiva com HTTP simulado. Nenhum teste cria ou modifica contas de usuários reais.

A mudança foi desenvolvida em ramificação separada e incorporou a Central Office e o favicon já publicados em main. Não modifica o handler georede-access-v2 nem suas regras de acesso.

## Situação desta entrega

- Estrutura SQL implantada no Supabase; primeira medição registrada e job horário ativo.
- Verificação real em transação somente leitura confirmou consulta de Master com sessão existente e bloqueio de sessão inválida.
- Frontend e testes integrados localmente à versão que inclui a Central Office e o favicon.
- Suíte completa aprovada: 26 testes unitários, 21 testes de banco/HTTP, 26 fluxos de interface, 112 verificações de auditoria e 5 fluxos do monitoramento.
- Publicação no repositório público e no Control explicitamente autorizada pelo titular em 16/12/2026. A versão incorporou os limites por cliente e filial da PR #6 antes da publicação. O job horário teve execução automática com sucesso no servidor.
- Nenhuma compra de plano, backup externo, integração financeira ou alteração dos aplicativos instalados foi realizada.
