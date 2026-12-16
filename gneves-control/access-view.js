export const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const sourceLabel=source=>({office:'PontoGeo Office',control:'Painel de Controle'}[source]||'Não informado');
export const timestamp=value=>value&&!Number.isNaN(Date.parse(value))?new Date(value).toLocaleString('pt-BR'):'Não informado';
const e=escapeHtml;
const badge=(text,style='')=>`<span class="badge ${style}">${e(text)}</span>`;
export function filterUsers(users,filters={}){
 const search=String(filters.search||'').trim().toLocaleLowerCase('pt-BR');
 return users.filter(u=>(!search||`${u.full_name} ${u.username}`.toLocaleLowerCase('pt-BR').includes(search))&&
 (!filters.profile||(filters.profile==='member'?u.role==='member':['owner','admin'].includes(u.role)))&&
 (!filters.status||(filters.status==='active')===Boolean(u.active&&u.profile_active))&&
 (!filters.origin||u.creation_source===filters.origin)&&(!filters.branch||u.branch_id===filters.branch));
}
export function userRows(users,branches,master,canEdit){
 const branch=id=>branches.find(b=>b.id===id)?.name||'Não informado';
 return users.map(u=>`<tr><td><b>${e(u.full_name)}</b><br><span class="small">${e(u.username)}</span></td>
 <td>${e(u.role==='member'?'Operador':'Administrador')}<br><span class="small">${[u.mobile_allowed?'Mobile':'',u.desktop_allowed?'Desktop':''].filter(Boolean).join(' + ')||'Sem plataforma'}</span></td>
 <td>${e(branch(u.branch_id))}</td><td>${badge(u.deletion_pending?'Exclusão pendente':u.active&&u.profile_active?'Ativo':'Inativo',u.active&&u.profile_active?'positive':'muted')}</td>
 <td>${e(u.creator_login||'Não informado')}</td><td>${e(sourceLabel(u.creation_source))}</td><td>${e(timestamp(u.created_at))}</td>
 <td><div class="actions"><button data-view-user="${e(u.user_id)}" data-help="Consulte os dados, aparelhos e sessões desta conta.">Detalhes</button>
 ${canEdit&&(master||u.role==='member')&&!u.deletion_pending?`<button data-edit-user="${e(u.user_id)}">Editar</button><button data-password="${e(u.user_id)}">Senha</button>
 <button data-state-user="${e(u.user_id)}" data-active="${!(u.active&&u.profile_active)}" data-help="${u.active&&u.profile_active?'Bloqueie o acesso e preserve o cadastro.':'Habilite a conta conforme as vagas e permissões da licença.'}">${u.active&&u.profile_active?'Inativar':'Ativar'}</button>`:''}
 ${canEdit&&(master||u.role==='member')?`<button class="danger" data-delete-user="${e(u.user_id)}">${u.deletion_pending?'Concluir exclusão':'Excluir'}</button>`:''}
 ${master&&u.role!=='member'&&!u.deletion_pending?`<button data-assign="${e(u.user_id)}">Filiais</button>`:''}</div></td></tr>`).join('')||'<tr><td colspan="8">Nenhum usuário corresponde aos filtros.</td></tr>';
}
export function renderAudit(document,data,role,canEdit){
 const $=s=>document.querySelector(s);const users=data.users||[],branches=data.branches||[],devices=data.devices||[];
 const filters={search:$('#userSearch').value,profile:$('#profileFilter').value,status:$('#statusFilter').value,origin:$('#originFilter').value,branch:$('#branchFilter').value};
 $('#userRows').innerHTML=userRows(filterUsers(users,filters),branches,role==='master',canEdit);
 $('#userResultCount').textContent=`${filterUsers(users,filters).length} de ${users.length} contas`;
 const counts=data.account_counts;
 $('#adminCount').textContent=counts?`${counts.administrators} / ${counts.administrator_limit??'—'}`:'Não disponível';
 $('#adminLimitNote').textContent=counts?.administrator_limit==null?'Limite de administradores não definido':`Inclui inativos · ${counts.administrator_reserved??0} reservas em andamento`;
 $('#mobileRegistered').textContent=counts?`${counts.mobile_registered} cadastradas · total do cliente: ${counts.mobile_total_limit??'não definido'}`:'Contagem de cadastro não disponível';
 $('#deviceCount').textContent=counts?.authorized_devices??'Não disponível';
 $('#sessionCount').textContent=counts?.valid_sessions??'Não disponível';
 $('#sessionNote').textContent='Sessões válidas; presença não confirmada';
 $('#auditNotice').hidden=data.access_audit_version===1;
 $('#actorLogin').textContent=data.actor_login||'Não informado';
 const deviceSearch=$('#deviceSearch').value.trim().toLowerCase(),deviceStatus=$('#deviceStatus').value;
 const filtered=devices.filter(d=>(!deviceStatus||d.status===deviceStatus)&&(!deviceSearch||`${d.display_name} ${d.device_key} ${users.find(u=>u.user_id===d.user_id)?.username||''}`.toLowerCase().includes(deviceSearch)));
 $('#deviceRows').innerHTML=filtered.map(d=>{const u=users.find(u=>u.user_id===d.user_id);const count=(data.replacements||[]).filter(r=>r.user_id===d.user_id).length;
 const limited=d.kind==='mobile'&&count>=data.rules?.replacement_limit&&role!=='master';
 return `<tr><td><button class="link" data-view-device="${e(d.id)}">${e(d.display_name||d.device_key?.slice(-12)||'Não informado')}</button><br><span class="small mono">${e(d.device_key)}</span></td>
 <td>${e(d.kind==='desktop'?'PontoGeo Office':d.kind==='mobile'?'PontoGeo App':'Não informado')}</td>
 <td>${u?`<button class="link" data-view-user="${e(u.user_id)}">${e(u.username)}</button>`:'Não informado'}</td>
 <td>${badge({active:'Autorizado',revoked:'Revogado',pending:'Pendente'}[d.status]||'Não informado',d.status==='active'?'positive':'muted')}</td>
 <td>${e(timestamp(d.last_seen_at))}<br><span class="small">Presença não confirmada</span></td>
 <td>${e(d.approved_login||'Não informado')}<br><span class="small">${e(timestamp(d.activated_at))}</span></td>
 <td>${e(d.revoked_login||'Não informado')}<br><span class="small">${e(timestamp(d.revoked_at))}</span></td>
 <td><button data-view-device="${e(d.id)}">Histórico</button> ${d.status==='active'?`<button data-revoke="${e(d.id)}">Revogar</button>`:`<button data-approve="${e(d.id)}" ${limited?'disabled data-unavailable="Limite de substituições atingido. Aprovação exclusiva do Master."':''}>${limited?'Exige Master':'Autorizar'}</button>`}<span class="small">${count} / ${data.rules?.replacement_limit??'—'} trocas</span></td></tr>`;
 }).join('')||'<tr><td colspan="8">Nenhum dispositivo corresponde aos filtros.</td></tr>';
 $('#sessionRows').innerHTML=(data.sessions||[]).map(s=>`<tr><td><button class="link" data-view-user="${e(s.user_id)}">${e(s.username)}</button></td><td>${e(s.application||'Não informado')}</td><td>${e(s.device_id||'Não informado')}</td><td>${badge(s.state==='valid'?'Válida':'Expirada',s.state==='valid'?'positive':'muted')}</td><td>Não confirmada</td><td>${e(timestamp(s.last_activity))}</td></tr>`).join('')||'<tr><td colspan="6">Nenhuma sessão disponível para consulta.</td></tr>';
 $('#deletionRows').innerHTML=(data.deletions||[]).map(d=>`<tr><td>${e(d.username)}<br><span class="small mono">${e(d.user_id)}</span></td><td>${badge(d.state==='completed'?'Excluído':'Pendente',d.state==='completed'?'muted':'warning')}</td><td>${e(timestamp(d.deleted_at))}</td><td>${e(d.actor_login)}</td><td>${e(sourceLabel(d.source))}</td></tr>`).join('')||'<tr><td colspan="5">Nenhuma exclusão registrada neste cliente.</td></tr>';
}
export function showUserDetails(document,data,id){
 const u=(data.users||[]).find(x=>x.user_id===id);if(!u)return;
 const pairs=[['Login',u.username],['Nome',u.full_name],['Tipo',u.role==='member'?'Operador':'Administrador'],['Situação',u.active&&u.profile_active?'Ativo':'Inativo'],['Cliente',data.organization?.trade_name||data.organization?.legal_name],['Filial',(data.branches||[]).find(b=>b.id===u.branch_id)?.name],['Criado por',u.creator_login],['Origem',sourceLabel(u.creation_source)],['Criado em',timestamp(u.created_at)],['Identificador',u.user_id]];
 const devices=(data.devices||[]).filter(d=>d.user_id===id),sessions=(data.sessions||[]).filter(s=>s.user_id===id);
 document.querySelector('#detailsTitle').textContent='Dados do usuário';
 document.querySelector('#detailsBody').innerHTML=`<dl>${pairs.map(([k,v])=>`<div><dt>${e(k)}</dt><dd>${e(v||'Não informado')}</dd></div>`).join('')}</dl><h3>Aparelhos vinculados</h3>${devices.map(d=>`<p><button data-view-device="${e(d.id)}">${e(d.display_name||d.device_key)}</button></p>`).join('')||'<p>Nenhum vínculo disponível.</p>'}<h3>Sessões</h3><p>${sessions.length} registro(s). Presença atual não confirmada.</p>`;
 if(!document.querySelector('#details').open)document.querySelector('#details').showModal();
}
export function showDeviceDetails(document,data,id){
 const d=(data.devices||[]).find(x=>x.id===id);if(!d)return;
 document.querySelector('#detailsTitle').textContent='Dispositivo e histórico';
 document.querySelector('#detailsBody').innerHTML=`<p>${e(d.display_name||'Equipamento')}<br><span class="mono">${e(d.device_key)}</span></p><p>Última atividade: ${e(timestamp(d.last_seen_at))}. Presença não confirmada.</p><button data-view-user="${e(d.user_id)}">Consultar usuário vinculado</button><h3>Autorizações e revogações</h3>${(d.device_history||[]).map(h=>`<p>${e(timestamp(h.occurred_at))} · ${e({active:'Autorizado',revoked:'Revogado',pending:'Pendente'}[h.status]||h.status)}<br>Responsável: ${e(h.actor_login||'Não informado')} · ${e(sourceLabel(h.source))}</p>`).join('')||'<p>Não há histórico comprovado para este aparelho.</p>'}`;
 if(!document.querySelector('#details').open)document.querySelector('#details').showModal();
}
