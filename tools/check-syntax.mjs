import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
for(const dir of ['server','public','demo','tools','test'])for(const file of readdirSync(dir).filter(f=>/\.(mjs|js)$/.test(f))){const r=spawnSync(process.execPath,['--check',dir+'/'+file],{stdio:'inherit'});if(r.status)process.exit(r.status);}
console.log('JavaScript syntax checks passed.');
