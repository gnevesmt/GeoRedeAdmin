import {createClient} from 'npm:@supabase/supabase-js@2.116.0';
import {presenceHandler} from './handler.ts';

const url = Deno.env.get('SUPABASE_URL');
const key = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default
  || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!url || !key) throw new Error('Configure a credencial de servidor.');
const admin = createClient(url, key, {auth:{persistSession:false, autoRefreshToken:false}});
const handler = presenceHandler(admin);
// No installation can use this endpoint until individually enrolled in the private pilot table.
Deno.serve(req => Deno.env.get('GEOREDE_PRESENCE_V1') === '0'
  ? new Response(null,{status:404}) : handler(req));
