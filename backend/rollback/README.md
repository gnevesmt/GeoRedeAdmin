# Contingência e reversão — revisão de acessos

Nenhuma migração desta entrega foi aplicada no projeto hospedado.

1. Antes de homologar, criar snapshot/backup do esquema e dos dados da homologação e registrar versões do serviço e frontend. Não usar contas reais para testar remoção.
2. Se apenas a interface precisar ser revertida, restaurar os arquivos do frontend da base anterior. Manter o serviço e a migração aditivos; a API antiga válida continua suportada. Uma interface antiga não mostra o histórico novo, mas não precisa apagar esse histórico.
3. Para suspender operações durante um incidente, habilitar a opção de servidor somente consulta, coordenando o impacto no serviço compartilhado. A configuração do navegador, isoladamente, não é um controle de segurança do servidor.
4. Não restaurar automaticamente as FKs históricas para `auth.users` depois que contas foram removidas: os UUIDs antigos têm de continuar referenciáveis. Não apagar `access_deletions`, `access_deleted_requests` ou o catálogo mínimo de autoria. A reversão de uma interface não pode permitir a recriação de contas excluídas.
5. Se uma exclusão estiver pendente, retomar pelo handler novo. Não reativar a conta nem trocar o serviço por uma versão que ignore a proteção pendente.
6. Caso seja necessário desfazer completamente uma migração na homologação descartável, restaurar o snapshot anterior integral desse ambiente após interromper os clientes de teste. Uma restauração assim é destrutiva e não deve ser executada no ambiente oficial como simples rollback de versão.

A recomendação após iniciar exclusões é reverter a UI se necessário e corrigir o serviço mantendo a trilha e as proteções aditivas. Não é possível “reativar” uma conta excluída: eventual novo cadastro recebe nova identidade. Esta documentação não autoriza restaurar, excluir ou alterar contas reais.
