// Public client configuration. Private signing material remains in Supabase Vault.
window.GEOREDE_CONFIG = {"supabaseUrl": "https://uzsmsecjgmzlfdafyjai.supabase.co", "publishableKey": "sb_publishable_KP6pUOtCB5U_KvA2Z25ghw_n-Xqqbmq","readOnlyPreview":!["painel.gnevesmt.com.br","gneves-control.pages.dev"].includes(window.location.hostname)};

// Ativa somente a interface. O servidor restringe os equipamentos e valida o Master.
window.GEOREDE_CONFIG.sessionPresence = !window.GEOREDE_CONFIG.readOnlyPreview;
