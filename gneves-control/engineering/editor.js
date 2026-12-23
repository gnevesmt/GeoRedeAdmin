
const tip=s=>`<div class="tip">${I('Info')}<span>${s}</span></div>`,saveFoot=(a,t='Salvar rascunho',icon='Save')=>act('close','Cancelar')+act(a,t,icon,'btn primary')
const inputVal=id=>$('#'+id)?.value?.trim()||''

let editing=-1,localLines=[],alternatives={},release,queuedImport
const activeCats=(k='')=>cats.filter(c=>c[2]||c[0]===k).map(c=>c[0]).sort()
const yesNo=(id,v)=>sel(id,[['yes','Ativa'],['no','Inativa']],v?'yes':'no')
function saveCatalog(ms,cs=cats){
 const invalid=cs.some(([name,group])=>!name||name.length>64||group.length>64||['todas','sem categoria'].includes(norm(name))||norm(name).endsWith(' (inativa)'))
 if(invalid||new Set(cs.map(c=>norm(c[0]))).size!==cs.length)throw Error('Confira as categorias. Use nomes únicos e evite nomes reservados.')
 return writeDraft('materials',{materials:ms.map(([code,description,unit,category])=>({code,description,unit,category})),categories:cs.map(([name,group,active])=>({name,group,active}))})
}
function material(ix){
 editing=ix
 const [c,t,u,k]=mats[ix]||['','','UN','']
 const used=c?structs.filter(s=>s.items.some(i=>i[0]===c)).map(s=>s.name).concat(ruleRecords.map(r=>r.draft||r.published).filter(r=>r.items.some(i=>i.code===c)||r.cable?.code===c||r.branch==='XLP:'+c).map(r=>engineeringRules.title(r))):[]
 modal(c?'Editar material':'Novo material',`<div class="grid2">${field('Código',inp('code',c,'Ex. 00125',c?'readonly':'maxlength="80"'))}${field('Unidade de medida',inp('unit',u,'Ex. UN','list="units" maxlength="24"')+`<datalist id="units">${options([...new Set(mats.map(r=>r[2]))])}</datalist>`)}${field('Descrição',inp('desc',t,'Descrição do material','maxlength="512"'),'span')}${field('Categoria',sel('cat',[['','Sem categoria'],...activeCats(k)],k),'span')}</div>`+(used.length?`<h3>Vínculos para revisar</h3><div class="flex wrap">${used.map(s=>badge(s,'blue')).join('')}</div>`+tip('As fichas conservam os dados da composição. Confira os vínculos antes de publicar mudanças de unidade ou descrição.'):tip('O código identifica o material. A categoria facilita a pesquisa nas fichas.')),saveFoot('saveM'))
}
function saveMat(){
 const c=inputVal('code'),d=inputVal('desc'),k=inputVal('cat'),u=inputVal('unit')
 if(!c||!d||!u)return fail('Preencha código, unidade e descrição.')
 if(mats.some((r,i)=>i!==editing&&norm(r[0])===norm(c)))return fail('Código já cadastrado. Localize e edite a ficha existente.')
 const ms=mats.slice();ms[editing<0?ms.length:editing]=[c,d,u,k]
 return saveCatalog(ms)
}
function category(ix){
 editing=ix
 const [name,group,active]=cats[ix]||['','',true]
 modal(ix<0?'Nova categoria':'Editar categoria',field('Nome',inp('cName',name,'Categoria','maxlength="64"'))+field('Grupo',inp('cGroup',group,'Grupo da categoria','list="groups" maxlength="64"')+`<datalist id="groups">${options([...new Set(cats.map(r=>r[1]))])}</datalist>`)+field('Situação',yesNo('cActive',active))+tip('Ao renomear a categoria, os vínculos são mantidos. Categorias inativas ficam fora de novas classificações.'),saveFoot('saveC'))
}
function saveCategory(){
 const c=inputVal('cName'),g=inputVal('cGroup'),cs=cats.slice(),old=cs[editing]?.[0]
 if(!c)return fail('Informe o nome da categoria.')
 cs[editing<0?cs.length:editing]=[c,g,inputVal('cActive')==='yes']
 return saveCatalog(mats.map(m=>old&&m[3]===old?[...m.slice(0,3),c]:m),cs)
}
function batch(){
 const result=filteredMats()
 if(!result.length||!(q.trim()||fl||sc))return toast('Aplique um filtro com resultados antes de classificar em lote.')
 modal('Classificar materiais do filtro',tip(`A nova categoria será aplicada a todos os ${fmt(result.length)} materiais encontrados, incluindo as outras páginas.`)+field('Categoria',sel('newCat',[['','Escolha uma categoria'],...activeCats()])),saveFoot('saveBatch'))
}
function saveBatch(){
 if(!inputVal('newCat'))return fail('Selecione uma categoria.')
 const selected=new Set(filteredMats())
 return saveCatalog(mats.map(m=>selected.has(m)?[...m.slice(0,3),inputVal('newCat')]:m))
}
function startImport(){
 queuedImport=null
 modal('Atualizar base de materiais',tip('Use a planilha de materiais ou a exportação local do Office. A leitura ocorre neste computador. Somente os dados revisados serão salvos no servidor.')+field('Arquivo XLSM, XLSX, CSV ou JSON do Office',`<input id="baseFile" type="file" accept=".xlsx,.xlsm,.csv,.json">`)+`<div id="previewFile" class="stack" aria-live="polite"></div>`,act('close','Cancelar')+act('confirmImport','Salvar rascunho','Save','btn primary','disabled'),'wide')
}
let importId=0
async function readFile(sheet){
 const file=$('#baseFile')?.files[0],output=$('#previewFile'),id=++importId
 queuedImport=null
 const confirm=pop.querySelector('[data-do=confirmImport]')
 confirm.disabled=true
 $('.error').hidden=true
 if(!file){output.innerHTML='';return}
 output.textContent='Conferindo o arquivo…'
 try{
  const result=await engineeringImport.read(file,sheet)
  if(id!==importId||!output.isConnected)return
  const ms=new Map(mats.map(m=>[norm(m[0]),m])),cs=new Map(cats.map(c=>[norm(c[0]),c]))
  for(const c of result.categories)if(!cs.has(norm(c.name)))cs.set(norm(c.name),[c.name,c.group,c.active])
  const changes=[]
  let added=0,edited=0
  for(const m of result.materials){
   const key=norm(m.code),old=ms.get(key)
   const row=[old?.[0]||m.code,m.description,m.unit,cs.get(norm(m.category))?.[0]||old?.[3]||'']
   if(!old)added++
   else if(old.some((v,i)=>v!==row[i]))edited++
   else continue
   ms.set(key,row)
   changes.push(`<tr><td>${esc(row[0])}</td><td>${esc(row[1])}</td><td>${esc(row[2])}</td><td>${esc(row[3])}</td><td>${old?'Alterar':'Incluir'}</td></tr>`)
  }
  const blocked=result.invalid||result.conflicts
  output.innerHTML=`<h3>${esc(result.sheet||file.name)}</h3><div class="flex wrap">${badge(fmt(added)+' novos','green')}${badge(fmt(edited)+' atualizados','blue')}${badge(fmt(result.duplicates)+' repetidos','sub')}${badge(fmt(cs.size-cats.length)+' categorias novas','main')}${badge(fmt(result.invalid)+' inválidos · '+fmt(result.conflicts)+' conflitos',blocked?'gold':'sub')}</div>`+
   (blocked?tip('Corrija os dados antes de importar. '+esc(result.issues.slice(0,4).join(' · '))):tip('Os códigos ausentes do arquivo serão mantidos. Categorias em branco preservam as classificações atuais.'))+
   (changes.length?'<h3>Primeiras alterações</h3>'+table(['Código','Descrição','Un.','Categoria','Ação'],changes.slice(0,12)):'')
  if(blocked)return
  if(!changes.length&&cs.size===cats.length){output.innerHTML+=tip('A base já contém todos os dados do arquivo.');return}
  queuedImport=[[...ms.values()],[...cs.values()]]
  confirm.disabled=false
 }catch(e){
  if(id!==importId||!output.isConnected)return
  output.innerHTML=e.sheets?field('Aba da planilha',sel('inputSheet',e.sheets))+act('readSheet','Ler aba','FileSpreadsheet'):tip(esc(e.message))
 }
}
const matchingMat=(id,v,items)=>sel(id,[['','Selecionar pelo cadastro'],...items.map(([c,t,u])=>[c,c+' · '+t+' ('+u+')'])],v)
function struct(ix){
 editing=ix;alternatives={...structs[ix]?.doc.alternatives};localLines=structuredClone(structs[ix]?.items||[])
 const r=structs[ix]||{type:page==='legacy'?'Complemento':page==='bt'?'BT':'Primária',name:''}
 modal(ix<0?'Nova estrutura':'Composição da estrutura '+r.name,`<div class="grid2">${field('Estrutura',inp('sName',r.name,'Ex. U1',ix<0?'maxlength="100"':'readonly'))}${field('Classificação',sel('sType',['Primária','BT','Complemento'],r.type,ix<0?'':'disabled'))}${field('Descrição',inp('sDescription',r.doc?.description||'','','maxlength="1024"'))}${field('Situação',yesNo('sActive',r.doc?.active!==false))}</div>
 <div class="between"><h3>Materiais vinculados</h3>${badge('Consumo por estrutura','blue')}</div><div id="selected"></div><div id="alts" class="grid2"></div>
 <div class="splitter"></div><div class="grid2">${field('Pesquisar material',inp('seek','','Código ou descrição','type="search"'))}${field('Categoria',sel('limit',[['','Todas'],...cats.map(r=>r[0]),'Sem categoria']))}</div><div id="choices"></div>
 <details><summary>Compatibilidade e amarração</summary><div class="grid2">${field('Postes compatíveis',inp('sPoles','','Separe as bitolas com |','maxlength="1024"'))}${field('Cabos compatíveis',inp('sCables','','Separe as bitolas com |','maxlength="1024"'))}${field('Amarração',sel('sTie',[['','Não se aplica'],['fio','Fio'],['laco','Laço']]))}${field('Rede',sel('sNetwork',[['','Qualquer'],'MT','BT']))}</div></details><div class="pairrow">${field('Quantidade',inp('newQ','1','','inputmode="decimal"'))}${field('Tensão',sel('newV',[[0,'Qualquer'],[13800,'13,8 kV'],[34500,'34,5 kV']]))}${act('addLine','Incluir','Plus')}</div>`,saveFoot('saveS'),'wide')
 recalcStruct();searchChoices()
}

