"""Publish a locally verified image to the existing production Compose service."""
import argparse
import hashlib
import json
from pathlib import Path
import shlex
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument('--target', required=True)
parser.add_argument('--identity', required=True)
parser.add_argument('--image', default='acquire:check')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
ssh = ['ssh', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-i', str(Path(args.identity).expanduser()), args.target]
files = [root / 'package.json'] + [p for folder in ['server', 'public', 'demo'] for p in (root / folder).rglob('*') if p.is_file() and '.hallmark' not in p.parts]
expected = {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(files)}
lines = subprocess.check_output(['docker', 'run', '--rm', '--entrypoint', 'sha256sum', args.image, *['/app/' + p for p in expected]], text=True).splitlines()
actual = {line.split(None, 1)[1].removeprefix('/app/'): line.split()[0] for line in lines}
if actual != expected:
    raise SystemExit('Image differs from checkout; rebuild and verify first')
source_hash = hashlib.sha256(json.dumps(expected, sort_keys=True).encode()).hexdigest()
image = 'board-games:' + source_hash[:12]
subprocess.run(['docker', 'tag', args.image, image], check=True)
print('Uploading verified image ' + image, flush=True)
save = subprocess.Popen(['docker', 'save', image], stdout=subprocess.PIPE)
compress = subprocess.Popen(['gzip', '-1'], stdin=save.stdout, stdout=subprocess.PIPE)
save.stdout.close()
try:
    subprocess.run(ssh + ['gzip -d | docker load'], stdin=compress.stdout, check=True)
finally:
    compress.stdout.close()
if compress.wait() or save.wait():
    raise SystemExit('Image upload failed')
remote_script = '/root/docker/main/acquire/deploy/remote-release.py'
install = 'import json,pathlib,sys; p=pathlib.Path(' + repr(remote_script) + '); p.parent.mkdir(parents=True,exist_ok=True,mode=0o700); p.write_text(json.load(sys.stdin)["source"]); p.chmod(0o700)'
subprocess.run(ssh + ['python3 -c ' + shlex.quote(install)], input=json.dumps({'source': (root / 'deploy/remote-release.py').read_text()}), text=True, check=True)
payload = {'image': image, 'nginx': (root / 'deploy/acquire.conf').read_text()}
result = subprocess.run(ssh + ['python3 ' + shlex.quote(remote_script)], input=json.dumps(payload), text=True, capture_output=True)
if result.returncode:
    raise SystemExit(result.stderr.strip() or 'Remote release failed')
release = json.loads(result.stdout)
release['sourceHash'] = source_hash
release['localImageId'] = subprocess.check_output(['docker', 'image', 'inspect', image, '--format', '{{.Id}}'], text=True).strip()
local = root / '.local'
local.mkdir(exist_ok=True, mode=0o700)
(local / 'release.json').write_text(json.dumps(release, ensure_ascii=False, indent=2) + '\n')
(local / 'source-manifest.json').write_text(json.dumps(expected, indent=2) + '\n')
access = local / 'access.json'
config = json.loads(access.read_text()) if access.exists() else {'mode': 'page-code', 'code': 'acquire'}
config['url'] = 'https://bg.omnibbfb.top'
access.write_text(json.dumps(config, indent=2) + '\n')
access.chmod(0o600)
print(json.dumps(release, ensure_ascii=False, indent=2))
