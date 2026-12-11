const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');

let cookie = '';
async function request(path, method = 'GET', payload) {
  const response = await fetch('http://127.0.0.1:18766/api/' + path, {
    method,
    headers: {Origin: 'https://mycost.qirin.love', 'Content-Type': 'application/json', Cookie: cookie},
    body: payload ? JSON.stringify(payload) : undefined
  });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
  return result;
}
(async () => {
  await request('register', 'POST', {email: `upgrade-smoke-${randomUUID()}@example.invalid`, password: 'test-only-passphrase'});
  const ledger = await request('ledger');
  const entries = [
    {id: 'test-expense', date: '2026-12-11', type: '支出', category: '医疗健康', amount: 24.5, source: '手工记录', note: '测试'},
    {id: 'test-income', date: '2026-12-11', type: '收入', category: '日薪/劳务', amount: 180, source: '手工记录', note: '测试'}
  ];
  await request('ledger', 'PUT', {revision: ledger.revision, entries});
  assert.deepEqual((await request('ledger')).entries, entries);
  console.log('PASS isolated account API accepts and reads new categories');
})().catch(error => { console.error(error); process.exitCode = 1; });
