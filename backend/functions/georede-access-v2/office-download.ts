// Only immutable public objects from our installer bucket are accepted. No redirects,
// credentials, signed expiring URLs or arbitrary network destinations are fetched.
export function installerUrl(value: unknown): URL {
 const url=new URL(String(value||''));
 if(url.origin!=='https://uzsmsecjgmzlfdafyjai.supabase.co'||url.username||url.password||url.search||url.hash||
  !/^\/storage\/v1\/object\/public\/pontogeo-updates\/office\/releases\/[0-9]+\.[0-9]+\.[0-9]+\/[a-zA-Z0-9_.-]+\.(msi|exe|zip)$/.test(url.pathname))
  throw Error('Use o link público permanente de um instalador Office no armazenamento oficial.');
 return url;
}
export async function verifyInstaller(value: unknown,fetcher: typeof fetch=fetch){
 const url=installerUrl(value);
 const response=await fetcher(url,{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(15000)});
 const size=Number(response.headers.get('content-length'));
 if(response.status!==200||!Number.isSafeInteger(size)||size<1024||
  !/^(application\/(x-msi|x-msdownload|octet-stream|zip|x-zip-compressed|vnd\.microsoft\.portable-executable))/i.test(response.headers.get('content-type')||''))
  throw Error('O link não entrega um instalador válido. Confira se o arquivo está disponível para download.');
 return {download_url:url.href,file_size:size,verified_at:new Date().toISOString()};
}
