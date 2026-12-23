/* Leitura local de arquivos do Office. A proposta não altera o cadastro. */
const engineeringImport = (() => {

  const headers = [
    ['codigo','cod','codigo do material','codigo material','cod material','cod mat',
      'codigo energisa','cod energisa','codigo sap','cod sap','codigo do item','material'],
    ['descricao','descricao do material','descricao material','descricao do item',
      'desc material','texto breve de material','texto breve do material','texto breve','material'],
    ['unidade','unidade de medidas','unidade de medida','unidade medida','unid medida',
      'unidade de medida basica','unidade basica de medida','unidademedida','um','u m',
      'unid','und','un','umb','um basica']
  ];
  const MB = 1024 * 1024;
  const clean = v => typeof v === 'string' ? v.trim().replace(/\s+/gu, ' ') : '';
  const key = v => clean(v).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss');
  const valid = (s, max) => s && !/^[=+@-]|\p{C}/u.test(s) && [...s].length <= max;
  function columns(row) {
    const labels = row.slice(0,200).map(v => key(v).replace(/[^a-z0-9]+/g,' ').trim());
    const positions = headers.map(aliases => labels.indexOf(aliases.find(a => labels.includes(a))));
    if (positions.includes(-1) || new Set(positions).size !== 3) return;
    if (positions.some(i => labels.lastIndexOf(labels[i]) !== i))
      throw Error('Há colunas repetidas. Deixe apenas um código, uma descrição e uma unidade no cabeçalho.');
    return positions;
  }

  function proposal() {
    const report = {materials:[], categories:[], duplicates:0, invalid:0, conflicts:0, total:0, sheet:'', issues:[]};
    const unique = new Map(), seen = new Map();
    function add(values, line, category = '') {
      const [code,description,unit] = values.map(clean);
      report.total++;
      const invalid = [[code,80,'código'],[description,512,'descrição'],[unit,24,'unidade']]
        .find(([v,limit]) => !valid(v,limit));
      if (invalid || (headers[0].includes(key(code)) && columns([code, description, unit]))) {
        report.invalid++;
        const reason = invalid ? `${invalid[2]} ausente, inválido ou com mais de ${invalid[1]} caracteres` : 'cabeçalho repetido';
        if (report.issues.length < 20) report.issues.push(`Linha ${line} com ${reason}.`);
        return;
      }
      const id = key(code), signature = JSON.stringify([key(description), key(unit), key(category)]);
      const variants = seen.get(id);
      if (!variants) {
        unique.set(id,{code,description,unit,category});
        seen.set(id,new Set([signature]));
      } else if (variants.has(signature)) {
        report.duplicates++;
      } else {
        report.conflicts += unique.delete(id) ? 2 : 1;
        variants.add(signature);
        if (report.issues.length < 20) report.issues.push(`Linha ${line} com código repetido e dados divergentes.`);
      }
    }
    return { report, add, finish() {
      report.materials = [...unique.values()];
      if (!report.materials.length)
        throw Error(`O arquivo não contém materiais válidos. ${report.issues[0] || 'Verifique os dados após o cabeçalho.'}`);
      return report;
    }};
  }

  function officeJSON(bytes, out) {
    let source;
    try { source = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
    catch { throw Error('Não foi possível ler o JSON. Escolha uma exportação do Office 132.'); }
    if (source?.schema !== 1 || source.source !== 'office132' ||
        !Array.isArray(source.materials) || !Array.isArray(source.categories))
      throw Error('Escolha o arquivo de materiais exportado pelo Office 132.');
    const names = new Map();
    for (const cat of source.categories) {
      const name = clean(cat?.name), group = clean(cat?.group);
      if (!valid(name,64) || names.has(key(name)) || typeof cat.group !== 'string' ||
          (group && !valid(group,64)) || typeof cat.active !== 'boolean')
        throw Error('Categoria inválida ou repetida na exportação do Office.');
      names.set(key(name),name);
      out.report.categories.push({name,group,active:cat.active});
    }
    source.materials.forEach((m,i) => {
      const category = names.get(key(m?.category)) || '';
      if (typeof m?.category !== 'string' || (clean(m.category) && !category))
        throw Error(`Categoria ausente no cadastro do Office para o material na posição ${i+1}.`);
      out.add([m.code, m.description, m.unit], i+1, category);
    });
    out.report.sheet = 'Office 132';
  }

  function limit(line) {
    if (line > 200050) throw Error('Divida a planilha em arquivos de até 200 mil linhas.');
  }
  // Reconhece campos com aspas, quebras de linha e delimitadores internos.
  function* csvRows(text, separator) {
    let cells = [], field = '', quoted = false, closed = false, line = 1;
    const malformed = () => Error(`Confira as aspas e os campos do CSV até a linha ${line}.`);
    for (let i=0; i<=text.length; i++) {
      const c = text[i];
      if (c === undefined && quoted) throw malformed();
      if (quoted && c === '"') {
        if (text[i+1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (!quoted && !closed && !field && c === '"') {
        quoted = true;
      } else if (c === undefined || c === '\r' || c === '\n') {
        if (c === '\r' && text[i+1] === '\n') i++;
        if (quoted) field += '\n';
        else {
          if (cells.length < 200) cells.push(field);
          yield [line,cells];
          cells = []; field = ''; closed = false;
        }
        line++;
      } else if (!quoted && c === separator) {
        if (cells.length < 200) cells.push(field);
        field = ''; closed = false;
      } else if (closed) throw malformed();
      else field += c;
      if (field.length > 131072) throw Error('Há um campo muito longo no CSV. Confira os delimitadores.');
    }
  }

  function csv(bytes, out) {
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' :
      bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    let text;
    try { text = new TextDecoder(encoding,{fatal:true}).decode(bytes); }
    catch { text = new TextDecoder('windows-1252').decode(bytes); }
    // Só escolhe o separador quando encontra todos os títulos na mesma linha.
    for (const sep of [';',',','\t','|']) {
      const rows = csvRows(text,sep);
      let positions;
      for (;;) {
        let entry;
        try { entry = rows.next(); } catch { break; }
        if (entry.done || entry.value[0] > 50) break;
        positions = columns(entry.value[1]);
        if (positions) break;
      }
      if (!positions) continue;
      for (const [line,row] of rows) {
        if (!row.some(clean)) continue;
        limit(line);
        const values = positions.map(i => row[i]);
        values[0] = clean(values[0]).replace(/^="([0-9]+)"$/, '$1');
        out.add(values,line);
      }
      return;
    }
    throw missingHeader();
  }
  const missingHeader = () => Error('Inclua Código, Descrição e Unidade na mesma linha entre as 50 primeiras linhas.');


  const invalidZip = () => Error('Confira a integridade do arquivo Excel e se ele está protegido por senha.');
  const crcTable = Uint32Array.from({length:256},(_,v) => {
    for (let n=0; n<8; n++) v = v & 1 ? (0xedb88320 ^ (v >>> 1)) : v >>> 1;
    return v;
  });
  function checksum(bytes) {
    let crc = -1;
    for (const b of bytes) crc = crcTable[(crc ^ b)&255] ^ (crc >>> 8);
    return (~crc) >>> 0;
  }
  async function inflate(data, size) {
    let decoder;
    try { decoder = new DecompressionStream('deflate-raw'); }
    catch { throw Error('Este navegador não consegue abrir o Excel. Salve a planilha como CSV ou atualize o navegador.'); }
    const reader = new Blob([data]).stream().pipeThrough(decoder).getReader();
    const result = new Uint8Array(size);
    let offset = 0;
    try {
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        if (offset+value.length > size) { await reader.cancel(); throw invalidZip(); }
        result.set(value,offset);
        offset += value.length;
      }
    } catch { throw invalidZip(); }
    if (offset !== size) throw invalidZip();
    return result;
  }
  // Consulta o diretório ZIP, sem gravar arquivos, abrir URLs ou carregar o projeto VBA.
  function archive(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = i => view.getUint16(i,true), u32 = i => view.getUint32(i,true);
    const utf8 = new TextDecoder('utf-8',{fatal:true});
    const files = new Map();
    let end = bytes.length - 22;
    while (end >= Math.max(0, bytes.length-65557) &&
           (u32(end) !== 0x06054b50 || end+22+u16(end+20) !== bytes.length)) end--;
    if (end < Math.max(0, bytes.length-65557) || u32(end+4) || u16(end+8) !== u16(end+10))
      throw invalidZip();
    const start = u32(end+16);
    if (start + u32(end+12) !== end) throw invalidZip();
    let pos = start, total = 0;
    for (let k=0; k<u16(end+10); k++) {
      if (pos+46 > end || u32(pos) !== 0x02014b50 || (u16(pos+8)&1)) throw invalidZip();
      const size = u32(pos+24), nameLen = u16(pos+28), nameStart = pos+46;
      total += size;
      if (total > 180 * MB) throw Error('A planilha descompactada excede 180 MB. Salve somente as três colunas em CSV.');
      const name = utf8.decode(bytes.subarray(nameStart,nameStart+nameLen));
      if (files.has(name)) throw invalidZip();
      files.set(name, {size,method:u16(pos+10),crc:u32(pos+16),compressed:u32(pos+20),header:u32(pos+42)});
      pos = nameStart + nameLen + u16(pos+30) + u16(pos+32);
    }
    if (pos !== end) throw invalidZip();
    return async function xml(name, optional = false) {
      if (optional && !files.has(name)) return null;
      if (!files.has(name) || !/^xl\/[a-z0-9_./-]+\.(?:xml|rels)$/i.test(name) || name.includes('..')) throw invalidZip();
      const {size,method,compressed,crc,header:h} = files.get(name);
      if (h+30 > start || u32(h) !== 0x04034b50 || u16(h+6)&1 || u16(h+8) !== method ||
          ![0,8].includes(method) || utf8.decode(bytes.subarray(h+30,h+30+u16(h+26))) !== name) throw invalidZip();
      const offset = h+30+u16(h+26)+u16(h+28);
      if (offset+compressed > start) throw invalidZip();
      const data = bytes.subarray(offset,offset+compressed);
      const unzipped = method === 8 ? await inflate(data,size) : data;
      if (unzipped.length !== size || checksum(unzipped) !== crc) throw invalidZip();
      const content = utf8.decode(unzipped);
      if (/<!DOCTYPE|<!ENTITY/i.test(content)) throw invalidZip();
      const doc = new DOMParser().parseFromString(content,'application/xml');
      if (elements(doc,'parsererror').length) throw invalidZip();
      return doc;
    };
  }
  const elements = (node,tag) => node ? Array.from(node.getElementsByTagNameNS('*',tag)) : [];
  const children = (node,tag) => node ? Array.from(node.children).filter(c => c.localName === tag) : [];
  const attr = (node,name) => node.getAttribute(name) || '';
  const richText = n => elements(n,'t').filter(t => t.parentElement?.localName !== 'rPh').map(t=>t.textContent).join('');
  function styles(doc) {
    const custom = new Map(elements(doc,'numFmt').map(f => [Number(attr(f,'numFmtId')),attr(f,'formatCode')]));
    return children(elements(doc,'cellXfs')[0],'xf').map(xf => {
      const id = Number(attr(xf,'numFmtId'));
      const fmt = (custom.get(id) || ({2:'0.00',4:'#,##0.00',10:'0.00%',11:'0.00E+00',39:'#,##0.00',40:'#,##0.00',48:'##0.0E+0'})[id] || '').split(';')[0];
      const date = (id >= 14 && id <= 22) || (id >= 45 && id <= 47) ||
        /[dmyhs]/i.test(fmt.replace(/"[^"]*"|\\.|\[(?!h+\]|m+\]|s+\])[^\]]*\]/ig, ''));
      const zeros = /^0{1,128}$/.test(fmt) ? fmt.length : 0;
      return {date,zeros,complex:!zeros && /0.*0/.test(fmt)};
    });
  }
  function textCell(cell, strings, formats, asCode) {
    const type = attr(cell,'t');
    if (children(cell,'f').length || ['b','d','e'].includes(type)) return null;
    if (type === 'inlineStr') return richText(cell);
    const raw = children(cell,'v')[0]?.textContent || '';
    if (!raw) return '';
    if (type === 's') return strings[Number(raw)] ?? null;
    if (type === 'str') return raw;
    if (type && type !== 'n') return null;
    const fmt = formats[Number(attr(cell,'s'))];
    const n = Number(raw);
    if (fmt?.date || !Number.isFinite(n)) return null;
    if (!asCode) return String(n);
    if (n < 0 || n >= 1e15 || !Number.isInteger(n) || fmt?.complex) return null;
    return String(n).padStart(fmt?.zeros || 0,'0');
  }
  function sheetRows(doc, strings, formats, out) {
    let indexes, line = 0;
    for (const row of children(elements(doc,'sheetData')[0],'row')) {
      line = Number(attr(row,'r')) || line+1;
      limit(line);
      if (line > 50 && !indexes) break;
      const values = [];
      let column = 0, hasContent = false;
      for (const cell of children(row,'c')) {
        const letters = /^[A-Z]{1,3}/.exec(attr(cell,'r'))?.[0];
        if (letters) column = [...letters].reduce((n,c) => n*26 + c.charCodeAt(0)-64,0)-1;
        const value = textCell(cell, strings, formats, column === indexes?.[0]);
        if (value === null || clean(value)) hasContent = true;
        if (column < 200) values[column] = value;
        column++;
      }
      if (!indexes) indexes = columns(values);
      else if (hasContent) out.add(indexes.map(i => values[i]),line);
    }
    if (!indexes) throw missingHeader();
  }
  async function workbook(bytes, requested, out) {
    const xml = archive(bytes);
    const book = await xml('xl/workbook.xml');
    const links = await xml('xl/_rels/workbook.xml.rels');
    const tabs = new Map();
    for (const link of elements(links,'Relationship')) {
      if (attr(link,'TargetMode') === 'External' || !attr(link,'Type').endsWith('/worksheet')) continue;
      const target = attr(link,'Target');
      const name = target.startsWith('/') ? target.slice(1) : 'xl/'+target;
      if (/^xl\/worksheets\/[a-z0-9_-]+\.xml$/i.test(name)) tabs.set(attr(link,'Id'),name);
    }
    const visible = new Map();
    for (const sheet of elements(book,'sheet')) {
      if (!['','visible'].includes(attr(sheet,'state'))) continue;
      const rel = Array.from(sheet.attributes).find(a => a.localName === 'id')?.value;
      if (tabs.has(rel)) visible.set(attr(sheet,'name'),tabs.get(rel));
    }
    if (!visible.size) throw Error('Não há abas visíveis com dados na planilha.');
    const sheets = [...visible.keys()];
    const preferred = sheets.filter(n => key(n) === 'relacao de materiais');
    const title = requested || (sheets.length === 1 ? sheets[0] : preferred.length === 1 ? preferred[0] : '');
    if (!visible.has(title))
      throw Object.assign(Error('Escolha a aba que contém os materiais.'),{sheets});
    out.report.sheet = title;
    const strings = elements(await xml('xl/sharedStrings.xml',true),'si').map(richText);
    const formats = styles(await xml('xl/styles.xml',true));
    sheetRows(await xml(visible.get(title)),strings,formats,out);
  }

  async function read(file,sheet) {
    if (!file || !/\.(csv|xlsx|xlsm|json)$/i.test(file.name))
      throw Error('Escolha um arquivo XLSX, XLSM, CSV ou uma exportação JSON do Office.');
    if (file.size > 50*MB) throw Error('O arquivo excede 50 MB. Divida a base em partes menores.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const out = proposal();
    if (/\.json$/i.test(file.name)) officeJSON(bytes,out);
    else if (/\.csv$/i.test(file.name)) csv(bytes,out);
    else {
      try { await workbook(bytes,sheet,out); }
      catch (err) {
        if (err instanceof TypeError || err instanceof RangeError || err.name === 'DOMException')
          throw invalidZip();
        throw err;
      }
    }
    return out.finish();
  }
  return {read};

})();
