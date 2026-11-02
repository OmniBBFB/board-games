import argparse, hashlib, json, os, re, shlex, subprocess
from pathlib import Path

parser = argparse.ArgumentParser(description='Deploy the verified Acquire image into the existing main Compose stack.')
parser.add_argument('--target', required=True)
parser.add_argument('--identity')
parser.add_argument('--root', default='/root/docker/main')
parser.add_argument('--image', default='acquire:0.3.0')
args = parser.parse_args()
if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_./:-]*', args.image):
    raise SystemExit('Invalid image tag')
root = Path(__file__).resolve().parents[1]
ssh = ['ssh', '-o', 'IdentitiesOnly=yes']
if args.identity:
    ssh += ['-i', str(Path(args.identity).expanduser())]
ssh += [args.target]

# The image must contain the exact source files we are about to deploy.
files = [root / 'package.json'] + sorted((root / 'server').glob('*.mjs')) + sorted((root / 'public').glob('*'))
files += sorted(p for p in (root / 'demo').rglob('*') if p.is_file() and '.hallmark' not in p.parts)
files = sorted(p for p in files if p.is_file())
expected = {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
actual_lines = subprocess.check_output(['docker', 'run', '--rm', '--entrypoint', 'sha256sum', args.image, *['/app/' + name for name in expected]], text=True).splitlines()
actual = {line.split(None, 1)[1].removeprefix('/app/'): line.split()[0] for line in actual_lines}
if expected != actual:
    raise SystemExit('Image source differs from the current checkout; rebuild before deploying.')
source_hash = hashlib.sha256(json.dumps(expected, sort_keys=True).encode()).hexdigest()
release_image = 'acquire:' + source_hash[:12]
subprocess.run(['docker', 'tag', args.image, release_image], check=True)

local = root / '.local'
local.mkdir(mode=0o700, exist_ok=True)
access_file = local / 'access.json'
access = {'url': 'https://acquire.omnibbfb.top', 'mode': 'page-code', 'code': 'acquire'}
access_file.write_text(json.dumps(access, ensure_ascii=False, indent=2) + '\n')
access_file.chmod(0o600)
fragment = (root / 'deploy/compose.acquire.yml').read_text().replace('image: acquire:0.3.0', 'image: ' + release_image).split('services:\n', 1)[1]
payload = {'root': args.root, 'fragment': fragment, 'nginx': (root / 'deploy/acquire.conf').read_text(), 'image': release_image}
print('Uploading verified image', release_image, flush=True)
save = subprocess.Popen(['docker', 'save', release_image], stdout=subprocess.PIPE)
compress = subprocess.Popen(['gzip', '-1'], stdin=save.stdout, stdout=subprocess.PIPE)
save.stdout.close()
try:
    load = subprocess.run(ssh + ['gzip -d | docker load'], stdin=compress.stdout, check=True, text=True)
finally:
    compress.stdout.close()
if compress.wait() or save.wait():
    raise SystemExit('Image upload did not complete')

remote = r"""
import datetime, json, os, pathlib, re, shutil, subprocess, sys, time
p=json.load(sys.stdin)
root=pathlib.Path(p['root']).expanduser()
compose=root/'docker-compose.yml'
original=compose.read_text()
if re.search(r'^  acquire:',original,re.M):raise SystemExit('Acquire service already exists; inspect before updating it.')
conf=root/'nginx/conf/zz-acquire.conf'
if conf.exists():raise SystemExit('Acquire Nginx files already exist; inspect before replacing them.')
if not re.search(r'^services:\s*$',original,re.M):raise SystemExit('Expected services block missing')
backup=root/'archive'/('acquire-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f'))
backup.mkdir(parents=True)
shutil.copy2(compose,backup/'docker-compose.yml')
ignore=root/'.gitignore'
ignore_original=ignore.read_bytes() if ignore.exists() else None
if ignore.exists():shutil.copy2(ignore,backup/'.gitignore')
def run(command):
 result=subprocess.run(command,cwd=root,capture_output=True,text=True)
 if result.returncode:raise RuntimeError(result.stderr.strip() or result.stdout.strip() or command[0])
 return result.stdout.strip()
base=['docker','compose','-f',str(compose)]
started=False
try:
 data=root/'acquire/data'
 data.mkdir(parents=True,exist_ok=True,mode=0o700)
 os.chown(data,1000,1000)
 os.chmod(data,0o700)
 updated=re.sub(r'^services:\s*$',lambda m:m.group(0)+'\n'+p['fragment'].rstrip(),original,count=1,flags=re.M)
 compose.write_text(updated)
 conf.write_text(p['nginx'])
 additions=['/acquire/data/','/nginx/conf/acquire.htpasswd']
 old=ignore_original.decode() if ignore_original else ''
 ignore.write_text(old.rstrip()+'\n'+'\n'.join(s for s in additions if s not in old.splitlines())+'\n')
 run(base+['config','--quiet'])
 run(['docker','exec','nginx','nginx','-t'])
 run(base+['up','-d','--no-deps','acquire'])
 started=True
 container=run(base+['ps','-q','acquire'])
 healthy=False
 for attempt in range(30):
  probe=subprocess.run(['docker','exec',container,'node','-e',"fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"],capture_output=True,text=True,timeout=8)
  if probe.returncode==0:healthy=True;break
  time.sleep(1)
 if not healthy:raise RuntimeError('Acquire did not become healthy')
 run(['docker','exec','nginx','nginx','-t'])
 run(['docker','exec','nginx','nginx','-s','reload'])
 print(json.dumps({'ok':True,'backup':str(backup),'image':p['image'],'container':container,'root':str(root)},ensure_ascii=False))
except Exception:
 if started:
  subprocess.run(base+['stop','acquire'],cwd=root,capture_output=True)
  subprocess.run(base+['rm','-f','acquire'],cwd=root,capture_output=True)
 shutil.copy2(backup/'docker-compose.yml',compose)
 for path in [conf]:
  if path.exists():path.unlink()
 if ignore_original is not None:ignore.write_bytes(ignore_original)
 elif ignore.exists():ignore.unlink()
 subprocess.run(['docker','exec','nginx','nginx','-s','reload'],capture_output=True)
 raise
"""
result = subprocess.run(ssh + ['python3 -c ' + shlex.quote(remote)], input=json.dumps(payload), text=True, capture_output=True)
if result.returncode:
    raise SystemExit(result.stderr.strip() or result.stdout.strip() or 'Remote deployment failed')
release = json.loads(result.stdout)
release['sourceHash'] = source_hash
release['localImageId'] = subprocess.check_output(['docker', 'image', 'inspect', release_image, '--format', '{{.Id}}'], text=True).strip()
(local / 'release.json').write_text(json.dumps(release, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(release, ensure_ascii=False, indent=2))
print('Single-field entry code configuration saved to .local/access.json.')
