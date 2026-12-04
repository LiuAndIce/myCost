"use strict";

const CATEGORIES = { "支出": ["餐饮", "交通", "购物", "学习", "居住", "娱乐", "其他"], "收入": ["工资", "兼职", "礼金", "退款", "其他收入"] };
const $ = (selector) => document.querySelector(selector);
const money = (amount) => `¥${amount.toFixed(2)}`;

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00`);
  return !Number.isNaN(d.getTime()) && localParts(d) === value;
}
function localParts(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function validEntry(e) {
  return e && typeof e.id === "string" && e.id.length > 0 && e.id.length <= 100 && validDate(e.date) &&
    Object.hasOwn(CATEGORIES, e.type) && CATEGORIES[e.type].includes(e.category) &&
    Number.isFinite(e.amount) && e.amount >= 0.01 && e.amount <= 9999999.99 && Math.round(e.amount * 100) / 100 === e.amount &&
    ["手工记录", "微信", "支付宝"].includes(e.source) && typeof e.note === "string" && e.note.length <= 100;
}
let entries = [];
let revision;
let saving = false;
let registering = false;
const guestKey = 'mycost.guest.tab.v1';
let guest = false;
const accountChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('mycost-session') : null;
accountChannel?.addEventListener('message', () => { if (!guest) location.reload(); });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
async function api(path, method = 'GET', data) {
  const response = await fetch('/api/' + path, {method, cache:'no-store', credentials:'same-origin', headers:data ? {'Content-Type':'application/json'} : {}, body:data ? JSON.stringify(data) : undefined});
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || '请求失败，请稍后再试。'), {status:response.status});
  return result;
}
async function loadAccount() {
  let saved;
  try { saved = sessionStorage.getItem(guestKey); } catch { saved = null; }
  if (saved !== null) {
    try {
      const list = JSON.parse(saved);
      if (!Array.isArray(list) || list.length > 10000 || !list.every(validEntry)) throw new Error();
      enterGuest(list);
      return;
    } catch { $('#auth-status').textContent = '无法读取临时账本。再次选择游客登录将从空账本开始。'; }
  }
  try {
    const ledger = await api('ledger');
    entries = ledger.entries; revision = ledger.revision;
    $('#account-email').textContent = ledger.email;
    render(); $('#auth').hidden = true; $('.shell').hidden = false;
  } catch (error) {
    if (error.status !== 401) $('#auth-status').textContent = '暂时无法读取账本，请刷新重试。';
    $('#auth-guest').disabled = false;
  }
}
function enterGuest(list) {
  guest = true; entries = list;
  $('#account-email').textContent = '游客 · 临时账本';
  $('#storage-note').textContent = '账目仅暂存在当前标签页。需要保留时，请在退出前导出 CSV。';
  $('#logout').textContent = '退出游客模式';
  render(); $('#auth').hidden = true; $('.shell').hidden = false;
}
$('#auth-guest').addEventListener('click', () => {
  try { sessionStorage.setItem(guestKey, '[]'); }
  catch { $('#auth-status').textContent = '浏览器未允许临时存储，无法进入游客模式。'; return; }
  $('#auth-form').reset(); enterGuest([]);
});
$('#auth-switch').addEventListener('click', () => {
  registering = !registering;
  $('#auth-title').textContent = registering ? '注册新账号' : '登录账本';
  $('#auth-submit').textContent = registering ? '注册并登录' : '登录';
  $('#auth-switch').textContent = registering ? '已有账号，去登录' : '注册新账号';
  $('#auth-status').textContent = registering ? '密码须为 10 至 128 位。' : '';
  $('#auth-form').elements.password.autocomplete = registering ? 'new-password' : 'current-password';
});
$('#auth-form').addEventListener('submit', async event => {
  event.preventDefault(); const fields = event.currentTarget.elements;
  $('#auth-submit').disabled = $('#auth-switch').disabled = $('#auth-guest').disabled = true;
  try {
    await api(registering ? 'register' : 'login', 'POST', {email:fields.email.value, password:fields.password.value});
    fields.password.value = ''; try { sessionStorage.removeItem(guestKey); } catch {} accountChannel?.postMessage('changed'); location.reload();
  } catch (error) { $('#auth-status').textContent = error.message; }
  finally { $('#auth-submit').disabled = $('#auth-switch').disabled = $('#auth-guest').disabled = false; }
});
$('#logout').addEventListener('click', async () => {
  if (guest) {
    if (entries.length && !confirm('退出会清空游客账本。需要保留的月份请先导出 CSV。确定退出吗？')) return;
    try { sessionStorage.removeItem(guestKey); }
    catch { announce('清除游客账本失败，请清除此站点的浏览器数据。', true); return; }
    $('.shell').hidden = true; location.reload(); return;
  }
  try { await api('logout', 'POST', {}); }
  catch (error) { if (error.status !== 401) { announce('退出未成功，请重试。', true); return; } }
  $('.shell').hidden = true; accountChannel?.postMessage('changed'); location.reload();
});
let pendingImport = [];
let messageTimer;
const monthPicker = $("#month-picker");
monthPicker.value = localParts(new Date()).slice(0, 7);

function el(tag, className, text) { const n = document.createElement(tag); if (className) n.className = className; if (text !== undefined) n.textContent = text; return n; }
function announce(text, error = false) { const box = $("#message"); box.textContent = text; box.classList.toggle("error", error); box.hidden = false; clearTimeout(messageTimer); messageTimer = setTimeout(() => { box.hidden = true; }, 6000); }
async function persist(next) {
  if (saving) return false;
  saving = true;
  try {
    if (guest) {
      if (next.length > 10000) throw new Error('临时账本最多保存一万笔记录。');
      try { sessionStorage.setItem(guestKey, JSON.stringify(next)); }
      catch { throw new Error('临时存储不可用或空间不足，本次更改未保存。'); }
      entries = next; return true;
    }
    const result = await api('ledger','PUT',{revision,entries:next});
    entries = next; revision = result.revision; return true;
  } catch (error) {
    if (error.status === 401) { location.reload(); return false; }
    alert(error.message || '未能确认保存，请刷新检查。');
    return false;
  } finally { saving = false; }
}
function sumCents(list) { return list.reduce((sum, e) => sum + Math.round(e.amount * 100), 0) / 100; }
function inMonth() { return entries.filter((e) => e.date.slice(0, 7) === monthPicker.value); }

function render() {
  const month = inMonth();
  const income = sumCents(month.filter((e) => e.type === "收入"));
  const expense = sumCents(month.filter((e) => e.type === "支出"));
  const data = [["本月收入", income, "in", `${month.filter((e) => e.type === "收入").length} 笔收入`], ["本月支出", expense, "expense", `${month.filter((e) => e.type === "支出").length} 笔支出`], ["本月结余", Math.round((income - expense) * 100) / 100, "balance", "收入减去支出"]];
  $("#metrics").replaceChildren(...data.map(([label, value, kind, sub]) => { const box = el("div", "metric"); box.append(el("div", "metric-label", label), el("strong", `metric-value ${kind}`, `${value < 0 ? "-" : ""}${money(Math.abs(value))}`), el("div", "metric-sub", sub)); return box; }));
  const search = $("#search").value.trim().toLowerCase(); const filter = $("#type-filter").value;
  const shown = month.filter((e) => (!filter || e.type === filter) && (!search || `${e.category} ${e.note} ${e.source}`.toLowerCase().includes(search))).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  $("#row-count").textContent = `${shown.length} 笔记录`;
  const rows = shown.map((e) => {
    const row = el("tr"); const first = el("td"); first.append(el("div", "desc", e.note || (e.type === "支出" ? "日常支出" : "日常收入")), el("div", "date-small", e.date)); row.append(first, el("td", "", e.category), el("td", "source", e.source), el("td", `amount ${e.type === "支出" ? "out" : "in"}`, `${e.type === "支出" ? "-" : "+"}${money(e.amount)}`));
    const action = el("td"); const button = el("button", "edit", "编辑"); button.type = "button"; button.dataset.id = e.id; button.setAttribute("aria-label", `编辑${e.note || e.category}`); action.append(button); row.append(action); return row;
  });
  if (!rows.length) { const row = el("tr"); const cell = el("td", "empty", "这个月份暂无符合条件的记录。"); cell.colSpan = 5; row.append(cell); rows.push(row); }
  $("#rows").replaceChildren(...rows);
  const groups = Object.entries(month.filter((e) => e.type === "支出").reduce((map, e) => { map[e.category] = (map[e.category] || 0) + Math.round(e.amount * 100); return map; }, {})).sort((a, b) => b[1] - a[1]);
  $("#category-chart").replaceChildren(...(groups.length ? groups.map(([name, cents]) => { const row = el("div", "chart-row"); const line = el("div", "chart-label"); line.append(el("strong", "", name), el("span", "", `${money(cents / 100)} · ${(cents / (expense * 100) * 100).toFixed(0)}%`)); const bar = el("div", "bar"); const fill = el("i"); fill.style.width = `${cents / (expense * 100) * 100}%`; bar.append(fill); row.append(line, bar); return row; }) : [el("div", "chart-empty", "本月暂无支出记录。")]));
}

const form = $("#entry-form");
function setKind(kind, category) { form.elements.type.value = kind; document.querySelectorAll("[data-kind]").forEach((b) => b.classList.toggle("selected", b.dataset.kind === kind)); form.elements.category.replaceChildren(...CATEGORIES[kind].map((name) => { const option = el("option", "", name); option.value = name; return option; })); if (category) form.elements.category.value = category; }
function openEntry(entry) { form.reset(); $("#entry-error").hidden = true; form.elements.id.value = entry?.id || ""; setKind(entry?.type || "支出", entry?.category); form.elements.amount.value = entry?.amount || ""; form.elements.date.value = entry?.date || localParts(new Date()); form.elements.source.value = entry?.source || "手工记录"; form.elements.note.value = entry?.note || ""; $("#entry-title").textContent = entry ? "编辑记录" : "记一笔"; $("#delete-button").hidden = !entry; $("#entry-dialog").showModal(); form.elements.amount.focus(); }
document.querySelectorAll("[data-kind]").forEach((b) => b.addEventListener("click", () => setKind(b.dataset.kind)));
document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => $("#" + b.dataset.close).close()));
$("#add-button").addEventListener("click", () => openEntry());
$("#rows").addEventListener("click", (event) => { const id = event.target.closest("button[data-id]")?.dataset.id; if (id) openEntry(entries.find((e) => e.id === id)); });
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const fields = form.elements;
  const entry = { id: fields.id.value || `manual-${crypto.randomUUID()}`, date: fields.date.value, type: fields.type.value, category: fields.category.value, amount: Number(fields.amount.value), source: fields.source.value, note: fields.note.value.trim() };
  if (!validEntry(entry)) { $("#entry-error").textContent = "请填写有效日期和 0.01 至 9999999.99 元的金额（最多两位小数）。"; $("#entry-error").hidden = false; return; }
  if (!await persist(entries.filter(item => item.id !== entry.id).concat(entry))) return;
  monthPicker.value = entry.date.slice(0, 7); $("#entry-dialog").close(); render(); announce("记录已保存。");
});
$("#delete-button").addEventListener("click", async () => {
  if (!confirm("确定删除这笔记录吗？") || !await persist(entries.filter(item => item.id !== form.elements.id.value))) return;
  $("#entry-dialog").close(); render(); announce("记录已删除。");
});
[monthPicker, $("#type-filter")].forEach((input) => input.addEventListener("change", render)); $("#search").addEventListener("input", render);

function csvCell(value) { const raw = String(value); const text = /^[=+\-@]/.test(raw) ? `'${raw}` : raw; return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; }
$("#export-button").addEventListener("click", () => {
  const header = ["日期", "收支类型", "分类", "金额(元)", "来源", "备注", "记录ID"];
  const lines = [header, ...inMonth().sort((a, b) => a.date.localeCompare(b.date)).map((e) => [e.date, e.type, e.category, e.amount.toFixed(2), e.source, e.note, e.id])];
  const csv = "\ufeff" + lines.map(line => line.map(csvCell).join(",")).join("\r\n");
  if (navigator.userAgent.includes(" MyCostAndroid/1")) {
    const status = window.prompt(`mycost:export:${monthPicker.value}`, csv);
    if (status !== "saved") { if (status !== "cancelled") announce("导出未完成，请重试。", true); return; }
  } else {
    const url = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8"}));
    const link = el("a"); link.href = url; link.download = `月迹-${monthPicker.value}-账本.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  announce(`已导出 ${lines.length - 1} 笔记录。`);
});

function parseCsv(text) { const rows = []; let row = []; let cell = ""; let quoted = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; } else if (c === "," && !quoted) { row.push(cell); cell = ""; } else if ((c === "\n" || c === "\r") && !quoted) { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); if (row.some((v) => v.trim())) rows.push(row); row = []; cell = ""; } else cell += c; } if (quoted) throw new Error("CSV 引号未闭合，请检查文件。 "); row.push(cell); if (row.some((v) => v.trim())) rows.push(row); return rows; }
function clean(value) { return String(value || "").replace(/^\ufeff/, "").trim(); }
function findIndex(headers, names) { return headers.findIndex((h) => names.some((n) => h.replace(/[\s（）()]/g, "").includes(n.replace(/[\s（）()]/g, "")))); }
function parseDate(value) { const match = clean(value).match(/^(\d{4})[-/年.](\d{1,2})[-/月.](\d{1,2})/); if (!match) return ""; const date = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`; return validDate(date) ? date : ""; }
function classify(type, text) { const s = text.toLowerCase(); if (type === "收入") return /退款|退回/.test(s) ? "退款" : /工资|薪资/.test(s) ? "工资" : /兼职|劳务/.test(s) ? "兼职" : "其他收入"; if (/餐|饭|食|咖啡|奶茶/.test(s)) return "餐饮"; if (/地铁|公交|车费|打车|交通/.test(s)) return "交通"; if (/书|打印|课程|资料|学习/.test(s)) return "学习"; if (/房租|水电|物业/.test(s)) return "居住"; if (/电影|游戏|娱乐/.test(s)) return "娱乐"; if (/购物|超市|日用品/.test(s)) return "购物"; return "其他"; }
function stableId(source, key) { let hash = 2166136261; for (const c of `${source}:${key}`) { hash ^= c.charCodeAt(0); hash = Math.imul(hash, 16777619); } return `bill-${source}-${(hash >>> 0).toString(16)}-${key.length}`; }
function convertBill(text, filename) {
  const rows = parseCsv(text);
  const ownHeader = rows.findIndex((row) => { const h = row.map(clean); return h.includes("日期") && h.includes("收支类型") && h.includes("记录ID") && findIndex(h, ["金额"]) >= 0; });
  if (ownHeader >= 0) {
    const headers = rows[ownHeader].map(clean);
    const index = (name) => headers.indexOf(name);
    const output = []; let skipped = 0;
    const seen = new Set(entries.map((e) => e.id));
    for (const row of rows.slice(ownHeader + 1)) {
      const note = clean(row[index("备注")]);
      const entry = { id: clean(row[index("记录ID")]), date: clean(row[index("日期")]), type: clean(row[index("收支类型")]), category: clean(row[index("分类")]), amount: Number(clean(row[findIndex(headers, ["金额"])])), source: clean(row[index("来源")]), note: /^'[=+\-@]/.test(note) ? note.slice(1) : note };
      if (!validEntry(entry) || seen.has(entry.id)) { skipped++; continue; }
      seen.add(entry.id); output.push(entry);
    }
    return { source: "月迹", items: output, skipped };
  }
  const headerAt = rows.findIndex((row) => { const h = row.map(clean); return findIndex(h, ["收/支", "收支"]) >= 0 && findIndex(h, ["金额"]) >= 0 && findIndex(h, ["交易时间", "交易创建时间", "付款时间"]) >= 0; });
  if (headerAt < 0) throw new Error("未找到微信或支付宝账单表头，请选择平台导出的 CSV 明细文件。");
  const h = rows[headerAt].map(clean); const source = h.some((v) => v.includes("交易创建时间") || v.includes("交易号")) || filename.includes("支付宝") ? "支付宝" : "微信";
  const dateIdx = findIndex(h, source === "支付宝" ? ["交易创建时间", "付款时间", "交易时间"] : ["交易时间"]);
  const typeIdx = findIndex(h, ["收/支", "收支"]); const amountIdx = findIndex(h, ["金额"]); const otherIdx = findIndex(h, ["交易对方"]); const productIdx = findIndex(h, ["商品名称", "商品"]); const statusIdx = findIndex(h, ["当前状态", "交易状态"]); const idIdx = findIndex(h, ["交易单号", "交易号"]);
  const converted = []; let skipped = 0;
  for (const row of rows.slice(headerAt + 1)) {
    const field = (idx) => idx < 0 ? "" : clean(row[idx]); const kind = field(typeIdx); const type = kind.includes("支出") ? "支出" : kind.includes("收入") ? "收入" : "";
    const date = parseDate(field(dateIdx)); const amount = Number(field(amountIdx).replace(/[¥￥元,\s]/g, "")); const status = field(statusIdx);
    if (!type || !date || !Number.isFinite(amount) || amount <= 0 || amount > 9999999.99 || /关闭|失败|已退款|退款成功|撤销/.test(status)) { skipped++; continue; }
    const note = [field(otherIdx), field(productIdx)].filter(Boolean).join(" · ").slice(0, 100);
    const key = field(idIdx) || `${date}|${type}|${amount.toFixed(2)}|${note}`;
    const entry = { id: stableId(source, key), date, type, amount: Math.round(amount * 100) / 100, category: classify(type, note), source, note };
    if (validEntry(entry)) converted.push(entry); else skipped++;
  }
  const seen = new Set(entries.map((e) => e.id)); const unique = converted.filter((e) => { if (seen.has(e.id)) { skipped++; return false; } seen.add(e.id); return true; });
  return { source, items: unique, skipped };
}
$("#import-button").addEventListener("click", () => { pendingImport = []; $("#bill-file").value = ""; $("#import-preview").hidden = true; $("#import-error").hidden = true; $("#confirm-import").disabled = true; $("#import-dialog").showModal(); });
$("#bill-file").addEventListener("change", async (event) => { const file = event.target.files?.[0]; if (!file) return; pendingImport = []; $("#confirm-import").disabled = true; $("#import-preview").hidden = true; $("#import-error").hidden = true; try { if (file.size > 5 * 1024 * 1024) throw new Error("文件超过 5 MB，请分批导入。"); const buffer = await file.arrayBuffer(); let text = new TextDecoder("utf-8").decode(buffer); if (text.includes("�")) text = new TextDecoder("gb18030").decode(buffer); const result = convertBill(text, file.name); pendingImport = result.items; $("#preview-stats").textContent = `${result.source}账单：可导入 ${result.items.length} 笔，跳过 ${result.skipped} 行（含重复或无效交易）`; $("#preview-list").replaceChildren(...result.items.slice(0, 5).map((e) => el("div", "preview-row", `${e.date}  ${e.type}  ${e.category}  ${money(e.amount)}  ${e.note}`))); $("#import-preview").hidden = false; $("#confirm-import").disabled = !result.items.length; } catch (error) { $("#import-error").textContent = error.message || "账单解析失败。"; $("#import-error").hidden = false; } });
$("#confirm-import").addEventListener("click", async () => {
  const batch = pendingImport;
  if (!batch.length || !await persist(entries.concat(batch))) return;
  monthPicker.value = batch[0].date.slice(0, 7); pendingImport = []; $("#import-dialog").close(); render(); announce(`成功导入 ${batch.length} 笔记录。`);
});
loadAccount();
