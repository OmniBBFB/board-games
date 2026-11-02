import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
function checkDirectory(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){const path=dir+'/'+entry.name;if(entry.isDirectory()&&!entry.name.startsWith('.'))checkDirectory(path);else if(entry.isFile()&&/\.(mjs|js)$/.test(entry.name)){const r=spawnSync(process.execPath,['--check',path],{stdio:'inherit'});if(r.status)process.exit(r.status);}}}
for(const dir of ['server','public','demo','tools','test'])checkDirectory(dir);
console.log('JavaScript syntax checks passed.');
