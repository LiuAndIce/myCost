import http.cookies
import json
import secrets
import subprocess
import sys
import uuid

base = sys.argv[1]
origin = 'https://mycost.qirin.love'
prefix = 'qa-' + uuid.uuid4().hex
emails = [prefix + suffix + '@example.invalid' for suffix in ('-a', '-b')]
password = secrets.token_urlsafe(32)


def request(path, expected, token='', data=None, method='GET'):
    args = ['curl', '--silent', '--show-error', '--max-time', '35', '--include', '--noproxy', '*', '-X', method,
            '-H', 'Origin: ' + origin, '-H', 'Content-Type: application/json', '-H', 'Expect:']
    if token:
        args += ['-H', 'Cookie: ' + token]
    if data is not None:
        args += ['--data-binary', '@-']
    raw = subprocess.check_output(args + [base + '/api/' + path], input=json.dumps(data).encode() if data is not None else None)
    headers, payload = raw.decode().split('\r\n\r\n', 1)
    assert int(headers.split()[1]) == expected, (path, headers.splitlines()[0])
    cookies = http.cookies.SimpleCookie()
    for line in headers.splitlines():
        if line.lower().startswith('set-cookie:') and '__Host-mycost=' in line:
            cookies.load(line.split(':', 1)[1].strip())
    return json.loads(payload), cookies['__Host-mycost'].OutputString().split(';')[0] if cookies else ''


try:
    request('ledger', 401)
    accounts = []
    for email in emails:
        _, token = request('register', 200, data={'email': email, 'password': password}, method='POST')
        ledger, _ = request('ledger', 200, token)
        assert ledger['email'] == email and ledger['entries'] == []
        accounts.append((token, ledger['revision']))
    first, second = accounts
    record = dict(id='qa-entry', date='2026-12-04', type='支出', category='餐饮', amount=12.34, source='手工记录', note='隔离验收')
    request('ledger', 200, first[0], {'entries': [record], 'revision': first[1]}, 'PUT')
    assert request('ledger', 200, second[0])[0]['entries'] == []
    request('ledger', 409, first[0], {'entries': [], 'revision': first[1]}, 'PUT')
    request('logout', 200, first[0], {}, 'POST')
    request('ledger', 401, first[0])
    request('login', 401, data={'email': emails[0], 'password': 'incorrect-password'}, method='POST')
    _, fresh = request('login', 200, data={'email': emails[0], 'password': password}, method='POST')
    ledger, _ = request('ledger', 200, fresh)
    assert ledger['entries'] == [record]
    request('ledger', 200, fresh, {'entries': [], 'revision': ledger['revision']}, 'PUT')
    print('PASS: registration, two-account isolation, write conflict, logout, login, persistence and delete', flush=True)
finally:
    cleanup = "const db=new(require('node:sqlite').DatabaseSync)('/data/ledger.sqlite');db.exec('PRAGMA foreign_keys=ON');db.prepare('DELETE FROM users WHERE email IN (?,?)').run(...process.argv.slice(1));"
    subprocess.run(['docker', 'exec', 'mycost-api', 'node', '-e', cleanup] + emails, check=True)
