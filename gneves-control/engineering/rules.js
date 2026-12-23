/* Engenharia do Master. O contrato de transporte acompanha complement_rules131,
 * complement_store131 e as fichas globais da versão 1.27.132 do Office. */
const engineeringRules = (() => {
  'use strict';
  // Domínios de entrada do formulário do PontoGeo. Nenhum código de material é predefinido.
  const names = {"service": ["Emenda Cabo", "Instalar Fly Tap MT", "Instalar Fly Tap BT", "Concretar Base", "Solo Cimento", "Dividir Circuito BT", "Desativar Poste", "Desativar Cabo MT", "Desativar Cabo BT", "Desativar Transformador", "Podar Arvores", "Faixa Trator", "Inst Chave 03", "Inst Religador", "Limpar Cerrado", "Limpar Densa", "Limpar Rasteir", "Retirar CH", "Retirar CFU", "Retirar CFU 3P", "Retirar Estai", "Retirar U3-U4", "Retirar U1-U2", "Retirar HT", "Retirar N1 B1", "Retirar N2 B2", "Retirar N3 B3", "Retirar N4 B4", "Retirar Pino", "Retirar Pilar", "Retirar Mão Fr", "Retirar P-Raio", "Reman Poste", "Reman Para-Rai", "Remane Trafo", "Instalar Kit", "Recondutorar", "Pino por Pilar", "Pilar p/ Pilar", "Poste Quebrado", "Cruzeta Qbrada", "Nivelar Cabo", "Isol. Topo Qb", "Isol. Disco Qb", "Trocar P-Raio", "Chave Antiga", "Objeto Estranh", "Subst. M-Franc"], "equipment": ["Aterramento", "Para-raios", "Seccionamento de cerca", "Estai de subsolo", "Estai de Âncora/Aéreo", "Chave fusível", "Chave faca", "Transformador", "P-5", "P-10", "P-15", "P-25", "P-Mono-UB", "P-Bifa-UB", "P-Trif-UB"]};
  const cables = {"MT": ["ALUM-N5", "ALUM-N8", "2CA", "2CAA", "2(2)CAA", "2/0CA", "2/0CAA", "1/0CA", "1/0CAA", "3x2,25CAZ", "3/0CAA", "3.09CAZ", "336CAA", "4CA", "4CAA", "4/0CAA", "6CAA", "CS-35", "CS-50", "CS-70", "CS-120", "CS-150", "CS-185"], "BT": ["35(35)MU", "70(70)MU", "120(70)MU", "2(2)CA", "2(2)AA", "4(4)CA", "4(4)AA", "6(6)AA", "1/0(2)CA", "1/0(2)AA", "2/0(2)CA"]};
  const labels = {"point": "Por ponto", "unit": "Por unidade", "phase": "Por fase", "connection": "Por conexão", "key": "Por chave", "clamp": "Por grampo", "rod": "Por haste", "wire": "Por fio", "section": "Por seccionador", "plate": "Por placa", "meter": "Por metro", "ground": "Altura do poste + valeta"};
  const bases = {"connector": ["connection", "point"], "glv": ["clamp", "phase", "point"], "xlp": ["key", "point"], "service": ["unit", "point", "phase", "connection", "rod", "wire", "section", "plate", "meter"], "equipment": ["unit", "point", "phase", "connection", "rod", "wire", "section", "plate", "meter", "ground"]};
  const matching = {"connector": ["network", "type", "main", "branch"], "glv": ["voltage", "main", "branch"], "xlp": ["voltage", "switch", "application"], "service": ["name", "voltage", "main", "phase", "pole", "network"], "equipment": ["name", "voltage", "main", "phase", "pole", "network"]};
  const types = ["Derivação", "Emenda", "Jumper", "Ligação de chave"];
  const apps = ["Circuito", "Derivação", "Transformador"];
  const volts = [13800, 34500];

  const groups={
    connector:['Conectores','Cable','Pares de cabos e ligações de chaves','purple'],
    glv:['GLV','Zap','Grampos por fase e acessórios por grampo','gold'],
    xlp:['Cabos XLP','Cable','Entrada, saída e conexão com a rede','blue'],
    service:['Serviços avulsos','Wrench','Consumo por serviço ou por ponto','green'],
    equipment:['Equipamentos diversos','CircuitBoard','Aterramento, chaves, estais e outros','main']
  };
  const fields={unit:'Quantidade',phase:'Fases',connection:'Conexões',key:'Chaves instaladas',rod:'Hastes',
    section:'Seccionadores',wire:'Fios',plate:'Placas',meter:'Comprimento (m)',height:'Altura do poste (m)',
    first:'Até a primeira haste (m)',spacing:'Espaçamento (m)',trench:'Valeta (m)',measured:'XLP medido (m, opcional)'};
  const expected={
    'Aterramento':['rod','ground'],'Para-raios':['unit'],'Chave fusível':['unit'],'Chave faca':['unit'],
    'Seccionamento de cerca':['section','rod'],'Transformador':['unit'],'Estai de subsolo':['plate']
  };
  const switches={CFU:'Chave fusível',CH:'Chave faca'};
  const plain=v=>String(v??'').trim().replace(/\s+/g,' ');
  const token=v=>plain(v).toUpperCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'');
  const decimal=n=>Number(n).toLocaleString('pt-BR',{maximumFractionDigits:16,useGrouping:false});
  const num=v=>typeof v==='number'?v:/^([0-9]+([.,][0-9]*)?|[.,][0-9]+)(e[+-]?\d+)?$/i.test(plain(v))?Number(plain(v).replace(',','.')):NaN;
  const clean=(v,label,len=128,required=true)=>{
    const s=plain(v);
    if((required&&!s)||[...s].length>len||/^[=+\-@]|\p{C}/u.test(s))throw Error('Confira '+label+'.');
    return s;
  };
  function quantity(v,label,{integer=false,zero=false,limit=1e9}={}){
    const n=num(v);
    if(!Number.isFinite(n)||n<0||(!zero&&!n)||n>limit||(integer&&!Number.isInteger(n))||(n>0&&n<1e-12))
      throw Error(`Confira ${label}${integer?' (número inteiro)':''}.`);
    return n;
  }
  function choose(value,items,label){
    if(!items.includes(value))throw Error('Selecione '+label+'.');
    return value;
  }
  const isXLP=m=>m&&token(m[2])==='M'&&token(m[1]).includes('CABO')&&token(m[1]).includes('XLP');
  const unpack=(doc)=>{
    const d=structuredClone(doc);
    const kva=/^Transformador (\d+(?:[.,]\d+)?) kVA$/.exec(d.name);
    if(kva&&d.kind==='equipment'){
      if(d.power!=null&&num(d.power)!==num(kva[1]))throw Error('A potência difere da indicada no nome da ficha.');
      d.name='Transformador';d.power=d.power??num(kva[1]);
    }
    d.items=(d.items||[]).map(m=>{
      if(m.measurement===undefined)return m;
      if(m.measurement!=='ground'||m.basis!=='meter'||d.name!=='Aterramento'||d.kind!=='equipment')
        throw Error('Medida de aterramento incompatível com a ficha.');
      delete m.measurement;m.basis='ground';return m;
    });
    return d;
  };
  function encode(raw,catalog){
    const src=unpack(raw), byCode=new Map(catalog.map(m=>[m[0],m]));
    const kind=choose(src.kind,Object.keys(groups),'o grupo');
    const d={kind,active:src.active!==false,items:[],note:clean(src.note,'a observação',1024,false)};
    const used=new Set();
    function material(m){
      const code=clean(m.code,'o código');
      if(used.has(token(code)))throw Error(`O código ${code} já está nesta ficha.`);
      used.add(token(code));
      const ref=byCode.get(code);
      if(!ref&&d.active)throw Error(`O material ${code} não está no cadastro. Atualize a base ou troque o vínculo.`);
      return {code,description:clean(ref?.[1]??m.description,'a descrição',1024),unit:clean(ref?.[2]??m.unit,'a unidade',40)};
    }
    if(kind!=='connector')d.voltage=choose(Number(src.voltage||0),names[kind]?[0,...volts]:volts,'a tensão');
    if(kind==='connector'||kind==='glv'){
      const net=kind==='connector'?choose(src.network,['MT','BT'],'a rede'):'MT';
      d.main=choose(src.main,cables[net],'o cabo principal');
      if(kind==='connector'){
        d.network=net;
        d.type=choose(src.type,types,'o tipo de conexão');
        d.both=!!src.both&&d.main!==src.branch;
      }
      if(d.type==='Ligação de chave'&&net==='MT'&&src.branch?.startsWith('XLP:')){
        if(d.both)throw Error('O vínculo entre rede e XLP sempre respeita a ordem dos cabos.');
        if(d.active&&!isXLP(byCode.get(src.branch.slice(4))))throw Error('Selecione um cabo XLP do cadastro, em metros.');
        d.branch=src.branch;
      }else d.branch=choose(src.branch,cables[net],'o cabo de derivação');
    }else if(kind==='xlp'){
      d.switch=choose(src.switch,Object.keys(switches),'o tipo de chave');
      d.application=choose(src.application,apps,'a aplicação da chave');
      d.connect=!!src.connect;
      d.per_key=d.connect?quantity(src.per_key,'a quantidade de conexões por chave',{integer:true}):1;
      d.entry=quantity(src.entry,'a metragem de entrada',{zero:true});
      d.exit=quantity(src.exit,'a metragem de saída',{zero:true});
      d.cable=src.cable?.code?material(src.cable):null;
      if(d.active&&(!d.cable||!isXLP(byCode.get(d.cable.code))||!(d.entry+d.exit)))
        throw Error('Selecione um cabo XLP em metros e preencha a metragem por chave.');
    }else{
      d.name=clean(src.name,'o nome');
      if(kind==='equipment'&&d.name==='Transformador'&&(d.active||plain(src.power))){
        d.power=quantity(src.power,'a potência do transformador em kVA');
        d.name=`Transformador ${decimal(d.power)} kVA`;
      }
      d.main=plain(src.main);
      d.network=choose(src.network||'',['','MT','BT'],'a rede');
      if(d.main)choose(d.main,cables[d.network||'MT'],'o cabo principal');
      d.phase=choose(Number(src.phase||0),[0,1,2,3],'as fases');
      d.pole=clean(src.pole,'a bitola do poste',128,false);
      d.none=!!src.none;
      d.connect=!!src.connect;
      if(d.none&&(src.items.length||d.connect))throw Error('Retire os materiais e o vínculo por par antes de indicar ausência de consumo.');
    }
    if(src.items.length>500)throw Error('Limite de 500 materiais por ficha.');
    if(d.active&&kind!=='xlp'&&!src.items.length&&!d.none&&!d.connect)
      throw Error('Vincule pelo menos um material à ficha.');
    d.items=src.items.map((m,i)=>{
      const r=material(m),mandatory=({connector:'connection',glv:'phase'})[kind];
      if(kind==='service'&&d.connect&&/^(CONEC|CJ CONEC|GRAMPO (DE )?LINHA VIVA)/.test(token(r.description)))
        throw Error('O serviço com conector por par dispensa o conector fixo. Remova o material repetido.');
      r.basis=choose(m.basis,bases[kind],`a base de cálculo da linha ${i+1}`);
      if(!i&&mandatory&&r.basis!==mandatory)throw Error(`Use “${labels[mandatory]}” para o primeiro material.`);
      if(r.basis==='ground'){
        if(d.name!=='Aterramento'||token(r.unit)!=='M')throw Error('Altura do poste + valeta exige cordoalha em metros.');
        r.basis='meter';r.measurement='ground';
      }
      r.qty=quantity(m.qty,`o consumo da linha ${i+1}`,{integer:!i&&!!mandatory});
      return r;
    });
    return d;
  }
  async function key(doc){
    const identity=[doc.kind,...matching[doc.kind].map(k=>doc[k])];
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(identity)));
    return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
  }
  function pole(v){
    return token(v).replace(/^\d{4,}\s+/,'').replace(/\s+/g,'')
      .replace(/^(?:DT|DUPLOT)-?(\d+\/\d+)$/,'DT-$1')
      .replace(/^(?:CC|CIRCULAR|CONCRETO|C)-?(\d+\/\d+)$/,'$1-C');
  }
  function score(d,e){
    if(d.kind!==e.kind||!d.active)return -1;
    if(d.kind==='connector'&&d.both&&d.network===e.network&&d.type===e.type&&d.branch===e.main&&d.main===e.branch)return 0;
    if(!names[d.kind])return matching[d.kind].every(k=>d[k]===e[k])?0:-1;
    if(d.name!==e.name)return -1;
    let n=0;
    for(const k of ['phase','power','voltage','network','main','pole']){
      if(!d[k])continue;
      if(k==='pole'){
        const actual=pole(e.pole),gauge=actual.match(/\d+\/\d+/)?.[0];
        if(!actual||!d.pole.split('|').some(x=>[actual,gauge].includes(pole(x))))return -1;
        if(actual!==pole(d.pole))n--;
      }else if(d[k]!==e[k])return -1;
      n+=2;
    }
    return n;
  }
  function title(d){
    if(d.kind==='xlp')return `XLP · ${switches[d.switch]} · ${d.application}`;
    if(d.kind==='connector'||d.kind==='glv')return [d.type||'GLV',`${d.main} × ${d.branch}`].join(' · ');
    return (d.name==='Transformador'&&d.power)?`Transformador ${decimal(d.power)} kVA`:d.name;
  }
  function subtitle(d){
    const criteria=[d.network,d.voltage&&`${decimal(d.voltage/1000)} kV`,names[d.kind]&&d.main,
      d.phase&&(d.phase===1?'1 fase':`${d.phase} fases`),d.pole,d.both&&'Ambos os sentidos',d.cable?.code&&`XLP ${d.cable.code}`].filter(Boolean);
    return criteria.join(' · ')||'Todas as condições';
  }

  // Um ponto usa a composição mais específica e uma ocorrência física por código.
  function simulate(documents,event){
    const rules=documents.map(unpack),warnings=[],lines=[],seen=new Set();
    const warn=t=>warnings.push(t);
    const noValue=v=>v===undefined||v===null||v==='';
    function get(v,label,extra){
      try{return quantity(v,label,{limit:1e12,...extra})}
      catch(error){warn(error.message);return null}
    }
    function add(m,q,math,origin){
      if(!q)return;
      if(seen.has(token(m.code)))return warn(`Material ${m.code} repetido na mesma aplicação. Confira o vínculo.`);
      seen.add(token(m.code));
      lines.push({code:m.code,description:m.description,unit:m.unit,qty:Number(q.toPrecision(15)),math,origin});
    }
    function apply(e){
      if(e.kind==='equipment'&&e.name==='Transformador'&&!get(e.power,'a potência do transformador'))return;
      let best=-1, candidates=[];
      for(const d of rules){
        const n=score(d,e);
        if(n<0||n<best)continue;
        if(n>best)candidates=[];
        best=n;candidates.push(d);
      }
      const source=title(e);
      if(!candidates.length)return warn(`Sem regra ativa para ${source}.`);
      if(candidates.length>1)return warn(`Mais de uma regra compatível com ${source}. Confira os critérios.`);
      const d=candidates[0];
      if(d.none)return;
      const input={...e,point:1};
      if(d.kind==='equipment'){
        for(const k of expected[d.name]||[]){
          if(d.items.some(m=>m.basis===k))continue;
          if(d.name==='Seccionamento de cerca'&&num(e[k])===0)continue;
          warn(`Vincule um material para “${labels[k]}” na ficha ${source}.`);
        }
      }
      const required=({xlp:'key',glv:'phase',connector:'connection'})[d.kind];
      if(required&&!get(input[required],fields[required],{integer:true,limit:required==='phase'?3:1e12}))return;
      if(d.kind==='xlp'){
        if(!d.cable)return warn('Vincule o cabo XLP.');
        if(!e.xlp_covered){
          if(!noValue(e.measured))add(d.cable,get(e.measured,'o XLP medido'),'Medição total do XLP',source);
          else add(d.cable,(d.entry+d.exit)*e.key,`(${decimal(d.entry)} m + ${decimal(d.exit)} m) × ${e.key} chave(s)`,source);
        }
      }
      if(d.connect&&!e.connector_covered){
        const linked={...e,kind:'connector'};
        if(d.kind==='xlp')Object.assign(linked,{network:'MT',type:'Ligação de chave',branch:'XLP:'+d.cable.code,
          connection:noValue(e.connection)?d.per_key*e.key:e.connection});
        apply(linked);
      }
      for(const [i,m] of d.items.entries()){
        const k=m.basis;
        let factor,calc;
        if(k==='ground'){
          const inferred=token(e.pole).match(/(?:^|[\s-])(\d{1,2}(?:[.,]\d+)?)\s*M?\s*\/\s*\d+\s*(?:DAN)?$/);
          const h=get('height' in e?e.height:inferred?.[1],fields.height);
          let trench;
          if(!noValue(e.spacing)||!noValue(e.first)){
            const n=get(e.rod,fields.rod,{integer:true}),gap=get(e.spacing,fields.spacing),first=get(e.first,fields.first,{zero:true});
            if(n===null||gap===null||first===null)continue;
            trench=get(first+(n-1)*gap,fields.trench,{zero:true});
          }else trench=get(e.trench,fields.trench,{zero:true});
          if(h===null||trench===null)continue;
          factor=h+trench;calc=`Poste ${decimal(h)} m + valeta ${decimal(trench)} m`;
          if(m.qty!==1)calc=`(${calc}) × ${decimal(m.qty)}`;
        }else{
          if(k==='plate'&&e.plate_legacy){warn('Confirme a quantidade de placas no ponto.');continue}
          const zero=d.kind==='equipment'&&d.name==='Seccionamento de cerca'&&['rod','section','wire'].includes(k);
          const integer=!(k==='meter'||(k==='unit'&&d.kind==='service'));
          factor=get(input[k],fields[k]||labels[k],{integer,zero,limit:k==='phase'?3:1e12});
          if(!factor)continue;
          calc=`${labels[k]} · ${decimal(factor)} × ${decimal(m.qty)}`;
        }
        if(!i&&d.kind==='glv')input.clamp=factor*m.qty;
        add(m,factor*m.qty,calc,source);
      }
    }
    if(!event.covered&&!event.retired&&event.situation!=='Desativado'){
      if(event.kind==='xlp'&&!event.switch_covered)apply({...event,kind:'equipment',name:switches[event.switch],unit:event.key});
      apply(event);
    }
    return {lines,warnings:[...new Set(warnings)]};
  }


  const effective=r=>r?.draft||r?.published;
  const rowByKey=k=>ruleRecords.find(r=>r.key===k);
  const v=id=>$('#er'+id)?.value??'';
  const check=id=>!!$('#er'+id)?.checked;
  const btn=(id,label,icon,cls='btn',attr='')=>act('engRules/'+id,label,icon,cls,attr);
  const toggle=(id,label,yes,disabled=false)=>`<label class="flex"><input type="checkbox" id="er${id}" ${yes?'checked':''} ${disabled?'disabled':''}> <small>${label}</small></label>`;
  const select=(id,label,opts,val,locked=false,cls='')=>field(label,sel('er'+id,opts,val,locked?'disabled':''),cls);
  const edit=(id,label,val,placeholder='',attr='',cls='')=>field(label,inp('er'+id,val,placeholder,attr),cls);
  const number=(id,label,val,disabled=false)=>edit(id,label,val===undefined||val===null?'':String(val).replace('.',','),'',`inputmode="decimal" maxlength="28" ${disabled?'disabled':''}`);
  const hint=(id,title,icon)=>btn(id,'',icon,'iconbtn',`title="${esc(title)}" aria-label="${esc(title)}"`);
  const typeOpts=Object.entries(groups).map(([k,g])=>[k,g[0]]);
  const voltsOpt=volts.map(n=>[n,decimal(n/1000)+' kV']);
  const optional=(list,label='Qualquer')=>[['',label],...list];
  const cableOpts=(net='MT')=>(cables[net]||cables.MT).map(x=>[x,x.startsWith('ALUM-')?`${x.slice(5)} · ${x}`:x]);
  const readable=([c,t,u])=>`${c} · ${t} · ${u}`;
  const xlpOpts=()=>mats.filter(isXLP).map(m=>[m[0],readable(m)]);
  const search=(row,query)=>token([title(row),subtitle(row),row.note,...(row.items||[]).flatMap(m=>[m.code,m.description]),row.cable?.description].join(' ')).includes(token(query));
  let kindFilter='',edition,simKey='',simPublished=false;
  function library(){
    return head('Materiais complementares',btn('new','Nova ficha','Plus','btn primary'),'Escolha um grupo para configurar os materiais e seus critérios.')+
      `<div class="card_grid">${Object.entries(groups).map(([k,[label,icon,desc,tint]])=>{
        const n=ruleRecords.filter(r=>effective(r)?.kind===k).length;
        return btn('group/'+k,`<div class="between">${tile(icon,tint)}${badge(n+' '+(n===1?'ficha':'fichas'),tint)}</div><strong>${label}</strong><p>${desc}</p>`,null,'card');
      }).join('')}${act('go/legacy',`<div class="between">${tile('FolderOpen','blue')}${I('ChevronRight')}</div><strong>Fichas do Office</strong><p>Composições complementares do cadastro de estruturas</p>`,null,'card')}</div>`+
      tip('Para gerar conectores com o cabo XLP, cadastre uma ligação de chave na rede MT e escolha o mesmo cabo na ficha de XLP.');
  }
  function cards(query=''){
    const filter=kindFilter,records=ruleRecords.filter(r=>effective(r)&&(!filter||effective(r).kind===filter)&&search(effective(r),query));
    const content=records.map(record=>{
      const d=effective(record),[label,ic,,tint]=groups[d.kind],n=d.items.length+(d.cable?1:0);
      const status=d.active?(record.draft?'Rascunho':'Publicada'):(record.draft?'Inativar · rascunho':'Inativa');
      return btn('open/'+record.key,`<div class="between">${tile(ic,tint)}${badge(status,!d.active?'sub':record.draft?'gold':'green')}</div>
        <strong>${esc(title(d))}</strong><p>${esc(subtitle(d))}</p><small>${label} · ${d.none?'Sem consumo':n+' '+(n===1?'material':'materiais')}</small>`,null,'card');
    }).join('');
    const templates=filter&&filter!=='equipment'?'':Object.keys(expected).filter(n=>token(n).includes(token(query))&&!ruleRecords.some(r=>{
      const d=effective(r);return d?.kind==='equipment'&&unpack(d).name===n;
    })).map(n=>btn(`new/equipment/${names.equipment.indexOf(n)}`,`<div class="between">${tile('Plus','main')}${badge('A configurar','sub')}</div><strong>${n}</strong><p>${expected[n].map(k=>labels[k]).join(' · ')}</p>`,null,'card')).join('');
    if(!content&&!templates)return empty('Nenhuma ficha para estes filtros.')+btn('new/'+(filter||'equipment'),'Criar ficha','Plus');
    return `<div class="card_grid">${content}${templates}</div>`;
  }
  function list(){
    return head('Regras de cálculo',act('go/sim','Simular ponto','Calculator')+btn('new','Nova ficha','Plus','btn primary'),
      'Defina as combinações e o consumo usando o cadastro de materiais.')+
      `<div class="flex wrap">${inp('erFind','','Pesquisar ficha ou material','class="grow" type="search" aria-label="Pesquisar ficha ou material"')}${sel('erFilter',optional(typeOpts,'Todos os grupos'),kindFilter,'aria-label="Grupo de regras"')}</div><section id="erCards">${cards()}</section>`;
  }
  function fresh(kind='equipment',index=0){
    return {kind,items:[],active:true,network:kind==='connector'?'MT':'',type:types[0],name:names[kind]?.[index]||'',
      switch:'CFU',application:apps[0],connect:kind==='xlp',per_key:1,entry:0,exit:0,voltage:names[kind]?0:''};
  }
  function openEditor(record,kind='equipment',index,duplicate=false){
    const draft=record?unpack(effective(record)):fresh(kind,index);
    edition={record:duplicate?null:record,draft};
    drawEditor();
  }
  function drawEditor(){
    const {record,draft:d}=edition,lock=!!record,k=d.kind;
    let form='';
    if(k==='connector'){
      form+=select('Net','Rede',['MT','BT'],d.network,lock)+select('Type','Conexão',types,d.type,lock);
    }
    if(k==='glv'||k==='xlp')form+=select('Volts','Tensão',optional(voltsOpt,'Selecione a tensão'),d.voltage,lock);
    if(k==='connector'||k==='glv'){
      const cableList=cableOpts(d.network||'MT'),branch=[...cableList];
      if(d.network==='MT'&&d.type==='Ligação de chave'){
        branch.push(...xlpOpts().map(([code,label])=>['XLP:'+code,'XLP · '+label]));
        if(d.branch?.startsWith('XLP:')&&!branch.some(x=>x[0]===d.branch))
          branch.push([d.branch,d.branch+' · ausente no cadastro']);
      }
      form+=select('Main','Cabo principal',optional(cableList,'Selecione'),d.main,lock)+
        select('Branch','Derivação ou segundo cabo',optional(branch,'Selecione'),d.branch,lock);
      if(k==='connector')form+=toggle('Both','Permitir os dois sentidos do par',d.both,d.branch?.startsWith('XLP:')||d.branch===d.main);
    }
    if(k==='xlp'){
      form+=select('Switch','Tipo de chave',Object.entries(switches),d.switch,lock)+select('App','Aplicação da chave',apps,d.application,lock)
        +select('Cable','Cabo XLP ou XLPE do cadastro',optional(xlpOpts(),'Selecione o cabo em metros'),d.cable?.code||'',false,'span')
        +number('In','Entrada por chave (m)',d.entry)+number('Out','Saída por chave (m)',d.exit)
        +number('PerKey','Conexões por chave',d.per_key,!d.connect);
    }
    if(names[k]){
      const all=names[k].includes(d.name)?names[k]:[d.name,...names[k]];
      form+=select('Name',k==='equipment'?'Equipamento':'Serviço',all,d.name,lock);
      if(d.name==='Transformador')form+=number('Power','Potência (kVA)',d.power,lock);
      form+=select('Net','Rede',optional(['MT','BT']),d.network,lock)
        +select('Volts','Tensão',[[0,'Qualquer'],...voltsOpt],d.voltage,lock)
        +select('Main','Cabo principal',optional(cableOpts(d.network||'MT')),d.main,lock)
        +select('Phase','Fases',[[0,'Qualquer'],1,2,3],d.phase||0,lock)
        +edit('Pole','Bitola do poste',d.pole||'','Qualquer · Ex. 12/300',lock?'readonly':'maxlength="128"')
        +toggle('None','Sem consumo de material',d.none);
    }
    if(k==='xlp'||names[k])form+=toggle('Connect','Vincular conector por par de cabos',d.connect);
    const lockNote=lock?'<small>Para mudar os critérios que identificam esta ficha, use Duplicar.</small>':'';
    const quick=lock?btn('duplicate','Duplicar','Copy','btn sm'):'';
    const openSim=lock&&d.active?btn('sim/'+record.key,'Simular ficha salva','Calculator','btn sm'):'';
    modal(lock?'Editar ficha · '+groups[k][0]:'Nova ficha de materiais',
      `<div class="grid2">${select('Kind','Grupo',typeOpts,k,lock)}${toggle('Active','Ficha ativa',d.active)}${form}</div>${lockNote}
      <div class="splitter"></div><div class="between"><h3>Composição de materiais</h3><span class="small">Consumo por base</span></div>
      <div id="erLines"></div><div class="grid2">
      ${edit('Query','Buscar no cadastro','','Código ou descrição','type="search"')}
      ${select('Cat','Categoria',optional([...new Set(cats.map(r=>r[0]))].sort().concat('Sem categoria'),'Todas'),'')}
      <div class="span" id="erChoice"></div></div>
      <div class="pairrow">${field('Base de cálculo',sel('erBasis',[]))}${number('Quantity','Consumo',1)}${btn('add','Vincular','Plus')}</div>
      ${edit('Note','Observação técnica',d.note||'','','maxlength="1024"')}`,
      quick+openSim+saveFoot('engRules/save'),'wide');
    refreshLines();filterMaterials();
  }
  function collect(){
    const d=edition.draft;
    d.note=v('Note');d.active=check('Active');
    if(!edition.record){
      d.main=v('Main');d.branch=v('Branch');d.network=v('Net');d.type=v('Type');d.voltage=v('Volts');
      d.name=v('Name');d.power=v('Power');d.phase=v('Phase');d.pole=v('Pole');
      d.switch=v('Switch');d.application=v('App');
    }
    d.both=check('Both');d.none=check('None');d.connect=check('Connect');
    if(d.kind==='xlp'){
      d.entry=v('In');d.exit=v('Out');d.per_key=v('PerKey');d.cable=v('Cable')?{code:v('Cable')}:null;
    }
    d.items.forEach((m,i)=>{m.basis=v('LB'+i);m.qty=v('LQ'+i)});
    return d;
  }
  function availableBases(d,m,i){
    if(!i&&d.kind==='connector')return ['connection'];
    if(!i&&d.kind==='glv')return ['phase'];
    return bases[d.kind].filter(k=>k!=='ground'||(d.name==='Aterramento'&&token(m?.unit)==='M'));
  }
  function refreshLines(){
    const d=edition.draft;
    $('#erLines').innerHTML=d.items.length?`<div class="tableScroll"><table><thead><tr><th>Material</th><th>Calcular</th><th>Consumo</th><th></th></tr></thead>
      <tbody>${d.items.map((m,i)=>{
        const ref=mats.find(r=>r[0]===m.code),choices=availableBases(d,m,i);
        const current=ref?{code:ref[0],description:ref[1],unit:ref[2]}:m;
        const outdated=!ref||m.unit&&m.unit!==current.unit||m.description&&m.description!==current.description;
        return `<tr><td class="desc"><b class="accent">${esc(current.code)}</b> · ${esc(current.description)} (${esc(current.unit)})${outdated?`<small>${ref?' · Cadastro alterado. Confira o consumo.':' · Ausente no cadastro.'}</small>`:''}</td>
          <td>${sel('erLB'+i,choices.map(k=>[k,labels[k]]),m.basis,`aria-label="Base da linha ${i+1}"`)}</td>
          <td>${inp('erLQ'+i,String(m.qty).replace('.',','),'',`class="qty" inputmode="decimal" aria-label="Consumo da linha ${i+1}"`)}</td>
          <td>${hint('remove/'+i,'Excluir vínculo','Trash2')}</td></tr>`;
      }).join('')}</tbody></table></div>`:tip(d.kind==='xlp'?'O cabo é informado acima. Adicione acessórios somente se necessário.':'Selecione um material abaixo para iniciar a composição.');
  }
  function filterMaterials(){
    const query=token(v('Query')),category=v('Cat');
    const words=query.split(' '),exact=[],prefix=[],others=[];
    for(const m of mats){
      if(category&&(m[3]||'Sem categoria')!==category)continue;
      const code=token(m[0]);
      if(code===query)exact.push(m);
      else if(code.startsWith(query))prefix.push(m);
      else {
        const description=token(m[1]);
        if(code.includes(query)||words.every(w=>description.includes(w)))others.push(m);
      }
    }
    const rows=[...exact,...prefix,...others];
    const caption=rows.length>150?`Primeiros 150 de ${fmt(rows.length)} · Refine a busca`:`Materiais encontrados · ${fmt(rows.length)}`;
    $('#erChoice').innerHTML=select('Pick',caption,optional(rows.slice(0,150).map(m=>[m[0],readable(m)]),'Selecione um material'),(query&&rows[0]?.[0])||'');
    updateBasis();
  }
  function updateBasis(){
    const d=edition.draft,m=mats.find(r=>r[0]===v('Pick'));
    const choices=availableBases(d,{unit:m?.[2]},d.items.length);
    const needed=expected[d.name]?.filter(k=>!d.items.some(l=>l.basis===k)&&choices.includes(k));
    const preferred=choices.includes('ground')?'ground':needed?.[0]||choices[0];
    $('#erBasis').innerHTML=options(choices.map(k=>[k,labels[k]]),preferred);
  }
  function addLine(){
    const d=collect(),m=mats.find(r=>r[0]===v('Pick'));
    if(!m)throw Error('Escolha o material no cadastro.');
    if(d.none)throw Error('Desmarque “Sem consumo de material” para incluir materiais.');
    if(d.items.some(i=>token(i.code)===token(m[0]))||d.cable?.code===m[0])throw Error('O código já está vinculado. Ajuste o consumo da linha.');
    const qty=quantity(v('Quantity'),'o consumo',{integer:!d.items.length&&['connector','glv'].includes(d.kind)});
    d.items.push({code:m[0],description:m[1],unit:m[2],basis:v('Basis'),qty});
    refreshLines();$('#erQuantity').value='1';$('#erQuery').value='';filterMaterials();
    const table=$('#erLines .tableScroll');table.scrollTop=table.scrollHeight;
    $('#erLines').scrollIntoView({block:'nearest'});
  }
  async function save(){
    const record=edition.record,doc=encode(collect(),mats);
    const id=await key(doc);
    if(record&&record.key!==id)throw Error('Esta ficha mudou de identificação. Duplique-a para criar uma combinação nova.');
    if(!record&&rowByKey(id))throw Error('Já existe uma ficha para estes critérios. Edite a ficha existente.');
    if(doc.active&&doc.kind==='connector'&&ruleRecords.some(row=>{
      const other=effective(row);
      return row.key!==id&&other?.active&&other.kind==='connector'&&other.type===doc.type&&other.network===doc.network&&
        other.main===doc.branch&&other.branch===doc.main&&(doc.both||other.both);
    }))throw Error('Já existe conector no sentido inverso com uso nos dois sentidos.');
    await saveEngineeringRule({key:id,expected_revision:record?.revision||0,document:doc});
    edition=null;
  }


  function simulationDoc(r){return simPublished?r?.published:effective(r)}
  function simFields(rule){
    const d=unpack(rule),kind=d.kind;
    const criteria=names[kind]||kind==='xlp',net=d.network||(d.name?.endsWith(' BT')?'BT':'MT');
    let s='';
    if(criteria){
      if(kind!=='xlp')s+=select('Snetwork','Rede',['MT','BT'],net);
      if(kind!=='xlp')s+=select('Svoltage','Tensão',[[0,'Não informada'],...voltsOpt],d.voltage);
      s+=edit('Spole','Poste',d.pole||'','Ex. DT 12/300')+
        select('Sphase','Fases',[[0,'Não informadas'],1,2,3],d.phase||(kind==='xlp'||d.items.some(m=>m.basis==='phase')?1:0))+
        select('Smain','Cabo principal',optional(cableOpts(net),'Selecione'),d.main);
      if(d.name==='Transformador')s+=number('Spower','Potência (kVA)',d.power);
      if(d.connect&&kind!=='xlp')s+=select('Stype','Conexão',types,d.name?.startsWith('Emenda')?'Emenda':'Derivação')+
        select('Sbranch','Cabo derivado',optional(cableOpts(net),'Selecione'),'');
    }
    const keys=new Set(d.items.map(m=>m.basis));
    for(const k of expected[d.name]||[])keys.add(k);
    if(kind==='connector'||d.connect)keys.add('connection');
    if(kind==='glv')keys.add('phase');
    if(kind==='xlp'){
      keys.add('key');keys.add('measured');
      s+=toggle('SswitchCovered','Chaves já incluídas na estrutura',false)+toggle('SxlpCovered','XLP já incluído',false);
    }
    if(d.connect)s+=toggle('SconnCovered','Conector já incluído',false);
    const grounding=d.name==='Aterramento';
    for(const k of keys){
      if(!fields[k]||(k==='phase'&&criteria))continue;
      const opt=kind==='xlp'&&k==='connection';
      const example=grounding&&k==='rod'?3:k==='measured'||opt?'':1;
      s+=number('S'+k,opt?'Conexões totais (opcional)':fields[k],example);
    }
    if(grounding){
      s+=number('Sheight',fields.height,12)+select('StrenchMode','Medida da valeta',['Informada','Por espaçamento'],'Informada')+
        `<div id="erTrench">${number('Strench',fields.trench,6)}</div>
         <div class="grid2 span" id="erSpacing" hidden>${number('Sfirst',fields.first,0)}${number('Sspacing',fields.spacing,3)}</div>`;
    }
    return s;
  }
  function simPage(){
    const rows=ruleRecords.filter(r=>simulationDoc(r)?.active);
    const row=rows.find(r=>r.key===simKey)||rows.find(r=>simulationDoc(r).name==='Aterramento')||rows[0];
    simKey=row?.key;
    const heading=head('Simular ponto',act('go/rules','Regras de cálculo','SlidersHorizontal'),'Altere os valores de exemplo para testar o consumo sem modificar a obra.');
    const scope=select('Scope','Base de cálculo',[['draft','Rascunhos e fichas sem alteração'],['published','Somente publicadas']],simPublished?'published':'draft');
    if(!row)return heading+`<section class="panel pad stack">${scope}${empty('Não há fichas ativas para esta seleção.')}${btn('new','Criar ficha','Plus')}</section>`;
    const d=simulationDoc(row);
    return heading+`<div class="calcgrid"><section class="panel">
      <div class="panelTitle"><h2>Dados do ponto</h2>${badge(!simPublished&&row.draft?'Rascunho':'Publicada','purple')}</div>
      <div class="pad stack" id="erSimBody">${scope}
      ${select('SimKey','Ficha de referência',rows.map(r=>[r.key,`${title(simulationDoc(r))} · ${subtitle(simulationDoc(r))}`]),row.key)}
      <div class="grid2" id="erCalcFields">${simFields(d)}</div>
      <div class="between wrap">${btn('open/'+row.key,'Editar ficha','Pencil','link')}${btn('refresh','Restaurar exemplo','RotateCcw','link')}</div></div></section>
      <section class="panel"><div class="panelTitle"><h2>Materiais calculados</h2>${I('Calculator')}</div><div id="erTotals" aria-live="polite"></div></section></div>`+
      tip('A ficha de referência preenche os critérios iniciais. A simulação usa a regra ativa mais específica para os dados informados. Confira a origem de cada material.');
  }
  function result(){
    const target=$('#erTotals');
    if(!target)return;
    const rule=simulationDoc(rowByKey(simKey));if(!rule)return;
    const d=unpack(rule),event={kind:d.kind,network:d.network||'MT'};
    for(const key of matching[d.kind])event[key]=d[key];
    for(const k of ['network','pole','main','branch','type'])if($('#erS'+k))event[k]=v('S'+k);
    if($('#erSvoltage'))event.voltage=Number(v('Svoltage'));
    if($('#erSpower'))event.power=num(v('Spower'));
    const spacing=v('StrenchMode')==='Por espaçamento';
    for(const k of Object.keys(fields)){
      if((spacing&&k==='trench')||(!spacing&&['spacing','first'].includes(k)))continue;
      if($('#erS'+k)&&v('S'+k)!=='')event[k]=num(v('S'+k));
    }
    if(spacing){
      event.spacing??=NaN;event.first??=NaN;
    }
    event.switch_covered=check('SswitchCovered');
    event.connector_covered=check('SconnCovered');
    event.xlp_covered=check('SxlpCovered');
    const documents=ruleRecords.map(simulationDoc).filter(Boolean);
    const {warnings,lines}=simulate(documents,event);
    const cards=lines.map(l=>`<div class="calcResult">
      <div class="between"><b>${esc(l.code)}</b><strong>${decimal(l.qty)} ${esc(l.unit)}</strong></div>
      <p>${esc(l.description)}</p><small>${esc(l.origin)} · ${esc(l.math)}</small></div>`).join('');
    target.innerHTML=cards+(warnings.length?`<div class="pad stack">${warnings.map(w=>tip(esc(w))).join('')}</div>`:'')||empty('Sem consumo previsto para este ponto.');
  }
  function criteriaChanged(id){
    if(!edition)return;
    if(id==='erKind'){openEditor(null,v('Kind'));return}
    const d=collect();
    if(id==='erNet'){d.main='';d.branch=''}
    if(id==='erType'&&d.type!=='Ligação de chave'&&d.branch?.startsWith('XLP:'))d.branch='';
    if(id==='erBranch'&&d.branch?.startsWith('XLP:'))d.both=false;
    drawEditor();
  }
  function update(e){
    const id=e.target.id;
    if(id==='erFind')$('#erCards').innerHTML=cards(v('Find'));
    if(id==='erQuery'||id==='erCat')filterMaterials();
    if(id==='erPick')updateBasis();
    if(e.target.closest('#erCalcFields'))result();
  }
  function changed(e){
    const id=e.target.id;
    if(id==='erConnect'&&$('#erPerKey'))$('#erPerKey').disabled=!check('Connect');
    if(id==='erMain'&&$('#erBoth')){
      const disabled=v('Main')===v('Branch')||v('Branch').startsWith('XLP:');
      $('#erBoth').disabled=disabled;
      if(disabled)$('#erBoth').checked=false;
    }
    if(id==='erFilter'){kindFilter=v('Filter');$('#erCards').innerHTML=cards(v('Find'))}
    if(['erNet','erName','erType','erKind','erBranch'].includes(id))criteriaChanged(id);
    if(id==='erSimKey'){simKey=v('SimKey');render()}
    if(id==='erScope'){simPublished=v('Scope')==='published';render()}
    if(id==='erStrenchMode'){
      const auto=v('StrenchMode')==='Por espaçamento';
      $('#erTrench').hidden=auto;$('#erSpacing').hidden=!auto;result();
    }
    if(id==='erSnetwork'){
      for(const field of ['Smain','Sbranch']){
        const control=$('#er'+field);
        if(control)control.innerHTML=options(optional(cableOpts(v('Snetwork')),'Selecione'));
      }
      result();
    }
  }
  async function click(e){
    const b=e.target.closest('[data-do^="engRules/"]');
    if(!b||b.disabled)return;
    const [,action,param,arg]=b.dataset.do.split('/');
    const record=rowByKey(param);
    try{
      switch(action){
        case 'open':if(record)openEditor(record);break;
        case 'new':openEditor(null,param||kindFilter||'equipment',arg||0);break;
        case 'group':kindFilter=param;go('rules');break;
        case 'duplicate':openEditor({draft:collect()},null,null,true);break;
        case 'add':addLine();$('.error').hidden=true;break;
        case 'remove':collect().items.splice(Number(param),1);refreshLines();updateBasis();break;
        case 'save':b.disabled=true;try{await save()}finally{b.disabled=false}break;
        case 'sim':simKey=param;simPublished=false;go('sim');break;
        case 'refresh':render();break;
      }
    }catch(error){
      if($('dialog[open] .error'))fail(error.message||'Não foi possível salvar a ficha.');
      else toast(error.message||'Não foi possível abrir a ficha.');
    }
  }
  if(typeof document!=='undefined'){
    document.addEventListener('click',click);
    document.addEventListener('input',update);
    document.addEventListener('change',changed);
  }
  return {list,library,simPage,result,title,subtitle,encode,unpack,key,simulate};

})();
function rulesPage(){return engineeringRules.list()}
function complements(){return engineeringRules.library()}
function simulator(){return engineeringRules.simPage()}
function showCalc(){return engineeringRules.result()}