function groupsInUse(){
 const result=new Map()
 for(const [,,,m] of localLines)if(m.alternative_group){
  if(!result.has(m.alternative_group))result.set(m.alternative_group,new Set())
  result.get(m.alternative_group).add(m.alternative_option)
 }
 return [...result]
}
function recalcStruct(){
 $('#selected').innerHTML=localLines.length?table(['Material e compatibilidade','Un.','Tensão','Consumo',''],localLines.map(([c,n,v,m],i)=>{
  const constraint=[m.network,m.condition,m.poles,...m.cables,m.alternative_option].filter(Boolean).join(' · ')
  return `<tr><td class="desc"><b class="accent">${esc(c)}</b> · ${esc(m.description)}<small class="meta">${esc(constraint)}</small></td><td>${esc(m.unit)}</td><td>${v?fmt(v/1000)+' kV':'Todas'}</td><td>${inp('l'+i,String(n).replace('.',','),'','class="qty" inputmode="decimal" aria-label="Quantidade do material '+esc(c)+'"')}</td><td>${icbtn('remove/'+i,'Trash2','Excluir da ficha')}</td></tr>`
 })):tip('Pesquise um material abaixo para iniciar a composição.')
 $('#alts').innerHTML=groupsInUse().map(([k,choices],i)=>field('Alternativa · '+esc(k),sel('alt'+i,[...choices],alternatives[k]))).join('')
}
const parse=s=>Number(String(s).trim().replace(',','.'))
function readQty(){
 for(const [i,r] of localLines.entries()){
  const n=parse(inputVal('l'+i));if(!Number.isFinite(n)||n<=0){fail('Confira o consumo de cada material.');return false}r[1]=n
 }
 alternatives=Object.fromEntries(groupsInUse().map(([k],i)=>[k,inputVal('alt'+i)]))
 return true
}
function searchChoices(){
 const seek=norm(inputVal('seek')),k=inputVal('limit')
 const picks=mats.filter(m=>(!k||(m[3]||'Sem categoria')===k)&&seek.split(/\s+/).every(x=>norm(m[0]+' '+m[1]).includes(x))).sort((a,b)=>Number(norm(b[0])===seek)-Number(norm(a[0])===seek))
 $('#choices').innerHTML=field('Resultados da busca · '+fmt(picks.length)+'',matchingMat('toAdd',seek?picks[0]?.[0]:'',picks))
}

