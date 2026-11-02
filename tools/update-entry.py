import argparse, datetime, hashlib, json, re, shlex, subprocess
from pathlib import Path
parser=argparse.ArgumentParser(description='Upgrade the existing Acquire service to page-based entry.')
parser.add_argument('--target',required=True);parser.add_argument('--identity',required=True);parser.add_argument('--image',default='acquire:0.3.0')
args=parser.parse_args();root=Path(__file__).resolve().parents[1]
ssh=['ssh','-o','IdentitiesOnly=yes','-i',str(Path(args.identity).expanduser()),args.target]
files=[root/'package.json']+list((root/'server').glob('*.mjs'))+list((root/'public').glob('*'))+[p for p in (root/'demo').rglob('*') if p.is_file() and '.hallmark' not in p.parts]
expected={str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(files) if p.is_file()}
lines=subprocess.check_output(['docker','run','--rm','--entrypoint','sha256sum',args.image,*['/app/'+p for p in expected]],text=True).splitlines()
actual={line.split(None,1)[1].removeprefix('/app/'):line.split()[0] for line in lines}
if expected!=actual:raise SystemExit('Image differs from current source; rebuild first.')
source_hash=hashlib.sha256(json.dumps(expected,sort_keys=True).encode()).hexdigest();image='acquire:'+source_hash[:12]
subprocess.run(['docker','tag',args.image,image],check=True)
save=subprocess.Popen(['docker','save',image],stdout=subprocess.PIPE);compress=subprocess.Popen(['gzip','-1'],stdin=save.stdout,stdout=subprocess.PIPE);save.stdout.close()
try:subprocess.run(ssh+['gzip -d | docker load'],stdin=compress.stdout,check=True)
finally:compress.stdout.close()
assert compress.wait()==0 and save.wait()==0
remote=r"""
import datetime,json,os,pathlib,re,shutil,sqlite3,subprocess,sys,time
p=json.load(sys.stdin);root=pathlib.Path('/root/docker/main');compose=root/'docker-compose.yml';conf=root/'nginx/conf/zz-acquire.conf'
original=compose.read_text();nginx=conf.read_text()
if 'server_name acquire.omnibbfb.top;' not in nginx:raise SystemExit('Unexpected target site')
lines=original.splitlines(keepends=True);start=next((i for i,s in enumerate(lines) if re.fullmatch(r'  acquire:\s*',s)),None)
if start is None:raise SystemExit('Acquire service missing')
end=next((i for i in range(start+1,len(lines)) if re.match(r'^(?:\S|  \S)',lines[i]) and not lines[i].lstrip().startswith('#')),len(lines))
block=''.join(lines[start:end]);old_image=re.search(r'^    image:\s*(\S+)',block,re.M)
if not old_image:raise SystemExit('Acquire image field missing')
new_block=re.sub(r'^    image:[^\n]*', '    image: '+p['image'],block,count=1,flags=re.M)
if re.search(r'^      SITE_ACCESS_CODE:',new_block,re.M):new_block=re.sub(r'^      SITE_ACCESS_CODE:[^\n]*','      SITE_ACCESS_CODE: acquire',new_block,flags=re.M)
else:new_block=re.sub(r'^    environment:[^\n]*\n',lambda m:m.group(0)+'      SITE_ACCESS_CODE: acquire\n',new_block,count=1,flags=re.M)
if 'SITE_ACCESS_CODE: acquire' not in new_block:raise SystemExit('Environment mapping missing')
new_compose=''.join(lines[:start])+new_block+''.join(lines[end:])
new_nginx=re.sub(r'^    auth_basic_user_file[^\n]*\n','',nginx,flags=re.M)
new_nginx=re.sub(r'^    auth_basic\s+[^;]+;', '    auth_basic off;',new_nginx,flags=re.M)
if 'auth_basic off;' not in new_nginx:raise SystemExit('Expected Basic Auth directive missing')
backup=root/'archive'/('acquire-entry-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f'));backup.mkdir(parents=True)
shutil.copy2(compose,backup/'docker-compose.yml');shutil.copy2(conf,backup/'zz-acquire.conf')
database=root/'acquire/data/acquire.sqlite'
if database.exists():
 source=sqlite3.connect('file:'+str(database)+'?mode=ro',uri=True);target=sqlite3.connect(backup/'acquire.sqlite');source.backup(target);source.close();target.close();os.chmod(backup/'acquire.sqlite',0o600)
def run(cmd):
 r=subprocess.run(cmd,cwd=root,capture_output=True,text=True)
 if r.returncode:raise RuntimeError(r.stderr or r.stdout)
 return r.stdout.strip()
base=['docker','compose','-f',str(compose)]
try:
 compose.write_text(new_compose);conf.write_text(new_nginx)
 run(base+['config','--quiet']);run(['docker','exec','nginx','nginx','-t']);run(base+['up','-d','--no-deps','acquire'])
 container=run(base+['ps','-q','acquire'])
 probe="fetch('http://127.0.0.1:3000/api/entry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:'acquire'})}).then(r=>process.exit(r.ok&&r.headers.get('set-cookie')?.includes('acquire_entry=')?0:1)).catch(()=>process.exit(1))"
 for attempt in range(30):
  r=subprocess.run(['docker','exec',container,'node','-e',probe],capture_output=True,timeout=8)
  if r.returncode==0:break
  time.sleep(1)
 else:raise RuntimeError('New entry endpoint did not become healthy')
 run(['docker','exec','nginx','nginx','-t']);run(['docker','exec','nginx','nginx','-s','reload'])
 print(json.dumps({'ok':True,'image':p['image'],'backup':str(backup),'previousImage':old_image.group(1),'container':container,'root':str(root)}))
except Exception:
 compose.write_text(original);conf.write_text(nginx)
 subprocess.run(base+['up','-d','--no-deps','acquire'],cwd=root,capture_output=True)
 subprocess.run(['docker','exec','nginx','nginx','-s','reload'],capture_output=True)
 raise
"""
r=subprocess.run(ssh+['python3 -c '+shlex.quote(remote)],input=json.dumps({'image':image}),text=True,capture_output=True)
if r.returncode:raise SystemExit(r.stderr or r.stdout)
release=json.loads(r.stdout);release['sourceHash']=source_hash;release['localImageId']=subprocess.check_output(['docker','image','inspect',image,'--format','{{.Id}}'],text=True).strip()
local=root/'.local';(local/'release.json').write_text(json.dumps(release,ensure_ascii=False,indent=2)+'\n')
access=local/'access.json';access.write_text(json.dumps({'url':'https://acquire.omnibbfb.top','mode':'page-code','code':'acquire'},indent=2)+'\n');access.chmod(0o600)
print(json.dumps(release,indent=2));print('Entry mode: one code field; code: acquire')
