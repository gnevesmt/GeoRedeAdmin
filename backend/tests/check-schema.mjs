import {PGlite} from '../../gneves-control/node_modules/@electric-sql/pglite/dist/index.js';
import fs from 'node:fs';
export async function database(){
 const db=new PGlite();
 await db.exec(fs.readFileSync(new URL('./fixtures/live-schema.sql',import.meta.url),'utf8'));
 await db.exec(fs.readFileSync(new URL('../migrations/20261216010857_control_access_audit.sql',import.meta.url),'utf8'));
 return db;
}
if(process.argv[1]?.endsWith('check-schema.mjs')) {const db=await database();console.log('Schema + migration compiled in local PostgreSQL (PGlite)');await db.close();}
