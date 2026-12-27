
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)], root=$('#content'),pop=$('#popup')
const fmt=n=>Number(n).toLocaleString('pt-BR',{maximumFractionDigits:4}),norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const I=(name,size)=>`<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" ${size?`style="--i:${size}px"`:''}>${icons[name]||icons.Box}</svg>`,color=c=>c?.startsWith('#')?c:`var(--${c||'main'})`,style=c=>`style="--c:${color(c)}"`,tile=(icon,c)=>`<span class="tile" ${style(c)}>${I(icon)}</span>`,badge=(label,c,icon)=>`<span class="pill" ${style(c)}>${icon?I(icon):''}${esc(label)}</span>`,act=(a,t,ic,cl='btn',extra='')=>`<button type="button" class="${cl}" data-do="${esc(a)}" ${extra}>${ic?I(ic):''}${t}</button>`,icbtn=(a,i,t)=>act(a,'',i,'iconbtn',`aria-label="${esc(t)}" title="${esc(t)}"`),opt=(v,t,s)=>`<option value="${esc(v)}" ${String(v)===String(s)?'selected':''}>${esc(t)}</option>`,options=(rows,s)=>rows.map(v=>Array.isArray(v)?opt(v[0],v[1],s):opt(v,v,s)).join(''),sel=(id,rows,s='',attr='')=>`<select id="${id}" ${attr}>${options(rows,s)}</select>`,field=(label,control,cl='')=>`<label class="field ${cl}"><span>${label}</span>${control}</label>`,inp=(id,v='',p='',attr='')=>`<input id="${id}" value="${esc(v)}" placeholder="${esc(p)}" ${attr}>`,head=(t,buttons='',caption='')=>`<div class="titlebar"><div><h1>${t}</h1>${caption?`<p>${caption}</p>`:''}</div><div class="actions">${buttons}</div></div>`,empty=t=>`<div class="empty">${I('ClipboardCheck',28)}${t}</div>`
const menu=[['home','Visão geral','LayoutDashboard'],'Cadastros',['mats','Materiais','Package'],['cats','Categorias','Tags'],['mt','Estruturas primárias','UtilityPole'],['bt','Estruturas BT','Layers3'],'Composições',['extra','Complementares','Cable'],['rules','Regras de cálculo','SlidersHorizontal'],['sim','Simulador','Calculator'],'Distribuição',['pub','Publicações','CloudUpload'],['sync','Sincronização','RefreshCw'],['hist','Histórico','History']]
const states=['Atualizados','Pendentes','Offline'],scolors=['main','gold','#6f8fa5']

