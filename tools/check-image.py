import json, subprocess, sys, time, urllib.request, urllib.error

def docker(*args):
    return subprocess.check_output(['docker', *args], text=True).strip()
image = sys.argv[1] if len(sys.argv) > 1 else 'acquire:0.3.0'
container = docker('run', '--detach', '--rm', '--publish', '127.0.0.1::3000', image)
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
    rooms = {}
    for game in ['acquire', 'survive', 'corleone']:
        payload = json.dumps({'name': '镜像验证-' + game, 'gameType': game}).encode()
        request = urllib.request.Request(base + '/api/rooms', data=payload, headers={'Content-Type': 'application/json', 'Cookie': cookie})
        with urllib.request.urlopen(request) as response:
            room = json.load(response)['room']
            assert room['gameType'] == game
            rooms[game] = room['id']
    for route, marker in [('/', b'choose-corleone'), ('/acquire', b'identity-form'), ('/survive', b'island-board'),
                          ('/island/app.js', b'layoutFor'), ('/island/geometry.js', b'rescue-'),
                          ('/corleone', b'room-name'), ('/corleone/room.js', b'renderGame')]:
        with urllib.request.urlopen(base + route) as response:
            assert marker in response.read(), route + ' missing from image'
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
    for game, room_id in rooms.items():
        request = urllib.request.Request(base + '/api/rooms/' + room_id, headers={'Cookie': cookie})
        with urllib.request.urlopen(request) as response:
            assert json.load(response)['room']['gameType'] == game
    print('PASS production image routes and assets, non-root runtime, and typed rooms/identity across restart')
finally:
    subprocess.run(['docker', 'rm', '--force', '--volumes', container], check=True, stdout=subprocess.DEVNULL)
