import {createClient} from 'npm:@supabase/supabase-js@2.116.0';
import {sessionAdminHandler} from './handler.ts';
const url=Deno.env.get('SUPABASE_URL');
const key=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!key)throw Error('Configure a credencial de servidor.');
const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=['https://painel.gnevesmt.com.br','https://gneves-control.pages.dev'];
const handler=sessionAdminHandler(admin,origins,{readOnly:Deno.env.get('GNEVES_CONTROL_READ_ONLY')==='true'});
Deno.serve(req=>Deno.env.get('GEOREDE_PRESENCE_V1')==='0'?new Response(null,{status:404}):handler(req));