function addLine(){
 if(!readQty())return
 const m=findM(inputVal('toAdd')),quantity=parse(inputVal('newQ')),voltage=Number(inputVal('newV'))||null
 if(!m||!Number.isFinite(quantity)||quantity<=0)return fail('Escolha um material e informe um consumo positivo.')
 const [code,description,unit]=m
 const split=id=>[...new Set(inputVal(id).split('|').map(v=>v.trim()).filter(Boolean))]
 const cables=split('sCables'),poles=split('sPoles').join(' | '),tie=inputVal('sTie'),network=inputVal('sNetwork')
 if(tie==='laco'&&!cables.length)return fail('Informe a bitola compatível com o laço.')
 const row={code,description,unit,quantity,voltage,network,cables,poles,tie,condition:'',alternative_group:tie?'amarracao':'',alternative_option:tie,material_id:'legacy-'+code}
 localLines.push([code,quantity,voltage,row])
 recalcStruct()
 $('.error').hidden=true
 for(const id of ['sCables','sPoles','sTie','sNetwork','seek'])$('#'+id).value=''
 $('#newQ').value='1'
 searchChoices()
}
const canonical=value=>norm(value).toUpperCase().replace(/^\d+\s*(?:[-–—:]\s*|\s+)/,'').replace(/[-_\s‐‑–—]+/g,'-').replace(/^-|-$/g,'')
function saveStruct(){
 const s=structs[editing],code=s?.name||canonical(inputVal('sName')),type=inputVal('sType')
 if(!code||['0','00','000','NENHUM','NENHUMA','NAO-INFORMADO','NAO-INFORMADA','SELECIONE'].includes(code)||!localLines.length)return fail('Informe o código da estrutura e vincule pelo menos um material.')
 if(!s&&structs.some(o=>canonical(o.name)===code))return fail('Este código já consta no cadastro. Abra a ficha existente.')
 if(!readQty())return
 const doc={source:'manual',...s?.doc,code,description:inputVal('sDescription')||code,active:inputVal('sActive')==='yes',classification:type==='BT'?'Secundária':type,alternatives,rows:localLines.map(([,quantity,,m])=>({...m,quantity}))}
 return writeDraft('structure',{expected_revision:s?.rec.revision||0,document:doc})
}

