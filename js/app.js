import { BATH_TYPES, ITEM_KINDS, LIGHT_TYPES, ROOM_TYPES, TANK_PLACES, TANK_VOLUMES, WALL_COLOR, WALL_COLORS, WALL_MATERIALS, emptyProject, kindOf, mountH, tankNeed, normalize, sampleProject, tankBase, uid } from "./model.js";
import { PANEL_HEIGHTS, PANEL_TYPES, RAD_KINDS } from "./radiators.js";
import { COVERS, STEPS } from "./ufh.js";
import { CABLE_SPECS, METALS, SECTIONS, busCount, lightOf, watts } from "./electric.js";
import { Editor, ONE_ONLY } from "./editor.js";
import { beamCols, fitBeams, floorList, floorOf, fitOpenings, fv, inOpening, inRoom, openingRect, overlaps, sharedSpan, sideInfo, sidesOf } from "./geometry.js";
import { STAIR_TYPES, stairPlan, stairTurns } from "./stairs.js";
import { dimGeo, fitDims, floorDims, loosenDims, offAt } from "./dims.js";
import { SHAPES, applyShape, badShape, mirrorRoom, pins, repin, resizeRoom, roomArea, rotateRoom, sagitta, setSagitta, sideKeys, sideOf } from "./shape.js";
import { computeHeating, heatingBom, schemeParts } from "./heating.js";
import { computeElectric, electricBom } from "./electric.js";
import { computePlumbing, plumbingBom, pumped } from "./plumbing.js";
import { EXTRA_GROUP, HEAT_PREFIX, priceOf, renderReport } from "./report.js";

const $ = (id) => document.getElementById(id);
const KEY = "santex-loyiha";
const TOOLS = {
  plan: [["select", "Tanlash"], ["hand", "Qo'l (surish)"], ["room", "Xona chizish"], ["poly", "Ko'pburchak chizish"], ["door", "Ichki eshik"], ["entry", "Kirish eshigi"], ["window", "Deraza"], ["beam", "Rigel (ochiq o'tish)"], ["stairs", "Zina"], ["riser", "Stoyak"], ["dim", "O'lcham chizish"]],
  heat: [["select", "Tanlash"], ["hand", "Qo'l (surish)"], ["boiler", "Qozon"], ["rad", "Radiator qo'shish"], ["manifold", "Kollektor"]],
  elec: [["select", "Tanlash"], ["hand", "Qo'l (surish)"], ["panel", "Shchit"], ["jbox", "Korobka"], ["light", "Chiroq"], ["switch", "Viklyuchatel"], ["socket", "Rozetka"], ["power", "Quvvatli rozetka"]],
  plumb: [["select", "Tanlash"], ["hand", "Qo'l (surish)"], ["waterin", "Suv kirishi"], ["tank", "Suv bochkasi"],["sewerout", "Kanalizatsiya chiqishi"], ["sink", "Rakovina"], ["toilet", "Unitaz"], ["squat", "Chashagen"], ["wudu", "Tahorat joyi"], ["bathtub", "Vanna"], ["shower", "Dush"], ["washer", "Kir mashinasi"], ["heater", "Suv isitkich"]],
};

const ctx = {
  p: load(), tab: "plan", tool: "select", sel: null, res: null, floor: 0,
  undo: [], redo: [], pending: null,
  commit() { this.pending = JSON.stringify(this.p); },
  discardCommit() { this.pending = null; },
  // Avtomatik radiatorlarni xona bo'yicha qo'lda boshqariladiganga o'tkazadi
  materialize(room) {
    const p = this.p;
    p.radiators = p.radiators || [];
    if (room.radManual) return [];
    room.radManual = true;
    return this.res.heat.rads.filter((x) => x.room.id === room.id).map((x) => {
      const n = { id: uid(), room: room.id, side: x.side, off: x.off };
      x.id = n.id; x.manual = true; p.radiators.push(n);
      return n;
    });
  },
  ensureManualRad(id) {
    const p = this.p;
    const have = (p.radiators || []).find((x) => x.id === id);
    if (have) return have;
    const rr = this.res.heat.rads.find((x) => x.id === id);
    if (!rr) return null;
    this.commit();
    const made = this.materialize(p.rooms.find((x) => x.id === rr.room.id));
    this.changed();
    return made[rr.idx] || null;
  },
  addRadiator(room, side, off) {
    if (!ROOM_TYPES[room.type].heated) return;
    this.commit();
    this.materialize(room);
    const n = { id: uid(), room: room.id, side, off };
    this.p.radiators.push(n);
    this.sel = { type: "rad", id: n.id };
    this.changed();
  },
  msg: "",
  notice(t) { this.msg = t; renderSide(); },
  select(s) { this.sel = s; this.msg = ""; renderSide(); editor.draw(); },
  changed() {
    if (this.pending) { this.undo.push(this.pending); this.undo.length > 60 && this.undo.shift(); this.redo = []; this.pending = null; }
    this.msg = "";
    fitOpenings(this.p); fitBeams(this.p); fitDims(this.p);
    recompute(); save();
  },
};

function load() {
  try {
    const s = localStorage.getItem(KEY);
    if (s) return normalize(JSON.parse(s));
  } catch (e) { /* saqlangan ma'lumot o'qilmasa namunadan boshlaymiz */ }
  return sampleProject();
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(ctx.p)); } catch (e) { /* xotira yopiq bo'lsa ham ishlayveradi */ } }

const editor = new Editor($("plan"), ctx);

function recompute() {
  const p = ctx.p;
  ctx.res = { heat: computeHeating(p), elec: computeElectric(p), plumb: computePlumbing(p) };
  if (ctx.floor >= (p.floors || 1)) ctx.floor = 0;
  $("planHint").hidden = fv(p, ctx.floor).rooms.length > 0;
  renderFloors();
  editor.draw();
  renderSide();
  if (ctx.tab === "report") renderRep();
  if (ctx.tab === "view3d") show3D();
}

function renderFloors() {
  const p = ctx.p, list = floorList(p);
  $("floors").hidden = list.length < 2;
  $("floors").innerHTML = list.map((f) => `<button data-f="${f}" aria-pressed="${f === ctx.floor}">${f + 1}-qavat</button>`).join("");
  const s = $("o-floor"), cur = s.value || "all";
  s.innerHTML = `<option value="all">Barcha qavatlar</option>` + list.map((f) => `<option value="${f}">${f + 1}-qavat</option>`).join("");
  s.value = [...s.options].some((o) => o.value === cur) ? cur : "all";
  s.hidden = list.length < 2;
}
function setFloor(f) {
  editor.draft = null; editor.dd = null;
  ctx.floor = f; ctx.sel = null;
  $("planHint").hidden = fv(ctx.p, f).rooms.length > 0;
  renderFloors(); renderSide(); editor.draw();
}
// 1-qavat xonalari va eshik, derazalarini keyingi qavatga nusxalaydi
function copyFloor() {
  const { p, floor } = ctx;
  ctx.commit();
  const map = new Map();
  for (const r of fv(p, floor - 1).rooms) {
    if (!ROOM_TYPES[r.type].heated) continue;
    const c = { ...r, id: uid(), floor }; if (r.pts) c.pts = r.pts.map((q) => [...q]);
    map.set(r.id, c.id); p.rooms.push(c);
  }
  for (const o of p.openings.filter((q) => map.has(q.room))) {
    if (o.kind === "entry") continue;
    const c = { ...o, id: uid(), room: map.get(o.room) };
    map.set(o.id, c.id); p.openings.push(c);
  }
  // Nusxalangan xona, eshik va derazalarga bog'langan o'lchamlar ham ko'chadi
  const to = (e) => { const k = e.ref?.r ? "r" : "o", id = map.get(e.ref?.[k]); return id && { ...e, ref: { ...e.ref, [k]: id } }; };
  for (const m of floorDims(p, floor - 1)) { const a = to(m.a), b = to(m.b); if (a && b) p.dims.push({ ...m, id: uid(), floor, a, b }); }
  ctx.changed();
}

