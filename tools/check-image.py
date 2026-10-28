import json, subprocess, time, urllib.request, urllib.error

def docker(*args):
    return subprocess.check_output(['docker', *args], text=True).strip()
container = docker('run', '--detach', '--rm', '--publish', '127.0.0.1::3000', 'acquire:0.2.0')
try:
    port = docker('port', container, '3000/tcp').split(':')[-1]
    base = 'http://127.0.0.1:' + port
    for attempt in range(40):
        try:
            with urllib.request.urlopen(base + '/healthz', timeout=2) as response:
                assert json.load(response)['ok']
            break
        except (OSError, urllib.error.URLError):
            time.sleep(0.25)
    else:
        raise RuntimeError('Container health check did not become ready')
    assert docker('exec', container, 'id', '-u') == '1000'
    payload = json.dumps({'username': 'image_test', 'nickname': '镜像验证', 'password': 'image-test-password'}).encode()
    request = urllib.request.Request(base + '/api/register', data=payload, headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(request) as response:
        assert json.load(response)['user']['username'] == 'image_test'
        cookie = response.headers['Set-Cookie'].split(';')[0]
    docker('restart', container)
    port = docker('port', container, '3000/tcp').split(':')[-1]
    base = 'http://127.0.0.1:' + port
    last_error = None
    for attempt in range(40):
        try:
            request = urllib.request.Request(base + '/api/me', headers={'Cookie': cookie})
            with urllib.request.urlopen(request, timeout=2) as response:
                assert json.load(response)['user']['username'] == 'image_test'
            break
        except (OSError, urllib.error.URLError) as error:
            last_error = error
            time.sleep(0.25)
    else:
        raise RuntimeError('Identity did not recover after restart: ' + str(last_error))
    print('PASS production image health, non-root runtime, registration and identity persistence across container restart')
finally:
    subprocess.run(['docker', 'rm', '--force', '--volumes', container], check=True, stdout=subprocess.DEVNULL)