const scopes={devices:'Dispositivos selecionados',organization:'Cliente específico',desktop:'Somente Office',mobile:'Somente App',all:'Todos os clientes · Office e App'}
const deviceName=d=>`${d.client} · ${d.type} · ${d.name}`
const scopeName=s=>s?(s.scope==='organization'?organizations.find(c=>c.id===s.targets?.[0])?.name||'Cliente específico':s.scope==='devices'?`${s.targets.length} dispositivos`:scopes[s.scope]):'—'
function publishPage(){
 return head('Publicações',act('go/hist','Histórico','History'),'Distribuição da base técnica · Padrão Energisa')+`<div class="pubGrid"><div class="panel drafts"><div class="panelTitle"><h2>Revisão da versão ${next()}</h2>${badge('Rascunho','gold')}</div><div class="changes">${draftList()}</div><div class="panelFooter"><b>${drafts.length} ${drafts.length===1?'alteração':'alterações'}</b>${act('go/sim','Simular ponto','Calculator','link')}</div></div>
 <section class="panel"><div class="panelTitle"><h2>Distribuição</h2>${badge('Base '+now(),'blue')}</div><div class="pad stack">${field('Destinatários',sel('scope',Object.entries(scopes)))}<div id="scopeSelect"></div><div id="scopeCount" class="flex"></div>${field('Descrição da próxima versão',inp('releaseNote','','Descreva o que mudou','maxlength="240"'))}${tip('A nova versão incluirá todos os rascunhos da revisão. Para um piloto, marque somente os aparelhos de teste.')}${act('publish','Publicar '+next(),'CloudUpload','btn primary full',drafts.length?'':'disabled')}<div class="splitter"></div>${act('distribute','Distribuir a versão atual '+now(),'RefreshCw','btn full')}<small>Use esta opção para ampliar o piloto com a versão já publicada. Os rascunhos continuam em revisão.</small></div></section></div>`
}
function updateScope(){
 const scope=inputVal('scope')
 $('#scopeSelect').innerHTML=scope==='organization'?field('Cliente',sel('org',[['','Selecione o cliente'],...organizations.map(o=>[o.id,o.name])])):scope==='devices'?`<div class="chooseDevices">${devices.map(d=>`<label class="flex"><input type="checkbox" class="target" value="${esc(d.id)}">${esc(deviceName(d))}</label>`).join('')||'Nenhum dispositivo ativo.'}</div>`:''
 countScope()
}
function selection(){
 const scope=inputVal('scope'),targets=scope==='devices'?all('.target:checked').map(e=>e.value):scope==='organization'?[inputVal('org')].filter(Boolean):[]
 const ds=devices.filter(d=>scope==='all'||scope===d.kind||scope==='organization'&&targets.includes(d.organization_id)||scope==='devices'&&targets.includes(d.id))
 return {scope,targets,ds}
}
function countScope(){
 const {ds}=selection(),a=ds.filter(d=>d.type==='App').length
 $('#scopeCount').innerHTML=badge((ds.length-a)+' Office','blue','Monitor')+badge(a+' App','main','Smartphone')
}
function reviewRelease(action){
 const {scope,targets,ds}=selection(),note=inputVal('releaseNote'),fresh=action==='publish'
 if(['devices','organization'].includes(scope)&&!targets.length)return toast('Escolha os destinatários antes de continuar.')
 if(fresh&&!note)return toast('Informe a descrição da nova versão.')
 release={action,values:{scope,targets,expected_version:ver,...(fresh?{note}:{})}}
 const text=fresh?`${drafts.length} rascunho(s) serão publicados. ${esc(note)}`:'Somente a versão atual será disponibilizada. Os rascunhos ficarão reservados.'
 modal((fresh?'Publicar '+next():'Distribuir '+now())+' para '+ds.length+' dispositivo(s) ativos?',`<strong>${esc(scopeName(release.values))}</strong><p>${text}</p>`+
 (scope==='devices'?`<div class="chooseDevices">${ds.map(d=>`<p>${esc(deviceName(d))}</p>`).join('')}</div>`:tip('Esse destino também abrangerá dispositivos compatíveis que ingressarem depois.'))+
 tip('Os clientes receberão a base técnica na próxima sincronização. Esta operação não instala aplicativos.'),saveFoot('sendRelease',fresh?'Confirmar publicação':'Confirmar distribuição','CloudUpload'))
}
function details(r){
 const labels={structure:'Estrutura',catalog:'Cadastro',rule:'Regra'}
 modal('Histórico · v'+r.version,`<h3>${esc(r.note)}</h3><p>${esc(r.actor)} · ${stamp(r.created_at)}</p>`+table(['Alterações','Cadastro'],r.changes.map(c=>`<tr><td>${esc(labels[c.kind]||c.kind)}</td><td>${esc(c.name)}</td></tr>`))+table(['Enviado em','Destino','Responsável'],r.sends.map(s=>`<tr><td>${stamp(s.sent_at)}</td><td>${esc(scopeName(s))}<small class="meta">${s.scope==='devices'?esc(s.targets.map(t=>devices.find(d=>d.id===t)).filter(Boolean).map(deviceName).join(', ')):''}</small></td><td>${esc(s.actor)}</td></tr>`)),'','wide')
}
async function handle(a,v){
 const ix=v===undefined?-1:Number(v)
 switch(a){
  case 'refresh':await reloadPanel();toast('Painel atualizado.');break
  case 'back':bridge.navigate('pontogeo');break
  case 'product':bridge.navigate(['pontogeo','office','','siger','server'][ix]);break
  case 'logout':bridge.navigate('logout');break
  case 'about':modal('Perfil Master',`<h3>${esc(actor)}</h3>`+tip('A edição e publicação de cadastros técnicos são exclusivas do administrador Master.'),act('back','Voltar ao Control')+act('logout','Sair da conta'));break
  case 'pattern':modal('Padrão Energisa',tip('Esta base técnica reúne o cadastro de materiais e as fichas de engenharia. Escolha os destinatários ao publicar uma versão.'),act('go/pub','Ver publicações'));break
  case 'category':category(ix);break
  case 'saveC':return saveCategory()
  case 'material':material(ix);break
  case 'saveM':return saveMat()
  case 'batch':batch();break
  case 'saveBatch':return saveBatch()
  case 'struct':struct(ix);break
  case 'addLine':addLine();break
  case 'remove':localLines.splice(ix,1);localLines.forEach((r,i)=>{const x=parse(inputVal('l'+(i>=ix?i+1:i)));if(Number.isFinite(x)&&x>0)r[1]=x});recalcStruct();break
  case 'saveS':return saveStruct()
  case 'import':startImport();break
  case 'readSheet':return readFile(inputVal('inputSheet'))
  case 'confirmImport':if(queuedImport)return saveCatalog(...queuedImport);break
  case 'details':details(versions[ix]);break
  case 'publish':case 'distribute':reviewRelease(a);break
  case 'sendRelease':if(release)return writeDraft(release.action,release.values,'Base liberada para os destinatários selecionados.');break
 }
}
document.addEventListener('change',e=>{
 if(e.target.id==='scope')updateScope()
 if(e.target.id==='org'||e.target.classList.contains('target'))countScope()
 if(e.target.id==='baseFile')readFile()
})
document.addEventListener('input',e=>{if(['seek','limit'].includes(e.target.id))searchChoices()})