function setTab(t) {
  editor.draft = null; editor.dd = null; ctx.tab = t; ctx.tool = "select"; ctx.sel = null;
  document.querySelectorAll("#tabs button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.t === t));
  const plan2d = TOOLS[t];
  $("planWrap").hidden = !plan2d;
  $("view3dWrap").hidden = t !== "view3d";
  $("reportWrap").hidden = t !== "report";
  document.querySelector(".work").classList.toggle("noside", t === "report");
  renderTools();
  renderSide();
  if (plan2d) { editor.draw(); editor.fit(); }
  if (t === "view3d") show3D(true);
  if (t === "report") renderRep();
}
function renderTools() {
  const list = TOOLS[ctx.tab] || [];
  $("tools").hidden = !list.length;
  $("plan").classList.toggle("hand", ctx.tool === "hand"); $("plan").classList.toggle("dim", ctx.tool === "dim");
  $("tools").innerHTML = list.map(([k, n]) => {
    const c = ITEM_KINDS[k]?.color;
    return `<button data-k="${k}" aria-pressed="${ctx.tool === k}">${c ? `<i style="background:${c}"></i>` : ""}${n}</button>`;
  }).join("");
}

const field = (id, label, input) => `<div class="f"><label for="${id}">${label}</label>${input}</div>`;
const numI = (id, v, min, max, step = 10) => `<input type="number" id="${id}" value="${v}" min="${min}" max="${max}" step="${step}">`;
const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, n]) => `<option value="${k}" ${k === v ? "selected" : ""}>${n}</option>`).join("")}</select>`;
const fmt = (n, d = 0) => n.toLocaleString("ru-RU", { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/ /g, " ");

// Korobka ichidagi ulanish sxemasi: yuqorida klemma guruhlari, pastda korobkadan chiqadigan kabellar
const BUS_COLOR = { L: "#8a4b22", N: "#1c69ba", PE: "#3d9a3d" };
function boxHtml(b) {
  const n = busCount(b), buses = ["L", "N", ...(n.PE ? ["PE"] : []), ...Object.keys(n).filter((k) => !BUS_COLOR[k]).sort()];
  const step = 58, W = 56 + b.conns.length * step, top = 14, yDev = top + buses.length * 16 + 20;
  let svg = buses.map((k, i) => `<line class="bus" x1="40" x2="${W - 4}" y1="${top + i * 16}" y2="${top + i * 16}" stroke="${BUS_COLOR[k] || "#c0392b"}"/><text x="2" y="${top + i * 16 + 4}">${k}</text>`).join("");
  b.conns.forEach((c, j) => {
    const x = 56 + j * step + step / 2 - 8;
    c.wires.forEach((w, k) => {
      const xo = x + (k - (c.wires.length - 1) / 2) * 8, y = top + buses.indexOf(w) * 16, col = BUS_COLOR[w] || "#c0392b";
      svg += `<line x1="${xo}" x2="${xo}" y1="${y}" y2="${yDev}" stroke="${col}" stroke-width="2"/><circle cx="${xo}" cy="${y}" r="3.5" fill="${col}"/>`;
    });
    svg += `<rect class="dev" x="${x - 24}" y="${yDev}" width="48" height="22"/><text x="${x}" y="${yDev + 15}" text-anchor="middle">${c.label}</text>` +
      `<text x="${x}" y="${yDev + 36}" text-anchor="middle" style="fill:var(--muted)">${c.spec.replace(".", ",")}</text>`;
  });
  const wago = Object.entries(n).filter(([, v]) => v > 1).map(([k, v]) => `${k}: ${v} sim`).join(", ");
  return `<h3>${b.title}</h3><svg class="bx" viewBox="0 0 ${W} ${yDev + 44}" role="img" aria-label="Korobka ulanish sxemasi">${svg}</svg>` +
    `<table class="mini"><tr><th>Belgi</th><th>Nima</th><th>Kabel</th><th>Simlar</th></tr>${b.conns.map((c) =>
      `<tr><td>${c.label}</td><td style="text-align:left">${c.name}</td><td>${c.spec.replace(".", ",")}</td><td>${c.wires.join(", ")}</td></tr>`).join("")}</table>` +
    `<p class="hint">Klemmalar: ${wago || "yo'q"}. L faza (jigarrang), N nol (ko'k)${n.PE ? ", PE yerga ulash (sariq-yashil)" : ""}. V bilan boshlanganlar viklyuchatel o'chirib-yoqadigan faza: viklyuchatel faqat fazani uzadi, nol chiroqqa to'g'ridan boradi.${n.PE ? "" : " Ikki tomirli kabelda yerga ulash simi yo'q."}</p>`;
}

