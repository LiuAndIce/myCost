"use strict";

const calc = (id) => document.getElementById(id);
const calcForm = calc("calculator-form");
const calcKey = "mycost.calculator.v1";
let payMode = "monthly";
let calcTimer;

function minutes(value) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}
function currency(value) { return `¥${value.toFixed(2)}`; }
function number(id) { return Number(calc(id).value) || 0; }
function schedule(now) {
  const start = minutes(calc("calc-start").value);
  const end = minutes(calc("calc-end").value);
  const lunchStart = minutes(calc("calc-lunch-start").value);
  const lunchEnd = lunchStart + number("calc-lunch") * 60;
  const overlap = (until) => Math.max(0, Math.min(until, lunchEnd, end) - Math.max(start, lunchStart));
  const duration = Math.max(0, end - start - overlap(end));
  const current = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const worked = Math.max(0, Math.min(current, end) - start - overlap(current));
  return {duration, progress: duration ? Math.min(1, worked / duration) : 0, start, end, lunchStart, lunchEnd, current};
}
function workCounts(now, fixed, allDays, overtime) {
  let normal = 0; let extra = 0; let todayNormal = false; let todayExtra = false;
  for (let day = 1; day <= now.getDate(); day++) {
    const date = new Date(now.getFullYear(), now.getMonth(), day);
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    let isNormal = false; let isExtra = false;
    if ((allDays || !weekend) && normal < fixed) { normal++; isNormal = true; }
    else if (weekend && !allDays && overtime) { extra++; isExtra = true; }
    if (day === now.getDate()) { todayNormal = isNormal; todayExtra = isExtra; }
  }
  return {normal, extra, todayNormal, todayExtra};
}
function updateCalculator() {
  const now = new Date();
  const fixed = number("calc-workdays");
  const salary = number("calc-pay");
  const allDays = calc("calc-calendar").value === "all-days";
  const overtime = calc("calc-overtime").value === "yes";
  const daily = payMode === "monthly" ? salary / fixed : salary;
  const benefits = number("calc-meal") + number("calc-transport") + (number("calc-housing") + number("calc-other")) / fixed;
  const perDay = daily + benefits;
  const shift = schedule(now);
  const counts = workCounts(now, fixed, allDays, overtime);
  const active = counts.todayNormal || counts.todayExtra;
  const today = active ? perDay * shift.progress : 0;
  const month = (counts.normal + counts.extra - (active ? 1 : 0)) * perDay + today;
  const valid = calcForm.checkValidity() && salary > 0 && fixed > 0 && fixed <= 31 && shift.duration > 0 &&
    minutes(calc("calc-lunch-start").value) >= shift.start && minutes(calc("calc-lunch-start").value) + number("calc-lunch") * 60 <= shift.end;
  calc("calc-today").textContent = currency(valid ? today : 0);
  calc("calc-month").textContent = currency(valid ? month : 0);
  calc("calc-daily").textContent = currency(valid ? perDay : 0);
  calc("calc-hourly").textContent = currency(valid ? perDay / (shift.duration / 60) : 0);
  const label = calc("calc-status");
  if (!valid) label.textContent = "请填写有效金额、工作日与上下班/午休时间。";
  else if (!active) label.textContent = "今天按设置不计薪 · 本月按已过工作日估算";
  else if (shift.current < shift.start) label.textContent = "还未上班 · 月度金额含此前工作日";
  else if (shift.current >= shift.end) label.textContent = "今日已结算 · 月度金额含今日";
  else if (shift.current >= shift.lunchStart && shift.current < shift.lunchEnd) label.textContent = "午休中 · 收入进度暂停";
  else label.textContent = `工作中 · 已计 ${counts.normal} 个正常工作日${counts.extra ? `、${counts.extra} 个周末加班日` : ""}`;
  calc("calc-summary").textContent = `${payMode === "monthly" ? "月薪" : "日薪"} ${currency(salary)} · 每月 ${fixed} 个正常工作日 · ${allDays ? "含周末排班" : "周一至周五"}${overtime && !allDays ? " · 周末加班另计" : ""} · 补贴已计入`;
}
function saveCalculator() {
  try {
    const settings = {payMode};
    for (const field of calcForm.querySelectorAll("input, select")) settings[field.id] = field.value;
    localStorage.setItem(calcKey, JSON.stringify(settings));
  } catch { /* Calculator remains usable without persistent browser storage. */ }
}
function setPayMode(mode) {
  payMode = mode;
  calcForm.querySelectorAll("[data-pay-mode]").forEach(button => button.classList.toggle("selected", button.dataset.payMode === mode));
  calc("calc-pay-label").textContent = mode === "monthly" ? "月薪（元）" : "日薪（元/天）";
  calc("calc-pay").placeholder = mode === "monthly" ? "例如 5000" : "例如 180";
  updateCalculator(); saveCalculator();
}
try {
  const stored = JSON.parse(localStorage.getItem(calcKey));
  if (stored && typeof stored === "object") {
    for (const field of calcForm.querySelectorAll("input, select")) {
      if (Object.hasOwn(stored, field.id)) field.value = stored[field.id];
    }
    if (stored.payMode === "daily") payMode = "daily";
  }
} catch { /* Use defaults. */ }
setPayMode(payMode);
calcForm.querySelectorAll("[data-pay-mode]").forEach(button => button.addEventListener("click", () => setPayMode(button.dataset.payMode)));
calcForm.addEventListener("input", () => { updateCalculator(); saveCalculator(); });
calcForm.addEventListener("change", () => { updateCalculator(); saveCalculator(); });
calc("calculator-button").addEventListener("click", () => { updateCalculator(); calc("calculator-dialog").showModal(); calcTimer = setInterval(updateCalculator, 1000); });
calc("calculator-dialog").addEventListener("close", () => { clearInterval(calcTimer); calcTimer = null; });
calc("calc-screenshot").addEventListener("click", async () => {
  if (!window.html2canvas) { alert("截图组件未加载，请刷新页面重试。"); return; }
  const button = calc("calc-screenshot"); button.disabled = true;
  try {
    const canvas = await html2canvas(calc("calculator-snapshot"), {backgroundColor: "#f5f8f5", scale: 2});
    const link = document.createElement("a"); link.download = `月迹-收入估算-${new Date().toISOString().slice(0, 10)}.png`;
    link.href = canvas.toDataURL("image/png"); link.click();
  } catch { alert("截图失败，请重试。"); }
  finally { button.disabled = false; }
});
