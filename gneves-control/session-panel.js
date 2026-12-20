import {escapeHtml as e, timestamp} from './access-view.js?v=20261216-limites';

const names = {
  online:'Online', offline_reported:'Offline informado', no_contact:'Sem comunicação',
  unconfirmed:'Não confirmada', valid:'Válida', expired:'Expirada', ended:'Encerrada', revoked:'Revogada',
  active:'Autorizado', pending:'Pendente', mobile:'PontoGeo App', desktop:'PontoGeo Office',
  bind_session:'Vínculo confirmado', heartbeat:'Sinal de presença', disconnect:'Comunicação interrompida',
  reconnect:'Reconexão', login:'Entrada', logout:'Saída', offline:'Modo offline', sync:'Sincronização',
  activity:'Atividade', offline_activity:'Atividade offline', terminated:'Encerramento administrativo',
  close_session:'Sessão encerrada', point_saved:'Ponto salvo', photo_saved:'Foto salva',
  project_opened:'Projeto aberto', project_saved:'Projeto salvo', offline_started:'Início do modo offline',
  device_revoked:'Dispositivo revogado', key_approved:'Chave aprovada', key_rejected:'Chave recusada'
};
const label = key => Object.hasOwn(names,key) ? names[key] : 'Não informado';
const style = key => ({online:'ok',offline_reported:'away',expired:'stop',revoked:'stop',valid:'blue'}[key] || 'idle');
const cards = [
  ['online','Online','Sessões válidas com comunicação recente e vínculo confirmado.'],
  ['offline_reported','Offline informado','Último estado comunicado pelo aplicativo. O uso atual é desconhecido.'],
  ['no_contact','Sem comunicação','O sinal deixou de chegar. Pode haver suspensão do aplicativo ou perda da conexão.'],
  ['valid','Sessões válidas','Todas as sessões válidas, mesmo sem comunicação.'],
  ['expired','Expiradas','Sessões que atingiram o prazo da autenticação.'],
  ['unconfirmed','Não confirmadas','Sessões válidas sem comprovação suficiente de presença.']
];
const columns = [
  ['username','Usuário'],['device','Equipamento'],['state','Sessão'],
  ['presence','Presença'],['heartbeat','Último sinal'],['activity','Última atividade']
];
const fold = text => String(text??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const date = value => Number.isFinite(Date.parse(value)) ? Date.parse(value) : 0;
const summaryTime = ms => ms ? '<time>'+e(new Date(ms).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}))+'</time>' : '—';
const definition = fields => '<dl>'+fields.map(([title,value,wide])=>
  '<div'+(wide?' class="sn-wide"':'')+'><dt>'+e(title)+'</dt><dd>'+e(value || 'Não informado')+'</dd></div>').join('')+'</dl>';
const badge = status => '<span class="sn-status sn-'+style(status)+'">'+e(label(status))+'</span>';
const matches = (row,filter) => !filter || row.state===filter || (row.state==='valid' && row.presence===filter);

// Treat the API as authoritative. Legacy sessions cannot be joined to devices by login or user alone.
export function sessionRows(snapshot, dashboard={}) {
  const modern = snapshot?.presence_version===1;
  const branches = new Map((dashboard.branches||[]).map(b=>[b.id,b.name]));
  const users = new Map((dashboard.users||[]).map(u=>[u.user_id,u]));
  return (modern ? snapshot.sessions : dashboard.sessions||[]).map((s,index)=>{
    const user = users.get(s.user_id);
    const state = ['valid','expired','ended','revoked'].includes(s.state) ? s.state : 'unknown';
    const bound = Boolean(modern && s.session_id && s.device_id && ['mobile','desktop'].includes(s.application));
    const heartbeat = bound ? date(s.last_heartbeat_at) : 0;
    const received = date(snapshot?.server_time);
    const recent = heartbeat && received && received>=heartbeat && received-heartbeat<180000;
    const confirmed = bound && s.device_status==='active' && state==='valid';
    let presence = 'unconfirmed';
    if (confirmed && s.presence==='online' && recent) presence='online';
    if (confirmed && ['offline_reported','no_contact'].includes(s.presence)) presence=s.presence;
    const branchId = (modern && s.branch_id) || (!modern && user?.branch_id) || 'unknown';
    const username = s.username || user?.username || 'Não informado';
    const device = bound ? s.device_name || s.device_id : 'Não identificado';
    return {
      source:s, index, modern, bound, state, presence, heartbeat, username, device,
      branchId, branch:branches.get(branchId)||'Filial não informada',
      application:bound ? s.application : 'unknown',
      activity:date(bound ? s.last_activity_at : s.last_activity),
      search:fold([username,user?.full_name,device,bound && s.device_id || ''].join(' '))
    };
  });
}

