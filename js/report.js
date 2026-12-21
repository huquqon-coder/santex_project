// Materiallar va ish narxi jadvali. Standart narxlar taxminiy: material uchun bozor narxi, ish uchun usta narxi.
import { PRICE_DATE, marketPrice } from "./prices.js";
export const LABOR = {
  l_riser: 300000, l_boiler: 3000000, l_ufh: 80000, l_man: 600000, l_rad: 200000, l_pipe: 40000, l_start: 1000000,
  l_point: 60000, l_cable: 10000, l_panel: 800000, l_jbox: 50000,
  l_fix: 150000, l_wpipe: 30000, l_tank: 400000, l_pumpst: 500000, l_vent: 300000, l_safety: 300000,
};
export const EXTRA_GROUP = "Qo'lda qo'shilgan";
const UNITS = ["dona", "m", "m²", "m³", "kg", "l", "to'plam", "qop", "xizmat"];
const mln = (v) => (v / 1e6).toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const num = (v) => Math.round(v).toLocaleString("ru-RU").replace(/ /g, " ");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// rows: hisoblangan qatorlar; qo'lda qo'shilganlarida extra: id bo'ladi
// Foydalanuvchi narx kiritmagan bo'lsa: ish uchun LABOR, material uchun taxminiy bozor narxi
export const priceOf = (r, prices) => prices[r.k] ?? (r.labor ? LABOR[r.k] ?? 0 : marketPrice(r));
const isDefault = (r, prices) => prices[r.k] === undefined;

// Tizimlar bo'yicha jamlanma: har qatorda s (tizim nomi) bo'ladi. Isitish qismlari bir nechta bo'lsa, umumiy isitish qatori ham chiqadi
export const HEAT_PREFIX = "Isitish: ";
export function systemSummary(rows, price) {
  const out = [];
  for (const r of rows) {
    const name = r.s || r.g;
    let x = out.find((q) => q.name === name);
    if (!x) out.push((x = { name, mat: 0, lab: 0 }));
    x[r.labor ? "lab" : "mat"] += r.qty * price(r);
  }
  const heat = out.filter((x) => x.name.startsWith(HEAT_PREFIX));
  if (heat.length > 1) {
    const at = out.indexOf(heat[heat.length - 1]) + 1;
    out.splice(at, 0, { name: "Isitish jami", mat: heat.reduce((a, x) => a + x.mat, 0), lab: heat.reduce((a, x) => a + x.lab, 0), total: true });
  }
  const all = out.filter((x) => !x.total).reduce((a, x) => a + x.mat + x.lab, 0);
  return out.map((x) => ({ ...x, all: x.mat + x.lab, share: all ? (x.mat + x.lab) / all : 0 }));
}
// Isitish variantlari: har biri uchun narx va asosiy ko'rsatkichlar
export function variantSummary(vars, price) {
  return vars.map((v) => {
    const mat = v.rows.filter((r) => !r.labor).reduce((a, r) => a + r.qty * price(r), 0);
    const lab = v.rows.filter((r) => r.labor).reduce((a, r) => a + r.qty * price(r), 0);
    return { ...v, mat, lab, all: mat + lab };
  });
}
export const VAR_ROWS = [
  ["Qozon", (v) => `${v.kw} kW`], ["Radiatorlar", (v) => (v.rads ? `${v.rads} dona${v.secs ? `, ${v.secs} seksiya` : ""}` : "—")],
  ["Iliq pol", (v) => (v.ufhArea ? `${v.ufhArea.toFixed(1).replace(".", ",")} m²` : "—")], ["Quvurlar", (v) => `${Math.round(v.pipe)} m`],
  ["Materiallar", (v) => num(v.mat) + " so'm"], ["Ish haqi", (v) => num(v.lab) + " so'm"], ["Jami", (v) => num(v.all) + " so'm"],
  ["Issiqlik yetmaydi", (v) => (v.short.length ? v.short.join(", ") : "yetadi")],
];

