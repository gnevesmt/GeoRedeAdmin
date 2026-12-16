import {PGlite} from '../../gneves-control/node_modules/@electric-sql/pglite/dist/index.js';
import fs from 'node:fs';
export async function database(){
 const db=new PGlite();
 await db.exec(fs.readFileSync(new URL('./fixtures/live-schema.sql',import.meta.url),'utf8'));
 // Hosted baseline grants USAGE on private to service_role; reproduce it in the reduced fixture.
 await db.exec('grant usage on schema private to service_role');
 const migrations=new URL('../migrations/',import.meta.url);
 for(const file of fs.readdirSync(migrations).filter(f=>/^\d+_.*\.sql$/.test(f)).sort())
  await db.exec(fs.readFileSync(new URL(file,migrations),'utf8'));
 return db;
}
if(process.argv[1]?.endsWith('check-schema.mjs')) {const db=await database();console.log('Schema + migration compiled in local PostgreSQL (PGlite)');await db.close();}
