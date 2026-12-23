
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

// Node não inclui DOMParser. Apenas nos testes, o ElementTree da biblioteca
// padrão lê o XML. Os cálculos, a descompactação e o CRC são os do navegador.
function python(script, input) {
  const run = spawnSync(process.env.PYTHON || 'python3',['-B','-c',script], {input,maxBuffer:64*1024*1024});
  if (run.error) throw run.error;
  if (run.status) throw Error(String(run.stderr));
  return run.stdout;
}
class DOMParser {
  parseFromString(xml) {
    const parsed = JSON.parse(python(`
import sys,json,xml.etree.ElementTree as e
def node(t): return [t.tag.split('}')[-1],{k.split('}')[-1]:v for k,v in t.attrib.items()},t.text or '',[node(x) for x in t]]
json.dump(node(e.fromstring(sys.stdin.buffer.read())),sys.stdout,separators=(',',':'))
`,xml));
    class Node {
      constructor([name,attrs,text,kids],parent) {
        this.localName = name; this.textContent = text; this.attrs = attrs;
        this.parentElement = parent;
        this.children = kids.map(k => new Node(k,this));
      }
      get attributes() { return Object.entries(this.attrs).map(([localName,value]) => ({localName,value})); }
      getAttribute(k) { return this.attrs[k] ?? null; }
      getElementsByTagNameNS(ns,name) {
        const matches = [];
        const visit = n => {
          for (const child of n.children) {
            if (child.localName === name) matches.push(child);
            visit(child);
          }
        };
        visit(this);
        return matches;
      }
    }
    return new Node(['document',{},'',[parsed]]);
  }
}
const script = fs.readFileSync(path.join(__dirname,'../engineering/import.js'),'utf8');
const {read} = Function('DOMParser',script+'\nreturn engineeringImport;')(DOMParser);
const file = (content,ext='csv') => new File([content],'materiais.'+ext);
const json = source => file(JSON.stringify(source),'json');

