const assert = require('node:assert/strict');
const http = require('node:http');
const {spawn} = require('node:child_process');
const {mkdtempSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');

const dir = mkdtempSync(join(tmpdir(), 'mycost-classify-'));
let answer = {suggestions:[]};
let sent;
const provider = http.createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  sent = JSON.parse(Buffer.concat(chunks).toString());
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify({choices:[{message:{content:JSON.stringify(answer)}}]}));
});
async function call(path, method = 'GET', data) {
  return fetch('http://127.0.0.1:18766/api/' + path, {
    method, headers:{Origin:'https://mycost.qirin.love','Content-Type':'application/json'},
    body:data && JSON.stringify(data)
  });
}
(async () => {
  await new Promise(resolve => provider.listen(18767, '127.0.0.1', resolve));
  const child = spawn(process.execPath, ['server.cjs'], {cwd:join(__dirname, '..'), env:{...process.env,
    NODE_ENV:'test', DATABASE:join(dir,'ledger.sqlite'), CLASSIFY_API_URL:'http://127.0.0.1:18767/chat',
    CLASSIFY_API_KEY:'test-only', CLASSIFY_MODEL:'mock'
  }, stdio:'ignore'});
  try {
    for (let i=0; i<50; i++) {
      try { if ((await call('classify/status')).ok) break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal((await (await call('classify/status')).json()).enabled, true);
    const items = [{type:'支出',note:'美团外卖 · 鸡腿饭'}, {type:'支出',note:'未知商户'}, {type:'收入',note:'工资'}];
    answer = {suggestions:[{index:0,category:'餐饮'}, {index:1,category:'工资'}, {index:2,category:'工资'}, {index:7,category:'购物'}]};
    const result = await call('classify','POST',{items});
    assert.equal(result.status, 200);
    assert.deepEqual((await result.json()).categories, ['餐饮',null,'工资']);
    assert.deepEqual(JSON.parse(sent.messages[1].content), items.map((item,index) => ({index,...item})));
    assert.equal((await call('classify','POST',{items:[{type:'支出',note:'x',amount:100}]})).status, 400);
    answer = {unexpected:'content'};
    assert.equal((await call('classify','POST',{items})).status, 502);
    console.log('PASS model classification, invalid labels, minimal payload, malformed response');
  } finally {
    child.kill();
    await new Promise(resolve => child.once('exit', resolve));
    provider.close(); rmSync(dir,{recursive:true,force:true});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