// The session login identifies an account, not necessarily the person holding the device.
export function historyIdentity(event,session){
 const actor=String(event.actor_login||'').trim();
 const administrative=['terminated','key_approved','key_rejected','device_revoked'].includes(event.event_type);
 if(actor)return (administrative?'Administrador registrado · ':'Login registrado · ')+actor;
 if(administrative)return 'Ação administrativa sem login registrado';
 if(['point_saved','photo_saved','project_opened','project_saved'].includes(event.event_type)){
   const login=String(session?.username||'').trim();
   return login?'Conta da sessão · '+login:'Atividade da instalação';
 }
 return 'Evento do sistema';
}
export function createSessionPanel({getState, api, notice, readOnly}) {
  const $ = id => document.getElementById(id);
  const panel = document.querySelector('[data-panel=sessions]');
  const dialog = $('sessionDetails'), body = $('sessionBody'), filters = $('sessionFilter');
  const controls = ['sessionSearch','sessionApp','sessionBranch','sessionFilter'];
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  $('sessionZone').textContent = 'Horário local · '+zone;
  let snapshot, rows=[], context, epoch=0, timer, expiry, receivedAt=0, loading=false, transaction=false;
  let sort='heartbeat', reverse=true, page='list', selected, owner;
  const visible = () => !panel.hidden && !document.hidden && getState().role==='master' && getState().org;
  const current = id => id===epoch && context===getState().org && visible();
  const close = () => {
    page='list'; selected=undefined;
    if(dialog.open)dialog.close();
    body.replaceChildren();
    $('sessionError').hidden=true;
  };
  const warning = message => {
    $('sessionWarning').textContent=message;
    $('sessionWarning').hidden=!message;
  };
  const error = message => {
    $('sessionError').textContent=message;
    $('sessionError').hidden=!message;
  };
  function clearFilters(){for(const id of controls)$(id).value='';}
  function suspend(){
    ++epoch;
    clearTimeout(timer);
    clearTimeout(expiry);
    loading=false;
    snapshot=null;
    rows=[];
    close();
    $('presenceRows').replaceChildren();
    $('sessionKeys').replaceChildren();
    $('sessionKeys').hidden=true;
    $('sessionUpdated').textContent='';
    $('sessionTotal').textContent='';
    warning('');
    for(const count of $('sessionCards').querySelectorAll('b'))count.textContent='—';
  }
  function activate(){
    suspend();
    if(!visible())return;
    const {org,data,clients} = getState();
    if(data.organization?.id && data.organization.id!==org)return;
    if(context!==org)clearFilters();
    context=org;
    const client=clients.find(c=>c.id===org);
    owner=client?.trade_name || client?.legal_name || org;
    const branch=$('sessionBranch').value;
    $('sessionBranch').innerHTML='<option value="">Todas</option>'+(data.branches||[]).map(b=>
      '<option value="'+e(b.id)+'">'+e(b.name)+'</option>').join('')+'<option value="unknown">Não informada</option>';
    if([...$('sessionBranch').options].some(option=>option.value===branch))$('sessionBranch').value=branch;
    draw();
    load();
  }
  async function load(){
    if(!visible() || loading || transaction || context!==getState().org)return;
    const id=epoch;
    let watchdog;
    clearTimeout(timer);
    loading=true;
    $('sessionUpdated').textContent='Consultando sessões…';
    try{
      const result=await Promise.race([
        api('list_sessions',{organization_id:context}),
        new Promise((_,reject)=>{watchdog=setTimeout(()=>reject(Error('Consulta indisponível.')),14000);})
      ]);
      if(!current(id))return;
      if(result.ok!==true || result.presence_version!==1 || !Array.isArray(result.sessions) || !date(result.server_time)){
        throw Error('O serviço ainda não fornece presença verificada.');
      }
      snapshot=result;
      receivedAt=performance.now();
      warning('');
      $('sessionUpdated').textContent='Atualizado às '+new Date(result.server_time).toLocaleTimeString('pt-BR')+' · a cada 30 s';
    }catch(err){
      if(!current(id))return;
      snapshot=null;
      close();
      if([401,403].includes(err.status)){
        suspend();
        warning('Consulta de sessões não autorizada. Verifique o acesso ao painel.');
        return;
      }
      warning('Presença indisponível. Os dados do painel anterior mostram somente a última consulta, sem confirmação de presença.');
      $('sessionUpdated').textContent='Nova tentativa em 30 s';
    }finally{
      clearTimeout(watchdog);
      if(current(id)){
        loading=false;
        draw();
        timer=setTimeout(load,30000);
      }
    }
  }
  function draw(){
    clearTimeout(expiry);
    // Never keep an online badge after the server's window while waiting for the next poll.
    const now=snapshot && date(snapshot.server_time)+Math.floor(performance.now()-receivedAt);
    rows=sessionRows(snapshot && {...snapshot,server_time:new Date(now).toISOString()},getState().data);
    const deadlines=rows.filter(r=>r.presence==='online').map(r=>r.heartbeat+180000);
    if(deadlines.length)expiry=setTimeout(draw,Math.max(1,Math.min(...deadlines)-now));
    const keys=Array.isArray(snapshot?.pending_keys)?snapshot.pending_keys:[];
    $('sessionKeys').hidden=!keys.length;
    $('sessionKeys').innerHTML=keys.length ? '<strong>Instalações aguardando validação ('+keys.length+')</strong>'+keys.map((key,index)=>
      '<div><span>'+e(key.username)+' · '+e(key.device_name||key.device_id)+' · '+e(label(key.kind))+'</span><button data-read-session data-key="'+index+'" data-help="Confira a identificação da instalação antes de autorizar o vínculo.">Conferir chave</button></div>').join('') : '';
    display();
    if(dialog.open && selected){
      const replacement=selected.modern && rows.find(r=>r.source.session_id===selected.source.session_id && r.source.user_id===selected.source.user_id);
      if(!replacement){close();return;}
      selected=replacement;
      if(page==='detail')details(selected);
    }
  }
  function display(){
    const [search,app,branch,filter]=controls.map(id=>$(id).value);
    const text=fold(search.trim());
    const base=rows.filter(r=>(!branch||r.branchId===branch)&&(!app||r.application===app)&&r.search.includes(text));
    for(const b of $('sessionCards').querySelectorAll('button')){
      const key=b.dataset.counter;
      b.querySelector('b').textContent=base.filter(r=>matches(r,key)).length;
      b.setAttribute('aria-pressed',String(filter===key));
    }
    const result=base.filter(r=>matches(r,filter)).sort((a,b)=>{
      const left=a[sort],right=b[sort];
      const cmp=typeof left==='number'?left-right:String(left).localeCompare(String(right),'pt-BR',{numeric:true});
      return (reverse?-cmp:cmp)||a.index-b.index;
    });
    const online=result.filter(r=>r.presence==='online');
    const distinct=new Set(online.map(r=>r.source.user_id).filter(Boolean)).size;
    $('sessionTotal').textContent=result.length+' de '+rows.length+' sessões · '+distinct+' usuário'+(distinct===1?'':'s')+' online';
    for(const b of $('sessionColumns').querySelectorAll('button')){
      if(b.dataset.sort===sort)b.parentElement.setAttribute('aria-sort',reverse?'descending':'ascending');
      else b.parentElement.removeAttribute('aria-sort');
    }
    const focused=document.activeElement?.dataset?.detail;
    const focusId=focused!==undefined?document.activeElement.dataset.session:null;
    $('presenceRows').innerHTML=result.map(r=>`<tr>
      <td><span class="sn-user">${e(r.username)}</span><small>${e(r.branch)}</small></td>
      <td>${e(r.device)}<small>${e(label(r.application))}${r.bound&&r.source.app_version?' · '+e(r.source.app_version):''}</small></td>
      <td>${badge(r.state)}</td><td>${r.state==='valid'?badge(r.presence):'—'}</td>
      <td data-label="Último sinal">${summaryTime(r.heartbeat)}</td>
      <td data-label="Última atividade">${summaryTime(r.activity)}<small>${r.activity?(r.bound?e(label(r.source.last_activity_kind)):'Registro da sessão'):''}</small></td>
      <td><button data-read-session data-detail="${r.index}" data-session="${e(r.source.session_id)}" data-help="Veja o vínculo, a autorização offline e o histórico da sessão." aria-label="Detalhes de ${e(r.username)} em ${e(r.device)}">Detalhes</button></td>
    </tr>`).join('')||'<tr><td class="sn-empty" colspan="7">'+(loading?'Consultando sessões…':'Nenhuma sessão encontrada.')+'</td></tr>';
    if(focusId)[...$('presenceRows').querySelectorAll('button')].find(b=>b.dataset.session===focusId)?.focus({preventScroll:true});
  }
  function show(title,content){
    $('sessionTitle').textContent=title;
    body.innerHTML=content;
    error('');
    if(!dialog.open)dialog.showModal();
  }
  function details(row){
    if(!row)return;
    const s=row.source, old=!row.modern;
    const lease=row.bound && date(s.offline_valid_until);
    const offline=lease ? (lease>date(snapshot.server_time)?'Válida até ':'Expirou em ')+timestamp(s.offline_valid_until) : 'Não informada';
    const identified=!old && s.session_id;
    const fields=[
      ['Cliente',owner],['Filial',row.branch],['Aplicativo',label(row.application)],['Versão',row.bound&&s.app_version],
      ['Equipamento',row.device],['Autorização do equipamento',row.bound?(s.device_status==='revoked'?'Revogado':label(s.device_status)):'Não informada'],
      ['Sessão',label(row.state)],['Presença',row.state==='valid'?label(row.presence):'—'],
      ['Início da sessão',timestamp(s.started_at||s.created_at)],['Última comunicação',row.heartbeat?timestamp(s.last_heartbeat_at):'—'],
      [row.bound?'Última atividade do usuário':'Registro da sessão',timestamp(row.bound?s.last_activity_at:s.last_activity)],
      ['Última operação',row.activity&&row.bound?label(s.last_activity_kind):'—'],
      ['Última sincronização',row.bound?timestamp(s.last_sync_at):'—'],
      ['Última atividade offline',row.bound?timestamp(s.last_offline_activity_at):'—'],
      ['Autorização offline',offline,true]
    ];
    if(s.ended_at)fields.push(['Encerramento',timestamp(s.ended_at),true],['Motivo',s.end_reason,true]);
    if(identified)fields.push(['Identificador da sessão',s.session_id,true]);
    if(row.bound)fields.push(['Identificador do dispositivo',s.device_id,true]);
    selected=row;
    page='detail';
    const content='<strong class="sn-identity">'+e(row.username)+'</strong>'+definition(fields)+
      '<div class="actions">'+(identified?'<button data-read-session data-history data-help="Mostre os eventos da sessão em ordem de registro.">Histórico</button>':'')+
      (getState().data.users?.some(u=>u.user_id===s.user_id)?'<button data-read-session data-account data-help="Consulte a conta e administre a situação do usuário na aba Usuários.">Ver em Usuários</button>':'')+'</div>'+
      '<div id="sessionHistory"></div>'+
      (readOnly?'<p class="small">Ambiente somente para consulta.</p>':'');
    const history=$('sessionHistory')?.innerHTML;
    const active=body.contains(document.activeElement)?document.activeElement:null;
    show('Detalhes da sessão',content);
    if(history)$('sessionHistory').innerHTML=history;
    if(active){
      const attr=['data-history','data-account'].find(name=>active.hasAttribute(name));
      if(attr)[...body.querySelectorAll('button')].find(b=>b.getAttribute(attr)===active.getAttribute(attr))?.focus({preventScroll:true});
    }
  }
  async function history(){
    const id=epoch, sid=selected?.source.session_id;
    if(!sid || !current(id) || !selected.modern)return;
    const showing=()=>current(id)&&page==='detail'&&selected?.source.session_id===sid;
    $('sessionHistory').textContent='Consultando histórico…';
    try{
      const result=await api('session_history',{organization_id:context,session_id:sid});
      if(!showing())return;
      if(!Array.isArray(result.events))throw Error('O histórico não está disponível.');
      $('sessionHistory').innerHTML=result.events.length?'<p class="small">Até 200 eventos recentes · últimos 90 dias</p><ol>'+result.events.map(ev=>
        '<li><b>'+e(label(ev.event_type))+'</b> · '+e(timestamp(ev.occurred_at))+(ev.offline===true?' · Offline':'')+
        '<small>Recebido em '+e(timestamp(ev.received_at))+' · '+e(historyIdentity(ev,selected.source))+'</small>'+
        (ev.reason?'<div>'+e(ev.reason)+'</div>':'')+'</li>').join('')+'</ol>':'Sem eventos para esta sessão.';
    }catch(err){
      if(!showing())return;
      if([401,403].includes(err.status)){
        suspend();warning('Consulta de sessões não autorizada. Verifique o acesso ao painel.');return;
      }
      $('sessionHistory').textContent='Não foi possível consultar o histórico.';
    }
  }
  function checkKey(key){
    if(!key || !snapshot)return;
    selected=undefined;
    page='key';
    const branch=getState().data.branches?.find(b=>b.id===key.branch_id);
    const valid=key.key_id && /^[a-f0-9]{64}$/i.test(key.fingerprint);
    show('Conferir instalação',definition([['Cliente',owner],['Filial',branch?.name],['Usuário',key.username],
      ['Equipamento',key.device_name],['Aplicativo',label(key.kind)],['Solicitada em',timestamp(key.requested_at)],['Dispositivo',key.device_id,true]])+
      '<h3>Impressão digital SHA-256</h3><code>'+e(valid?key.fingerprint.toUpperCase().match(/.{4}/g).join(' '):'Inválida')+'</code>'+
      '<p class="small">A revisão vale só para o monitoramento. O piloto não encerra sessões nem revoga o acesso ao equipamento.</p>'+
      '<p>Compare todos os caracteres com a chave exibida no equipamento. Confirme com o responsável por um canal confiável. Em caso de divergência, recuse o pedido.</p>'+
      (!readOnly&&valid?'<form data-key-id="'+e(key.key_id)+'" data-fingerprint="'+e(key.fingerprint)+'">'+
        '<label class="check"><input type="checkbox" name="checked" required>Conferi a impressão digital completa com o responsável pelo equipamento.</label>'+
        '<div class="actions"><button class="sn-action-danger" type="submit" value="reject" formnovalidate data-help="Recuse esta solicitação sem revogar o equipamento.">Recusar</button>'+
        '<button class="primary" type="submit" value="approve" data-help="Autorize apenas a chave conferida para esta instalação.">Aprovar chave</button></div></form>':''));
  }
  function command(form,submitter){
    if(readOnly||!snapshot)return;
    if(page==='key'){
      const {keyId,fingerprint}=form.dataset;
      const found=Array.isArray(snapshot.pending_keys)&&snapshot.pending_keys.find(k=>k.key_id===keyId && k.fingerprint===fingerprint);
      if(!found)return;
      if(submitter?.value==='reject')return ['reject_session_key',{key_id:keyId,fingerprint},'Solicitação recusada.'];
      if(submitter?.value==='approve' && form.elements.checked.checked)return ['approve_session_key',{key_id:keyId,fingerprint},'Chave aprovada.'];
      return;
    }
  }
  body.addEventListener('submit',async event=>{
    event.preventDefault();
    const id=epoch;
    if(!current(id)||transaction||readOnly)return;
    let request;
    try{request=command(event.target,event.submitter);}catch(err){error(err.message);return;}
    if(!request){error('A situação mudou. Atualize o painel e confira o registro antes de continuar.');return;}
    const [action,params,message]=request;
    const organization_id=context;
    transaction=true;
    clearTimeout(timer);
    clearTimeout(expiry);
    ++epoch;
    const execution=epoch;
    loading=false;
    error('');
    for(const b of dialog.querySelectorAll('button'))b.disabled=true;
    try{
      const result=await api(action,{organization_id,...params});
      if(!current(execution))return;
      if(result?.ok!==true)throw Error('A operação não foi confirmada. Atualize a lista antes de tentar novamente.');
      close();
      notice(message);
      // Refresh only the scoped session list in finally.
    }catch(err){
      if(current(execution))error('A revisão não foi confirmada. Confira a lista antes de tentar de novo.');
    }finally{
      transaction=false;
      for(const b of dialog.querySelectorAll('button'))b.disabled=false;
      if(visible()&&context===getState().org)load();
    }
  });
  $('sessionCards').innerHTML=cards.map(([key,title,help])=>
    '<button class="sn-'+style(key)+'" data-read-session data-counter="'+key+'" aria-pressed="false" data-help="'+e(help)+'"><b>—</b>'+e(title)+'</button>').join('');
  filters.innerHTML+=[...cards.map(([k,v])=>[k,v]),['ended','Encerradas'],['revoked','Revogadas']].map(([key,title])=>'<option value="'+key+'">'+e(title)+'</option>').join('');
  $('sessionColumns').innerHTML=columns.map(([key,title])=>
    '<th scope="col"><button data-read-session data-sort="'+key+'" data-help="Ordene por '+e(title.toLowerCase())+'.">'+e(title)+'</button></th>').join('')+'<th scope="col"></th>';
  for(const id of controls)$(id).addEventListener(id==='sessionSearch'?'input':'change',display);
  panel.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if(!b || !visible() || transaction || !b.closest('#sessionPilot'))return;
    const {counter,sort:key,detail,key:index}=b.dataset;
    if(counter)filters.value=filters.value===counter?'':counter;
    else if(key){reverse=sort===key?!reverse:['heartbeat','activity'].includes(key);sort=key;}
    else if(detail!==undefined)return details(rows[Number(detail)]);
    else if(index!==undefined)return checkKey(snapshot?.pending_keys?.[Number(index)]);
    else if(b.id==='sessionReset')clearFilters();
    display();
  });
  dialog.addEventListener('cancel',ev=>{if(transaction)ev.preventDefault();});
  dialog.addEventListener('close',()=>{if(!dialog.open)close();});
  dialog.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if(!b || transaction)return;
    if(b.id==='sessionClose')close();
    else if(b.hasAttribute('data-history'))history();
    else if(b.hasAttribute('data-account')){
      const username=selected.username;
      close();
      document.querySelector('[data-tab=users]').click();
      $('clearUserFilters').click();
      $('userSearch').value=username;
      $('userSearch').dispatchEvent(new Event('input'));
      $('userSearch').focus();
    }
  });
  document.addEventListener('visibilitychange',()=>{if(!panel.hidden)activate();});
  window.addEventListener('offline',()=>{
    if(!visible())return;
    suspend();
    warning('O Control está sem conexão. A presença não pode ser confirmada.');
    draw();
  });
  window.addEventListener('online',()=>{if(visible())activate();});
  return {activate,suspend,office(){clearFilters();$('sessionApp').value='desktop';display();}};
}
