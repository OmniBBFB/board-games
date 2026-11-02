"""Run on the production host; CI's forced SSH command permits only deploy.

Input is JSON on stdin. Registry credentials are used only in a temporary Docker
config; never log input, environment, Compose output or login output.
"""
import datetime
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time

REGISTRY_IMAGE = 'ghcr.io/omnibbfb/board-games'


def valid_image(image, ci):
    pattern = re.escape(REGISTRY_IMAGE) + r'@sha256:[a-f0-9]{64}' if ci else r'board-games:[a-f0-9]{12}'
    return isinstance(image, str) and re.fullmatch(pattern, image) is not None


def update_compose(original, image):
    lines = original.splitlines(keepends=True)
    start = next((i for i, s in enumerate(lines) if re.fullmatch(r'  acquire:\s*', s)), None)
    if start is None:
        raise ValueError('Existing acquire service is required')
    end = next((i for i in range(start + 1, len(lines)) if re.match(r'^(?:\S|  \S)', lines[i]) and not lines[i].lstrip().startswith('#')), len(lines))
    block = ''.join(lines[start:end])
    for pattern in [r'^    image:', r'^      PUBLIC_URL:']:
        if len(re.findall(pattern, block, re.M)) != 1:
            raise ValueError('Expected one image and PUBLIC_URL mapping')
    block = re.sub(r'^    image:[^\n]*', '    image: ' + image, block, count=1, flags=re.M)
    block = re.sub(r'^      PUBLIC_URL:[^\n]*', '      PUBLIC_URL: https://bg.omnibbfb.top', block, count=1, flags=re.M)
    return ''.join(lines[:start]) + block + ''.join(lines[end:])


def run(command, *, cwd=None, input=None, timeout=180):
    result = subprocess.run(command, cwd=cwd, input=input, capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        # Docker login / Compose output may contain credentials; report the
        # operation only. The caller can inspect host logs if it fails.
        raise RuntimeError('Command failed: ' + ' '.join(command[:3]))
    return result.stdout.strip()


def snapshot(database, destination):
    with sqlite3.connect('file:' + str(database) + '?mode=ro', uri=True) as source:
        with sqlite3.connect(destination) as target:
            source.backup(target)
            # A portable snapshot must not need WAL/SHM files next to it when
            # the new image audits it through a read-only file mount.
            target.execute('PRAGMA journal_mode=DELETE')
    destination.chmod(0o600)


def main():
    ci = '--ci' in sys.argv
    if ci and os.environ.get('SSH_ORIGINAL_COMMAND') != 'deploy':
        raise SystemExit('Only the deploy command is permitted')
    payload = json.loads(sys.stdin.read(32768))
    image = payload['image']
    if not valid_image(image, ci):
        raise SystemExit('Expected this game repository and an immutable release identifier')
    root = Path('/root/docker/main')
    deploy_dir = root / 'acquire/deploy'
    deploy_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (deploy_dir / 'release.lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if ci:
            token = payload.pop('registryToken')
            actor = payload.pop('actor')
            if not re.fullmatch(r'[A-Za-z0-9-]+(?:\[bot\])?', actor):
                raise SystemExit('Invalid registry identity')
            with tempfile.TemporaryDirectory(prefix='bg-registry-') as directory:
                run(['docker', '--config', directory, 'login', 'ghcr.io', '--username', actor, '--password-stdin'], input=token)
                run(['docker', '--config', directory, 'pull', image], timeout=600)
            del token
        compose = root / 'docker-compose.yml'
        nginx = root / 'nginx/conf/acquire.conf'
        original = compose.read_text()
        old_nginx = nginx.read_text()
        updated = update_compose(original, image)
        new_nginx = payload.get('nginx', old_nginx) if not ci else old_nginx
        backup = root / 'archive' / ('bg-' + datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f'))
        backup.mkdir(parents=True, mode=0o700)
        shutil.copy2(compose, backup / 'docker-compose.yml')
        shutil.copy2(nginx, backup / 'acquire.conf')
        database = root / 'acquire/data/acquire.sqlite'
        snapshot(database, backup / 'acquire.sqlite')
        audit = """
import {DatabaseSync} from 'node:sqlite';
import {replay} from './server/games.mjs';
const db=new DatabaseSync('/backup.sqlite',{readOnly:true});
if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Database integrity failed');
const rooms=db.prepare('SELECT id FROM rooms').all();
for(const {id} of rooms)replay(db.prepare('SELECT type,payload FROM events WHERE room_id=? ORDER BY sequence').all(id).map(e=>({type:e.type,payload:JSON.parse(e.payload)})));
console.log(JSON.stringify({roomsReplayed:rooms.length,users:db.prepare('SELECT count(*) n FROM users').get().n}));
db.close();
"""
        counts = json.loads(run(['docker', 'run', '--rm', '--network', 'none', '--user', '0', '--read-only', '--mount', 'type=bind,src=' + str(backup / 'acquire.sqlite') + ',dst=/backup.sqlite,readonly', '--entrypoint', 'node', image, '--input-type=module', '-e', audit]))
        base = ['docker', 'compose', '-f', str(compose)]
        started = False
        try:
            compose.write_text(updated)
            nginx.write_text(new_nginx)
            run(base + ['config', '--quiet'], cwd=root)
            run(['docker', 'exec', 'nginx', 'nginx', '-t'])
            run(base + ['up', '-d', '--no-deps', 'acquire'], cwd=root)
            started = True
            container = run(base + ['ps', '-q', 'acquire'], cwd=root)
            probe = "fetch('http://127.0.0.1:3000/healthz').then(async r=>{if(!r.ok||!(await r.json()).ok)process.exit(1)}).catch(()=>process.exit(1))"
            for attempt in range(40):
                result = subprocess.run(['docker', 'exec', container, 'node', '-e', probe], capture_output=True, timeout=8)
                if result.returncode == 0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError('Game did not become healthy')
            run(['docker', 'exec', 'nginx', 'nginx', '-t'])
            run(['docker', 'exec', 'nginx', 'nginx', '-s', 'reload'])
            release = {'ok': True, 'image': image, 'backup': str(backup), 'container': container, 'root': str(root), **counts}
            (deploy_dir / 'release.json').write_text(json.dumps(release, indent=2) + '\n')
            print(json.dumps(release))
        except Exception:
            compose.write_text(original)
            nginx.write_text(old_nginx)
            # Keep every new event. Never restore the snapshot over live data.
            # The original single-game image cannot replay new island events.
            with sqlite3.connect('file:' + str(database) + '?mode=ro', uri=True) as db:
                mixed = db.execute("SELECT 1 FROM events WHERE type LIKE 'Island%' LIMIT 1").fetchone()
            old_image = json.loads(run(base + ['config', '--format', 'json'], cwd=root))['services']['acquire']['image']
            if started and mixed and old_image.startswith('acquire:'):
                run(base + ['stop', 'acquire'], cwd=root)
                raise RuntimeError('Rollback needs a multi-game image; data preserved') from None
            if started:
                run(base + ['up', '-d', '--no-deps', 'acquire'], cwd=root)
            run(['docker', 'exec', 'nginx', 'nginx', '-s', 'reload'])
            raise


if __name__ == '__main__':
    main()
