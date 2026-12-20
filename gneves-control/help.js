const descriptions={
 users:'Consulte usuários, perfis, situações e a origem dos cadastros.',devices:'Consulte aparelhos vinculados e suas autorizações de acesso.',
 sessions:'Consulte sessões e últimas atividades; uma sessão válida não confirma presença online.',deletions:'Consulte as evidências de exclusão, com data e login do responsável.',
 branches:'Consulte as filiais e os limites autorizados para cada uma.',rules:'Consulte e configure a licença conforme as permissões do seu perfil.',profiles:'Consulte os perfis e configure suas permissões quando autorizado.',updates:'Consulte versões e prepare publicações pelo fluxo autorizado.',
 newUser:'Cadastre um Operador ou Administrador dentro das permissões e limites autorizados.',newClient:'Cadastre um cliente e vincule o plano autorizado.',refresh:'Consulte novamente as informações disponíveis no servidor.',
 newBranch:'Cadastre uma filial e defina seu limite Mobile autorizado.',newProfile:'Defina as áreas de consulta e edição de um perfil.',enable:'Habilite o controle após conferir o vínculo de todos os usuários às filiais.',
 logout:'Encerre sua sessão administrativa.',cancel:'Feche o formulário sem salvar as alterações.',clearUserFilters:'Remova os filtros para consultar todas as contas disponíveis.',closeDetails:'Feche os detalhes e retorne à listagem.',
 refreshReleases:'Consulte novamente o histórico de versões disponíveis.',publishRelease:'Prepare a publicação da versão selecionada; será exigida confirmação.',confirmPublish:'Publique a versão conferida para os operadores.',cancelRelease:'Descarte a preparação sem alterar a versão publicada.',closePublishConfirm:'Retorne à preparação sem publicar a versão.'
};
export function installHelp(document,delay=2000){
 if(!document.defaultView?.MutationObserver)return;
 const window=document.defaultView;const bubble=document.createElement('div');bubble.id='contextHelp';bubble.role='tooltip';bubble.hidden=true;document.body.append(bubble);
 let timer,active;
 function text(button){if(button.dataset.help)return button.dataset.help;
 if(button.dataset.tab)return descriptions[button.dataset.tab];
 if(button.dataset.product)return 'Consulte a administração e a integração disponíveis para este sistema.';
 if(button.hasAttribute('data-toggle-password'))return button.getAttribute('aria-pressed')==='true'?'Oculte a senha na tela sem alterar o conteúdo.':'Mostre a senha digitada para conferir o conteúdo.';
 if(button.dataset.deleteUser)return 'Remova a conta selecionada após sua confirmação, preservando a evidência mínima da exclusão.';
 if(button.dataset.password)return 'Redefina a senha desta conta pelo fluxo administrativo autorizado.';
 if(button.dataset.approve)return 'Autorize o equipamento conforme a licença e as permissões disponíveis.';
 if(button.dataset.revoke)return 'Retire a autorização do aparelho; o bloqueio offline segue o prazo vigente.';
 if(button.dataset.editUser)return 'Altere os dados e aplicativos permitidos para esta conta.';
 if(button.dataset.editBranch)return 'Ajuste os limites desta filial conforme a licença autorizada.';
 if(button.dataset.assign)return 'Defina as filiais que este Administrador pode administrar.';
 if(button.dataset.editProfile)return 'Altere as permissões de consulta e edição deste perfil.';
 if(button.dataset.viewDevice)return 'Consulte o aparelho, seus usuários e o histórico de autorizações.';
 if(button.dataset.viewUser)return 'Consulte os dados e dispositivos vinculados a esta conta.';
 if(button.closest('#loginForm')&&button.type==='submit')return 'Entre no painel com o login e a senha cadastrados.';
 if(button.closest('#rulesForm')&&button.type==='submit')return 'Salve os prazos e regras da licença do cliente selecionado.';
 return descriptions[button.id]||(button.type==='submit'?'Envie os dados deste formulário para validação e confirmação.':'Use esta ação conforme as permissões do seu perfil.');}
 function hide(){window.clearTimeout(timer);if(active){const ids=(active.getAttribute('aria-describedby')||'').split(' ').filter(x=>x&&x!=='contextHelp');if(ids.length)active.setAttribute('aria-describedby',ids.join(' '));else active.removeAttribute('aria-describedby');}active=null;bubble.hidden=true;}
 function start(button){if(active===button)return;hide();active=button;timer=window.setTimeout(()=>{
  if(!button.isConnected)return hide();
  // A modal sits above the document, including fixed-position tooltips.
  const host=button.closest('dialog[open]')||document.body;
  if(bubble.parentElement!==host)host.append(bubble);
  bubble.textContent=text(button)+(button.disabled?' '+(button.dataset.unavailable||'Indisponível neste ambiente ou para o perfil atual.'):'');bubble.hidden=false;
  const rect=(button.closest('[data-disabled-help]')||button).getBoundingClientRect(),box=bubble.getBoundingClientRect();
  bubble.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-box.width-8))+'px';
  bubble.style.top=(rect.bottom+8+box.height<window.innerHeight?rect.bottom+8:Math.max(8,rect.top-box.height-8))+'px';
  button.setAttribute('aria-describedby',[(button.getAttribute('aria-describedby')||''),'contextHelp'].filter(Boolean).join(' '));
 },delay);}
 function target(event){const wrapper=event.target.closest('[data-disabled-help]');return event.target.closest('button')||wrapper?.querySelector('button');}
 document.addEventListener('pointerover',ev=>{const b=target(ev);if(b)start(b);});
 document.addEventListener('pointerout',ev=>{const b=target(ev);if(b&&!b.contains(ev.relatedTarget)&&!b.closest('[data-disabled-help]')?.contains(ev.relatedTarget))hide();});
 document.addEventListener('focusin',ev=>{const b=target(ev);if(b)start(b);});document.addEventListener('focusout',hide);
 document.addEventListener('keydown',ev=>{if(ev.key==='Escape')hide();});document.addEventListener('click',hide,true);
 window.addEventListener('resize',hide);document.addEventListener('scroll',hide,true);
 function scan(){document.querySelectorAll('button').forEach(button=>{
  if(button.disabled&&!button.parentElement.hasAttribute('data-disabled-help')){const wrapper=document.createElement('span');wrapper.dataset.disabledHelp='';wrapper.className='disabled-help';wrapper.tabIndex=0;wrapper.setAttribute('role','group');wrapper.setAttribute('aria-label',button.textContent.trim()+' — indisponível');button.before(wrapper);wrapper.append(button);}
  else if(!button.disabled&&button.parentElement.hasAttribute('data-disabled-help')){const wrapper=button.parentElement;wrapper.replaceWith(button);}
 });}
 new window.MutationObserver(scan).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});scan();
 return hide;
}