let page='home',q='',fl='',sc='',num=0,ver=0,runTimer,bridge,busy=false,workRev,actor='',publishedAt='',publishedTime=''
let mats=[],cats=[],structs=[],devices=[],organizations=[],versions=[],ruleRecords=[],drafts=[]
const now=()=>`v${ver}`,next=()=>`v${ver+1}`,findM=c=>mats.find(m=>m[0]===c)
const stamp=s=>s?new Date(s).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}):'Sem registro'
const filteredMats=()=>mats.filter(([id,desc,u,k])=>norm(id+' '+desc).includes(norm(q.trim()))&&(!sc||sc===u)&&(!fl||fl===(k||'Sem categoria')))
const classNameOf=p=>p==='mt'?'Primária':p==='bt'?'BT':'Complemento'
menu.splice(6,0,['legacy','Fichas complementares','FolderOpen'])
menu.splice(3,0,['labor','Mão de obra','HardHat'])
function hydrate(data){
 workRev=data.revision
 actor=data.actor||'Master'
 mats=data.materials.map(m=>[m.code,m.description,m.unit,m.category])
 cats=data.categories.map(c=>[c.name,c.group,c.active])
 versions=data.history;ver=versions[0]?.version||0
 const when=new Date(versions[0]?.created_at)
 publishedAt=ver?when.toLocaleDateString('pt-BR'):'—'
 publishedTime=ver?when.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'—'
 ruleRecords=data.rules
 structs=data.structures.map(rec=>{
  const doc=rec.draft||rec.published
  return {rec,doc,type:doc.classification==='Secundária'?'BT':doc.classification,name:rec.code,items:doc.rows.map(m=>[m.code,m.quantity,m.voltage,m])}
 })
 organizations=data.organizations
 devices=data.devices.map(d=>({...d,client:d.organization_name,type:d.kind==='desktop'?'Office':'App',state:!d.seen_at?1:Date.now()-Date.parse(d.seen_at)>3600000?2:d.installed===d.target?0:1}))
 drafts=[]
 if(data.dirty)drafts.push(['Materiais e categorias','Revisar o cadastro de materiais','Package','main','Cadastro','go/mats'])
 structs.forEach((s,i)=>{if(s.rec.draft)drafts.push([s.name+' · '+s.type,s.doc.description,'UtilityPole','blue','Estrutura','struct/'+i])})
 ruleRecords.forEach(({draft:d,key})=>{if(d)drafts.push([engineeringRules.title(d),engineeringRules.subtitle(d),'Cable','purple','Regra','engRules/open/'+key])})
}
async function reloadPanel(){
 const data=await bridge.call('dashboard')
 hydrate(data)
 if(pop.open)pop.close()
 render()
}
function onProblem(e){
 const msg=e?.message||'Não foi possível atualizar o catálogo. Confira a conexão com o servidor.'
 if(pop.open)fail(msg);else toast(msg)
}
async function startEngineering(link){
 if(bridge)return
 bridge=link
 root.innerHTML='<div class="workspace">'+empty('Carregando os cadastros de engenharia…')+'</div>'
 try{await reloadPanel()}
 catch(e){root.innerHTML=`<div class="workspace">${empty(esc(e.message||'Falha ao consultar o catálogo.'))}<div class="flex">${act('refresh','Tentar novamente','RefreshCw')}${act('back','Voltar ao Control','ChevronLeft')}</div></div>`}
}
async function writeDraft(action,values,msg='Rascunho salvo. Revise antes de publicar.'){
 if(bridge.readOnly)throw Error('Painel em modo consulta.')
 if(busy)throw Error('Aguarde o salvamento em andamento.')
 busy=true
 pop.inert=true
 try{
  await bridge.call(action,{...values,expected_work:workRev})
  try{await reloadPanel();toast(msg)}catch{
   pop.close()
   root.innerHTML=`<div class="workspace">${empty('Alteração salva. Atualize o painel para ver o novo estado.')}${act('refresh','Atualizar painel','RefreshCw')}</div>`
   $('#side').innerHTML=''
  }
 }finally{pop.inert=false;busy=false}
}
const saveEngineeringRule=values=>writeDraft('rule',values)
function nav(){
 $('#top').innerHTML=`${act('showNav','','Menu','mobile iconbtn','aria-label="Abrir menu"')}<button class="brand" data-do="go/home"><img src="marca.svg" alt=""><span><strong><span>GNEVES</span> Control</strong><small>Sistemas e Automação</small></span></button>
 <nav class="products" aria-label="Sistemas">${[['Smartphone','PontoGeo App'],['Monitor','PontoGeo Office'],['PencilRuler','Engenharia e Materiais'],['ChartNoAxesCombined','Nexo Obras'],['Server','Servidor']].map(([i,t],n)=>act(n===2?'go/home':'product/'+n,t,i,n===2?'chosen':'')).join('')}</nav>
 <button class="user" data-do="about" aria-label="Perfil Master"><span class="avatar">${esc(actor.slice(0,2).toUpperCase())}</span><span><b>${esc(actor)}</b><small>Administrador Master</small></span>${I('ChevronDown')}</button>`
 $('#side').innerHTML=`<nav aria-label="Engenharia e Materiais">${menu.map(r=>typeof r==='string'?`<div class="sideLabel">${r}</div>`:act('go/'+r[0],r[1]+(r[0]==='pub'&&drafts.length?`<span class="counter">${drafts.length}</span>`:''),r[2],page===r[0]?'active':'',page===r[0]?'aria-current="page"':'')).join('')}</nav><div class="sideBottom">${act('refresh','Atualizar painel','RefreshCw','reset')}${act('back','Voltar ao Control','ChevronLeft','reset')}</div>`
}
function draftList(rows=drafts){
 return rows.length?rows.map(([n,t,i,c,k,a])=>act(a,`${tile(i,c)}<span class="grow"><b>${esc(n)}</b><small>${esc(t)}</small></span>${badge(k,c)}${I('ChevronRight')}`,null,'change')).join(''):empty('Nenhum rascunho aguardando publicação.')
}
function donut(){
 const vals=states.map((_,i)=>devices.filter(d=>d.state===i).length),pct=Math.round(vals[0]/Math.max(1,devices.length)*100)
 let start=0
 const arcs=vals.map((v,i)=>{const n=v/Math.max(1,devices.length)*100,offset=start;start+=n;return v?`<circle cx="55" cy="55" r="47" stroke-width="9" stroke="${color(scolors[i])}" fill="none" pathLength="100" stroke-dasharray="${n-(n===100?0:0.85)} 100" stroke-dashoffset="${-offset}"/>`:''}).join('')
 return `<div class="donutWrap"><div class="donut"><svg viewBox="0 0 110 110" aria-hidden="true">${arcs}</svg><b>${pct}%</b><small>atualizados</small></div><div class="legend">${states.map((label,i)=>act('status/'+i,`<span class="dot" ${style(scolors[i])}></span>${label}<b>${vals[i]}</b>`,null,'')).join('')}</div></div>`
}
function home(){
 const nm=structs.filter(s=>s.type==='Primária').length,nb=structs.filter(s=>s.type==='BT').length
 const cards=[['Materiais',mats.length,`${cats.length} ${cats.length===1?'categoria':'categorias'}`,'mats','main'],['Estruturas',nm+nb,`${nm} ${nm===1?'primária':'primárias'} · ${nb} BT`,'mt','blue'],['Complementos',structs.length-nm-nb,structs.length-nm-nb===1?'Ficha de estrutura':'Fichas de estruturas','legacy','purple'],['Regras de cálculo',ruleRecords.length,ruleRecords.length===1?'Ficha cadastrada':'Fichas cadastradas','rules','gold']]
 const shortcuts=[['material','Novo material','PackagePlus','main'],['struct','Nova estrutura','UtilityPole','blue'],['go/sim','Simular ponto','Calculator','purple'],['import','Atualizar base','FileSpreadsheet','green']]
 return head('Engenharia e Materiais',act('pattern',`Padrão Energisa ${I('ChevronDown',16)}`,'UtilityPole')+act('go/pub','Revisar publicação','CloudUpload','btn primary'))+
 `<div class="cards">${cards.map(([t,n,l,p,c],j)=>act('go/'+p,`<span>${t}</span><b>${fmt(n)}</b><small>${l}</small><figure>${blueprints[j]}</figure>`,null,'metric',style(c))).join('')}</div>
 <div class="dashboard"><section class="panel drafts"><div class="panelTitle"><h2>Alterações em rascunho <span class="counter">${drafts.length}</span></h2>${act('go/pub',`Versão ${next()}`,null,'pill','title="Revisar próxima versão"')}</div><div class="changes">${draftList(drafts.slice(0,3))}</div>
 <div class="panelFooter"><span>Última publicação em ${publishedAt} <span class="time">às ${publishedTime}</span></span>${drafts.length>3?act('go/pub','Ver todas ('+drafts.length+')',null,'link'):act('go/hist','Ver histórico','History','link')}</div></section>
 <section class="panel syncCard"><div class="panelTitle"><h2>Sincronização</h2>${badge('Base '+now(),'blue')}</div><div class="syncMid">${donut()}<div class="platforms">${act('device/Office','Office <b>'+devices.filter(d=>d.type==='Office').length+'</b>','Monitor','')}${act('device/App','App <b>'+devices.filter(d=>d.type==='App').length+'</b>','Smartphone','')}</div></div>
 <div class="panelFooter"><span>${devices.length} dispositivos</span>${act('go/sync','Ver dispositivos',null,'link')}</div></section></div>
 <section class="quick"><h2>Acesso rápido</h2><div class="shortcuts">${shortcuts.map(([a,t,i,c])=>act(a,`${tile(i,c)}${t}${I('ChevronRight')}`,null,'shortcut',style(c))).join('')}</div></section>`
}
function table(headers,rows,labels=""){
 return `<div class="tableScroll ${labels}"><table><thead><tr>${headers.map(t=>`<th>${t}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>${rows.length?'':empty('Nenhum resultado para os filtros selecionados.')}</div>`
}
function paginate(rows,titles,fn,limit=10){
 const count=rows.length, last=Math.max(0,Math.ceil(count/limit)-1)
 num=Math.min(num,last)
 const start=num*limit
 return table(titles,rows.slice(start,start+limit).map(fn))+`<div class="panelFooter"><span>${count?fmt(start+1)+'–'+fmt(Math.min(count,start+limit))+' de ':''}${fmt(count)} registros</span><div class="flex">${act('prev','Anterior',null,'btn sm',num?'':'disabled')}${act('next','Próxima',null,'btn sm',num===last?'disabled':'')}</div></div>`
}
function list(){
 const m=page==='mats',s=['mt','bt','legacy'].includes(page),ct=page==='cats',dev=page==='sync',h=page==='hist'
 const matcats=['Sem categoria',...cats.map(r=>r[0]).sort()],units=[...new Set(mats.map(r=>r[2]))].sort()
 const title=menu.find(r=>r[0]===page)[1]
 const buttons=m?act('batch','Classificar filtro','Tags')+act('import','Atualizar base','FileSpreadsheet')+act('material','Novo material','Plus','btn primary'):s?act('struct','Nova estrutura','Plus','btn primary'):ct?act('category','Nova categoria','Plus','btn primary'):dev?act('refresh','Atualizar situação','RefreshCw','btn primary'):act('go/pub','Ver rascunhos','ClipboardList')
 let filters=m?sel('fl',[['','Todas as categorias'],...matcats],fl,'aria-label="Categoria"')+sel('sc',[['','Unidade'],...units],sc,'aria-label="Unidade"'):s?sel('fl',[['','Todas as fichas'],'Com composição','A configurar'],fl,'aria-label="Situação"'):ct?sel('fl',[['','Todos os grupos'],...new Set(cats.map(r=>r[1]))],fl,'aria-label="Grupo"'):dev?sel('fl',[['','Todos os estados'],...states],fl,'aria-label="Estado"')+sel('sc',[['','Office e App'],'Office','App'],sc,'aria-label="Plataforma"'):''
 return head(title,buttons,m?'Base de pesquisa do padrão Energisa':s?'Confira os materiais vinculados a cada estrutura.':dev?'A coluna Base mostra a versão confirmada. Offline indica mais de uma hora sem consulta ao catálogo.':ct?'Classifique os materiais para facilitar a busca nas regras.':'Versões publicadas e distribuição por cliente ou dispositivo.')+
 (s?`<div class="flex">${act('go/mt','Primárias','UtilityPole','btn sm'+(page==='mt'?' selected':''))}${act('go/bt','Baixa tensão','Layers','btn sm'+(page==='bt'?' selected':''))}${act('go/legacy','Complementos','FolderOpen','btn sm'+(page==='legacy'?' selected':''))}</div>`:'')+`<section class="panel"><div class="filters"><div class="search">${I('Search')}${inp('q',q,m?'Pesquisar código ou descrição':s?'Pesquisar estrutura':dev?'Pesquisar cliente ou dispositivo':'Pesquisar','type="search" aria-label="Pesquisar"')}</div>${filters}${act('clear','Limpar',null,'link')}</div><div id="dataset">${dataset()}</div></section>`
}
function dataset(){
 if(page==='labor')return engineeringLabor.dataset()
 const match=v=>norm(v).includes(norm(q.trim())),edit=(a,t='Editar')=>icbtn(a,'Pencil',t)
 if(page==='mats')return paginate(filteredMats(),['Código','Descrição do material','Unidade','Categoria',''],r=>`<tr><td><button class="code" data-do="material/${mats.indexOf(r)}">${esc(r[0])}</button></td><td class="desc">${esc(r[1])}</td><td>${esc(r[2])}</td><td>${r[3]?badge(r[3],'blue'):'<small>Sem categoria</small>'}</td><td>${edit('material/'+mats.indexOf(r),'Editar material')}</td></tr>`)
 if(page==='cats')return paginate(cats.filter(r=>match(r.join(' '))&&(!fl||r[1]===fl)),['Categoria','Grupo','Materiais classificados',''],r=>`<tr><td>${esc(r[0])} ${r[2]?'':badge('Inativa','sub')}</td><td>${esc(r[1])}</td><td>${mats.filter(m=>m[3]===r[0]).length}</td><td>${edit('category/'+cats.indexOf(r))}</td></tr>`)
 if(['mt','bt','legacy'].includes(page))return paginate(structs.filter(s=>s.type===classNameOf(page)&&match(s.name+' '+s.doc.description)&&(!fl||(fl==='Com composição')===!!s.items.length)),['Estrutura','Classificação','Itens na ficha','Situação',''],r=>`<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.type)}</td><td>${r.items.length}</td><td>${r.rec.draft?badge('Rascunho','gold'):!r.doc.active?badge('Inativa','sub'):r.items.length?badge('Publicada','green'):badge('A configurar','sub')}</td><td>${act('struct/'+structs.indexOf(r),'Abrir ficha',null,'link')}</td></tr>`)
 if(page==='sync')return paginate(devices.filter(d=>match(d.name+' '+d.client)&&(!fl||fl===states[d.state])&&(!sc||sc===d.type)),['Dispositivo','Cliente','Sistema','Base','Destino','Situação','Última consulta'],d=>`<tr><td><div class="flex">${I(d.type==='Office'?'Monitor':'Smartphone')} ${esc(d.name)}</div></td><td>${esc(d.client)}</td><td>${d.type} ${esc(d.app_version)}</td><td>${d.installed?'v'+Number(d.installed):'—'}</td><td>v${Number(d.target)}</td><td>${badge(!d.seen_at?'Sem sincronização':['Atualizado','Pendente','Offline'][d.state],scolors[d.state])}</td><td>${stamp(d.seen_at)}</td></tr>`)
 return paginate(versions.filter(r=>match([r.version,r.note,r.actor,stamp(r.created_at)].join(' '))),['Versão','Publicada em','Responsável','Descrição','Último envio',''],r=>`<tr><td>${badge('v'+Number(r.version),r.version===ver?'green':'sub')}</td><td>${stamp(r.created_at)}</td><td>${esc(r.actor)}</td><td>${esc(r.note)}</td><td>${esc(scopeName(r.sends[0]))}</td><td>${act('details/'+versions.indexOf(r),'Detalhes',null,'link')}</td></tr>`)
}
function render(){
 nav()
 const current=({home,labor:engineeringLabor.view,extra:complements,rules:rulesPage,sim:simulator,pub:publishPage}[page]||list)
 root.innerHTML=`<div class="workspace">${current()}</div>`
 if(page==='sim')showCalc();if(page==='pub')updateScope()
}
function go(p,filter='',system=''){
 if(pop.open)pop.close()
 page=p;q='';num=0;fl=filter;sc=system;document.body.classList.remove('navOpen')
 if(page==='labor')engineeringLabor.load();else render()
 window.scrollTo(0,0);$('#side').scrollTop=0
}
function toast(message){
 clearTimeout(runTimer);$('#toast').innerHTML=I('CircleCheck')+esc(message);$('#toast').classList.add('show')
 runTimer=setTimeout(()=>$('#toast').classList.remove('show'),4000)
}
function modal(title,body,footer='',cl=''){
 pop.className=cl
 pop.innerHTML=`<div class="panelTitle"><h2 id="pTitle">${esc(title)}</h2>${icbtn('close','X','Fechar')}</div><div class="dialogBody">${body}<p class="error" role="alert" hidden></p></div><div class="dialogFoot">${footer||act('close','Fechar',null,'btn')}</div>`
 if(!pop.open)pop.showModal()
 pop.querySelector('.dialogBody').scrollTop=0
}
function fail(msg){let p=$('.error');p.textContent=msg;p.hidden=false;p.scrollIntoView({block:'nearest'})}
document.addEventListener('click',event=>{
 const el=event.target.closest('[data-do]');if(!el||el.disabled)return
 const [a,v]=el.dataset.do.split('/')
 if(a==='go')go(v)
 else if(a==='status')go('sync',states[+v])
 else if(a==='device')go('sync','',v)
 else if(page==='labor'&&(a==='refresh'||a==='labor')){if(!busy)engineeringLabor.action(a==='refresh'?'refresh':v).catch(onProblem)}
 else if(a==='close')pop.close()
 else if(a==='prev'||a==='next'){num+=a==='prev'?-1:1;$('#dataset').innerHTML=dataset()}
 else if(a==='clear'){q=fl=sc='';num=0;render()}
 else if(a==='showNav'||a==='hideNav')document.body.classList.toggle('navOpen',a==='showNav')
 else if(a!=='engRules'&&!busy) handle(a,v).catch(onProblem)
})
document.addEventListener('input',e=>{
 const id=e.target.id
 if(['q','fl','sc'].includes(id)){
   q=$('#q').value;fl=$('#fl')?.value||'';sc=$('#sc')?.value||'';num=0;$('#dataset').innerHTML=dataset()
 }
 
})
document.addEventListener('keydown',e=>{if(e.key==='Escape')document.body.classList.remove('navOpen')})