export function renderReport(el, rows, prices, onPrice, extra = {}) {
  const price = (r) => priceOf(r, prices);
  const sum = (f) => rows.filter(f).reduce((a, r) => a + r.qty * price(r), 0);
  const groups = [...new Set(rows.map((r) => r.g))];
  const vars = extra.variants || [];
  // Variantlarda bor, lekin joriy jadvalda yo'q mahsulotlar: narxini shu yerda o'zgartirish mumkin
  const inRows = new Set(rows.map((r) => r.k)), other = new Map();
  for (const v of vars) for (const r of v.rows) if (!inRows.has(r.k) && !other.has(r.k)) other.set(r.k, r);
  const priceInput = (r) => `<input type="number" min="0" step="1000" data-k="${esc(r.k)}" value="${price(r)}" class="${isDefault(r, prices) ? "est" : ""}" title="${isDefault(r, prices) ? (r.labor ? "Taxminiy ish narxi" : `Taxminiy bozor narxi, ${PRICE_DATE}`) : "Siz kiritgan narx"}" aria-label="${esc(r.name)} narxi">`;
  let h = `<div class="kpis" id="rep-kpis"></div>` +
    `<p class="hint">Narxlar taxminiy: materiallar Toshkent bozor narxi (${PRICE_DATE}), ish haqi usta narxi. Har birini o'zgartirishingiz mumkin, o'zgartirilgani qora rangda chiqadi.</p>` +
    (rows.length ? `<h3 class="reph">Tizimlar bo'yicha</h3><table class="rep sys"><thead><tr><th>Tizim</th><th>Materiallar</th><th>Ish haqi</th><th>Jami, so'm</th><th>Ulushi</th></tr></thead><tbody id="rep-sys"></tbody></table>` : "");
  if (vars.length) {
    h += `<h3 class="reph">Isitish variantlari</h3><p class="hint">Bitta uy uchun isitishning har xil yo'li. Qozon, quvur va xavfsizlik qismlari har variantda o'zicha hisoblangan. Elektr va santexnika bu yerga kirmaydi.</p>` +
      `<div class="tblwrap"><table class="rep var"><thead><tr><th></th>${vars.map((v) => `<th>${esc(v.name)}${v.current ? " <small>(hozirgi)</small>" : ""}</th>`).join("")}</tr></thead><tbody id="rep-var"></tbody></table></div>`;
    if (other.size) {
      h += `<details class="varprices"><summary>Variantlardagi boshqa mahsulotlar narxi (${other.size})</summary><table class="rep"><tbody>${[...other.values()].map((r) =>
        `<tr><td>${esc(r.name)}${r.labor ? " <small>(ish)</small>" : ""}</td><td>${esc(r.spec || "")}</td><td>${r.unit}</td><td>${priceInput(r)}</td></tr>`).join("")}</tbody></table></details>`;
    }
  }
  h += `<table class="rep"><thead><tr><th>Nomi</th><th>O'lchami</th><th>Miqdori</th><th>Narxi, so'm</th><th>Summa, so'm</th></tr></thead>`;
  for (const g of groups) {
    h += `<tbody><tr><td class="grp" colspan="5">${esc(g)}</td></tr>`;
    for (const r of rows.filter((x) => x.g === g)) {
      const qty = r.extra
        ? `<input class="qty" type="number" min="0" step="any" data-q="${r.extra}" value="${r.qty}" aria-label="${esc(r.name)} miqdori"> ${esc(r.unit)} <button class="xdel" data-del="${r.extra}" title="O'chirish" aria-label="${esc(r.name)} qatorini o'chirish">×</button>`
        : `${r.qty} ${r.unit} <button class="xdel" data-hide="${esc(r.k)}" title="Hisobdan chiqarish (masalan, komplektda bor)" aria-label="${esc(r.name)} qatorini hisobdan chiqarish">×</button>`;
      h += `<tr><td>${esc(r.name)}${r.extra && r.labor ? " <small>(ish)</small>" : ""}</td><td>${esc(r.spec || "")}</td><td>${qty}</td>` +
        `<td>${priceInput(r)}</td><td data-s="${esc(r.k)}"></td></tr>`;
    }
    h += `</tbody>`;
  }
  h = rows.length ? h + `</table>` : `<p class="hint">Rejaga xona va jihozlar qo'shilgach, ro'yxat shu yerda chiqadi.</p>`;
  // Foydalanuvchi chiqargan qatorlar: kerak bo'lsa qaytariladi
  const hidden = extra.hidden || [];
  if (hidden.length) {
    h += `<div class="hiddenrows"><h3>Hisobdan chiqarilganlar</h3><ul>${hidden.map((r) =>
      `<li><span>${esc(r.name)}${r.spec ? `, ${esc(r.spec)}` : ""} <small>(${esc(r.g)})</small></span><button class="plain" data-show="${esc(r.k)}">Qaytarish</button></li>`).join("")}</ul></div>`;
  }
  // Qo'lda mahsulot yoki ish qo'shish
  const gopts = [EXTRA_GROUP, ...groups.filter((g) => g !== EXTRA_GROUP)].map((g) => `<option>${esc(g)}</option>`).join("");
  h += `<form class="addrow" id="addRow"><h3>Qo'lda qo'shish</h3>` +
    `<label class="wide">Nomi<input name="name" required maxlength="120" placeholder="Masalan, PPR kran Ø25"></label>` +
    `<label>O'lchami<input name="spec" maxlength="60" placeholder="Ø25"></label>` +
    `<label>Miqdori<input name="qty" type="number" min="0" step="any" value="1" required></label>` +
    `<label>Birligi<select name="unit">${UNITS.map((u) => `<option>${u}</option>`).join("")}</select></label>` +
    `<label>Narxi, so'm<input name="price" type="number" min="0" step="1000" value="0"></label>` +
    `<label class="wide">Bo'lim<select name="g">${gopts}</select></label>` +
    `<label class="chk"><input name="labor" type="checkbox"> Ish haqi</label>` +
    `<button class="plain" type="submit">Qo'shish</button></form>`;
  el.innerHTML = h;
  const totals = () => {
    for (const r of rows) {
      const c = el.querySelector(`[data-s="${CSS.escape(r.k)}"]`);
      if (c) c.textContent = num(r.qty * price(r));
    }
    const k = el.querySelector("#rep-kpis");
    if (k) k.innerHTML = [["Materiallar", sum((r) => !r.labor)], ["Ish haqi", sum((r) => r.labor)], ["Jami", sum(() => true)]]
      .map(([n, v]) => `<div class="kpi"><span>${n}</span><b>${mln(v)}<small>mln so'm</small></b></div>`).join("");
    const s = el.querySelector("#rep-sys");
    if (s) s.innerHTML = systemSummary(rows, price).map((x) => `<tr class="${x.total ? "tot" : ""}"><td>${esc(x.name)}</td><td>${num(x.mat)}</td><td>${num(x.lab)}</td><td><b>${num(x.all)}</b></td><td>${x.total ? "" : Math.round(x.share * 100) + " %"}</td></tr>`).join("");
    const vt = el.querySelector("#rep-var");
    if (vt) {
      const vs = variantSummary(vars, price), best = Math.min(...vs.map((v) => v.all));
      vt.innerHTML = VAR_ROWS.map(([n, f]) => `<tr class="${n === "Jami" ? "tot" : ""}"><td>${n}</td>${vs.map((v) => `<td class="${n === "Jami" && v.all === best ? "best" : ""}${n === "Issiqlik yetmaydi" && v.short.length ? " warn" : ""}">${esc(f(v))}</td>`).join("")}</tr>`).join("");
    }
  };
  el.oninput = (e) => {
    const k = e.target.dataset.k, q = e.target.dataset.q;
    if (k) {
      onPrice(k, Math.max(0, +e.target.value || 0));
      e.target.classList.remove("est"); e.target.title = "Siz kiritgan narx";
      totals();
    }
    if (q) {
      const r = rows.find((x) => x.extra === q), v = Math.max(0, +e.target.value || 0);
      if (r) { r.qty = v; extra.onQty?.(q, v); totals(); }
    }
  };
  el.onclick = (e) => {
    const d = e.target.dataset;
    if (d.del) extra.onDel?.(d.del);
    if (d.hide) extra.onHide?.(d.hide, true);
    if (d.show) extra.onHide?.(d.show, false);
  };
  el.querySelector("#addRow").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    extra.onAdd?.({
      name: f.get("name").trim(), spec: f.get("spec").trim(), qty: Math.max(0, +f.get("qty") || 0), unit: f.get("unit"),
      g: f.get("g") || EXTRA_GROUP, labor: f.get("labor") === "on",
    }, Math.max(0, +f.get("price") || 0));
  };
  totals();
}