function selectionHtml() {
  const { p, sel: s } = ctx;
  if (!s) return "";
  if (s.type === "box") {
    const b = ctx.res.elec.boxes.find((x) => x.key === s.id);
    return b ? boxHtml(b) : "";
  }
  if (s.type === "room") {
    const r = p.rooms.find((x) => x.id === s.id); if (!r) return "";
    return `<h2>Xona</h2>` + field("rName", "Nomi", `<input id="rName" value="${r.name.replace(/"/g, "&quot;")}">`) +
      field("rType", "Turi", sel("rType", Object.entries(ROOM_TYPES).map(([k, v]) => [k, v.name]), r.type)) +
      `<div class="row">` + field("rW", "Eni, sm", numI("rW", r.w, 100, 3000)) + field("rD", "Bo'yi, sm", numI("rD", r.d, 100, 3000)) + `</div>` +
      field("rShape", "Shakli", sel("rShape", [...Object.entries(SHAPES), ...(r.pts && !SHAPES[r.shape] ? [["free", "Erkin shakl"]] : [])], r.pts ? r.shape || "free" : "rect")) +
      (r.pts ? `<div class="row"><button class="plain" id="rRot">90° burish</button><button class="plain" id="rMir">Ko'zgu aksi</button></div>` +
        `<table class="mini"><tr><th>Devor</th><th>Uzunligi, sm</th><th>Yoy, sm</th></tr>${sideKeys(r).map((k) => `<tr><td>${+k + 1}</td><td>${Math.round(sideOf(r, k).len)}</td><td><input type="number" class="sag" data-sag="${k}" step="10" value="${sagitta(r, +k)}" aria-label="${+k + 1}-devor yoyi"></td></tr>`).join("")}</table>` +
        `<p class="hint">Maydoni ${fmt(roomArea(r) / 1e4, 1)} m². Doira tutqich burchakni suradi, romb tutqich yangi burchak qo'shadi, burchakni ikki marta bossangiz o'chadi. Yoy: 0 to'g'ri devor, musbat son tashqariga, manfiy son ichkariga egadi.</p>`
        : `<p class="hint">Boshqa shakl uchun "Shakli" ni tanlang yoki "Ko'pburchak chizish" asbobi bilan burchaklarini o'zingiz bosib chizing.</p>`) +
      (ROOM_TYPES[r.type].heated ? `<label class="chk"><input type="checkbox" id="rUfh" ${r.ufh ? "checked" : ""}> Iliq pol</label>` +
        (r.ufh ? `<div class="row">` + field("rUfhStep", "Qadam, sm", sel("rUfhStep", [["", "Loyiha"], ...STEPS.map((s) => [String(s), String(s)])], String(r.ufhStep || ""))) +
          field("rUfhCover", "Qoplama", sel("rUfhCover", [["", "Loyiha"], ...Object.entries(COVERS).map(([k, v]) => [k, v.name])], r.ufhCover || "")) + `</div>` : "") : "") +
      `<button class="plain" id="dup">Nusxa olish (Ctrl+D)</button><button class="del" id="del">Xonani o'chirish</button>`;
  }
  if (s.type === "dim") {
    const m = (p.dims || []).find((x) => x.id === s.id), g = m && dimGeo(p, m); if (!g) return "";
    return `<h2>O'lcham: ${fmt(g.len)} sm</h2>` +
      field("dMode", "Yo'nalishi", sel("dMode", [["a", "Nuqtalar orasida (qiya)"], ["h", "Gorizontal"], ["v", "Vertikal"]], m.m)) +
      field("dOff", "Chiziq uzoqligi, sm", numI("dOff", m.off, -2000, 2000, 5)) +
      `<p class="hint">Chiziqni suring: u uzoqlashadi yoki yaqinlashadi. Uchidagi doirani suring: o'lchanadigan nuqta o'zgaradi. Devor, eshik yoki jihoz surilsa, o'lcham o'zi yangilanadi.</p>` +
      `<button class="plain" id="dup">Nusxa olish (Ctrl+D)</button><button class="del" id="del">O'lchamni o'chirish</button>`;
  }
  if (s.type === "open") {
    const o = p.openings.find((x) => x.id === s.id); if (!o) return "";
    if (o.kind === "beam") {
      const r = p.rooms.find((x) => x.id === o.room), sp = r && sharedSpan(fv(p, floorOf(r)), r, o.side, o.off), max = sp ? sp[1] - sp[0] : o.w;
      return `<h2>Rigel (ochiq o'tish)</h2><label class="chk"><input type="checkbox" id="oFull" ${o.full ? "checked" : ""}> Devor to'liq ochiladi (${max} sm)</label>` +
        `<div class="row">` + field("oW", "Ochiq joy eni, sm", numI("oW", o.w, 60, max)) + field("oBh", "To'sin balandligi, sm", numI("oBh", o.bh ?? 40, 10, 100, 5)) + `</div>` +
        field("oCols", "Ustunlar soni (bo'sh: avtomatik)", `<input type="number" id="oCols" min="0" max="10" step="1" value="${o.cols ?? ""}" placeholder="${beamCols(o)}">`) +
        `<p class="hint">Poldan to'singacha ${o.h} sm. Ustun avtomatik har 6 m oraliqqa qo'yiladi, bu taxminiy: to'sin va ustun kesimini konstruktor hisoblashi kerak. Ochiq xonalar bitta havo hajmi sifatida isitiladi.</p>` +
        `<button class="plain" id="dup">Nusxa olish (Ctrl+D)</button><button class="del" id="del">Rigelni o'chirish, devorni qaytarish</button>`;
    }
    const n = { door: "Ichki eshik", entry: "Kirish eshigi", window: "Deraza" }[o.kind];
    return `<h2>${n}</h2><div class="row">` + field("oW", "Eni, sm", numI("oW", o.w, 50, 400)) + field("oH", "Balandligi, sm", numI("oH", o.h, 50, 300)) + `</div>` +
      (o.kind === "window" ? field("oS", "Tokcha, sm", numI("oS", o.sill, 0, 200)) : "") +
      `<button class="plain" id="dup">Nusxa olish (Ctrl+D)</button><button class="del" id="del">O'chirish</button>`;
  }
  if (s.type === "rad") {
    const e = (p.radiators || []).find((x) => x.id === s.id), rr = ctx.res.heat.rads.find((x) => x.id === s.id);
    if (!e || !rr) return "";
    const room = ctx.res.heat.rooms.find((x) => x.r.id === e.room);
    const kinds = [["", `Loyiha bo'yicha (${RAD_KINDS[p.radType || "cast"].name.toLowerCase()})`], ...Object.entries(RAD_KINDS).map(([k, v]) => [k, v.name])];
    let h = `<h2>Radiator R${rr.no}</h2><p class="hint">${rr.room.name}: ${rr.label}, ${fmt(rr.power)} W. Xonaga ${fmt(room?.Q || 0)} W kerak, hammasi ${fmt(room?.power || 0)} W beradi.</p>` +
      field("rKind", "Turi", sel("rKind", kinds, e.kind || ""));
    if (RAD_KINDS[rr.kind].sectional) h += field("rSize", "Seksiyalar soni (bo'sh: avtomatik)", `<input type="number" id="rSize" min="3" max="30" step="1" value="${e.size || ""}" placeholder="${rr.sec}">`);
    else h += `<div class="row">` + field("rPtype", "Panel turi", sel("rPtype", [["", "Loyiha"], ...PANEL_TYPES.map((t) => [String(t), String(t)])], String(e.ptype || ""))) +
      field("rPh", "Balandligi, mm", sel("rPh", [["", "Loyiha"], ...PANEL_HEIGHTS.map((t) => [String(t), String(t)])], String(e.ph || ""))) + `</div>` +
      field("rSize", "Uzunligi, sm (bo'sh: avtomatik)", `<input type="number" id="rSize" min="40" max="300" step="10" value="${e.size || ""}" placeholder="${rr.len}">`);
    return h + `<p class="hint">Radiatorni sichqoncha bilan xona devori bo'ylab suring.</p><button class="plain" id="radReset">Bu xonani avtomatik joylashga qaytarish</button><button class="plain" id="dup">Nusxa olish (Ctrl+D)</button><button class="del" id="del">Radiatorni o'chirish</button>`;
  }
  if (s.type === "item") {
    const i = p.items.find((x) => x.id === s.id); if (!i) return "";
    const rot = i.kind === "stairs" ? `<button class="plain" id="rot">90° burish</button>` + (i.stype === "L" || i.stype === "U" ? `<button class="plain" id="sFlip">Ko'zgu aksi (chap yoki o'ng)</button>` : "") : "";
    let h = `<h2>${ITEM_KINDS[i.kind].name}</h2>`;
    if (i.kind === "stairs") {
      const z = stairPlan(i, p), r = z.rise / z.n, side = stairTurns(i) % 2, two = z.runs.length > 1;
      h += field("sType", "Shakli", sel("sType", Object.entries(STAIR_TYPES), z.type)) +
        `<div class="row">` + field("sSw", "Marsh eni, sm", numI("sSw", z.sw, 60, 300)) + field("sSt", "Pog'ona eni, sm", `<input type="number" id="sSt" min="15" max="40" step="1" value="${i.st ?? ""}" placeholder="${fmt(z.st, 1)}">`) + `</div>` +
        `<p class="hint">Balandligi ${fmt(z.rise)} sm: ${z.n} pog'ona, har biri ${fmt(r, 1)} × ${fmt(z.st, 1)} sm${two ? ", bittasi maydoncha" : ""}. Rejada ${fmt(side ? z.d : z.w)} × ${fmt(side ? z.w : z.d)} sm joy oladi. Strelka yuqoriga chiqish yo'nalishi.</p>` +
        (z.st < 24 ? `<p class="hint">Zina tik: pog'ona eni 25-30 sm bo'lsa qulayroq, lekin zina uzunroq bo'ladi.</p>` : "");
    }
    if (i.kind === "light") {
      const t = lightOf(i);
      h += field("iLt", "Chiroq turi", sel("iLt", Object.entries(LIGHT_TYPES).map(([k, v]) => [k, v.name]), i.ltype || "ledpanel")) +
        `<div class="row">` + field("iN", i.ltype === "strip" ? "Uzunligi, m" : "Soni", numI("iN", i.n ?? t.n, 1, 50, 1)) +
        field("iW", "Jami quvvat, W", `<input type="number" id="iW" min="1" max="5000" step="1" value="${i.watts ?? ""}" placeholder="${watts(i)}">`) + `</div>`;
    }
    const E = ctx.res.elec;
    if (i.kind === "light") {
      const sws = p.items.filter((x) => x.kind === "switch" && floorOf(x) === floorOf(i));
      const auto = E.ctl?.light.get(i.id);
      h += field("iSw", "Viklyuchatel", sel("iSw", [["", `Avtomatik${auto && !i.sw ? ` (${E.labels.get(auto.sw)})` : ""}`], ...sws.map((x) => [x.id, E.labels.get(x.id) || "V"])], i.sw || ""));
    }
    if (i.kind === "switch") {
      const c = E.ctl?.sw.get(i.id);
      h += `<p class="hint">${E.labels.get(i.id) || ""}: ${c ? `${c.keys > 1 ? "2 klavishli, " : ""}yoqadi ${c.lights.map((l) => E.labels.get(l.id)).join(", ")}` : "hech qaysi chiroqqa bog'lanmagan"}. Chiroqni tanlab, viklyuchatelini o'zgartirish mumkin.</p>`;
    }
    if (i.kind === "jbox") h += E.boxes.filter((b) => b.id === i.id).map(boxHtml).join("") || `<p class="hint">Korobkaga ulanadigan nuqta yo'q: xonada kamida ikki nuqta bo'lishi kerak.</p>`;
    if (i.kind === "toilet" || i.kind === "squat") h += `<label class="chk"><input type="checkbox" id="iHyg" ${i.hyg ? "checked" : ""}> Gigiyenik dush (yonida, issiq va sovuq suv bilan)</label>`;
    if (i.kind === "bathtub") {
      const b = kindOf(i);
      h += `<div class="row">` + field("iBt", "Turi", sel("iBt", Object.entries(BATH_TYPES).map(([k, v]) => [k, v.name]), b.btype)) +
        field("iBs", "O'lchami, sm", sel("iBs", BATH_TYPES[b.btype].sizes.map((s) => [s, s]), `${b.w}×${b.d}`)) + `</div>` +
        (b.btype === "corner" ? `<p class="hint">Burchak vanna xonaning eng yaqin burchagiga o'zi buriladi.</p>` : "");
    }
    if (i.kind === "tank") {
      const w = ctx.res.plumb, need = tankNeed(p), pl = i.place || "stand", forced = pl === "ground" || pl === "underground";
      const base = tankBase(i, p) / 100;
      h += `<div class="row">` + field("iVol", "Hajmi, l", sel("iVol", [["auto", `Avtomatik (${need.vol})`], ...TANK_VOLUMES.map((v) => [String(v), String(v)])], String(i.vol || "auto"))) +
        field("iPlace", "Joyi", sel("iPlace", Object.entries(TANK_PLACES).map(([k, v]) => [k, v.name]), pl)) + `</div>` +
        (i.vol === "auto" || !i.vol ? `<p class="hint">Uy maydoniga qarab taxminan ${need.people} kishi, kuniga ${fmt(need.day)} l: bir kunlik zaxira uchun ${need.vol} l bochka.</p>` : "") +
        (pl === "stand" || pl === "tower" ? field("iStand", pl === "tower" ? "Minora balandligi, sm" : "Tagkursi balandligi, sm", numI("iStand", i.stand ?? TANK_PLACES[pl].h, 50, 2000, 10)) : "") +
        (pl === "underground" ? field("iDepth", "Bochka tubi yer ostida, sm", numI("iDepth", i.depth ?? TANK_PLACES.underground.depth, 100, 600, 10)) : "") +
        `<label class="chk"><input type="checkbox" id="iPump" ${i.pump || forced ? "checked" : ""} ${forced ? "disabled" : ""}> Nasos stansiyasi</label>` +
        `<p class="hint">Bochka tubi ${base < 0 ? `yer ostida ${fmt(-base, 1)} m chuqurlikda` : `${fmt(base, 1)} m balandlikda`}. ${pumped(i) ? "Suvni nasos beradi." : "Suv o'z og'irligi bilan oqadi: har 1 m balandlik 0,1 bar bosim beradi."}</p>` +
        (w.fill.length ? "" : `<p class="hint">Suv kirishi qo'yilsa, bochka shahar suvidan o'zi to'ladi.</p>`);
    }
    if (i.kind === "socket" || i.kind === "power") h += field("iW", "Hisobiy quvvat, W", `<input type="number" id="iW" min="1" max="10000" step="50" value="${i.watts ?? ""}" placeholder="${watts(i)}">`);
    if (ITEM_KINDS[i.kind].group === "elec") h += field("iH", "Poldan balandligi, sm", `<input type="number" id="iH" min="0" max="${p.h}" step="5" value="${i.h ?? ""}" placeholder="${mountH(i, p)}">`);
    return h + `${rot}<button class="plain" id="dup">Nusxa olish (Ctrl+D)</button><button class="del" id="del">O'chirish</button>`;
  }
  return "";
}

