const http = require('node:http');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');

process.umask(0o077);
const db = new DatabaseSync(process.env.DATABASE || '/data/ledger.sqlite');
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, revision TEXT NOT NULL, entries TEXT NOT NULL DEFAULT '[]');
  CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);`);
const origin = 'https://mycost.qirin.love';
const sessionAge = 7 * 24 * 3600;
const cookieName = '__Host-mycost';
const cookie = (value, age) => `${cookieName}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const derive = promisify(crypto.scrypt);
const limits = new Map();
let hashing = 0;
function limit(key, max) {
  const now = Date.now();
  let bucket = limits.get(key);
  if (!bucket || bucket.until <= now) { bucket = {count: 0, until: now + 600000}; limits.set(key, bucket); }
  if (++bucket.count > max) fail(429, '尝试过于频繁，请稍后再试。');
}
setInterval(() => {
  for (const [key, bucket] of limits) if (bucket.until <= Date.now()) limits.delete(key);
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
}, 600000).unref();
function fail(status, message) { throw Object.assign(new Error(message), {status}); }
function reply(response, status, data, headers = {}) {
  response.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', 'Vary': 'Cookie', ...headers});
  response.end(JSON.stringify(data));
}
async function body(request, max) {
  if (request.headers.origin !== origin) fail(403, '请求来源无效。');
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') fail(415, '请求格式无效。');
  let length = 0;
  const chunks = [];
  for await (const chunk of request) {
    length += chunk.length;
    if (length > max) fail(413, '数据过大。');
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks)); } catch { fail(400, '请求格式无效。'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, '请求格式无效。');
  return data;
}
const categories = new Map([
  ['收入', ['工资','日薪/劳务','兼职','奖金','报销','礼金','退款','投资理财','其他收入-未分类','其他收入']],
  ['支出', ['餐饮','交通','购物','居住','水电燃气','通讯网费','学习','医疗健康','娱乐休闲','人情往来','旅行出行','数码家电','运动健身','保险税费','宠物','其他-未分类','娱乐','其他']]
]);
function validEntry(entry) {
  if (!entry || typeof entry !== 'object' || Object.keys(entry).length !== 7) return false;
  const {id, date, amount, type, category, source, note} = entry;
  const time = typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) ? Date.parse(date) : NaN;
  return typeof id === 'string' && id.length > 0 && id.length <= 100 && Number.isFinite(time) && new Date(time).toISOString().startsWith(date) &&
    Number.isFinite(amount) && amount >= 0.01 && amount <= 9999999.99 && Math.round(amount * 100) / 100 === amount &&
    categories.get(type)?.includes(category) && ['手工记录','微信','支付宝'].includes(source) && typeof note === 'string' && note.length <= 100;
}
async function route(request, response) {
  const path = request.url;
  const token = (request.headers.cookie || '').split(/;\s*/).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const key = digest(token || '');
  if (request.method === 'POST' && ['/api/register','/api/login'].includes(path)) {
    const {email: rawEmail, password} = await body(request, 2048);
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length < 10 || password.length > 128) fail(400, '请输入有效邮箱和 10 至 128 位密码。');
    limit('global', 600);
    limit('email:' + email, 24);
    if (hashing >= 3) fail(429, '服务繁忙，请稍后再试。');
    const existing = db.prepare('SELECT id,salt,hash FROM users WHERE email=?').get(email);
    const salt = path === '/api/login' && existing ? existing.salt : crypto.randomBytes(16).toString('hex');
    let hash;
    hashing++;
    try { hash = await derive(password, salt, 64, {N:32768, r:8, p:1, maxmem:64*1024*1024}); } finally { hashing--; }
    let owner;
    if (path === '/api/register') {
      const result = db.prepare('INSERT INTO users(email,salt,hash,revision) VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING').run(email, salt, hash.toString('hex'), crypto.randomUUID());
      if (!result.changes) fail(409, '无法使用这个邮箱注册，请尝试登录。');
      owner = result.lastInsertRowid;
    } else {
      if (!existing || !crypto.timingSafeEqual(hash, Buffer.from(existing.hash,'hex'))) fail(401, '邮箱或密码不正确。');
      owner = existing.id;
    }
    const fresh = crypto.randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE digest=?').run(key);
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(fresh), owner, Date.now() + sessionAge * 1000);
    return reply(response, 200, {email}, {'Set-Cookie': cookie(fresh,sessionAge)});
  }
  const session = db.prepare('SELECT owner FROM sessions WHERE digest=? AND expires>?').get(key, Date.now());
  if (!session) fail(401, '请先登录。');
  if (request.method === 'POST' && path === '/api/logout') {
    await body(request, 1024);
    db.prepare('DELETE FROM sessions WHERE digest=?').run(key);
    return reply(response, 200, {}, {'Set-Cookie':cookie('',0)});
  }
  if (path === '/api/ledger' && request.method === 'GET') {
    const {email, revision, entries} = db.prepare('SELECT email,revision,entries FROM users WHERE id=?').get(session.owner);
    return reply(response, 200, {email, revision, entries:JSON.parse(entries)});
  }
  if (path === '/api/ledger' && request.method === 'PUT') {
    const {entries, revision} = await body(request, 8*1024*1024);
    if (typeof revision !== 'string' || !Array.isArray(entries) || entries.length > 10000 || !entries.every(validEntry) || new Set(entries.map(entry=>entry.id)).size !== entries.length) fail(400, '账目格式不正确或超过一万笔。');
    const next = crypto.randomUUID();
    const result = db.prepare('UPDATE users SET entries=?,revision=? WHERE id=? AND revision=? AND EXISTS (SELECT 1 FROM sessions WHERE digest=? AND expires>?)').run(JSON.stringify(entries), next, session.owner, revision, key, Date.now());
    if (!result.changes) fail(409, '账本已在其他页面更新，请刷新后重试。');
    return reply(response, 200, {revision:next});
  }
  fail(404, '不存在的接口。');
}
http.createServer({requestTimeout:30000}, (request,response) => route(request,response).catch(error => {
  if (!error.status) console.error('Request failed:', error.code || error.name);
  reply(response, error.status || 500, {error:error.status ? error.message : '暂时无法保存或读取，请稍后再试。'});
})).listen(18766, '127.0.0.1');
