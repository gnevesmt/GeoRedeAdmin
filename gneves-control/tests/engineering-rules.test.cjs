
'use strict';
/* node --test rules.test.cjs
 * OFFICE_ENGINE_DIR=/.../GeoRede_Book_Desk PYTHONPATH=... PYTHON=... node --test rules.test.cjs
 * A segunda forma também compara o protocolo e o cálculo do Office. Só usa dados de teste. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {execFileSync}=require('node:child_process');
const {webcrypto,createHash}=require('node:crypto');
const vm=require('node:vm');
const source=readFileSync(join(__dirname,'../engineering/rules.js'),'utf8');
const load=extra=>vm.runInNewContext(source+'\n;engineeringRules',{crypto:webcrypto,structuredClone,TextEncoder,...extra});
const api=load(),clone=x=>JSON.parse(JSON.stringify(x));
const catalog=[
  ['H','Haste de teste','UN','Haste'],['C','Cordoalha de teste','M','Cordoalha'],['P','Peça de teste','PC'],
  ['Q','Peça de teste Q','UN'],['T','Transformador de teste','UN'],['GL','Grampo linha viva de teste','PC'],
  ['X','Cabo XLPE de teste','M'],['CO','Conector de teste','UN'],['AX','Acessório de teste','UN'],
  ['F','Chave de teste','UN'],['N','Conector de teste N','UN']
];
const item=(code,basis,qty=1)=>({code,basis,qty});
const equip=(name,items,options={})=>({kind:'equipment',name,items,...options});
const enc=d=>api.encode(d,catalog);
const atr=enc(equip('Aterramento',[item('H','rod'),item('C','ground')]));
const fence=enc(equip('Seccionamento de cerca',[item('H','rod'),item('P','section'),item('Q','wire')]));
const pole=enc(equip('Estai de subsolo',[item('P','plate')]));
const transformer=enc(equip('Transformador',[item('T','unit')],{power:'112,5',voltage:13800,phase:3}));
const generic=enc(equip('Para-raios',[item('P','unit')]));
const specific=enc(equip('Para-raios',[item('Q','unit')],{phase:3,network:'MT'}));
const glv=enc({kind:'glv',main:'2CAA',branch:'ALUM-N8',voltage:34500,items:[item('GL','phase',2),item('AX','clamp')]});
const cBase={kind:'connector',type:'Derivação',network:'MT',main:'2CAA',branch:'ALUM-N8',both:true,items:[item('N','connection')]};
const connector=enc(cBase);
const linked=enc({...cBase,type:'Ligação de chave',branch:'XLP:X',both:false,items:[item('CO','connection')]});
const xlp=enc({kind:'xlp',switch:'CH',application:'Circuito',voltage:13800,entry:'1,25',exit:0.75,connect:true,per_key:2,cable:{code:'X'},items:[item('AX','key')]});
const knife=enc(equip('Chave faca',[item('F','unit')]));
const service=enc({kind:'service',name:'Instalar Fly Tap MT',connect:true,network:'MT',items:[item('Q','unit','0,03')]});
const docs=[atr,fence,pole,transformer,generic,specific,glv,connector,linked,xlp,knife,service];
const events=[
  [{kind:'equipment',name:'Aterramento',rod:3,height:12,trench:6},[['H',3],['C',18]]],
  [{kind:'equipment',name:'Aterramento',rod:4,height:10,first:1,spacing:2.5},[['H',4],['C',18.5]]],
  [{kind:'equipment',name:'Seccionamento de cerca',rod:0,section:2,wire:6},[['P',2],['Q',6]]],
  [{kind:'equipment',name:'Estai de subsolo',plate:2},[['P',2]]],
  [{kind:'equipment',name:'Transformador',power:112.5,phase:3,voltage:13800,unit:1},[['T',1]]],
  [{kind:'equipment',name:'Para-raios',unit:3,phase:3,network:'MT'},[['Q',3]]],
  [{kind:'equipment',name:'Para-raios',unit:1},[['P',1]]],
  [{kind:'glv',main:'2CAA',branch:'ALUM-N8',voltage:34500,phase:3},[['GL',6],['AX',6]]],
  [{kind:'connector',main:'ALUM-N8',branch:'2CAA',type:'Derivação',network:'MT',connection:2},[['N',2]]],
  [{kind:'xlp',switch:'CH',application:'Circuito',network:'MT',voltage:13800,main:'2CAA',key:3},[['F',3],['X',6],['CO',6],['AX',3]]],
  [{kind:'xlp',switch:'CH',application:'Circuito',network:'MT',voltage:13800,main:'2CAA',key:2,measured:5.5,switch_covered:true,connection:5},[['X',5.5],['CO',5],['AX',2]]],
  [{kind:'service',name:'Instalar Fly Tap MT',main:'2CAA',branch:'ALUM-N8',type:'Derivação',network:'MT',connection:3,unit:2.5},[['N',3],['Q',0.075]]]
];
test('transporte de potência, aterramento e chave de regra compacta',async()=>{
  assert.equal(atr.items[1].measurement,'ground');
  assert.equal(atr.items[1].basis,'meter');
  assert.equal(api.unpack(atr).items[1].basis,'ground');
  assert.equal(transformer.name,'Transformador 112,5 kVA');
  assert.equal(transformer.power,112.5);
  const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
  assert.equal(await api.key(transformer),hash('["equipment","Transformador 112,5 kVA",13800,"",3,"",""]'));
  assert.equal(await api.key(connector),hash('["connector","MT","Derivação","2CAA","ALUM-N8"]'));
  for(const doc of docs)assert.deepEqual(clone(enc(api.unpack(doc))),clone(doc));
});
test('rejeita vínculos incorretos, consumo inválido e conflito de conectores',()=>{
  assert.throws(()=>enc({...atr,items:[item('H','ground')]}));
  assert.throws(()=>enc({...atr,items:[item('H','rod'),item('H','point')]}));
  assert.throws(()=>enc({...atr,items:[item('404','rod')]}));
  assert.throws(()=>enc({...atr,items:[item('H','rod',-1)]}));
  assert.throws(()=>enc({...atr,items:[item('H','rod','')]}));
  assert.throws(()=>enc({...atr,items:[item('H','rod','infinito')]}));
  assert.throws(()=>enc({...atr,none:true}));
  assert.throws(()=>enc({...linked,both:true}));
  assert.throws(()=>enc({...connector,items:[item('N','point')]}));
  assert.throws(()=>enc({...glv,items:[item('GL','phase',0.25)]}));
  assert.throws(()=>enc({...service,items:[item('CO','connection')]}));
  assert.throws(()=>enc({...xlp,cable:{code:'C'}}));
  assert.throws(()=>enc({...xlp,entry:0,exit:0}));
  assert.throws(()=>enc(equip('Transformador',[item('T','unit')])));
});
test('ponto, chaves e quantidades por origem',()=>{
  for(const [event,expected] of events){
    const out=api.simulate(docs,event);
    assert.deepEqual(clone(out.lines.map(l=>[l.code,l.qty])),expected);
    assert.deepEqual(clone(out.warnings),[]);
  }
});
test('composição não presume contagens, potência nem comprimento da valeta',()=>{
  for(const [name,opts] of [['Aterramento',{height:12}],['Estai de subsolo',{}],['Transformador',{unit:1,phase:3,voltage:13800}]]){
    const out=api.simulate(docs,{kind:'equipment',name,...opts});
    assert.ok(out.warnings.length>0);assert.equal(out.lines.length,0);
  }
  const out=api.simulate([generic,generic],{kind:'equipment',name:'Para-raios',unit:1});
  assert.equal(out.lines.length,0);assert.match(out.warnings[0],/Mais de uma/);
});
test('paridade do contrato e dos cálculos com o Office',{skip:!process.env.OFFICE_ENGINE_DIR},async()=>{
  const py=`
import sys,json
from complement_store131 import _wire,_from_wire
from complement_rules131 import rule_key
from complement_engine131 import calculate
raw=json.load(sys.stdin)
rules=[_from_wire(d,True) for d in raw['docs']]
out=dict(keys=[rule_key(r) for r in rules],docs=[_wire(d) for d in rules],events=[])
for event in raw['events']:
    result=calculate(rules,[event],strict=True)
    assert not result["warnings"],result["warnings"]
    out["events"].append([[r['code'],r['qty']] for r in result['lines']])
print(json.dumps(out))
`;
  const out=JSON.parse(execFileSync(process.env.PYTHON||'python3',['-B','-c',py],{
    cwd:process.env.OFFICE_ENGINE_DIR,input:JSON.stringify({docs,events:events.map(([e])=>e)}),encoding:'utf8'
  }));
  assert.deepEqual(out.keys,await Promise.all(docs.map(d=>api.key(d))));
  assert.deepEqual(out.docs,clone(docs));assert.deepEqual(out.events,events.map(([,l])=>l));
});

