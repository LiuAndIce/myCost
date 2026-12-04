const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const script = fs.readFileSync(require.resolve('./app.js'), 'utf8');

async function openTab(storage = new Map()) {
  const nodes = new Map();
  function node(key) {
    if (!nodes.has(key)) nodes.set(key, {value: '', style: {}, dataset: {}, events: {}, elements: {}, append() {}, replaceChildren() {}, setAttribute() {}, reset() {}, close() {}, classList: {toggle() {}}, addEventListener(name, listener) { this.events[name] = listener; }});
    return nodes.get(key);
  }
  const calls = [];
  const context = {
    document: {querySelector: node, querySelectorAll: () => [], createElement: () => node(Symbol())},
    window: {addEventListener() {}}, location: {reload() {}}, confirm: () => true,
    crypto: require('node:crypto'), setTimeout: () => 0, clearTimeout() {},
    sessionStorage: {getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key)},
    fetch: async (path, options) => { calls.push([path, options.method]); return {ok:false, status:401, json: async () => ({})}; },
  };
  vm.runInNewContext(script, context);
  await new Promise(resolve => setImmediate(resolve));
  return {node, calls, read: expression => vm.runInNewContext(expression, context)};
}

(async () => {
  const storage = new Map();
  const first = await openTab(storage);
  assert.equal(first.node('#auth-guest').disabled, false);
  first.node('#auth-guest').events.click();
  assert.equal(first.node('.shell').hidden, false);
  const fields = {id:'', type:'支出', amount:'12.34', category:'餐饮', date:'2026-12-04', source:'手工记录', note:'guest check'};
  first.node('#entry-form').elements = Object.fromEntries(Object.entries(fields).map(([key,value]) => [key,{value}]));
  await first.node('#entry-form').events.submit({preventDefault() {}});
  assert.deepEqual(first.calls, [['/api/ledger', 'GET']]);
  const refreshed = await openTab(storage);
  assert.equal(refreshed.read('entries[0].amount'), 12.34);
  const second = await openTab();
  second.node('#auth-guest').events.click();
  assert.equal(second.read('entries.length'), 0);
  await refreshed.node('#logout').events.click();
  assert.equal(storage.size, 0);
  assert.deepEqual(refreshed.calls, []);
  assert.equal((await openTab(storage)).read('guest'), false);
  console.log('PASS: guest entry, save, refresh, isolation, logout, no account writes');
})().catch(error => { console.error(error); process.exitCode = 1; });