test('CSV do Excel em CP1252 e UTF-16, títulos alternativos, aspas e campos com quebra de linha', async () => {
  const txt = 'Cadastro\r\nUnidade de Medidas;Obs;Cód. Material;Descrição do material\r\nkg;;000012;"Fio; de ""aço""\r\n4 mm"\r\n';
  const table = {code:'000012',description:'Fio; de "aço" 4 mm',unit:'kg',category:''};
  for (const encoding of ['latin1','utf16le']) {
    const input = Buffer.from((encoding === 'latin1' ? '' : '\uFEFF')+txt,encoding);
    assert.deepEqual((await read(file(input))).materials,[table]);
  }
  const tabs = 'Material\tTexto breve de material\tUMB\n="0009"\tLaço\tUN\n';
  assert.equal((await read(file(tabs))).materials[0].code,'0009');
  assert.equal((await read(file(tabs.replaceAll('\t','|')))).materials[0].code,'0009');
});
test('Duplicatas, conflitos e campos ausentes ficam de fora sem cortar códigos', async () => {
  const result = await read(file(`Código,Descrição,UM
b01,Laço,un
B01,LACO,UN
01,Pino,PC
01,Poste,PC
01,Pino,pc
02,,UN
03,=1+2,UN
04,Fio,
${'0'.repeat(81)},Fio,UN
05,Fio,${'a'.repeat(25)}
06,${'X'.repeat(513)},UN
Código,Descrição,UM
`));
  assert.deepEqual(result.materials,[{code:'b01',description:'Laço',unit:'un',category:''}]);
  assert.equal(result.total,12);
  assert.equal(result.duplicates,2);
  assert.equal(result.conflicts,2);
  assert.equal(result.invalid,7);
  assert.ok(result.issues.some(v=>v.includes('80 caracteres')));
  assert.ok(result.issues.some(v=>v.includes('512 caracteres')));
});
test('Rejeita arquivos defeituosos e títulos ambíguos',async () => {
  await assert.rejects(read(file('Código;Descrição\n01;Poste')),/Unidade/);
  await assert.rejects(read(file('Código;Código;Descrição;Un\n01;02;Poste;PC')),/repetidas/);
  await assert.rejects(read(file('Código;Descrição;Un\n01;"aberto;UN')),/aspas/);
  await assert.rejects(read(file('Código;Descrição;Un\n01;Texto;UN','xlsm')),/integridade/);
  await assert.rejects(read({name:'x.csv',size:51*1024*1024}),/50 MB/);
  await assert.rejects(read(file('','xls')),/XLSX/);
});
test('Exportação do Office 132 mantém classificação, inclusive categoria inativa', async () => {
  const cat = {name:'Categoria A',group:'Rede',active:false};
  const mat = {code:'01',description:'Teste',unit:'UN',category:cat.name};
  const source = {schema:1,source:'office132',categories:[cat],materials:[mat]};
  const result = await read(json(source));
  assert.deepEqual(result.materials,[mat]);
  assert.deepEqual(result.categories,[cat]);
  await assert.rejects(read(json({...source,categories:[]})),/Categoria/);
  await assert.rejects(read(json({...source,categories:[cat,cat]})),/repetida/);
  await assert.rejects(read(json({...source,schema:2})),/Office 132/);
  await assert.rejects(read(file('{','json')),/JSON/);
});
function excel(name='Materiais', opts={}) {
  const sheet = `<worksheet><sheetData>
  <row r="1"><c t="inlineStr"><is><t>Cód.</t></is></c><c t="inlineStr"><is><t>Descrição</t></is></c><c t="inlineStr"><is><t>Unid</t></is></c></row>
  ${[
    '<c s="1"><v>23</v></c>',
    '<c t="inlineStr"><is><t>000023</t></is></c>',
    '<c t="inlineStr"><is><t>023</t></is></c>',
    '<c><f>1+1</f><v>2</v></c>',
    '<c><v>1.23</v></c>',
    '<c><v>1234567890123456</v></c>',
    '<c s="2"><v>44521</v></c>'
  ].map((cell,i)=>`<row r="${i+2}">${cell}<c t="s"><v>0</v></c><c t="s"><v>1</v></c></row>`).join('')}
  </sheetData></worksheet>`;
  const files = {
    'xl/workbook.xml': `<workbook xmlns:r="urn:rel"><sheets><sheet name="Outra" r:id="a"/><sheet name="${name}" r:id="b"/><sheet name="Oculta" r:id="c" state="hidden"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${['a','b','c'].map(id=>`<Relationship Id="${id}" Type="urn:rel/worksheet" Target="/xl/worksheets/${id}.xml"/>`).join('')}</Relationships>`,
    'xl/styles.xml':'<styleSheet><numFmts><numFmt numFmtId="164" formatCode="000000"/></numFmts><cellXfs><xf/><xf numFmtId="164"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    'xl/sharedStrings.xml':'<sst><si><r><t>Pi</t></r><r><t>no</t></r></si><si><t>UN</t></si></sst>',
    'xl/worksheets/b.xml': sheet,
    'xl/vbaProject.bin':'IGNORAR',
    ...opts
  };
  return python(`
import io,zipfile,sys,json
buf = io.BytesIO()
with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as z:
    for name,data in json.load(sys.stdin).items():
        z.writestr(name,data)
sys.stdout.buffer.write(buf.getvalue())
`,JSON.stringify(files));
}
test('Excel escolhe aba visível, preserva zeros e descarta fórmulas, decimais, datas e códigos imprecisos', async () => {
  const book = file(excel(),'xlsx');
  await assert.rejects(read(book),err => {
    assert.deepEqual(err.sheets,['Outra','Materiais']);
    return true;
  });
  const manual = await read(book,'Materiais');
  const automatic = await read(file(excel('Relação de Materiais'),'xlsm'));
  for (const report of [manual,automatic]) {
    assert.deepEqual(report.materials.map(m=>m.code),['000023','023']);
    assert.equal(report.materials[0].description,'Pino');
    assert.equal(report.duplicates,1);
    assert.equal(report.invalid,4);
  }
});
test('Excel descarta ZIP danificado e não interpreta entidades XML', async () => {
  const broken = excel('Relação de Materiais');
  const i = broken.indexOf(Buffer.from('504b0102','hex'));
  broken[i+16] ^= 1;
  await assert.rejects(read(file(broken,'xlsx')),/integridade/);
  const xml = excel('Materiais',{'xl/workbook.xml':'<!DOCTYPE book><book/>'});
  await assert.rejects(read(file(xml,'xlsx')),/integridade/);
});
test('Planilha de referência do Office', {skip:!process.env.OFFICE_WORKBOOK},async () => {
  const r = await read(file(fs.readFileSync(process.env.OFFICE_WORKBOOK),'xlsm'));
  assert.equal(r.total,12521);
  assert.equal(r.materials.length,1827);
  assert.equal(r.duplicates,10694);
  assert.equal(r.conflicts,0);
  assert.equal(r.invalid,0);
});

