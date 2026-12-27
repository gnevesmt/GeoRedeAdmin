/* node tests/engineering-ui.test.mjs
 * Control e iframe locais, com dados sintéticos e interceptação total da rede.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {deflateRawSync} from 'node:zlib';
import {chromium} from 'playwright';
const root = new URL('../',import.meta.url);

const synthetic = 'https://engenharia.test.invalid';
const files = new Set([
  'index.html','app.js','config.js','favicon.svg','access.css','access-view.js','help.js',
  'releases.js','server-panel.js','server-panel.css','session-panel.js','session-panel.css',
  'office.js','assets/gneves.webp',
  ...['index.html','design.css','icon.svg','marca.svg','inter.woff2','icons.js','blueprints.js',
      'painel.js','labor.js','editor.js','import.js','rules.js'].map(n=>'engineering/'+n)
]);
const types = {html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',webp:'image/webp',woff2:'font/woff2'};
const server = createServer((req,res)=>{
  const file = req.url.split('?')[0].slice(1) || 'index.html';
  if (!files.has(file)) return res.writeHead(404).end();
  const mime = types[file.split('.').at(-1)];
  try {
    const content = file === 'config.js' ?
      `window.GEOREDE_CONFIG={supabaseUrl:${JSON.stringify(synthetic)},publishableKey:"teste-local"};` :
      readFileSync(new URL(file,root));
    res.writeHead(200,{'content-type':mime+'; charset=utf-8','cache-control':'no-store'}).end(content);
  } catch { res.writeHead(404).end(); }
});
await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const org = '00000000-0000-4000-8000-000000000001';
const timestamp = new Date().toISOString();
const name = 'Cliente de ensaio';
const groundingKey = createHash('sha256').update('["equipment","Aterramento",0,"",0,"",""]').digest('hex');
// Planilha mínima criada em memória para exercitar DOMParser e DecompressionStream
// nativos do navegador, sem levar um arquivo de cliente para os testes.
function workbook() {
  const files = {
    'xl/workbook.xml':'<workbook xmlns:r="urn:rel"><sheets><sheet name="Amostra XLSM" r:id="a"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="a" Type="urn:rel/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml':'<sst><si><t>Código</t></si><si><t>Descrição</t></si><si><t>Unidade</t></si><si><t>Peça da planilha</t></si><si><t>PC</t></si></sst>',
    'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c t="s"><v>0</v></c><c t="s"><v>1</v></c><c t="s"><v>2</v></c></row><row r="2"><c><v>76</v></c><c t="s"><v>3</v></c><c t="s"><v>4</v></c></row></sheetData></worksheet>'
  };
  const records = [], directory = [];
  let offset = 0;
  for (const [name,xml] of Object.entries(files)) {
    const raw = Buffer.from(xml), compressed = deflateRawSync(raw);
    let crc = -1;
    for (const byte of raw) {
      crc ^= byte;
      for (let n=0;n<8;n++) crc = crc&1 ? (crc>>>1)^0xedb88320 : crc>>>1;
    }
    const h = Buffer.alloc(30), d = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20,4);
    h.writeUInt16LE(8,8);
    h.writeUInt32LE((~crc)>>>0,14);
    h.writeUInt32LE(compressed.length,18);
    h.writeUInt32LE(raw.length,22);
    h.writeUInt16LE(name.length,26);
    d.writeUInt32LE(0x02014b50);
    d.writeUInt16LE(20,4);
    h.copy(d,6,4);
    d.writeUInt32LE(offset,42);
    records.push(h,Buffer.from(name),compressed);
    directory.push(d,Buffer.from(name));
    offset += h.length+name.length+compressed.length;
  }
  const central = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(Object.keys(files).length,8);
  end.writeUInt16LE(Object.keys(files).length,10);
  end.writeUInt32LE(central.length,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...records,central,end]);
}
function fixture() {
  const materials = [
    {code:'TEC01',description:'Haste de ensaio',unit:'UN',category:'Ensaios'},
    {code:'TEC02',description:'Cordoalha de ensaio',unit:'M',category:'Ensaios'},
    {code:'TEC03',description:'Peça de conexão',unit:'PC',category:''}
  ];
  const structures = ['Primária','Secundária','Complemento'].map((classification,i)=>{
    const code = ['U1','B1','COMP-TESTE'][i];
    const row = {material_id:'m-TEC03',code:'TEC03',description:materials[2].description,
      quantity:1,unit:'PC',voltage:null,network:'',condition:'',poles:[],cables:[]};
    return {code,revision:1,draft:null,published:{code,version:1,classification,
      description:`Ficha ${code}`,active:true,alternatives:{},rows:[row]}};
  });
  const devices = ['desktop','mobile'].map((kind,i)=>({
    id:'00000000-0000-4000-8000-00000000000'+(i+2),organization_id:org,organization_name:name,
    name:i?'Celular ensaio':'Estação ensaio',kind,target:1,installed:i?0:1,
    seen_at:i?null:timestamp,acknowledged_at:i?null:timestamp,app_version:'1.0.0'
  }));
  return {
    ok:true,revision:1,edited_at:timestamp,actor:'master.teste',dirty:false,
    organizations:[{id:org,name}],devices,materials,structures,rules:[],
    categories:[{name:'Ensaios',group:'Grupo teste',active:true}],
    history:[{version:1,note:'Base inicial de ensaio',actor:'Migração',created_at:timestamp,
      counts:{materials:3,categories:1,rules:0,structures:3},changes:[],sends:[]}]
  };
}

function admin(state,action,payload) {
  if (action === 'dashboard') return state;
  assert.equal(payload.expected_work,state.revision);
  if (action === 'rule') {
    assert.equal(payload.key,groundingKey);
    const old = state.rules.find(r=>r.key===payload.key);
    assert.equal(payload.expected_revision,old?.revision ?? 0);
    state.rules = [{key:payload.key,revision:payload.expected_revision+1,draft:payload.document,published:null}];
  } else if (action === 'structure') {
    const prev = state.structures.find(s=>s.code===payload.document.code);
    assert.equal(payload.expected_revision,prev.revision);
    assert.deepEqual(payload.document.rows[0],{...prev.published.rows[0],quantity:0.03});
    prev.draft=payload.document;prev.revision++;
  } else if (action === 'materials') {
    assert.ok(state.materials.every(m=>payload.materials.some(x=>x.code===m.code)));
    state.materials = payload.materials;
    state.categories = payload.categories;
    state.dirty = true;
  } else if (action === 'publish') {
    assert.equal(payload.expected_version,state.history[0].version);
    assert.equal(payload.scope,'desktop');
    assert.ok(payload.note.trim());
    const version = payload.expected_version + 1;
    const changes = [];
    for (const r of state.rules) if (r.draft) {
      changes.push({kind:'rule',name:r.draft.name,key:r.key});
      r.published = r.draft; r.draft = null; r.revision++;
    }
    for(const r of state.structures) if(r.draft) {
      changes.push({kind:'structure',name:r.code});
      r.published=r.draft;r.draft=null;r.revision++;
    }
    if (state.dirty) changes.push({kind:'catalog',name:'Materiais e categorias'});
    const targets = payload.targets || [];
    state.history.unshift({version,note:payload.note,actor:state.actor,created_at:timestamp,
      counts:Object.fromEntries(['materials','categories','rules','structures'].map(k=>[k,state[k].length])),
      changes,sends:[{scope:payload.scope,targets,sent_at:timestamp,actor:state.actor}]});
    for (const d of state.devices) if (payload.scope===d.kind) d.target = version;
    state.dirty = false;
  } else assert.fail('Ação inesperada no ensaio '+action);
  return {ok:true,revision:++state.revision,version:state.history[0].version};
}

async function intercept(page,role,state,calls,errors) {
  state.labor = []
  state.laborCalls = []
  await page.route('**/*',async route=>{
    const req = route.request(), url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.origin !== synthetic) return route.abort();
    const headers = {'access-control-allow-origin':origin,'access-control-allow-headers':'content-type,apikey,authorization','access-control-allow-methods':'POST'};
    if (req.method() === 'OPTIONS') return route.fulfill({status:204,headers});
    let result;
    try {
      const body = req.postDataJSON();
      if (url.pathname === '/functions/v1/georede-access-login') {
        result = {access_token:'synthetic',expires_at:Math.floor(Date.now()/1000)+3600};
      } else if (url.pathname === '/rest/v1/rpc/pontogeo_labor') {
        assert.equal(role,'master');
        assert.equal(req.headers().authorization,'Bearer synthetic');
        const {p_action:action,p_payload:r} = body;
        state.laborCalls.push(action);
        if (action === 'list') {
          assert.deepEqual(r,{});
          if(state.laborUnavailable)return route.fulfill({status:500,headers,json:{message:'Indisponível'}});
        } else {
          assert.equal(action,'save');
          const index=state.labor.findIndex(item=>item.code===r.code);
          if((state.labor[index]?.revision??0)!==r.expected_revision)
            return route.fulfill({status:409,headers,json:{message:'Atualize a lista.'}});
          const {expected_revision,...fields}=r;
          state.labor[index<0?state.labor.length:index]={...fields,revision:expected_revision+1};
        }
        result={ok:true,items:state.labor};
      } else if (url.pathname === '/rest/v1/rpc/pontogeo_engineering') {
        calls.push(body.p_action);
        assert.equal(role,'master');
        assert.equal(req.headers().authorization,'Bearer synthetic');
        result = admin(state,body.p_action,body.p_payload);
      } else if (url.pathname === '/functions/v1/georede-access-v2') {
        result = body.action === 'clients' ? {role,clients:[{id:org,legal_name:name}],plans:[]} :
          {users:[],branches:[],rules:{},permission_profiles:[],permissions:{users:{view:true,edit:false}},devices:[]};
      } else assert.fail('Endpoint inesperado '+url.pathname);
      return route.fulfill({headers,json:result});
    } catch(err) {
      errors.push(err.message);
      return route.fulfill({status:400,headers,json:{message:'Requisição inválida no ensaio'}});
    }
  });
}


