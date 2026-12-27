import {createServerPanel} from './server-panel.js';
import {renderAudit,showUserDetails,showDeviceDetails} from './access-view.js?v=20261216-limites';
import {installHelp} from './help.js?v=20261220';
import {createReleasePanel} from './releases.js';
import {createOfficePanel} from './office.js?v=20261220';
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Nome interno de configuração e endpoints mantidos para compatibilidade com o backend existente. 
const cfg=window.GEOREDE_CONFIG||{};const PREVIEW_MODE=cfg.readOnlyPreview===true;let session,role,clients=[],plans=[],data={},org,editing;
function notice(message,bad=false){$('#notice').hidden=false;$('#notice').textContent=message;$('#notice').className=bad?'danger':'';}
function configured(){if(!cfg.supabaseUrl||!cfg.publishableKey)throw Error('Configure o projeto Supabase antes de entrar.');const url=new URL(cfg.supabaseUrl);if(url.protocol!=='https:'||url.username||url.password||url.port||!['','/'].includes(url.pathname)||url.search||url.hash)throw Error('Informe a URL HTTPS pública do projeto, sem credenciais ou caminhos.');}
async function http(path,body,withAuth=true,signal){configured();const r=await fetch(cfg.supabaseUrl.replace(/\/$/,'')+path,{method:'POST',headers:{'content-type':'application/json',apikey:cfg.publishableKey,...(withAuth?{authorization:'Bearer '+session.access_token}:{})},body:JSON.stringify(body),signal});const j=await r.json();if(!r.ok||j.error)throw Object.assign(Error(j.error||j.message||'Operação não concluída.'),{status:r.status});return j;}
// A simultaneous snapshot and a manual action must share one refresh token exchange.
let renewing;
async function ensureSession(){
 if(!session)throw Error('Entre novamente no painel.');
 if(session.expires_at*1000<Date.now()+60000){
  const current=session;
  renewing??=http('/auth/v1/token?grant_type=refresh_token',{refresh_token:current.refresh_token},false)
    .then(next=>{if(session===current)session=next;}).finally(()=>{renewing=null;});
  await renewing;
 }
 if(!session)throw Error('Entre novamente no painel.');
}
async function api(action,values={}){
 if(PREVIEW_MODE&&!['clients','dashboard'].includes(action))throw Error('Homologação em modo consulta: alterações administrativas estão bloqueadas.');
 await ensureSession();
 return http('/functions/v1/georede-access-v2',{action,organization_id:org,...values});
}
// Only this adapter can reach the pilot. The legacy admin handler is not its fallback.
const presenceEnabled=cfg.sessionPresence===true;
async function sessionApi(action,values){
 const read=['list_sessions','session_history'].includes(action);
 const scope=values.organization_id;
 const allowed=()=>presenceEnabled && role==='master' && scope && org===scope && loadedOrg===scope;
 if(!allowed() || (!read && (PREVIEW_MODE || !['approve_session_key','reject_session_key'].includes(action))))
  throw Object.assign(Error('Operação de presença indisponível.'),{status:403});
 await ensureSession();
 if(!allowed())throw Object.assign(Error('O cliente selecionado mudou.'),{status:403});
 const {session_id,key_id,fingerprint}=values;
 return http('/functions/v1/georede-access-session-admin',{action,organization_id:scope,session_id,key_id,fingerprint},true,AbortSignal.timeout(12000));
}
async function releaseRequest(action,values={},file=null,progress=()=>{}) {
 if(PREVIEW_MODE&&action!=='list')throw Error('Homologação em modo consulta: publicação de APKs bloqueada.');
 if(!session)throw Error('Entre novamente com o login Master.');
 await ensureSession();
 return new Promise((resolve,reject)=>{
  const xhr=new XMLHttpRequest();xhr.open('POST',cfg.supabaseUrl.replace(/\/$/,'')+'/functions/v1/pontogeo-release-admin'+(file?'?action=analyze':''));
  xhr.setRequestHeader('apikey',cfg.publishableKey);xhr.setRequestHeader('authorization','Bearer '+session.access_token);
  xhr.setRequestHeader('content-type',file?'application/vnd.android.package-archive':'application/json');xhr.responseType='json';xhr.timeout=150000;
  xhr.upload.onprogress=event=>{if(event.lengthComputable)progress(Math.round(event.loaded*100/event.total));};
  xhr.onload=()=>{const result=xhr.response;if(xhr.status<200||xhr.status>=300||!result||result.error)reject(Error(result?.error||'A publicação não foi concluída. Atualize o histórico.'));else resolve(result);};
  xhr.onerror=xhr.ontimeout=()=>reject(Error('A conexão foi interrompida. Atualize o histórico para conferir a situação.'));
  xhr.send(file||JSON.stringify({action,...values}));
 });
}
const AREAS={users:'Usuários',branches:'Filiais',devices:'Dispositivos',rules:'Licença e regras',profiles:'Perfis e permissões'};
const can=(area,edit=false)=>role==='master'||(data.permissions?.[area]?.view===true&&(!edit||data.permissions?.[area]?.edit===true));
let serverPanel, sessionPanel, loadedOrg, dashboardVersion=0, presenceGeneration=0;
let filterOffice=false;
function showAllAccess(show){
 $('#sessionLegacy').hidden=!show;
 const toggle=$('#allAccess');
 if(toggle){
  toggle.setAttribute('aria-expanded',String(show));
  toggle.textContent=show?'Ocultar lista geral de acessos':'Mostrar lista geral de acessos';
 }
}
$('#allAccess')?.addEventListener('click',()=>showAllAccess($('#sessionLegacy').hidden));
async function updateSessions(){
 const generation=++presenceGeneration;
 if(!presenceEnabled)return;
 const active=()=>generation===presenceGeneration && !$('[data-panel=sessions]').hidden && role==='master' && org && loadedOrg===org;
 if(!active()){sessionPanel?.suspend();filterOffice=false;return;}
 try{
  if(!sessionPanel){
   // A missing optional asset must never break login or another product.
   const {createSessionPanel}=await import('./session-panel.js?v=20261220');
   if(!active())return;
   sessionPanel=createSessionPanel({api:sessionApi,notice,readOnly:PREVIEW_MODE,
     getState:()=>({role,org:loadedOrg===org?org:null,data,clients})});
  }
  showAllAccess(false);
  $('#sessionPilot').hidden=false;
  sessionPanel.activate();
  if(filterOffice)sessionPanel.office();
 }catch{
  sessionPanel?.suspend();
  showAllAccess(true);
  $('#sessionPilot').hidden=true;
  notice('Presença indisponível. A consulta original continua disponível.',true);
 }finally{if(generation===presenceGeneration)filterOffice=false;}
}
async function serverRequest(){if(role!=='master'||!session)throw Error('Acesso exclusivo do Master.');await ensureSession();return http('/rest/v1/rpc/gneves_server_overview',{});}
const releasePanel=createReleasePanel(releaseRequest,{readOnly:PREVIEW_MODE});
const officePanel=createOfficePanel({getState:()=>({data,clients,org,role}),api,refresh:loadClients,open,notice,newUser:()=>userEditor(null,'office'),configureAdministratorLimit:administratorLimitEditor,readOnly:PREVIEW_MODE});
async function loadClients(){const r=await api('clients');role=r.role;clients=r.clients;plans=r.plans;$('#roleName').textContent=role==='master'?'Master • administração central':'Administrador Desktop • filiais atribuídas';org=clients.some(c=>c.id===org)?org:clients[0]?.id;$('#clientSelect').innerHTML=clients.map(c=>`<option value="${esc(c.id)}">${esc(c.trade_name||c.legal_name)}</option>`).join('');$('#clientSelect').value=org||'';await refresh();}
async function refresh(){
 const version=++dashboardVersion, requested=org;
 if(loadedOrg!==requested){
  ++presenceGeneration;sessionPanel?.suspend();
  $('#sessionRows').replaceChildren();
 }
 const next=requested?await api('dashboard'):{};
 if(version!==dashboardVersion||requested!==org)return;
 data=next;loadedOrg=requested;render();$('#newUser').disabled=!org;$('#newBranch').disabled=!org;$('#rulesForm button.primary').disabled=!org;$$('[data-master]').forEach(e=>e.hidden=role!=='master');releasePanel.setAccess(role==='master');applyPermissions();officePanel.render();activateProduct($$('[data-product]').find(b=>b.getAttribute('aria-selected')==='true')?.dataset.product||'pontogeo');lockPreviewControls();}
