// Global infrastructure overview: only the backend can grant Master access.
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=value=>Number.isFinite(Number(value))?Number(value):0;
const integer=value=>number(value).toLocaleString('pt-BR');
export function formatBytes(value){const bytes=number(value);if(bytes===0)return '0 B';const units=['B','KB','MB','GB','TB'];const index=Math.min(4,Math.floor(Math.log10(Math.max(1,Math.abs(bytes)))/3));return `${(bytes/1000**index).toLocaleString('pt-BR',{maximumFractionDigits:2})} ${units[index]}`;}
export function storageEstimate(gb){return Math.round((25+Math.max(0,number(gb)-100)*0.0213)*100)/100;}
const date=value=>{const d=new Date(value);return Number.isNaN(d.getTime())?'Não informado':d.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});};
export function createServerPanel(request,document=globalThis.document){
 const $=id=>document.getElementById(id);let busy=false,loaded=false;
 const text=(id,value)=>{$(id).textContent=value;};
 const estimate=()=>{const value=$('serverEstimateGb').valueAsNumber??Number($('serverEstimateGb').value);if(!Number.isFinite(value)||value<0||value>1e7){text('serverEstimateResult','Informe um volume válido.');return;}text('serverEstimateResult',storageEstimate(value).toLocaleString('pt-BR',{style:'currency',currency:'USD'}));};
 $('serverEstimateGb').addEventListener('input',estimate);estimate();
 async function load(){
  if(busy)return;busy=true;$('refreshServer').disabled=true;$('serverError').hidden=true;text('serverUpdated','Consultando o servidor…');
  try{
   const data=await request();if(data?.scope!=='platform')throw Error('Resposta de monitoramento inválida.');
   const buckets=Array.isArray(data.buckets)?data.buckets:[];const total=buckets.reduce((n,b)=>n+number(b.bytes),0),files=buckets.reduce((n,b)=>n+number(b.files),0);
   text('serverStorage',formatBytes(total));text('serverFiles',integer(files)+' arquivos');text('serverProjects',integer(data.counts?.projects));text('serverPoints',integer(data.counts?.points));text('serverPhotoRecords',integer(data.counts?.photo_records));
   text('serverPhotoFiles',integer(buckets.find(b=>b.id==='project-photos')?.files)+' arquivos na pasta de fotos');
   $('serverBuckets').innerHTML=buckets.map(b=>`<tr><td>${escapeHTML(b.id)}</td><td>${b.public===true?'Público':'Privado'}</td><td>${integer(b.files)}</td><td>${formatBytes(b.bytes)}</td></tr>`).join('')||'<tr><td colspan="4">Nenhuma pasta encontrada.</td></tr>';
   text('serverReference',`${(total/1e9).toLocaleString('pt-BR',{maximumFractionDigits:2})} GB ocupados; referência de 100 GB do Pro`);
   $('serverReferenceBar').value=Math.min(100,total/1e9);text('serverQuotaNotice',total>100e9?'O volume ultrapassa a referência de 100 GB. Consulte seu plano e os gastos no Supabase.':'A referência Pro é apenas uma comparação; a assinatura atual ainda não é consultada pelo Control.');
   const history=(Array.isArray(data.history)?data.history:[]).slice(-90);const largest=Math.max(1,...history.map(s=>number(s.bytes)));
   $('serverHistory').innerHTML=history.map(s=>`<tr><td>${escapeHTML(s.day.split('-').reverse().join('/'))}</td><td><span class="server-bar" style="width:${Math.max(1,number(s.bytes)/largest*100)}%"></span>${formatBytes(s.bytes)}</td><td>${integer(s.files)}</td></tr>`).join('')||'<tr><td colspan="3">Aguardando a primeira medição automática.</td></tr>';
   const first=history[0],last=history.at(-1);text('serverGrowth',history.length<2?'Histórico em formação':`${number(last.bytes)-number(first.bytes)>=0?'+':''}${formatBytes(number(last.bytes)-number(first.bytes))}`);
   text('serverGrowthPeriod',history.length<2?'O crescimento será calculado com medições de pelo menos dois dias.':`Variação líquida entre ${first.day.split('-').reverse().join('/')} e ${last.day.split('-').reverse().join('/')}. Exclusões também alteram o saldo.`);
   text('serverHistoryStatus',`Registro diário, atualizado a cada hora. Última medição: ${last?date(last.measured_at):'ainda não registrada'}.`);
   $('serverEstimateGb').value=String(Math.round(total/1e9*100)/100);estimate();
   $('serverContent').hidden=false;text('serverUpdated',`Consulta: ${date(data.measured_at)} • todos os clientes • exclusivo do Master`);loaded=true;
  }catch(error){$('serverContent').hidden=true;text('serverError','Não foi possível consultar os indicadores. '+(error?.message||'Tente novamente.'));$('serverError').hidden=false;text('serverUpdated',loaded?'A última consulta falhou. Atualize para obter dados válidos.':'Indicadores ainda não disponíveis.');}
  finally{busy=false;$('refreshServer').disabled=false;}
 }
 $('refreshServer').addEventListener('click',load);
 return {load};
}
