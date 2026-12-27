const assert=require('node:assert/strict')
const {test}=require('node:test')
const vm=require('node:vm')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const source=file=>readFileSync(join(__dirname,'..',file),'utf8')
const code=['painel','editor','labor'].map(f=>source('engineering/'+f+'.js')).join('\n;\n')
const row={code:'0004',description:'Instalação <exemplo>',unit:'m²',quantity:2,revision:8}
const clone=value=>JSON.parse(JSON.stringify(value))

// Exercise the same UI entry points with a small DOM fixture and an isolated Master bridge.
function panel(labor,readOnly=false){
 const fields={},alerts=[],actions=[]
 const element=()=>({querySelector(id){return document.querySelector(id)},addEventListener(){},focus(){},scrollIntoView(){},close(){this.open=false},showModal(){this.open=true}})
 const document={
  querySelector(id){return fields[id]??=element()},
  addEventListener(){},body:{classList:{remove(){}}}
 }
 const scope={
  document,icons:{},window:{scrollTo(){}},setTimeout(){},clearTimeout(){},
  complements(){},rulesPage(){},simulator(){},
  link:{readOnly,labor:async(a,v)=>{actions.push([a,clone(v)]);return labor(a,clone(v))}}
 }
 const api=vm.runInNewContext(code+'\n;bridge=link;page="labor";({ ...engineeringLabor, search(value){q=value;return dataset()} })',scope)
 const fill=overrides=>{
  const values={Code:'  004a ',Description:' Revisão técnica ',Unit:' m² ',Quantity:'1,5',...overrides}
  for(const [k,v] of Object.entries(values))document.querySelector('#labor'+k).value=v
 }
 const save=async values=>{fill(values);await api.action('save');alerts.push(fields['.error']?.textContent)}
 return {api,save,fields,alerts,actions}
}
test('MDO consulta e edição usam código fixo, quantidade decimal e revisão da linha',async()=>{
 const p=panel((op,values)=>op==='list'?[row]:[{...values,revision:9}])
 await p.api.load()
 assert.match(p.api.search('instalacao 004'),/Instalação &lt;exemplo&gt;/)
 assert.doesNotMatch(p.api.search('inexistente'),/Instalação/)
 await p.api.action('0')
 await p.save({Code:'outro código',Quantity:'0,000001'})
 assert.deepEqual(p.actions,[['list',{}],['save',{code:'0004',description:'Revisão técnica',unit:'m²',quantity:.000001,expected_revision:8}]])
 assert.equal(p.fields['#popup'].open,false)
})
test('Cadastro novo valida campos, rejeita duplicidade e preserva zeros à esquerda',async()=>{
 const p=panel((op,values)=>op==='list'?[row]:[row,{...values,revision:1}])
 await p.api.load()
 await p.api.action('new')
 for(const invalid of [{Code:''},{Code:'0004'},{Code:'a\u200Bb'},{Code:'0'.repeat(65)},{Description:' '},{Description:'x'.repeat(501)},{Unit:''},{Unit:'x'.repeat(33)},
  ...['0','-1','0,0000001','1000000000','1.500,1','Infinity','1e2'].map(Quantity=>({Quantity}))]){
  await p.save(invalid)
  assert.ok(p.alerts.at(-1))
  assert.equal(p.actions.length,1)
 }
 await p.save({Quantity:'999999999,999999'})
 assert.deepEqual(p.actions.at(-1),['save',{code:'004A',description:'Revisão técnica',unit:'m²',quantity:999999999.999999,expected_revision:0}])
 assert.match(p.api.view(),/999999999,999999/)
})
test('Conflito mantém o formulário, não sobrescreve revisão e não repete a gravação',async()=>{
 const p=panel(op=>{if(op==='list')return [row]; throw Object.assign(Error('Conflito'),{status:409})})
 await p.api.load()
 await p.api.action('0')
 await p.save({})
 assert.match(p.alerts[0],/atualize a lista/)
 assert.equal(p.fields['#popup'].open,true)
 assert.equal(p.fields['#popup'].inert,false)
 assert.equal(p.actions.length,2)
})
test('Somente consulta e respostas incompletas impedem gravação',async()=>{
 for(const [rows,readOnly] of [[[row],true],[[row,row],false],[[{...row,revision:0}],false],[null,false]]){
  const p=panel(()=>rows,readOnly)
  await p.api.load()
  assert.doesNotMatch(p.api.view(),/Novo serviço|Editar 0004/)
  await p.api.action('0')
  await p.api.action('new')
  await p.api.action('save')
  assert.deepEqual(p.actions,[['list',{}]])
 }
})
test('Apenas a lista mais recente pode atualizar a tela',async()=>{
 let resolve,first=true
 const p=panel(()=>{if(!first)return [row];first=false;return new Promise(r=>{resolve=r})})
 const old=p.api.load()
 await p.api.load()
 resolve([])
 await old
 assert.match(p.api.view(),/0004/)
})
test('O canal autenticado exige Master, recusa publicação e respeita o modo consulta',async()=>{
 const app=source('app.js')
 const frameCode=app.slice(app.indexOf('let engineeringFrame;'),app.indexOf('function activateProduct('))
 for(const [role,preview] of [['client_admin',false],['master',true],['master',false]]){
  const calls=[]
  let channel
  const frame={
   contentWindow:{startEngineering(v){channel=v}},
   addEventListener(type,fn){this.load=fn},focus(){}
  }
  const document={createElement(){return frame},querySelectorAll(){return []},body:{append(e){e.load()}}}
  const scope={document,role,session:{},PREVIEW_MODE:preview,AbortSignal,ensureSession:async()=>{},
   http:async(path,payload,auth,signal)=>{
    assert.equal(path,'/rest/v1/rpc/pontogeo_labor')
    assert.equal(auth,true)
    assert.ok(signal instanceof AbortSignal)
    calls.push(clone(payload))
    return {ok:true,items:[row]}
   }}
  vm.runInNewContext(frameCode+'\nlaunchEngineering()',scope)
  if(role!=='master'){
   assert.equal(channel,undefined)
   continue
  }
  assert.deepEqual(await channel.labor('list',{ignored:true}),[row])
  await assert.rejects(channel.labor('publish'),/Master/)
  const save=channel.labor('save',{code:row.code,expected_revision:8})
  if(preview)await assert.rejects(save,/consulta/)
  else await save
  scope.session=null
  await assert.rejects(channel.labor('list'),/Master/)
  assert.deepEqual(calls[0],{p_action:'list',p_payload:{}})
  if(!preview)assert.deepEqual(calls[1],{p_action:'save',p_payload:{code:row.code,expected_revision:8}})
  assert.equal(calls.length,preview?1:2)
 }
})