function render(){
 const branches=data.branches||[],users=data.users||[],rules=data.rules||{};
 $('#branchCount').textContent=branches.length;$('#seatCount').textContent=branches.reduce((n,b)=>n+b.used,0)+' / '+branches.reduce((n,b)=>n+b.mobile_limit,0);$('#expiryContext').textContent=data.license?.current_period_end?new Date(data.license.current_period_end).toLocaleDateString('pt-BR'):'—';$('#offlineContext').textContent=(rules.offline_hours??72)+' horas';
 const bn=id=>branches.find(b=>b.id===id)?.name||'—';
 $('#branchRows').innerHTML=branches.map(b=>`<tr><td>${esc(b.name)}</td><td>${b.used} / ${b.mobile_limit}</td><td>${b.active?'Ativa':'Inativa'}</td>${role==='master'?`<td><button data-edit-branch="${esc(b.id)}">Editar limite</button></td>`:''}</tr>`).join('')||'<tr><td colspan="4">Nenhuma filial atribuída.</td></tr>';
 const savedBranch=$('#branchFilter').value;$('#branchFilter').innerHTML='<option value="">Todas</option>'+branches.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('');$('#branchFilter').value=branches.some(b=>b.id===savedBranch)?savedBranch:'';
 renderAudit(document,data,role,can('users',true));
 for(const k of ['offline_hours','replacement_limit','replacement_window_days'])$('#rulesForm').elements[k].value=rules[k]??'';
 const expiry=new Date(data.license?.current_period_end);$('#rulesForm').elements.expires_at.value=Number.isNaN(expiry.valueOf())?'':new Date(expiry-expiry.getTimezoneOffset()*60000).toISOString().slice(0,16);
 $$('#rulesForm input').forEach(e=>e.disabled=role!=='master'||!org);$('#activation').textContent=!org?'Cadastre o primeiro cliente para definir suas filiais e acessos.':rules.enabled?'Controle por filial habilitado neste ambiente.':'Controle v2 desativado. O Master deve mapear os usuários existentes antes de ativar.';$('#enable').disabled=!org||rules.enabled===true;
}
const input=(label,name,value='',type='text',extra='')=>type==='password'?`<label for="editor-password">${label} (mínimo 8 caracteres)</label><div class="password-control"><input id="editor-password" name="${name}" type="password" value="${esc(value)}" ${extra}><button type="button" data-toggle-password aria-controls="editor-password" aria-label="Exibir senha" aria-pressed="false">Exibir</button></div>`:`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
function setPasswordVisibility(button,visible){const field=document.getElementById(button.getAttribute('aria-controls'));if(!field)return;field.type=visible?'text':'password';if(!button.classList.contains('password-eye'))button.textContent=visible?'Ocultar':'Exibir';button.setAttribute('aria-label',visible?'Ocultar senha':'Exibir senha');button.setAttribute('aria-pressed',String(visible));}
function hidePasswords(form){form.querySelectorAll('[data-toggle-password]').forEach(b=>setPasswordVisibility(b,false));}
document.addEventListener('click',e=>{const b=e.target.closest('[data-toggle-password]');if(b)setPasswordVisibility(b,b.getAttribute('aria-pressed')!=='true');});
$('#loginForm').addEventListener('reset',()=>hidePasswords($('#loginForm')));
$('#editor').addEventListener('close',()=>{hidePasswords($('#editorForm'));$('#editorForm').reset();});
const branchSelect=value=>`<label>Filial<select name="branch_id" required>${(data.branches||[]).filter(b=>b.active).map(b=>`<option value="${esc(b.id)}" ${b.id===value?'selected':''}>${esc(b.name)} (${b.used}/${b.mobile_limit})</option>`).join('')}</select></label>`;
function open(title,fields,save,submitLabel='Salvar'){$('#editorForm').oninput=null;$('#editorForm button[type=submit]').textContent=submitLabel;$('#editorTitle').textContent=title;$('#editorFields').innerHTML=fields;$('#editorError').textContent='';editing=save;$('#editor').showModal();}
function userEditor(u,platform='mobile'){
 const requestId=crypto.randomUUID();
 const profileOptions=(data.permission_profiles||[]).filter(p=>p.active);
 open(u?'Editar usuário':'Cadastrar usuário',input('Nome completo','full_name',u?.full_name,'text','required maxlength="120"')+input('Login','username',u?.username,'text','required pattern="[a-z0-9._-]{3,60}"')+(u?'':input('Senha temporária','password','','password','required minlength="8" autocomplete="new-password"'))+
 (!u||role==='master'?`<label>Tipo de usuário<select name="member_role"><option value="member" ${!u||u.role==='member'?'selected':''}>Operador</option><option value="${u?.role==='owner'?'owner':'admin'}" ${u&&u.role!=='member'?'selected':''}>Administrador</option></select></label>`:'')+
 `<fieldset><legend>Aplicativos autorizados</legend><p class="small">Use o mesmo login e senha nos aplicativos selecionados.</p><label class="check"><input name="mobile_allowed" type="checkbox" ${u?u.mobile_allowed?'checked':'':platform==='mobile'?'checked':''}>Mobile</label><label class="check"><input name="desktop_allowed" type="checkbox" ${u?u.desktop_allowed?'checked':'':platform==='office'?'checked':''}>Desktop</label></fieldset>`+
 (role==='master'&&profileOptions.length?`<label>Perfil de permissões do painel<select name="permission_profile_id">${profileOptions.map(p=>`<option value="${esc(p.id)}" ${p.id===u?.permission_profile_id||(!u&&p.name==='Operador')?'selected':''}>${esc(p.name)} · Nível ${p.level}</option>`).join('')}</select></label><p class="small">O tipo Administrador permite entrar no painel. O perfil define as áreas de consulta e edição. O acesso aos aplicativos é independente.</p>`:'')+
 branchSelect(u?.branch_id)+(!u?'<label class="check"><input type="checkbox" name="recreate_deleted">Criar uma nova identidade se este login pertenceu a uma conta excluída</label>':'')+(u?`<label class="check"><input name="active" type="checkbox" ${u.active?'checked':''}>Usuário ativo</label>`:''),async fd=>{
  const mobile=fd.has('mobile_allowed'),desktop=fd.has('desktop_allowed');
  if(!mobile&&!desktop)throw Error('Selecione Mobile, Desktop ou ambos.');
  let values={...Object.fromEntries(fd),mobile_allowed:mobile,desktop_allowed:desktop,...(!u?{request_id:requestId,recreate_deleted:fd.has('recreate_deleted')}:{})};
  if(u)values={...values,user_id:u.user_id,active:fd.has('active')};
  await api(u?'save_user':'create_user',values);
 });
 const form=$('#editorForm'),roleField=form.elements.member_role;
 const updateBranch=()=>{const needsBranch=true;const field=form.elements.branch_id;field.disabled=!needsBranch;field.required=needsBranch;field.parentElement.hidden=!needsBranch;};
 form.elements.mobile_allowed.onchange=updateBranch;
 if(roleField)roleField.onchange=()=>{if(!u&&form.elements.permission_profile_id){const name=roleField.value==='member'?'Operador':'Administrador';const profile=profileOptions.find(p=>p.name===name);if(profile)form.elements.permission_profile_id.value=profile.id;}updateBranch();};
 updateBranch();
}
function administratorLimitEditor(){accessLimitEditor('administrators');}
function accessLimitEditor(product='administrators'){
 if(role!=='master'||!org)return;
 const limits=data.access_limits||{},admin=product==='administrators',branches=limits.branches||[],total=admin?limits.administrator_limit:limits.mobile_limit;
 const used=admin?(limits.administrator_registered??0)+(limits.administrator_reserved??0):limits.mobile_used??0;
 open(admin?'Limites de administradores':'Limites de operadores do App',`<p>Cliente: <b>${esc(clients.find(c=>c.id===org)?.trade_name||clients.find(c=>c.id===org)?.legal_name)}</b></p>`+input('Limite total do cliente','total_limit',total??'','number','required min="0" max="10000" step="1"')+`<p class="small">${used} vagas ocupadas ou reservadas no cliente.${admin?' Contas administrativas inativas também contam; o Master fica fora.':limits.mobile_inherited_limit!=null?' Teto vigente da licença Mobile: '+esc(limits.mobile_inherited_limit)+'.':''}</p><div class="scroll limit-allocation"><table><thead><tr><th>Filial</th><th>Ocupadas / reservadas</th><th>Limite da filial</th></tr></thead><tbody>`+branches.map(b=>`<tr><td>${esc(b.name)}${b.active?'':' (inativa)'}</td><td>${esc(admin?b.administrator_used:b.mobile_used)}</td><td><input aria-label="Limite ${esc(b.name)}" name="branch_${esc(b.branch_id)}" type="number" min="0" max="10000" step="1" required value="${esc(admin?(b.administrator_limit??b.administrator_used):b.mobile_limit)}"></td></tr>`).join('')+`</tbody></table></div><p id="limitAllocationNote" class="small" aria-live="polite"></p>`+(admin&&limits.administrator_unassigned?`<p class="small">${esc(limits.administrator_unassigned)} conta(s) administrativa(s) antiga(s) sem filial. Continuam no total do cliente; atribua a filial em Editar usuário.</p>`:'')+'<p class="small">A soma dos limites das filiais, inclusive inativas, não pode ultrapassar o total do cliente. Cada limite deve comportar os usuários e reservas atuais. Novos administradores devem ter filial. Cada conta é contada na sua filial de cadastro. Permissões para administrar outras filiais não duplicam a conta. A distribuição não altera senhas ou encerra acessos existentes.</p>',fd=>{
  const totalLimit=Number(fd.get('total_limit')),branchLimits=branches.map(b=>({branch_id:b.branch_id,limit:Number(fd.get('branch_'+b.branch_id))}));
  if(branchLimits.reduce((n,b)=>n+b.limit,0)>totalLimit)throw Error('A soma dos limites das filiais não pode ultrapassar o limite total do cliente.');
  return api('set_access_limits',{product,total_limit:totalLimit,branch_limits:branchLimits});
 },'Salvar limites');
 const form=$('#editorForm'),allocation=()=>{$('#editorError').textContent='';const sum=branches.reduce((n,b)=>n+Number(form.elements['branch_'+b.branch_id].value||0),0),total=Number(form.elements.total_limit.value||0);$('#limitAllocationNote').textContent=`Distribuído nas filiais: ${sum} / Total do cliente: ${total} · Saldo para distribuir: ${total-sum}`;$('#limitAllocationNote').className=sum>total?'danger':'small';};
 form.oninput=allocation;allocation();
}
$('#configureAdministratorLimit').onclick=administratorLimitEditor;
$('#configureMobileLimits').onclick=()=>accessLimitEditor('mobile');
$('#configureMobileBranchLimits').onclick=()=>accessLimitEditor('mobile');
function profileEditor(profile){
 open(profile?'Editar perfil de permissões':'Cadastrar perfil de permissões',input('Nome do perfil','name',profile?.name,'text','required maxlength="80"')+input('Nível do perfil','level',profile?.level??1,'number','required min="1" max="99"')+'<p class="small">O nível identifica a função na organização. As permissões abaixo determinam o acesso efetivo. Filiais, licenças e configuração de perfis têm edição exclusiva do Master.</p><div class="scroll"><table><thead><tr><th>Área do painel</th><th>Acessar</th><th>Editar</th></tr></thead><tbody>'+Object.entries(AREAS).map(([key,label])=>`<tr><td>${label}</td><td><label class="check"><input type="checkbox" name="${key}_view" aria-label="Acessar ${label}" ${profile?.permissions?.[key]?.view?'checked':''}></label></td><td><label class="check"><input type="checkbox" name="${key}_edit" aria-label="Editar ${label}" ${profile?.permissions?.[key]?.edit?'checked':''} ${['branches','rules','profiles'].includes(key)?'disabled title="Exclusivo do Master"':''}></label></td></tr>`).join('')+'</tbody></table></div>',fd=>{
  const permissions=Object.fromEntries(Object.keys(AREAS).map(key=>[key,{view:fd.has(key+'_view'),edit:fd.has(key+'_edit')}]));
  return api('save_permission_profile',{profile_id:profile?.id,name:fd.get('name'),level:Number(fd.get('level')),permissions});
 });
 const form=$('#editorForm');for(const key of Object.keys(AREAS)){const view=form.elements[key+'_view'],edit=form.elements[key+'_edit'];edit.onchange=()=>{if(edit.checked)view.checked=true;};view.onchange=()=>{if(!view.checked)edit.checked=false;};}
}
function applyPermissions(){
 $('#profileRows').innerHTML=(data.permission_profiles||[]).map(p=>`<tr><td><b>${esc(p.name)}</b></td><td>${p.level}</td><td>${Object.entries(AREAS).filter(([k])=>p.permissions?.[k]?.view).map(([k,label])=>`${label}: ${p.permissions[k].edit?'consulta e edição':'consulta'}`).join(' · ')||'Sem acesso ao painel'}</td><td>${role==='master'?`<button data-edit-profile="${esc(p.id)}">Editar perfil</button>`:''}</td></tr>`).join('')||'<tr><td colspan="4">Nenhum perfil disponível.</td></tr>';
 $$('[data-tab]').forEach(b=>{if(['sessions','deletions'].includes(b.dataset.tab))b.hidden=role!=='master';else if(b.dataset.tab!=='updates')b.hidden=!can(b.dataset.tab);});
 $('#newUser').disabled=!org||!can('users',true);$('#newUser').dataset.unavailable=!org?'Selecione ou cadastre um cliente antes de criar usuários.':!can('users',true)?'Seu perfil não permite cadastrar usuários.':'';$('#newProfile').hidden=role!=='master';$('#configureAdministratorLimit').hidden=role!=='master';$('#configureAdministratorLimit').disabled=!org;for(const id of ['configureMobileLimits','configureMobileBranchLimits']){$('#'+id).hidden=role!=='master';$('#'+id).disabled=!org;}
 $$('[data-edit-user],[data-password],[data-state-user],[data-delete-user]').forEach(b=>b.hidden=!can('users',true));
 $$('[data-approve],[data-revoke]').forEach(b=>b.hidden=!can('devices',true));
 const current=$$('[data-tab]').find(b=>b.getAttribute('aria-selected')==='true'&&!b.hidden)||$$('[data-tab]').find(b=>!b.hidden);
 $$('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b===current)));
 $$('[data-panel]').forEach(s=>s.hidden=s.dataset.panel!==current?.dataset.tab);
 $('.metrics').hidden=!can('branches')&&!can('rules');
}
$('#newProfile').onclick=()=>profileEditor();
$('#loginForm').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button[type="submit"]');button.disabled=true;try{session=await http('/functions/v1/georede-access-login',Object.fromEntries(new FormData(e.target)),false);e.target.reset();await loadClients();document.body.classList.add('authenticated');$('#login').hidden=true;$('#app').hidden=false;$('#logout').hidden=false;$('#notice').hidden=true;}catch(e){session=null;notice(e.message,true);}finally{hidePasswords(e.target);button.disabled=false;}};
$('#logout').onclick=async()=>{closeEngineering();++presenceGeneration;sessionPanel?.suspend();try{await http('/auth/v1/logout?scope=local',{});}catch{}session=null;location.reload();};
$('#clientSelect').onchange=async e=>{org=e.target.value;try{await refresh();}catch(e){notice(e.message,true);}};
$('#refresh').onclick=async()=>{try{await loadClients();notice('Informações atualizadas.');}catch(e){notice(e.message,true);}};
$$('[data-tab]').forEach(b=>b.onclick=()=>{$$('[data-tab]').forEach(x=>x.setAttribute('aria-selected',x===b));$$('[data-panel]').forEach(x=>x.hidden=x.dataset.panel!==b.dataset.tab);$('#app>.top').hidden=b.dataset.tab==='updates';$('.metrics').hidden=b.dataset.tab==='updates';if(b.dataset.tab==='updates')releasePanel.load();updateSessions();});
$('#newUser').onclick=()=>userEditor();$('#cancel').onclick=()=>$('#editor').close();
$('#editorForm').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button[type="submit"]');b.disabled=true;try{await editing(new FormData(e.target));$('#editor').close();e.target.reset();await loadClients();notice('Alteração salva com sucesso.');}catch(e){$('#editorError').textContent=e.message.includes('Login já cadastrado')?'Login já cadastrado. Cancele e use Editar no usuário existente para autorizar Mobile e Desktop.':e.message;}finally{b.disabled=false;}};
$('#newBranch').onclick=()=>branchEditor();
function branchEditor(b){open(b?'Editar filial':'Cadastrar filial',input('Nome da filial','name',b?.name,'text','required')+input('Limite de operadores Mobile','mobile_limit',b?.mobile_limit??0,'number','required min="0" max="10000"'),fd=>api('save_branch',{...Object.fromEntries(fd),branch_id:b?.id}));}
$('#newClient').onclick=()=>open('Cadastrar cliente',input('Razão social','legal_name','','text','required')+input('Nome fantasia','trade_name')+input('Documento','document')+`<label>Plano<select name="plan_id">${plans.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>`+input('Vencimento','expires_at','','datetime-local','required'),fd=>{const v=Object.fromEntries(fd);v.expires_at=new Date(v.expires_at).toISOString();return api('create_client',v);});
$('#rulesForm').onsubmit=async e=>{e.preventDefault();try{const v=Object.fromEntries(new FormData(e.target));v.expires_at=new Date(v.expires_at).toISOString();await api('set_rules',v);await refresh();notice('Regras atualizadas.');}catch(e){notice(e.message,true);}};
$('#enable').onclick=async()=>{try{await api('enable_client');await refresh();}catch(e){notice(e.message,true);}};
document.body.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b||b.closest('#sessionDetails')||b.closest('#updatesPanel')||b.closest('#publishConfirm'))return;if(b.closest('#officeModule')&&!b.dataset.viewUser&&!b.dataset.viewDevice)return;try{
 if(b.dataset.editProfile)profileEditor(data.permission_profiles.find(p=>p.id===b.dataset.editProfile));
 else if(b.dataset.viewUser)showUserDetails(document,data,b.dataset.viewUser);
 else if(b.dataset.viewDevice)showDeviceDetails(document,data,b.dataset.viewDevice);
 else if(b.dataset.stateUser){b.disabled=true;await api('set_user_state',{user_id:b.dataset.stateUser,active:b.dataset.active==='true'});await refresh();notice('Situação da conta atualizada.');}
 else if(b.dataset.deleteUser){const user=data.users.find(u=>u.user_id===b.dataset.deleteUser);const requestId=crypto.randomUUID();open('Excluir usuário',`<p>Confirma a exclusão deste usuário?</p><p><b>${esc(user.full_name||user.username)}</b><br>Login: <b>${esc(user.username)}</b></p><p>O acesso será bloqueado e o cadastro removido. Projetos, pontos e fotos serão preservados.</p>`,async()=>{await api('delete_user',{user_id:user.user_id,confirm_login:user.username,request_id:requestId});},'Confirmar exclusão');}
 else if(b.dataset.editUser)userEditor(data.users.find(u=>u.user_id===b.dataset.editUser));
 else if(b.dataset.editBranch)branchEditor(data.branches.find(x=>x.id===b.dataset.editBranch));
 else if(b.dataset.password)open('Redefinir senha',input('Nova senha','password','','password','required minlength="8" autocomplete="new-password"'),fd=>api('reset_password',{user_id:b.dataset.password,password:fd.get('password')}));
 else if(b.dataset.assign){const current=(data.assignments||[]).filter(x=>x.user_id===b.dataset.assign).map(x=>x.branch_id);open('Filiais do Administrador Desktop',data.branches.map(x=>`<label class="check"><input type="checkbox" name="branch_ids" value="${esc(x.id)}" ${current.includes(x.id)?'checked':''}>${esc(x.name)}</label>`).join(''),fd=>api('set_admin_branches',{user_id:b.dataset.assign,branch_ids:fd.getAll('branch_ids')}));}
 else if(b.dataset.approve||b.dataset.revoke){b.disabled=true;await api(b.dataset.approve?'approve_device':'revoke_device',{device_id:b.dataset.approve||b.dataset.revoke});await refresh();notice('Situação do aparelho atualizada.');}
 }catch(e){notice(e.message,true);}finally{b.disabled=false;}});



// Each product keeps its own navigation; accounts and the client license stay shared.
let engineeringFrame;
function closeEngineering(){
 if(!engineeringFrame)return;
 engineeringFrame.remove();engineeringFrame=null;
 document.querySelectorAll('body > header,body > main').forEach(e=>{e.inert=false});
}
function launchEngineering(){
 if(!session||role!=='master'||engineeringFrame)return;
 const frame=document.createElement('iframe');
 engineeringFrame=frame;
 frame.id='engineeringFrame';frame.title='Engenharia e Materiais';
 frame.addEventListener('load',()=>{
   if(frame!==engineeringFrame)return;
   const channel=frame.contentWindow;
   const active=()=>engineeringFrame===frame&&role==='master'&&session;
   if(!active()||typeof channel.startEngineering!=='function'){closeEngineering();notice('Reabra o Control para carregar o módulo de engenharia.',true);return;}
   channel.startEngineering(Object.freeze({
     readOnly:PREVIEW_MODE,
     async call(action,values={}){
       if(!active()||!['dashboard','materials','structure','rule','publish','distribute'].includes(action))throw Error('Acesso exclusivo do Master.');
       if(PREVIEW_MODE&&action!=='dashboard')throw Error('Painel em modo consulta.');
       await ensureSession();
       if(!active())throw Error('A sessão do Master foi encerrada.');
       const result=await http('/rest/v1/rpc/pontogeo_engineering',{p_action:action,p_payload:values},true,AbortSignal.timeout(45000));
       if(!active()||!result?.ok)throw Error('Confira sua sessão do Control.');
       return result;
     },
     async labor(action,values={}){
       if(!active()||!['list','save'].includes(action))throw Error('Acesso exclusivo do Master.');
       if(PREVIEW_MODE&&action!=='list')throw Error('Painel em modo consulta.');
       await ensureSession();
       if(!active())throw Error('A sessão do Master foi encerrada.');
       const result=await http('/rest/v1/rpc/pontogeo_labor',{p_action:action,p_payload:action==='list'?{}:values},true,AbortSignal.timeout(45000));
       if(!active())throw Error('A sessão do Master foi encerrada.');
       if(result?.ok!==true||!Array.isArray(result.items))throw Error('Resposta incompleta do cadastro de mão de obra.');
       return result.items;
     },
     navigate(product){
       if(!active())return;
       closeEngineering();
       if(product==='logout')$('#logout').click();
       else activateProduct(['office','siger','server'].includes(product)?product:'pontogeo');
     }
   }));
   frame.focus();
 },{once:true});
 frame.src='./engineering/index.html?v=20261227-mdo';
 document.querySelectorAll('body > header,body > main').forEach(e=>{e.inert=true});
 document.body.append(frame);
}
function activateProduct(product){
 if(product==="engineering"){launchEngineering();return;}
 if(!['pontogeo','office','siger','server'].includes(product))return;
 if(product!=='pontogeo'&&role!=='master')return;
 const pontogeo=product==='pontogeo';
 $('#app>.license-context').hidden=['office','server'].includes(product);
 $$('[data-product]').forEach(button=>button.setAttribute('aria-selected',String(button.dataset.product===product)));
 const activeTab=$$('[data-tab]').find(button=>button.getAttribute('aria-selected')==='true')?.dataset.tab||'users';
 const top=$('#app > .top'),metrics=$('#app > .metrics'),nav=$('#app > nav');
 top.hidden=!pontogeo||activeTab==='updates';
 metrics.hidden=!pontogeo||activeTab==='updates';
 nav.hidden=!pontogeo;
 $$('#app > [data-panel]').forEach(section=>section.hidden=!pontogeo||section.dataset.panel!==activeTab);
 $('#officeModule').hidden=product!=='office';
 $('#sigerModule').hidden=product!=='siger';
 $('#serverModule').hidden=product!=='server';
 updateSessions();
 if(product==='server'){serverPanel??=createServerPanel(serverRequest);serverPanel.load();}
}
$$('[data-product]').forEach(button=>button.addEventListener('click',()=>activateProduct(button.dataset.product)));

// Modo de homologação apenas consulta: testes reais não podem alterar clientes, licenças ou APKs.
function lockPreviewControls(){
 if(!PREVIEW_MODE)return;
 const banner=document.querySelector('#previewBanner');if(banner)banner.hidden=false;
 document.querySelectorAll('#app button').forEach(b=>{if(!b.hasAttribute('data-read-session')&&!b.hasAttribute('data-product')&&!b.hasAttribute('data-tab')&&!b.hasAttribute('data-office-tab')&&!b.hasAttribute('data-office-refresh')&&!['refresh','refreshReleases','clearUserFilters','refreshServer'].includes(b.id)&&!b.dataset.viewUser&&!b.dataset.viewDevice){b.disabled=true;b.dataset.unavailable='Ambiente de homologação somente para consulta.';}});
 document.querySelectorAll('#app input:not([type=hidden]):not([type=search]):not(#serverEstimateGb),#app textarea').forEach(x=>x.disabled=true);
}
if(PREVIEW_MODE){
 document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||!b.closest('#app'))return;
 if(b.hasAttribute('data-read-session')||b.hasAttribute('data-tab')||b.hasAttribute('data-product')||b.hasAttribute('data-office-tab')||b.hasAttribute('data-office-refresh')||['refresh','refreshReleases','clearUserFilters','refreshServer'].includes(b.id)||b.dataset.viewUser||b.dataset.viewDevice)return;
 e.preventDefault();e.stopImmediatePropagation();notice('Ambiente de testes somente para consulta. Nenhuma alteração será efetuada.');},true);
 document.querySelector('#releaseFile')?.addEventListener('click',e=>e.preventDefault(),true);
}

for(const id of ['userSearch','profileFilter','statusFilter','originFilter','branchFilter','deviceSearch','deviceStatus']){
 document.getElementById(id).addEventListener(id.endsWith('Search')?'input':'change',()=>{renderAudit(document,data,role,can('users',true));applyPermissions();lockPreviewControls();});
}
$('#clearUserFilters').onclick=()=>{for(const id of ['userSearch','profileFilter','statusFilter','originFilter','branchFilter'])document.getElementById(id).value='';renderAudit(document,data,role,can('users',true));applyPermissions();lockPreviewControls();};
$('#closeDetails').onclick=()=>$('#details').close();
if($('#officeSessions'))$('#officeSessions').hidden=!presenceEnabled;
$('#officeSessions')?.addEventListener('click',()=>{
 if(role!=='master'||!presenceEnabled)return;
 filterOffice=true;
 activateProduct('pontogeo');
 if($('[data-tab=sessions]').getAttribute('aria-selected')!=='true'){
  filterOffice=true;
  $('[data-tab=sessions]').click();
 }
});
installHelp(document);