async function run(browser,role) {
  const page = await browser.newPage({viewport:{width:1440,height:1000}});
  page.setDefaultTimeout(10000);
  const errors = [], calls = [], state = fixture();
  page.on('pageerror',err=>errors.push(err.message));
  await intercept(page,role,state,calls,errors);
  try {
    await page.goto(origin);
    await page.locator('#loginForm [name=login]').fill('operador.teste');
    await page.locator('#login-password').fill('teste-local');
    await page.locator('#loginForm button[type=submit]').click();
    await page.locator('#app').waitFor({state:'visible'});
    const product = page.locator('[data-product=engineering]');
    if (role !== 'master') {
      assert.equal(await product.isVisible(),false);
      // Mesmo um evento no controle oculto não deve abrir o módulo.
      await product.dispatchEvent('click');
      assert.equal(await page.locator('#engineeringFrame').count(),0);
      assert.deepEqual(calls,[]);
      assert.deepEqual(errors,[]);
      return;
    }
    await product.click();
    const frame = page.frameLocator('#engineeringFrame');
    const byId = id => frame.locator('#'+id);
    const action = a => frame.locator(`[data-do="${a}"]`);
    const go = route => frame.locator(`#side [data-do="go/${route}"]`).click();
    const shown = (target,text) => target.getByText(text,{exact:false}).filter({visible:true}).first().waitFor({state:'visible'});
    const content = byId('content');
    const closed = () => byId('popup').waitFor({state:'hidden'});
    await byId('side').locator('[data-do="go/mats"]').waitFor();
    assert.equal(calls[0],'dashboard');
    assert.equal(await page.locator('body > main').evaluate(el=>el.inert),true);
    await page.screenshot({path:'review/engineering-master.png'});
    await go('mats');
    await shown(content,'Haste de ensaio');
    await byId('q').fill('TEC02');
    await shown(content,'Cordoalha de ensaio');
    await byId('q').fill('');
    await action('import').click();
    await byId('baseFile').setInputFiles({
      name:'ensaio.xlsm',mimeType:'application/vnd.ms-excel.sheet.macroEnabled.12',buffer:workbook()
    });
    await shown(byId('previewFile'),'Peça da planilha');
    assert.equal(calls.includes('materials'),false);
    await byId('baseFile').setInputFiles({
      name:'exemplo.csv',mimeType:'text/csv',
      buffer:Buffer.from('Código;Descrição;Unidade\n0007;Peça importada;PC\n0007;Peça importada;PC\n')
    });
    await shown(byId('previewFile'),'Peça importada');
    await action('confirmImport').click();
    await closed();
    assert.equal(state.materials.length,4);
    assert.equal(state.materials.filter(m=>m.code==='0007').length,1);
    assert.equal(state.materials.find(m=>m.code==='TEC01').category,'Ensaios');
    await go('cats');
    await shown(content,'Grupo teste');
    for (const [route,code] of [['mt','U1'],['bt','B1']]) {
      await go(route);
      await shown(content,code);
      if(route==='mt'){
        await content.getByRole('button',{name:'Abrir ficha'}).click();
        await byId('l0').fill('0,03');
        await action('saveS').click();
        await closed();
        assert.equal(state.structures[0].draft.rows[0].quantity,0.03);
        assert.equal(state.structures[0].published.rows[0].quantity,1);
      }
    }
    await go('extra');
    await content.locator('[data-do="go/legacy"]').click();
    await shown(content,'COMP-TESTE');
    await go('extra');
    await action('engRules/group/equipment').click();
    await byId('erCards').getByRole('button',{name:/Aterramento/}).click();
    assert.equal(await byId('erName').inputValue(),'Aterramento');
    // Uma ficha ativa incompleta deve falhar antes de chamar a API.
    await action('engRules/save').click();
    await byId('popup').locator('.error').waitFor({state:'visible'});
    assert.equal(calls.includes('rule'),false);
    await byId('erCat').selectOption('Ensaios');
    for (const [query,code,basis] of [['TEC01','TEC01','rod'],['cordoalha','TEC02','ground']]) {
      await byId('erQuery').fill(query);
      assert.equal(await byId('erPick').inputValue(),code);
      assert.equal(await byId('erBasis').inputValue(),basis);
      await action('engRules/add').click();
    }
    await action('engRules/save').click();
    await closed();
    const rule = state.rules[0];
    assert.equal(rule.published,null);
    assert.equal(rule.key,groundingKey);
    assert.deepEqual(rule.draft.items.map(x=>[x.code,x.basis,x.measurement]),[
      ['TEC01','rod',undefined],['TEC02','meter','ground']
    ]);
    await go('sim');
    const totals = byId('erTotals');
    await shown(totals,'18 M');
    await byId('erSrod').fill('4');
    await byId('erSheight').fill('11');
    await byId('erStrenchMode').selectOption('Por espaçamento');
    await byId('erSfirst').fill('1');
    await byId('erSspacing').fill('2,5');
    await shown(totals,'4 UN');
    await shown(totals,'19,5 M');
    await byId('erScope').selectOption('published');
    await shown(content,'Não há fichas ativas');
    await byId('erScope').selectOption('draft');
    await shown(totals,'18 M');
    await go('pub');
    await shown(content,'Aterramento');
    await byId('scope').selectOption('desktop');
    await byId('releaseNote').fill('Teste de aterramento no Office');
    await page.screenshot({path:'review/publication-master.png'});
    await action('publish').click();
    await action('sendRelease').click();
    await closed();
    assert.ok(rule.published);
    assert.deepEqual(state.devices.map(d=>d.target),[2,1]);
    await go('sync');
    await shown(content,'Estação ensaio');
    await shown(content,'Celular ensaio');
    await go('hist');
    await shown(content,'Base inicial de ensaio');
    await shown(content,'Teste de aterramento no Office');
    await go('sim');
    await byId('erScope').selectOption('published');
    await shown(totals,'18 M');
    assert.deepEqual(state.laborCalls,[]);
    const labor = async (id,text)=>byId('labor'+id).fill(text);
    const laborAlert=byId('popup').locator('[role="alert"]');
    const saveLabor=()=>action('labor/save').click();
    await go('labor');
    await shown(content,'Nenhum serviço cadastrado');
    await action('labor/new').click();
    await labor('Code',' 000a ');
    await labor('Unit','m²');
    await labor('Description','Execução de <teste> & serviço');
    for(const qty of ['0','-2','1.000,25','0,1234567','1000000000','NaN']){
      await labor('Quantity',qty);
      await saveLabor();
      await shown(laborAlert,'quantidade positiva');
    }
    assert.deepEqual(state.laborCalls,['list']);
    await labor('Quantity','1,250001');
    await saveLabor();
    await closed();
    assert.deepEqual(state.labor,[{code:'000A',unit:'m²',description:'Execução de <teste> & serviço',quantity:1.250001,revision:1}]);
    await shown(content,'Execução de <teste> & serviço');
    assert.equal(await content.locator('teste').count(),0);
    await action('labor/new').click();
    await labor('Code','000a');
    await saveLabor();
    await shown(laborAlert,'Código já cadastrado');
    await byId('popup').getByText('Cancelar').click();
    await byId('q').fill('execucao 000a');
    await action('labor/0').click();
    assert.equal(await byId('laborCode').isEditable(),false);
    assert.equal(await byId('laborQuantity').inputValue(),'1,250001');
    await labor('Quantity','0.01');
    await saveLabor();
    await closed();
    assert.equal(state.labor[0].revision,2);
    assert.equal(state.labor[0].quantity,0.01);
    await action('labor/0').click();
    state.labor[0].revision++;
    state.labor[0].quantity=2;
    await labor('Quantity','99');
    await saveLabor();
    await shown(laborAlert,'atualize a lista');
    assert.equal(await byId('laborQuantity').inputValue(),'99');
    assert.equal(state.labor[0].quantity,2);
    await byId('popup').getByText('Cancelar').click();
    state.laborUnavailable=true;
    await action('labor/refresh').click();
    await shown(content,'Não foi possível carregar');
    assert.equal(await action('labor/new').count(),0);
    state.laborUnavailable=false;
    await action('labor/refresh').click();
    await shown(content,'Execução de <teste> & serviço');
    assert.deepEqual(state.laborCalls,['list','save','save','save','list','list']);
    await page.screenshot({path:'review/engineering-labor.png'});
    await go('home');
    await byId('side').locator('[data-do="back"]').click();
    await page.locator('#engineeringFrame').waitFor({state:'detached'});
    assert.equal(await page.locator('body > main').evaluate(el=>el.inert),false);
    assert.deepEqual(calls.filter(c=>c!=='dashboard'),['materials','structure','rule','publish']);
    assert.deepEqual(errors,[]);
  } catch(err) {
    console.error('Falha no fluxo de engenharia',role,{calls,errors});
    await page.screenshot({path:'review/engineering-erro.png'}).catch(()=>{});
    throw err;
  } finally { await page.close(); }
}

let browser;
try {
  browser = await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args:['--no-sandbox','--disable-dev-shm-usage']});
  for (const role of ['client_admin','master']) await run(browser,role);
  console.log('Engenharia • perfis, importação, regras, simulação e publicação verificadas no navegador.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}