function warningsHtml(list) {
  return list.length ? `<ul class="warn">${list.map((w) => `<li>${w}</li>`).join("")}</ul>` : "";
}
function resultHtml() {
  const { p, res, tab } = ctx;
  if (!res) return "";
  if (tab === "plan" || tab === "view3d") {
    const bad = floorList(p).flatMap((f) => overlaps(fv(p, f)));
    const many = p.floors > 1;
    const notes = bad.map(([a, b]) => `${a.name} va ${b.name} ustma-ust tushgan.`);
    if (many && !p.items.some((i) => i.kind === "stairs")) notes.push("Qavatlar orasiga zina qo'yilmagan.");
    const copy = ctx.floor > 0 && !fv(p, ctx.floor).rooms.length
      ? `<button class="plain" id="copyFloor">${ctx.floor}-qavat rejasini nusxalash</button>` : "";
    return warningsHtml(notes) + `<h2>Loyiha</h2>` + field("pName", "Nomi", `<input id="pName" value="${p.name.replace(/"/g, "&quot;")}">`) +
      `<div class="row">` + field("pFloors", "Qavatlar", sel("pFloors", [["1", "1 qavat"], ["2", "2 qavat"]], String(p.floors))) +
      (many ? field("pSlab", "Yopma, sm", numI("pSlab", p.slab, 15, 50, 5)) : "") + `</div>` + copy +
      `<div class="row">` + field("pH", "Shift, sm", numI("pH", p.h, 240, 500)) + field("pT", "Devor, sm", numI("pT", p.wallT, 10, 80)) + `</div>` +
      field("pMat", "Devor materiali", sel("pMat", Object.entries(WALL_MATERIALS).map(([k, v]) => [k, v.name]), p.wallMaterial)) +
      `<div class="f"><label for="pWallC">Devor rangi (3D)</label><div class="swatches">` +
      WALL_COLORS.map(([c, n]) => `<button type="button" class="sw" data-wc="${c}" style="background:${c}" title="${n}" aria-label="${n}" aria-pressed="${(p.wallColor || WALL_COLOR) === c}"></button>`).join("") +
      `<input type="color" id="pWallC" value="${p.wallColor || WALL_COLOR}" aria-label="Boshqa rang"></div></div>` +
      field("pIns", "Izolyatsiya", sel("pIns", [["0", "Yo'q"], ["5", "5 sm"], ["10", "10 sm"]], String(p.ins))) +
      field("pOut", "Tashqi harorat, °C", numI("pOut", p.tout, -40, 5, 1));
  }
  if (tab === "heat") {
    const h = res.heat, g = h.gravity;
    return `<h2>Isitish</h2>` +
      field("pCirc", "Suv aylanishi", sel("pCirc", [["hybrid", "Gibrid: nasos, tok o'chsa o'zi"], ["pump", "Faqat nasos bilan"], ["gravity", "Faqat o'zi aylanadi"]], p.circ)) +
      field("pLoop", "Tizim turi", sel("pLoop", [["open", "Ochiq (bak cherdakda)"], ["closed", "Yopiq (membranali bak)"]], p.loop)) +
      field("pFuel", "Qozon", sel("pFuel", [["solid", "Qattiq yoqilg'i"], ["gas", "Gaz"]], p.fuel)) +
      field("pReg", "Suv rejimi", sel("pReg", [["80/60", "80 / 60 °C"], ["75/60", "75 / 60 °C"], ["70/55", "70 / 55 °C"]], p.regime)) +
      field("pScheme", "Radiatorlarni ulash", sel("pScheme", [["tree", "Troynikli (ketma-ket)"], ["collector", "Kollektordan (nurli)"]], p.radScheme || "tree")) +
      field("pPipe", "Quvur diametri", sel("pPipe", [["count", "Magistral 32/40, radiatorga 25"], ["calc", "Gidravlik hisob bo'yicha"]], p.pipeRule || "count")) +
      (p.pipeRule !== "calc" ? field("pMainAt", "Shuncha radiatordan boshlab magistral 40 mm", numI("pMainAt", p.mainAt || 7, 2, 40, 1)) +
        `<p class="hint">Hozir ${h.rads.length} ta radiator: magistral Ø${h.mainDn || 32}, magistraldan radiatorga Ø25. Rejada har quvur ustida diametri yozilgan.</p>` : "") +
      (h.supSegs ? `<p class="hint">Issiq suv cherdakdan yuradi: rejada uzuq qizil chiziq, u devorlarga qaramay to'g'riroq tortilgan va to'liq izolyatsiya qilinadi. Ko'k chiziq poldagi qaytish liniyasi.</p>` : "") +
      field("pRad", "Radiatorlar", sel("pRad", Object.entries(RAD_KINDS).map(([k, v]) => [k, v.name]), p.radType || "cast")) +
      (p.radType === "panel" ? `<div class="row">` + field("pPtype", "Panel turi", sel("pPtype", PANEL_TYPES.map((t) => [String(t), String(t)]), String(p.panelType || 22))) +
        field("pPh", "Balandligi, mm", sel("pPh", PANEL_HEIGHTS.map((t) => [String(t), String(t)]), String(p.panelH || 500))) + `</div>` : "") +
      (p.circ !== "pump" ? field("pPit", "Qozon chuquri, sm", numI("pPit", p.pit, 0, 250)) : "") +
      `<dl class="u"><dt>Issiqlik yo'qotish</dt><dd>${fmt(h.Q / 1000, 1)} kW</dd><dt>Qozon</dt><dd>${h.boilerKw} kW</dd><dt>Radiator</dt><dd>${h.rads.length} dona, ${h.secs} seks.</dd><dt>Quvur</dt><dd>${fmt(h.pipeTotal || 0)} m</dd>` +
      (g ? `<dt>Bosim / qarshilik</dt><dd>${fmt(g.head)} / ${fmt(g.loss)} Pa</dd>` : "") + `</dl>` +
      (g ? `<p class="${g.ok ? "good" : "bad"}">${g.ok ? "Elektrsiz suv aylanadi." : "Elektrsiz aylanish yetmaydi."}</p>` : "") +
      `<h3>Tizim tarkibi</h3><ul class="comp">${schemeParts(p, h).map((x) => `<li>${x}</li>`).join("")}</ul>` +
      `<table class="mini"><tr><th>Xona</th><th>W</th><th>Isitish</th><th>Iliq pol</th></tr>${h.rooms.map((x) =>
        `<tr><td>${x.r.name}${x.manual ? " ✎" : ""}</td><td>${fmt(x.Q)}</td><td>${x.label}</td>` +
        `<td><input type="checkbox" data-ufh="${x.r.id}" ${x.r.ufh ? "checked" : ""} aria-label="${x.r.name} iliq pol"></td></tr>`).join("")}</table>` +
      `<p class="hint">✎ belgili xonalarda radiatorlar qo'lda boshqariladi. Radiatorni bosib suring yoki o'lchamini o'zgartiring.</p>` +
      (h.ufh.length || p.radScheme === "collector" ? `<h3>Iliq pol va kollektor</h3>` +
        field("pUfhReg", "Iliq pol suv rejimi", sel("pUfhReg", [["45/35", "45 / 35 °C"], ["50/40", "50 / 40 °C"], ["40/30", "40 / 30 °C"]], p.ufhRegime || "45/35")) +
        `<div class="row">` + field("pUfhStep", "Quvur qadami, sm", sel("pUfhStep", STEPS.map((s) => [String(s), String(s)]), String(p.ufhStep || 15))) +
        field("pUfhCover", "Pol qoplamasi", sel("pUfhCover", Object.entries(COVERS).map(([k, v]) => [k, v.name]), p.ufhCover || "tile")) + `</div>` +
        (h.ufh.length ? `<table class="mini"><tr><th>Xona</th><th>W/m²</th><th>Kontur</th><th>Quvur, m</th></tr>${h.ufh.map((u) => `<tr><td>${u.room.name}</td><td>${fmt(u.q)}${u.limited ? "*" : ""}</td><td>${u.loops}</td><td>${fmt(u.pipe)}</td></tr>`).join("")}</table>` +
          (h.ufh.some((u) => u.limited) ? `<p class="hint">* pol yuzasi harorat chegarasiga yetdi, bundan ko'p bera olmaydi.</p>` : "") : "") +
        `<dl class="u">${h.manifolds.map((m, i) => `<dt>Kollektor ${i + 1}${m.auto ? " (avto)" : ""}, ${m.floor + 1}-qavat</dt><dd>${m.ports} chiqish</dd>`).join("")}</dl>` : "") + warningsHtml(h.warnings);
  }
  if (tab === "elec") {
    const e = res.elec;
    return `<h2>Elektr</h2>` + field("pElec", "Montaj usuli", sel("pElec", [["box", "Taqsimlash korobkasi bilan"], ["loop", "Korobkasiz (shleyf)"]], p.elecMode)) +
      field("pMetal", "Sim metali", sel("pMetal", Object.entries(METALS).map(([k, v]) => [k, `${v.name} (${v.cable})`]), p.cableMetal || "cu")) +
      `<dl class="u"><dt>O'rnatilgan quvvat</dt><dd>${fmt(e.total / 1000, 1)} kW</dd><dt>Hisobiy quvvat</dt><dd>${fmt((e.demand || 0) / 1000, 1)} kW</dd><dt>Kirish avtomati</dt><dd>${e.inputA} A</dd>` +
      `<dt>Korobkalar</dt><dd>${e.boxes.length} dona</dd><dt>Kabel</dt><dd>${fmt(e.len)} m</dd><dt>${e.boxMode ? "Korobkasiz bo'lsa" : "Korobka bilan bo'lsa"}</dt><dd>${fmt(e.altLen)} m</dd></dl>` +
      (e.boxMode ? `<h3>Kabellar</h3><div class="row">` +
        [["cFeed", "feed", "Shchitdan korobkaga"], ["cLight", "light", "Chiroq va viklyuchatel"], ["cSock", "socket", "Oddiy rozetka"], ["cPow", "power", "Quvvatli rozetka"]]
          .map(([id, k, n]) => field(id, n, sel(id, CABLE_SPECS.map((s) => [s, s.replace(".", ",") + " mm²"]), e.cab[k]))).join("") + `</div>` +
        `<p class="hint">Har bir xona alohida guruh: shchitdan xona korobkasiga bitta kabel keladi, korobkadan har bir nuqtaga alohida kabel ketadi. Korobkani qo'ymasangiz, u avtomatik joylanadi (siyohrang, K belgili). "Korobka" bilan o'zingiz joyini tanlaysiz. Korobkani bossangiz, ichidagi ulanish sxemasi chiqadi.</p>` : "") +
      `<p class="hint">Rejada: qizil uzuq chiziq korobkadan viklyuchatelga, sariq korobkadan chiroqqa, kulrang egri chiziq viklyuchatel qaysi chiroqni yoqishini ko'rsatadi. Kabel ustida tomirlar soni va kesimi yozilgan.</p>` +
      `<table class="mini"><tr><th>${e.boxMode ? "Xona" : "Guruh"}</th><th>Avtomat</th><th>${e.boxMode ? "Kirish kabeli" : "Kesim, mm²"}</th><th>m</th><th>ΔU</th></tr>${e.groups.map((g) =>
        `<tr><td>${g.name}${g.rcd ? " (UZO)" : ""}<br><small>${fmt(g.P)} W</small></td><td>${g.br} A</td>` +
        (e.boxMode ? `<td>${g.feed.replace(".", ",")}</td>`
          : `<td><select class="gsel" data-g="${g.name.replace(/"/g, "&quot;")}" aria-label="${g.name} sim kesimi"><option value="">avto ${g.need}</option>${SECTIONS.map((s) => `<option value="${s}" ${g.manual && g.mm === s ? "selected" : ""}>${s}</option>`).join("")}</select></td>`) +
        `<td>${fmt(g.len)}</td><td class="${g.dU > 4 ? "bad" : ""}">${fmt(g.dU, 1)}%</td></tr>`).join("")}</table>` +
      (e.boxMode ? `<p class="hint">Avtomat xonadagi eng ingichka kabelni ham himoya qiladigan qilib tanlanadi. ΔU shchitdan korobkagacha.</p>` : "") + warningsHtml(e.warnings);
  }
  if (tab === "plumb") {
    const w = res.plumb;
    const list = (o, pre = "") => Object.entries(o).map(([d, l]) => `<dt>${pre}Ø${d}</dt><dd>${fmt(l, 1)} m</dd>`).join("");
    const src = w.source === "tank" ? `Bochka ${w.tank.vol} l, ${TANK_PLACES[w.tank.place].name.toLowerCase()}${pumped(w.tank) ? ", nasos bilan" : ""}` : w.source === "city" ? "Shahar suvi" : "yo'q";
    return `<h2>Santexnika</h2><dl class="u"><dt>Suv manbai</dt><dd>${src}</dd><dt>Jihozlar</dt><dd>${w.fixtures} dona</dd>${w.mainDn ? `<dt>Asosiy quvur</dt><dd>Ø${w.mainDn}</dd>` : ""}</dl>` +
      `<h3>Suv quvurlari</h3><dl class="u">${list(w.coldLen, "sovuq ")}${list(w.hotLen, "issiq ")}</dl>` +
      `<h3>Kanalizatsiya</h3><dl class="u">${list(w.sewerLen)}<dt>Chiqishda chuqurlik</dt><dd>${fmt(w.depth, 2)} m</dd>${w.deepest ? `<dt>Eng uzoq nuqta</dt><dd>${w.deepest}</dd>` : ""}<dt>Reviziya</dt><dd>${w.cleanouts.length} dona</dd></dl>` +
      `<p class="hint">Nishablik: Ø50 quvur 3 %, Ø110 quvur 2 %. Chuqurlik pol sathidan quvur tagigacha.</p>` +
      field("pVent", "Kanalizatsiya ventilyatsiyasi", sel("pVent", [["roof", "Stoyak tomdan chiqadi"], ["valve", "Havo klapani (cherdakda)"]], p.sewerVent || "roof")) +
      (w.notes.length ? `<ul class="comp">${w.notes.map((x) => `<li>${x}</li>`).join("")}</ul>` : "") + warningsHtml(w.warnings);
  }
  return "";
}
function renderSide() {
  $("side").innerHTML = (ctx.msg ? warningsHtml([ctx.msg]) : "") + selectionHtml() + resultHtml();
}

let repRows = [], repVars = [];
// Hisob bo'limlari: foydalanuvchi faqat keraklilarini hisobga oladi
const REP_PARTS = [["heat", "Isitish"], ["elec", "Elektr"], ["plumb", "Santexnika"], ["extra", "Qo'lda qo'shilganlar"]];
const partOn = (p, k) => p.repParts?.[k] !== false;
const partNames = (p) => REP_PARTS.filter(([k]) => partOn(p, k)).map(([, n]) => n);
function renderParts() {
  const p = ctx.p;
  $("repParts").innerHTML = `<span class="lbl">Hisobga kiritish:</span>` + REP_PARTS.map(([k, n]) =>
    `<label class="chk"><input type="checkbox" data-part="${k}" ${partOn(p, k) ? "checked" : ""}> ${n}</label>`).join("");
}
// Isitish qatorlari uch qismga bo'linadi: radiatorlar, iliq pol, umumiy qism (qozon, magistral, xavfsizlik, tutun yo'li)
const RAD_KEYS = /^(rad_|panel_|radval$|mayev$|plugs$|brack$|conn$|pexal|hadapt$|l_rad$)/;
const UFH_KEYS = /^(pex16|eps|damper|clips|screed|mix|l_ufh)$/;
const S_RAD = HEAT_PREFIX + "radiatorlar", S_UFH = HEAT_PREFIX + "iliq pol", S_BASE = HEAT_PREFIX + "qozon va quvurlar";
function heatRows(p, h) {
  const manUfh = p.radScheme !== "collector";
  return heatingBom(p, h).map((r) => ({
    ...r,
    s: RAD_KEYS.test(r.k) ? S_RAD : UFH_KEYS.test(r.k) || r.g === "Iliq pol" || (manUfh && /^(man_|mancab$|l_man$)/.test(r.k)) ? S_UFH : S_BASE,
  }));
}
const SYS = { elec: "Elektr", plumb: "Santexnika", extra: "Qo'lda qo'shilganlar" };

// Isitish variantlari: loyiha nusxasida xonalarning iliq poli va radiatorlari o'zgartirilib, qayta hisoblanadi
let varCache = { key: "", list: [] };
function heatVariants(p, res) {
  const live = (r) => ROOM_TYPES[r.type].heated && floorOf(r) < (p.floors || 1);
  const heated = p.rooms.filter(live);
  if (!heated.length || !p.items.some((i) => i.kind === "boiler" && floorOf(i) < (p.floors || 1))) return [];
  const { prices, hiddenRows, repParts, extras, name, ...shape } = p;
  const key = JSON.stringify(shape);
  if (varCache.key === key) return varCache.list;
  const info = (vName, q, h, current) => ({
    name: vName, current, rows: heatRows(q, h), kw: h.boilerKw, rads: h.rads.length, secs: h.secs,
    ufhArea: (h.ufh || []).reduce((a, u) => a + roomArea(u.room) / 1e4, 0), pipe: (h.pipeTotal || 0) + (h.ufhPipe || 0) + Object.values(h.starLens || {}).reduce((a, b) => a + b, 0),
    short: h.rooms.filter((x) => x.short).map((x) => x.r.name),
  });
  const make = (vName, ufh, noRads) => {
    const q = JSON.parse(JSON.stringify(p));
    q.rooms.forEach((r) => { if (live(r)) { r.ufh = ufh; if (noRads) r.radManual = false; } });
    if (noRads) { q.radiators = []; q.noRads = true; }
    return info(vName, q, computeHeating(q), false);
  };
  const ufhN = res.heat.rooms.filter((x) => x.ufh).length, radN = res.heat.rads.length;
  const cur = info("Hozirgi loyiha", p, res.heat, true);
  let list;
  if (!ufhN) list = [{ ...cur, name: "Faqat radiatorlar" }, make("Faqat iliq pol", true, true)];
  else if (!radN && ufhN === heated.length) list = [make("Faqat radiatorlar", false, false), { ...cur, name: "Faqat iliq pol" }];
  else list = [make("Faqat radiatorlar", false, false), make("Faqat iliq pol", true, true), { ...cur, name: "Aralash" }];
  varCache = { key, list };
  return list;
}
function hideRows(p, rows) { const off = new Set(p.hiddenRows || []); return rows.filter((r) => !off.has(r.k)); }

function renderRep() {
  const { p, res } = ctx;
  renderParts();
  const extras = (p.extras || []).map((x) => ({ g: x.g || EXTRA_GROUP, k: "x_" + x.id, name: x.name, spec: x.spec, unit: x.unit, qty: x.qty, labor: !!x.labor, extra: x.id, s: SYS.extra }));
  const on = (k) => partOn(p, k);
  const all = [
    ...(on("heat") ? heatRows(p, res.heat) : []), ...(on("elec") ? electricBom(p, res.elec).map((r) => ({ ...r, s: SYS.elec })) : []),
    ...(on("plumb") ? plumbingBom(p, res.plumb).map((r) => ({ ...r, s: SYS.plumb })) : []), ...(on("extra") ? extras : []),
  ];
  const off = new Set(p.hiddenRows || []);
  const rows = all.filter((r) => !off.has(r.k));
  repRows = rows;
  const variants = on("heat") ? heatVariants(p, res).map((v) => ({ ...v, rows: hideRows(p, v.rows) })) : [];
  repVars = variants;
  renderReport($("report"), rows, p.prices, (k, v) => { p.prices[k] = v; save(); }, {
    variants,
    hidden: all.filter((r) => off.has(r.k)),
    onHide: (k, hide) => {
      ctx.commit();
      const s = new Set(p.hiddenRows || []);
      if (hide) s.add(k); else s.delete(k);
      p.hiddenRows = [...s];
      ctx.changed();
    },
    onAdd: (x, price) => {
      ctx.commit();
      const id = uid();
      p.extras = [...(p.extras || []), { id, ...x }];
      p.prices["x_" + id] = price;
      ctx.changed();
    },
    onDel: (id) => {
      ctx.commit();
      p.extras = (p.extras || []).filter((x) => x.id !== id);
      delete p.prices["x_" + id];
      ctx.changed();
    },
    onQty: (id, v) => { const x = (p.extras || []).find((q) => q.id === id); if (x) { x.qty = v; save(); } },
  });
}

let view3d = null, view3dFramed = false;
const opt3d = { mode: "cut" };
async function show3D(frame) {
  $("view3dErr").hidden = true;
  try {
    if (!view3d) { const { View3D } = await import("./view3d.js"); view3d = new View3D($("gl")); }
    if (frame && !view3dFramed) { view3d.frame(ctx.p); view3dFramed = true; }
    view3d.update(ctx.p, ctx.res, { ...opt3d, floor: $("o-floor").value || "all", heat: $("o-heat").checked, ufh: $("o-ufh").checked, elec: $("o-elec").checked, plumb: $("o-plumb").checked });
  } catch (e) {
    console.error(e);
    $("view3dErr").textContent = "3D ishga tushmadi: " + e.message;
    $("view3dErr").hidden = false;
  }
}

/* Hodisalar */
$("tabs").addEventListener("click", (e) => { if (e.target.dataset.t) setTab(e.target.dataset.t); });
$("tools").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  editor.draft = null; editor.dd = null; editor.hover = null; ctx.tool = b.dataset.k; renderTools(); editor.draw();
  if (ctx.tool === "dim") ctx.notice("Ikki nuqtani ketma-ket bosing: burchak, devor, eshik, deraza va jihozlarga o'zi yopishadi. Uchinchi bosish o'lcham chizig'i turadigan joyni belgilaydi. Esc yoki Backspace oxirgi nuqtani bekor qiladi.");
  if (ctx.tool === "poly") ctx.notice("Burchaklarni ketma-ket bosing. Birinchi nuqtani bossangiz yoki Enter bosilsa xona yopiladi. Backspace oxirgi nuqtani, Esc hammasini bekor qiladi.");
});
$("side").addEventListener("change", (e) => {
  const { p, sel: s } = ctx, id = e.target.id, v = e.target.value, n = +v;
  ctx.commit();
  if (e.target.dataset.ufh) {
    const room = p.rooms.find((x) => x.id === e.target.dataset.ufh);
    if (room) room.ufh = e.target.checked;
    return ctx.changed();
  }
  if (e.target.dataset.g) {
    p.groupCable = p.groupCable || {};
    if (v) p.groupCable[e.target.dataset.g] = n; else delete p.groupCable[e.target.dataset.g];
    return ctx.changed();
  }
  const it = s?.type === "item" && p.items.find((x) => x.id === s.id);
  const rd = s?.type === "rad" && (p.radiators || []).find((x) => x.id === s.id);
  const opt = (x) => (x === "" ? undefined : +x);
  const r = s?.type === "room" && p.rooms.find((x) => x.id === s.id);
  if (r && (e.target.dataset.sag || id === "rShape")) {
    // Shakl almashganda eshik, deraza va radiatorlar eng yaqin devorga o'tadi
    const old = { ...r }, keep = pins(p, r, sideInfo);
    if (id === "rShape") { if (v === "free") return ctx.discardCommit(); loosenDims(p, r.id); applyShape(r, v); repin(r, keep, sideInfo, sidesOf); }
    else { setSagitta(r, +e.target.dataset.sag, n || 0); repin(r, keep, sideInfo, sidesOf, true); }
    const err = r.pts && badShape(r);
    if (err) { ctx.p = JSON.parse(ctx.pending); ctx.discardCommit(); recompute(); return ctx.notice(err); }
    return ctx.changed();
  }
  const dm = s?.type === "dim" && p.dims.find((x) => x.id === s.id);
  if (dm && id === "dMode") {
    // Yo'nalish almashganda chiziq turgan joyida qoladi
    const was = dimGeo(p, dm), g = dimGeo(p, { ...dm, m: v, off: 0 });
    if (!g || g.len < 1) { ctx.discardCommit(); return ctx.notice("Bu yo'nalishda ikki nuqta orasidagi masofa 0 ga teng."); }
    dm.m = v; dm.off = offAt(g, { x: was.mx, y: was.my });
    return ctx.changed();
  }
  const o = s?.type === "open" && p.openings.find((x) => x.id === s.id);
  const set = {
    rName: () => (r.name = v), rW: () => resizeRoom(r, Math.max(100, n || 100), r.d), rD: () => resizeRoom(r, r.w, Math.max(100, n || 100)),
    sType: () => { it.stype = v; delete it.flip; }, sSw: () => (it.sw = Math.max(60, Math.min(300, n || 100))), sSt: () => (it.st = v === "" ? undefined : Math.max(15, Math.min(40, n))),
    dOff: () => (dm.off = n || 0),
    rType: () => { r.type = v; r.name = ROOM_TYPES[v].name; },
    oFull: () => (o.full = e.target.checked), oBh: () => (o.bh = Math.max(10, Math.min(100, n || 40))), oCols: () => (o.cols = v === "" ? undefined : Math.max(0, Math.min(10, Math.round(n)))),
    oW: () => { o.w = o.kind === "beam" ? Math.max(60, n || 60) : n; if (o.kind === "beam") o.full = false; }, oH: () => (o.h = n), oS: () => (o.sill = n),
    pName: () => (p.name = v), pWallC: () => (p.wallColor = v), pH: () => (p.h = n), pT: () => (p.wallT = n), pMat: () => (p.wallMaterial = v),
    pIns: () => (p.ins = n), pOut: () => (p.tout = n), pReg: () => (p.regime = v),
    pFloors: () => { p.floors = n; view3dFramed = false; }, pSlab: () => (p.slab = n),
    pScheme: () => (p.radScheme = v), pPipe: () => (p.pipeRule = v), pMainAt: () => (p.mainAt = Math.max(2, n || 7)), pUfhReg: () => (p.ufhRegime = v), pUfhStep: () => (p.ufhStep = n), pUfhCover: () => (p.ufhCover = v),
    rUfh: () => (r.ufh = e.target.checked), rUfhStep: () => (r.ufhStep = opt(v)), rUfhCover: () => (r.ufhCover = v || undefined),
    pRad: () => (p.radType = v), pPtype: () => (p.panelType = n), pPh: () => (p.panelH = n), pMetal: () => (p.cableMetal = v),
    rKind: () => { rd.kind = v || undefined; rd.size = undefined; },
    rSize: () => (rd.size = opt(v)), rPtype: () => (rd.ptype = opt(v)), rPh: () => (rd.ph = opt(v)),
    iLt: () => { it.ltype = v; delete it.n; delete it.watts; if (!LIGHT_TYPES[v].wall) delete it.h; },
    iN: () => (it.n = Math.max(1, n || 1)), iW: () => (it.watts = opt(v)), iH: () => (it.h = opt(v)),
    pCirc: () => (p.circ = v), pLoop: () => (p.loop = v), pFuel: () => (p.fuel = v),
    pPit: () => (p.pit = n), pElec: () => (p.elecMode = v), pVent: () => (p.sewerVent = v),
    iSw: () => (it.sw = v || undefined), iVol: () => (it.vol = v === "auto" ? "auto" : n), iPlace: () => { it.place = v; delete it.stand; }, iStand: () => (it.stand = n), iDepth: () => (it.depth = n),
    iPump: () => (it.pump = e.target.checked), iHyg: () => (it.hyg = e.target.checked), iBt: () => { it.btype = v; delete it.bsize; }, iBs: () => (it.bsize = v),
    cFeed: () => (p.boxCable = { ...(p.boxCable || {}), feed: v }), cLight: () => (p.boxCable = { ...(p.boxCable || {}), light: v }),
    cSock: () => (p.boxCable = { ...(p.boxCable || {}), socket: v }), cPow: () => (p.boxCable = { ...(p.boxCable || {}), power: v }),
  }[id];
  if (!set) return ctx.discardCommit();
  set(); ctx.changed();
});
$("side").addEventListener("click", (e) => {
  if (e.target.id === "del") removeSel();
  if (e.target.id === "dup") copySel();
  if (e.target.id === "copyFloor") copyFloor();
  if (e.target.dataset.wc) { ctx.commit(); ctx.p.wallColor = e.target.dataset.wc; ctx.changed(); }
  if (e.target.id === "radReset") {
    const rd = (ctx.p.radiators || []).find((x) => x.id === ctx.sel?.id);
    if (!rd) return;
    ctx.commit();
    const room = ctx.p.rooms.find((x) => x.id === rd.room);
    if (room) room.radManual = false;
    ctx.p.radiators = ctx.p.radiators.filter((x) => x.room !== rd.room);
    ctx.sel = null; ctx.changed();
  }
  if (e.target.id === "rRot" || e.target.id === "rMir") {
    const r = ctx.p.rooms.find((x) => x.id === ctx.sel?.id);
    if (!r?.pts) return;
    ctx.commit();
    loosenDims(ctx.p, r.id);
    if (e.target.id === "rRot") rotateRoom(r); else mirrorRoom(ctx.p, r);
    ctx.changed();
  }
  if (e.target.id === "rot") {
    const i = ctx.p.items.find((x) => x.id === ctx.sel.id);
    ctx.commit(); i.rot = (stairTurns(i) + 1) % 4; ctx.changed();
  }
  if (e.target.id === "sFlip") {
    const i = ctx.p.items.find((x) => x.id === ctx.sel.id);
    ctx.commit(); i.flip = !i.flip; ctx.changed();
  }
});
$("floors").addEventListener("click", (e) => { if (e.target.dataset.f) setFloor(+e.target.dataset.f); });
$("o-floor").addEventListener("change", () => show3D());
// Tanlangan obyektdan nusxa: xona ichidagi jihozlari, eshik va derazalari bilan ko'chiriladi
function copySel() {
  const { p, sel: s } = ctx; if (!s) return;
  const done = (type, id) => { ctx.sel = { type, id }; ctx.changed(); };
  if (s.type === "room") {
    const r = p.rooms.find((x) => x.id === s.id); if (!r) return;
    const t = p.wallT, v = fv(p, floorOf(r)), right = Math.max(...v.rooms.map((q) => q.x + q.w)) + t;
    // Yonidagi birinchi bo'sh joy, bo'lmasa uyning o'ng tomoni
    const spot = [[r.x + r.w + t, r.y], [r.x - r.w - t, r.y], [r.x, r.y + r.d + t], [r.x, r.y - r.d - t]]
      .find(([x, y]) => !v.rooms.some((q) => x < q.x + q.w && q.x < x + r.w && y < q.y + q.d && q.y < y + r.d)) || [right, r.y];
    ctx.commit();
    const c = { ...JSON.parse(JSON.stringify(r)), id: uid(), x: spot[0], y: spot[1] };
    const same = p.rooms.filter((q) => q.name.replace(/ \d+$/, "") === r.name.replace(/ \d+$/, "")).length;
    c.name = `${r.name.replace(/ \d+$/, "")} ${same + 1}`;
    p.rooms.push(c);
    p.openings.push(...p.openings.filter((o) => o.room === r.id && o.kind !== "beam").map((o) => ({ ...o, id: uid(), room: c.id })));
    p.radiators = [...(p.radiators || []), ...(p.radiators || []).filter((o) => o.room === r.id).map((o) => ({ ...o, id: uid(), room: c.id }))];
    const ids = new Map(), inside = p.items.filter((i) => floorOf(i) === floorOf(r) && !ONE_ONLY.has(i.kind) && i.kind !== "stairs" && i.kind !== "riser" && inRoom(r, i.x, i.y));
    inside.forEach((i) => ids.set(i.id, uid()));
    p.items.push(...inside.map((i) => { const q = { ...i, id: ids.get(i.id), x: i.x + c.x - r.x, y: i.y + c.y - r.y }; if (q.sw) { if (ids.has(q.sw)) q.sw = ids.get(q.sw); else delete q.sw; } return q; }));
    return done("room", c.id);
  }
  if (s.type === "item") {
    const i = p.items.find((x) => x.id === s.id); if (!i) return;
    if (ONE_ONLY.has(i.kind)) return ctx.notice(`${ITEM_KINDS[i.kind].name} loyihada bitta bo'ladi, nusxa olinmaydi.`);
    const k = i.kind === "stairs" ? stairPlan(i, p) : kindOf(i), r = fv(p, floorOf(i)).rooms.find((q) => inRoom(q, i.x, i.y)), g = Math.max(k.w, k.d) + 10;
    const spot = [[g, 0], [-g, 0], [0, g], [0, -g]].map(([a, b]) => [i.x + a, i.y + b])
      .find(([x, y]) => (!r || inRoom(r, x, y)) && !p.items.some((q) => floorOf(q) === floorOf(i) && Math.hypot(q.x - x, q.y - y) < 15)) || [i.x + 20, i.y + 20];
    ctx.commit();
    const c = { ...i, id: uid(), x: spot[0], y: spot[1] };
    p.items.push(c); return done("item", c.id);
  }
  if (s.type === "dim") {
    const m = (p.dims || []).find((x) => x.id === s.id); if (!m) return;
    ctx.commit();
    const c = { ...m, id: uid(), off: m.off + (m.off < 0 ? -40 : 40) };
    p.dims.push(c); return done("dim", c.id);
  }
  // Eshik, deraza va radiator: shu xona devoridagi eng yaqin bo'sh joyga
  const list = s.type === "open" ? p.openings : p.radiators || [], o = list.find((x) => x.id === s.id), r = o && p.rooms.find((x) => x.id === o.room);
  if (!r) return;
  if (o.kind === "beam") return ctx.notice("Rigeldan nusxa olinmaydi: boshqa devorni \"Rigel\" asbobi bilan oching.");
  const width = (x) => (s.type === "open" ? x.w : ctx.res.heat.rads.find((q) => q.id === x.id)?.w || 80), w = width(o), v = fv(p, floorOf(r));
  // Qo'shni xonaga yozilgan ochilmalar ham joyni band qiladi
  const busy = (side, off) => {
    if (list.some((x) => x.room === r.id && x.side === side && Math.abs(x.off - off) < (w + width(x)) / 2 + 10)) return true;
    const inf = sideInfo(r, side, off), t = p.wallT / 2, [x, y] = inf.at(off);
    return v.openings.some((q) => { const z = openingRect(v, q); return z && inOpening(z, x + inf.nx * t, y + inf.ny * t, w / 2 + 5, 1); });
  };
  let best = null;
  for (const side of sidesOf(r)) {
    const len = sideInfo(r, side).len;
    for (let off = w / 2 + 5; off <= len - w / 2 - 5; off += 5) {
      const d = side === o.side ? Math.abs(off - o.off) : 1e4 + off;
      if ((!best || d < best.d) && !busy(side, off)) best = { side, off, d };
    }
  }
  if (!best) return ctx.notice("Xona devorlarida nusxa uchun bo'sh joy yo'q.");
  ctx.commit();
  const c = { ...o, id: uid(), side: best.side, off: best.off };
  list.push(c); done(s.type, c.id);
}
function removeSel() {
  const { p, sel: s } = ctx; if (!s) return;
  ctx.commit();
  if (s.type === "room") {
    p.rooms = p.rooms.filter((r) => r.id !== s.id); p.openings = p.openings.filter((o) => o.room !== s.id);
    p.radiators = (p.radiators || []).filter((o) => o.room !== s.id);
  }
  if (s.type === "open") p.openings = p.openings.filter((o) => o.id !== s.id);
  if (s.type === "dim") p.dims = p.dims.filter((m) => m.id !== s.id);
  if (s.type === "item") p.items = p.items.filter((i) => i.id !== s.id);
  if (s.type === "rad") p.radiators = (p.radiators || []).filter((i) => i.id !== s.id);
  ctx.sel = null; ctx.changed();
}
function history(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(ctx.p));
  ctx.p = JSON.parse(from.pop()); ctx.sel = null;
  recompute(); save();
}
$("undo").onclick = () => history(ctx.undo, ctx.redo);
$("redo").onclick = () => history(ctx.redo, ctx.undo);
addEventListener("keydown", (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? history(ctx.redo, ctx.undo) : history(ctx.undo, ctx.redo); }
  if (editor.dd && (e.key === "Escape" || e.key === "Backspace")) { e.preventDefault(); return editor.dimBack(); }
  if (editor.draft && ctx.tool === "poly") {
    if (e.key === "Enter") return editor.finishDraft();
    if (e.key === "Backspace") { e.preventDefault(); return editor.undoPoint(); }
    if (e.key === "Escape") return editor.cancelDraft();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && ctx.sel) { e.preventDefault(); return copySel(); }
  if (e.key === "Delete") removeSel();
  if (e.key === "Escape") { ctx.tool = "select"; renderTools(); }
});
function replace(p) { ctx.undo.push(JSON.stringify(ctx.p)); ctx.p = p; ctx.sel = null; ctx.floor = 0; view3dFramed = false; recompute(); save(); setTab("plan"); }
$("new").onclick = () => { replace(emptyProject()); ctx.tool = "room"; renderTools(); };
$("sample").onclick = () => replace(sampleProject());
$("export").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(ctx.p, null, 2)], { type: "application/json" }));
  a.download = `${ctx.p.name.replace(/[^\p{L}\p{N}]+/gu, "_")}.json`;
  a.click(); URL.revokeObjectURL(a.href);
};
$("import").onclick = () => $("file").click();
$("file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { replace(normalize(JSON.parse(await f.text()))); }
  catch (err) { alert("Fayl o'qilmadi: JSON loyiha fayli kerak."); }
  e.target.value = "";
};
$("print").onclick = () => print();
// Hisobni Projecty brendi bilan yuklab olish
const exportRep = async (kind) => {
  if (!repRows.length) renderRep();
  const { exportPdf, exportXlsx } = await import("./export.js");
  const price = (r) => priceOf(r, ctx.p.prices);
  const btn = $(kind), label = btn.textContent;
  btn.disabled = true;
  try {
    if (kind === "pdf") {
      // Reja va 3D rasmlar bilan: rasmlar alohida, ko'rinmaydigan oynada chiziladi
      const sys = { heat: partOn(ctx.p, "heat"), elec: partOn(ctx.p, "elec"), plumb: partOn(ctx.p, "plumb") };
      const meta = { name: ctx.p.name, project: ctx.p, parts: partNames(ctx.p), variants: repVars };
      if (fv(ctx.p, 0).rooms.length || ctx.p.rooms.length) {
        const { snapshots } = await import("./view3d.js");
        const total = 6 + ctx.p.rooms.filter((r) => floorOf(r) < (ctx.p.floors || 1)).length * 4;
        let done = 0;
        btn.textContent = `3D 0/${total}`;
        meta.shots = await snapshots(ctx.p, ctx.res, { sys, onStep: () => (btn.textContent = `3D ${++done}/${total}`) });
      }
      btn.textContent = "PDF…";
      await exportPdf(repRows, price, meta);
    } else await exportXlsx(repRows, price, { name: ctx.p.name, parts: partNames(ctx.p), variants: repVars });
  } catch (e) { console.error(e); alert("Fayl tayyorlanmadi: " + e.message); }
  finally { btn.disabled = false; btn.textContent = label; }
};
$("repParts").addEventListener("change", (e) => {
  const k = e.target.dataset.part; if (!k) return;
  ctx.commit();
  ctx.p.repParts = { ...(ctx.p.repParts || {}), [k]: e.target.checked };
  ctx.changed();
});
$("xlsx").onclick = () => exportRep("xlsx");
$("pdf").onclick = () => exportRep("pdf");
document.querySelectorAll("#view3dWrap input").forEach((c) => c.addEventListener("change", () => show3D()));
$("modes").addEventListener("click", (e) => {
  if (!e.target.dataset.m) return;
  opt3d.mode = e.target.dataset.m;
  [...$("modes").children].forEach((b) => b.setAttribute("aria-pressed", b.dataset.m === opt3d.mode));
  show3D();
});

recompute();
setTab("plan");
