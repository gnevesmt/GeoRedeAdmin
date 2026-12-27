// Independent Master register. Never mutate a materials draft or publish a catalog.
const engineeringLabor=(()=>{
 const numeric=new Intl.NumberFormat('pt-BR',{useGrouping:false,maximumFractionDigits:6})
 const clean=v=>v.trim().normalize('NFC')
 const codeOf=v=>clean(v).toUpperCase().normalize('NFC')
 const valid=(s,limit)=>s.length>0&&[...s].length<=limit&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s)
 const quantity=v=>/^\d{1,9}([.,]\d{1,6})?$/.test(v)?Number(v.replace(',','.')):NaN
 let state='loading',items=[],current,request=0

 function readItems(rows){
  const seen=new Set()
  for(const r of rows){
   if(typeof r?.code!=='string'||!valid(r.code,64)||r.code!==codeOf(r.code)||seen.has(r.code)
    ||typeof r.description!=='string'||!valid(clean(r.description),500)
    ||typeof r.unit!=='string'||!valid(clean(r.unit),32)
    ||!Number.isSafeInteger(r.revision)||r.revision<1
    ||!(r.quantity>0)||quantity(numeric.format(r.quantity))!==r.quantity)
    throw Error('Dados de mão de obra incompletos. Atualize a lista.')
   seen.add(r.code)
  }
  return rows
 }
 async function load(){
  const id=++request
  items=[];state='loading';render()
  try{
   const rows=await bridge.labor('list',{})
   if(id!==request||page!=='labor')return
   items=readItems(rows)
   state='ready'
  }catch{
   if(id!==request||page!=='labor')return
   state='error'
  }
  render()
 }
 function view(){
  const title=head('Mão de obra',
   act('labor/refresh','Atualizar','RefreshCw','btn',state==='loading'?'disabled':'')+
   (bridge.readOnly?badge('Somente consulta','gold','LockKeyhole'):state==='ready'?act('labor/new','Novo serviço','Plus','btn primary'):''),
   'Cadastro de serviços do Master. As regras de cálculo serão definidas em outra etapa.')
  if(state==='loading')return title+empty('Consultando os serviços…')
  if(state==='error')return title+empty('Não foi possível carregar os serviços. Confira a sessão e clique em Atualizar.')
  return title+'<section class="panel"><div class="filters"><div class="search">'+
    I('Search')+inp('q',q,'Pesquisar por código ou descrição','type="search" aria-label="Pesquisar serviços"')+
    '</div>'+act('clear','Limpar',null,'link')+'</div><div id="dataset">'+dataset()+'</div></section>'
 }
 function dataset(){
  if(!items.length)return empty('Nenhum serviço cadastrado.')
  const words=norm(q.trim()).split(/\s+/)
  const rows=items.map((r,index)=>({r,index})).filter(({r})=>{
   const label=norm(r.code+' '+r.description)
   return words.every(w=>label.includes(w))
  })
  const titles=['Código','Descrição','Unidade de medida','Quantidade']
  if(!bridge.readOnly)titles.push('Ação')
  return paginate(rows,titles,({r,index})=>
    '<tr><td><b>'+esc(r.code)+'</b></td><td class="desc">'+esc(r.description)+'</td><td>'+esc(r.unit)+
    '</td><td>'+numeric.format(r.quantity)+'</td>'+(bridge.readOnly?'':'<td>'+icbtn('labor/'+index,'Pencil','Editar '+r.code)+'</td>')+'</tr>')
 }
 function edit(r){
  current=r
  const f=r||{code:'',description:'',unit:''}
  modal(r?'Editar serviço':'Novo serviço',
    '<div class="grid2">'+
    field('Código',inp('laborCode',f.code,'Código do serviço',r?'readonly':'autocomplete="off"'))+
    field('Unidade de medida',inp('laborUnit',f.unit,'Ex. UN ou m²'))+
    field('Descrição',inp('laborDescription',f.description,'Descrição do serviço'),'span')+
    field('Quantidade',inp('laborQuantity',r?numeric.format(r.quantity):'','Ex. 1,5','inputmode="decimal" autocomplete="off"'))+
    '</div>'+tip(r?'O código identifica o serviço e permanece o mesmo.':'Use um código único. A quantidade aceita até seis casas decimais.'),
    saveFoot('labor/save','Salvar serviço'))
  $(r?'#laborDescription':'#laborCode').focus()
 }
 async function save(){
  const code=current?current.code:codeOf(inputVal('laborCode'))
  const description=clean(inputVal('laborDescription')),unit=clean(inputVal('laborUnit'))
  const amount=quantity(inputVal('laborQuantity'))
  if(!valid(code,64)||/\p{Default_Ignorable_Code_Point}/u.test(code))return fail('Informe um código de até 64 caracteres.')
  if(!current&&items.some(r=>r.code===code))return fail('Código já cadastrado. Localize e edite o serviço existente.')
  if(!valid(description,500))return fail('Informe uma descrição de até 500 caracteres.')
  if(!valid(unit,32))return fail('Informe uma unidade de medida de até 32 caracteres.')
  if(!(amount>0))return fail('Use uma quantidade positiva com até 9 dígitos inteiros e 6 casas decimais, sem separador de milhar.')
  const expected_revision=current?.revision??0
  busy=true
  pop.inert=true
  try{
   const rows=readItems(await bridge.labor('save',{code,description,unit,quantity:amount,expected_revision}))
   if(!rows.some(r=>r.code===code&&r.revision>expected_revision))throw Error('Confirmação de edição ausente.')
   items=rows
   pop.close()
   q=code;num=0
   render()
   toast('Serviço salvo.')
  }catch(e){
   if(e.message==='Este código de mão de obra já existe. Atualize a lista.'){
    fail('Código já cadastrado. Cancele e atualize a lista antes de editar.')
   }else if(e.status===409||e.message==='Este serviço foi alterado. Atualize a lista e confira os dados antes de salvar.'){
    fail('O serviço foi alterado. Cancele e atualize a lista antes de editar.')
   }else{
    fail('Não foi possível confirmar o salvamento. Confira a sessão e atualize a lista antes de tentar novamente.')
   }
  }finally{pop.inert=false;busy=false}
 }
 pop.addEventListener('cancel',e=>{if(page==='labor'&&busy)e.preventDefault()})
 pop.addEventListener('keydown',e=>{
  if(page==='labor'&&e.key==='Enter'&&e.target.tagName==='INPUT'&&!e.isComposing&&!busy){
   e.preventDefault()
   action('save').catch(onProblem)
  }
 })
 async function action(value){
  if(value==='refresh')return load()
  if(bridge.readOnly||state!=='ready'||busy)return
  if(value==='save'&&pop.open&&$('#laborCode'))return save()
  if(value==='new')return edit(null)
  if(items[Number(value)])edit(items[Number(value)])
 }
 return {view,dataset,load,action}
})()
