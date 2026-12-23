// Issiqlik yo'qotish, radiator tanlash, quvur yo'li va o'zi aylanish tekshiruvi.
import { ROOM_TYPES, WALL_MATERIALS } from "./model.js";
import { cornerExtra, coverage, extLength, floorList, floorOf, fv, isExterior, neighbour, onBeam, openGroups, inOpening, sideInfo, sidesOf, openingRect } from "./geometry.js";
import { roomArea, roomPer } from "./shape.js";
import { buildGrid, crossesBeam, multiFloor, riserPoint, routeTree, segLen } from "./route.js";
import { MAX_LOOP, entryPoint, meander, ufhRoom } from "./ufh.js";
import { RAD_KINDS, sizeRad, unitMax } from "./radiators.js";
import { treeFittings } from "./fittings.js";

const U_WIN = 1.6, U_DOOR = 2, U_CEIL = 0.5, U_FLOOR = 0.6, T_GROUND = 5, CEIL_K = 0.9;
const Q70 = 160, SEC_W = 9.3, SEC_L = 1.45, MAX_SEC = 14;
const BOILERS = [12, 15, 20, 25, 30, 40, 50, 60];
const RHO_80 = 971.8, RHO_55 = 985.7;
// Armaturali PPR PN25: dn tashqi diametr, id ichki diametr
const PIPES = [
  { dn: 20, id: 13.2 }, { dn: 25, id: 16.6 }, { dn: 32, id: 21.2 }, { dn: 40, id: 26.6 },
  { dn: 50, id: 33.4 }, { dn: 63, id: 42 }, { dn: 75, id: 50 }, { dn: 90, id: 60 },
];
// Qozon oldidagi po'lat qism: har liniyada 2 m, ichki kesimi PPR dan kichik emas
const STEEL = [{ dn: 20, id: 21.2 }, { dn: 25, id: 27.1 }, { dn: 32, id: 35.9 }, { dn: 40, id: 41 }, { dn: 50, id: 53 }, { dn: 65, id: 68 }];
const STEEL_M = 4;
// Quvur yo'li: har burilish taxminan 3 m qo'shimcha quvurga teng hisoblanadi, shunda magistral kam burilish bilan,
// radiatorlar yonidan ketma-ket o'tadi
const TURN = 15;

function fric(gLh, idMm) {
  const d = idMm / 1000, v = gLh / 3.6e6 / ((Math.PI / 4) * d * d), Re = Math.max((v * d) / 0.41e-6, 1);
  const f = Re < 2300 ? 64 / Re : 0.11 * Math.pow(0.2 / idMm + 68 / Re, 0.25);
  return (f / d) * 975 * v * v / 2;
}

function roomLoss(all, r, wallU, ti) {
  const p = fv(all, floorOf(r)), f = floorOf(r);
  const t = { ...ROOM_TYPES[r.type], ti };
  const A = roomArea(r) / 1e4, h = p.h / 100, dT = t.ti - p.tout;
  // Ustida isitiladigan qavat bo'lsa shiftdan, ostida bo'lsa poldan issiqlik yo'qolmaydi
  const openTop = f + 1 < (all.floors || 1) ? 1 - coverage(all, r, f + 1) : 1;
  const openBottom = f > 0 ? 1 - coverage(all, r, f - 1) : 1;
  const ops = p.openings.filter((o) => o.room === r.id || adjacent(p, o, r));
  let Awin = 0, Adoor = 0;
  for (const o of ops) {
    if (o.room !== r.id || !isExterior(p, r, o.side, o.off) || o.kind === "door" || o.kind === "beam") continue;
    const a = (o.w * o.h) / 1e4;
    if (o.kind === "window") Awin += a; else Adoor += a;
  }
  // Tashqi devor uzunligi burchak qalinligi bilan olinadi
  const L = sidesOf(r).reduce((s, q) => {
    const e = extLength(p, r, q);
    return s + (e ? e + cornerExtra(r, q, p.wallT) : 0);
  }, 0) / 100;
  const Awall = Math.max(0, L * h - Awin - Adoor);
  const parts = {
    wall: Awall * wallU * dT,
    win: Awin * U_WIN * dT,
    door: Adoor * U_DOOR * dT,
    ceil: A * openTop * U_CEIL * CEIL_K * dT,
    floor: f === 0 ? A * U_FLOOR * Math.max(0, t.ti - T_GROUND) : A * openBottom * U_CEIL * dT,
    air: 0.34 * A * h * t.n * dT,
  };
  return { A, parts, Q: Object.values(parts).reduce((a, b) => a + b, 0) };
}
const adjacent = () => false;

// Radiator joylari: avval tashqi deraza tagi, keyin tashqi devor, oxirida ichki devor
function radiatorSpots(p, r) {
  const items = p.items.filter((i) => i.x > r.x - 40 && i.x < r.x + r.w + 40 && i.y > r.y - 40 && i.y < r.y + r.d + 40);
  const quads = p.openings.map((o) => openingRect(p, o)).filter(Boolean), rects = quads.filter((q) => !q.f), slant = quads.filter((q) => q.f);
  const blocked = (x, y, half) => slant.some((q) => inOpening(q, x, y, half + 15, 60)) || rects.some((q) => x > q.x - half - 15 && x < q.x + q.w + half + 15 && y > q.y - 60 && y < q.y + q.d + 60)
    || rects.some((q) => y > q.y - half - 15 && y < q.y + q.d + half + 15 && x > q.x - 60 && x < q.x + q.w + 60)
    || items.some((i) => Math.hypot(i.x - x, i.y - y) < half + 45);
  const out = [];
  for (const o of p.openings) {
    if (o.room === r.id && o.kind === "window") out.push({ side: o.side, off: o.off, rank: isExterior(p, r, o.side, o.off) ? 0 : 3 });
  }
  for (const side of sidesOf(r)) {
    const len = sideInfo(r, side).len;
    // Ko'pburchakda kalta devorlar ham bor: 80 sm dan boshlab o'rtasiga qo'yiladi
    const from = r.pts && len >= 80 && len < 120 ? len / 2 : 60;
    for (let off = from; off <= Math.max(len - 60, from === 60 ? 0 : from); off += 30) {
      const s = sideInfo(r, side, off), [x, y] = s.at(off);
      const [ix, iy] = [x - s.nx * 8, y - s.ny * 8];
      if (blocked(ix, iy, 40)) continue;
      out.push({ side, off, rank: isExterior(p, r, side, off) ? 1 : 2 });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

export function computeHeating(p) {
  const [ts, tr] = p.regime.split("/").map(Number);
  const tm = (ts + tr) / 2, dt = ts - tr;
  const lam = WALL_MATERIALS[p.wallMaterial].lam;
  const wallU = 1 / (0.2 + p.wallT / 100 / lam + p.ins / 100 / 0.04);
  const totals = { wall: 0, win: 0, door: 0, ceil: 0, floor: 0, air: 0 };
  const rooms = [], rads = [];
  const warnings = [];

  // Rigel bilan ochiq tutashgan xonalar: havosi umumiy, shuning uchun harorati bir xil (eng issig'i bo'yicha)
  const views = new Map(floorList(p).map((f) => [f, fv(p, f)])), groups = new Map();
  for (const v of views.values()) for (const [id, g] of openGroups(v)) groups.set(id, g);
  const pre = p.rooms.filter((r) => ROOM_TYPES[r.type].heated && floorOf(r) < (p.floors || 1)).map((r) => {
    const f = floorOf(r), g = groups.get(r.id), ti = Math.max(...g.map((q) => ROOM_TYPES[q.type].ti));
    const l = roomLoss(p, r, wallU, ti);
    // Iliq pol bo'lsa, yetmagan qismini radiator beradi
    const uf = r.ufh ? ufhRoom(r, p, ti) : null;
    const own = (p.radiators || []).filter((q) => q.room === r.id);
    const spots = p.noRads || r.radManual ? [] : radiatorSpots(views.get(f), r);
    return { r, f, g, ti, l, uf, own, spots, rest: uf ? Math.max(0, l.Q - uf.power) : l.Q, can: !p.noRads && (r.radManual ? own.length > 0 : spots.length > 0) };
  });
  for (const g of new Set(pre.map((x) => x.g))) {
    if (g.length < 2) continue;
    const list = pre.filter((x) => x.g === g);
    // Bir xonadagi iliq poldan ortgan issiqlik ochiq qo'shnisiga o'tadi
    let extra = list.reduce((a, x) => a + (x.uf ? Math.max(0, x.uf.power - x.l.Q) : 0), 0);
    for (const x of list) { const k = Math.min(extra, x.rest); x.rest -= k; extra -= k; }
    // Devori qolmagan xonaning (masalan, xollning) issiqligini ochiq qo'shnilaridagi radiatorlar beradi
    const takers = list.filter((x) => x.can), sum = takers.reduce((a, x) => a + x.l.Q, 0);
    if (!takers.length) continue;
    for (const x of list.filter((q) => !q.can && q.rest > 0)) {
      for (const q of takers) q.rest += (x.rest * q.l.Q) / sum;
      x.rest = 0; x.from = takers.map((q) => q.r.name).join(", ");
    }
  }

  for (const { r, f, g, ti, l, uf, own, spots, rest, from } of pre) {
    for (const k in totals) totals[k] += l.parts[k];
    const dTm = tm - ti;
    // Qo'lda boshqariladigan xonada foydalanuvchi qo'ygan radiatorlar, aks holda avtomatik joylar
    let entries;
    // noRads: "faqat iliq pol" variantini hisoblash uchun, radiator qo'yilmaydi
    if (p.noRads) entries = [];
    else if (r.radManual) entries = own;
    else if (rest < l.Q * 0.05) entries = [];
    else {
      const windows = spots.filter((s) => s.rank === 0).length;
      const units = Math.max(1, uf ? 1 : windows, Math.ceil(rest / unitMax(p.radType || "cast", p, dTm)));
      entries = [];
      for (const s of spots) {
        if (entries.length >= units) break;
        if (entries.some((c) => c.side === s.side && Math.abs(c.off - s.off) < 170)) continue;
        if (r.pts && entries.some((c) => { const a = sideInfo(r, c.side).at(c.off), b = sideInfo(r, s.side).at(s.off); return Math.hypot(a[0] - b[0], a[1] - b[1]) < 130; })) continue;
        entries.push({ side: s.side, off: s.off });
      }
      if (!entries.length) warnings.push(`${r.name}: radiator uchun bo'sh devor topilmadi.`);
    }
    if (entries.some((e) => onBeam(views.get(f), r, e.side, e.off))) warnings.push(`${r.name}: radiator rigel ostidagi ochiq joyda turibdi, u yerda devor yo'q. Uni boshqa devorga suring.`);
    if (r.radManual && !entries.length && !uf && !from) warnings.push(`${r.name}: radiator yo'q.`);
    const per = entries.length ? rest / entries.length : 0;
    let power = uf ? uf.power : 0;
    const labels = [];
    entries.forEach((e, idx) => {
      const s = sideInfo(r, e.side, e.off);
      const [x, y] = s.at(e.off);
      const z = sizeRad(e, p, per, dTm);
      power += z.power; labels.push(z.label);
      rads.push({
        ...z, no: rads.length + 1, id: e.id || `auto:${r.id}:${idx}`, manual: !!e.id, idx, room: r, floor: f, side: e.side, off: e.off,
        x: x - s.nx * 9, y: y - s.ny * 9, load: z.power, horiz: r.pts ? Math.abs(s.ny) > 0.7 : e.side === "n" || e.side === "s", ang: r.pts ? (Math.atan2(s.ty, s.tx) * 180) / Math.PI : undefined,
      });
    });
    if (g.length < 2 && (entries.length || uf) && power < l.Q * 0.95) warnings.push(`${r.name}: ${uf ? "iliq pol va radiatorlar" : "radiatorlar"} ${Math.round(l.Q - power)} W kam beradi.`);
    const same = labels.every((x) => x === labels[0]);
    let label = !labels.length ? "" : same ? `${labels.length} × ${labels[0]}` : labels.join(", ");
    if (uf) label = `iliq pol ${Math.round(uf.power)} W` + (label ? ` + ${label}` : "");
    rooms.push({ r, floor: f, A: l.A, Q: l.Q, power, label: label || (from ? `ochiq: ${from}` : "yo'q"), units: entries.length, ti, short: power < l.Q * 0.95, manual: !!r.radManual, ufh: uf });
  }

  // Ochiq xonalarda issiqlik yetishi birgalikda tekshiriladi
  for (const g of new Set(pre.map((x) => x.g))) {
    if (g.length < 2) continue;
    const list = rooms.filter((x) => g.includes(x.r)), need = list.reduce((a, x) => a + x.Q, 0), have = list.reduce((a, x) => a + x.power, 0);
    const short = have < need * 0.95;
    list.forEach((x) => (x.short = short && x.short));
    if (short) warnings.push(`${g.map((r) => r.name).join(" + ")} (ochiq): isitish ${Math.round(need - have)} W kam beradi.`);
  }
  for (const o of p.openings.filter((q) => q.kind === "beam")) {
    const r = p.rooms.find((q) => q.id === o.room);
    if (!r || floorOf(r) >= (p.floors || 1)) continue;
    const n = neighbour(views.get(floorOf(r)), r, o.side, o.off);
    if (!n) warnings.push(`${r.name}: rigel ortida xona yo'q, u tashqariga ochilib qolgan. Issiqlik hisobida bu joy devor deb olindi.`);
    else if (ROOM_TYPES[r.type].heated !== ROOM_TYPES[n.type].heated) warnings.push(`${r.name} va ${n.name}: isitiladigan xona isitilmaydigan xonaga ochiq. Bu yerga devor va eshik kerak, issiqlik hisobida u devor deb olindi.`);
  }

  const Q = rooms.reduce((a, x) => a + x.Q, 0);
  const grav = p.circ !== "pump", solid = p.fuel === "solid";
  const margin = solid ? 1.3 : 1.15;
  const need = (Q * margin) / 1000;
  const boilerKw = BOILERS.find((b) => b >= need) || BOILERS[BOILERS.length - 1];
  const boiler = p.items.find((i) => i.kind === "boiler");
  const flow = (w) => w / (1.163 * dt);
  const out = {
    rooms, rads, Q, need, boilerKw, totals, wallU, warnings, secs: rads.reduce((a, x) => a + (x.sec || 0), 0),
    segs: [], lens: {}, gravity: null, flow: flow(Q), boiler,
    topSupply: grav,
  };
  warnings.push(...schemeWarnings(p));

  const ufhRooms = rooms.filter((x) => x.ufh);
  const collector = p.radScheme === "collector";
  if (ufhRooms.length && p.circ === "gravity") warnings.push("Iliq pol nasossiz ishlamaydi: aralashtirish uzeli va nasos kerak.");
  if (ufhRooms.length && p.circ === "hybrid") warnings.push("Elektr uzilganda iliq pol ishlamaydi, faqat radiatorlar isitadi.");
  if (collector && grav) warnings.push("Nurli (kollektorli) sxema qarshiligi katta, elektrsiz aylanishga mos emas.");
  out.ufh = []; out.manifolds = []; out.starSegs = []; out.starLens = {};

  if (!boiler) {
    if (rads.length || ufhRooms.length) warnings.push("Qozon qo'yilmagan, quvurlar chizilmadi.");
    return out;
  }

  // Kollektorlar: qo'yilganlari, yetmagan qavatga avtomatik
  const live = (p.floors || 1);
  const mans = p.items.filter((i) => i.kind === "manifold" && floorOf(i) < live)
    .map((i) => ({ id: i.id, x: i.x, y: i.y, floor: floorOf(i), load: 0, ports: 0, ufhPorts: 0, auto: false }));
  const needF = new Set([...ufhRooms.map((x) => x.floor), ...(collector ? rads.map((r) => r.floor) : [])]);
  for (const f of needF) {
    if (mans.some((m) => m.floor === f)) continue;
    const at = floorOf(boiler) === f ? { x: boiler.x + 80, y: boiler.y } : riserPoint(p, boiler, f);
    mans.push({ id: `auto-man-${f}`, x: at.x, y: at.y, floor: f, load: 0, ports: 0, ufhPorts: 0, auto: true });
    warnings.push(`${f + 1}-qavatda kollektor avtomatik joylandi. "Kollektor" asbobi bilan o'zingiz qo'yishingiz mumkin.`);
  }
  const nearest = (f, x, y) => mans.filter((m) => m.floor === f).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  const cache = new Map(), gridOf = (f) => { if (!cache.has(f)) cache.set(f, Object.assign(buildGrid(fv(p, f), { beam: 2, outside: 25 }), { turn: TURN })); return cache.get(f); };
  const star = (m, t, kind) => {
    const r = routeTree(gridOf(m.floor), m, [t]);
    const len = r.length;
    out.starSegs.push(...r.segs.map((s) => ({ ...s, floor: m.floor, kind })));
    return len;
  };
  for (const x of ufhRooms) {
    const m = nearest(x.floor, x.r.x + x.r.w / 2, x.r.y + x.r.d / 2);
    const e = entryPoint(x.r, m);
    const feed = star(m, e, "ufh");
    const loops = Math.max(1, Math.ceil(x.ufh.len / (MAX_LOOP - 2 * Math.min(feed, 30))));
    const pipe = x.ufh.len + loops * 2 * feed;
    m.load += x.ufh.power; m.ports += loops; m.ufhPorts += loops;
    out.ufh.push({ room: x.r, floor: x.floor, ...x.ufh, loops, feed, pipe, manifold: m.id, pattern: meander(x.r, x.ufh.step, loops, x.ufh.blocks) });
  }
  if (collector) for (const r of rads) {
    const m = nearest(r.floor, r.x, r.y);
    const len = star(m, { x: r.x, y: r.y }, "rad");
    m.load += r.power; m.ports += 1;
    out.starLens[r.power > 1500 ? 20 : 16] = (out.starLens[r.power > 1500 ? 20 : 16] || 0) + len * 2;
  }
  out.manifolds = mans.filter((m) => m.ports);
  out.ufhPipe = out.ufh.reduce((a, u) => a + u.pipe, 0);

  // Yuk ichida radiatorlar soni ham yashiringan: har radiator ENC qo'shadi. Shunda har bir bo'lakdan nechta radiator ta'minlanishi ma'lum
  const ENC = 1e7;
  const mainTargets = [
    ...(collector ? [] : rads.map((r) => ({ x: r.x, y: r.y, floor: r.floor, load: r.power + ENC }))),
    ...out.manifolds.map((m) => ({ x: m.x, y: m.y, floor: m.floor, load: m.load + 2 * ENC })),
  ];
  // Tashqarisi qimmat: quvur xonalar orasidagi ochiq havodan o'tsa muzlaydi
  const net = multiFloor(p, boiler, mainTargets, { turn: TURN, farFirst: true, open: 4, outside: 25 });
  // Issiq suv cherdakdan tushsa, u yerda devor yo'q: issiq liniya alohida, to'g'riroq yo'l bilan tortiladi.
  // Cherdak faqat uy ustida, tashqarisi qimmat; eshik va devorlar to'siq emas
  const supTargets = grav ? mainTargets.map((t) => ({ ...t })) : null;
  const sup = grav ? multiFloor(p, boiler, supTargets, { turn: TURN, farFirst: true, door: 1.1, wall: 1.1, outside: 6 }) : null;
  const split = (load) => { const n = Math.floor(load / ENC); return { n, w: load - n * ENC }; };
  for (const n of [net, sup].filter(Boolean)) {
    for (const s of n.segs) Object.assign(s, { count: split(s.load).n, load: split(s.load).w });
    for (const q of n.risers) Object.assign(q, { count: split(q.load).n, load: split(q.load).w });
  }
  if (sup && !sup.ok) warnings.push("Cherdakda ba'zi radiatorlarga issiq suv yo'li topilmadi.");
  if (!net.ok) warnings.push("Ba'zi radiatorlarga quvur yo'li topilmadi.");
  out.risers = net.risers;
  if (net.risers.some((q) => q.auto)) warnings.push("Stoyak avtomatik joylandi. Reja bo'limida o'zingiz qo'yishingiz mumkin.");

  // Eng uzun halqa bo'yicha taxminiy qarshilik
  if (floorList(p).some((f) => crossesBeam(views.get(f), net.segs.filter((s) => floorOf(s) === f)))) warnings.push("Qaytish yoki issiq suv quvuri rigel ochgan joydan, poldan o'tadi: u yerda uni polga, styajka ichiga izolyatsiya bilan yotqizing.");
  const longest = Math.max(0, ...rads.map((r) => Math.hypot(r.x - boiler.x, r.y - boiler.y) / 100)) * 2.6;
  // O'zi aylanishda bosim: issiq va sovuq suv og'irligi farqi, qozon chuquriga bog'liq
  const H = 0.42 + p.pit / 100 - 0.55;
  const head = 9.81 * H * (RHO_55 - RHO_80) + 80;
  // Nasossiz: har metrga ruxsat etilgan qarshilik shunday tanlanadiki, eng uzun halqa bosimning 90 % idan oshmasin
  const Rmax = Math.max(0.5, (head * 0.9 - 15) / Math.max(1, longest * 1.4));
  const size = (w, grav) => {
    if (grav) {
      const g = w / (1.163 * 25);
      return PIPES.find((d) => d.dn >= 25 && fric(g, d.id) <= Rmax) || PIPES[PIPES.length - 1];
    }
    const g = flow(w);
    return PIPES.find((d) => (g / 3.6e6) / ((Math.PI / 4) * (d.id / 1000) ** 2) <= 0.7) || PIPES[PIPES.length - 1];
  };
  // Ustalar qoidasi: magistral radiatorlar soniga qarab 32 yoki 40, magistraldan radiatorga 25. "calc" bo'lsa gidravlik hisob
  const byCount = p.pipeRule !== "calc";
  const total = mainTargets.reduce((a, t) => a + Math.floor(t.load / ENC), 0);
  const mainDn = total >= (p.mainAt || 7) ? 40 : 32;
  const pipe = (dn) => PIPES.find((d) => d.dn === dn);
  const pick = (s) => (byCount ? pipe(s.count >= 2 ? mainDn : 25) : size(s.load, grav));
  out.mainDn = byCount ? mainDn : null;
  // Quvur uzunligi diametr bo'yicha. Issiq liniya alohida bo'lmasa, qaytish bilan bir xil yo'l: ikki baravar
  const sumL = {}, lines = sup ? 1 : 2;
  const sized = (list) => list.map((s) => {
    const d = pick(s), len = segLen(s);
    sumL[d.dn] = (sumL[d.dn] || 0) + len * lines;
    return { ...s, dn: d.dn, id: d.id, len, main: s.count >= 2 };
  });
  out.segs = sized(net.segs);
  out.supSegs = sup ? sized(sup.segs) : null;
  for (const q of net.risers) {
    const d = pick(q);
    sumL[d.dn] = (sumL[d.dn] || 0) + q.len * 2;
    q.dn = d.dn; q.id = d.id;
  }
  out.lens = sumL;
  // Magistral radiator yonidan o'tib ketsa, radiator unga troynik bilan ulanadi (ketma-ket troynikli sxema)
  const onRun = (s, [x, y]) => s.pts.some((q, i) => i && x >= Math.min(q[0], s.pts[i - 1][0]) && x <= Math.max(q[0], s.pts[i - 1][0]) && y >= Math.min(q[1], s.pts[i - 1][1]) && y <= Math.max(q[1], s.pts[i - 1][1]));
  const taps = (targets, segs) => collector ? [] : targets.slice(0, rads.length).filter((t) => t.deg >= 2 && t.at).map((t) => {
    const through = segs.filter((s) => s.floor === t.floor && onRun(s, t.at));
    return { floor: t.floor, x: t.at[0], y: t.at[1], dn: Math.max(25, ...through.map((s) => s.dn)) };
  });
  out.taps = taps(mainTargets, out.segs);
  out.supTaps = sup ? taps(supTargets, out.supSegs) : null;
  out.pipeTotal = Object.values(sumL).reduce((a, b) => a + b, 0);
  // Qozon oldidagi qism po'lat, shuncha PPR kamayadi
  const mainPipe = byCount ? pipe(mainDn) : size(Q, grav);
  // Devorga osiladigan gaz qozoni past haroratda ishlaydi va PPR ga to'g'ridan ulanadi, po'lat kerak emas
  const wallGas = p.fuel !== "solid" && p.circ === "pump";
  out.steelPipe = wallGas ? null : STEEL.find((d) => d.id >= mainPipe.id) || STEEL[STEEL.length - 1];
  if (out.steelPipe && sumL[mainPipe.dn]) sumL[mainPipe.dn] = Math.max(0, sumL[mainPipe.dn] - STEEL_M);

  const volPipes = [...out.segs, ...(out.supSegs || out.segs)].reduce((a, s) => a + (Math.PI / 4) * (s.id / 100) ** 2 * s.len * 10, 0);
  out.volume = rads.reduce((a, x) => a + x.litre, 0) + volPipes + 40 + out.ufhPipe * 0.113;
  out.tank = Math.ceil((out.volume * 0.06) / 10) * 10;
  out.vessel = [8, 12, 18, 24, 35, 50, 80].find((v) => v >= (out.volume * 0.04) / (1 - 1.5 / 3)) || 100;

  if (grav) {
    const G = Q / (1.163 * 25);
    // Tanlangan magistral bilan qarshilik; 32/40 qoidasida u hisobdagidan ingichka bo'lishi mumkin
    const main = mainPipe;
    const loss = fric(G, main.id) * longest * 1.4 + 15;
    if (byCount && main.id < size(Q, true).id) out.gravity_hint = `Elektrsiz aylanish uchun hisob bo'yicha magistral Ø${size(Q, true).dn} bo'lishi kerak.`;
    out.gravity = { H, head, loss, ok: H > 0.3 && loss <= head * 0.9 };
    if (H <= 0.3) warnings.push("Qozon radiatorlardan yetarli past emas. Qozonxona polini chuqurroq qiling.");
    if (!out.gravity.ok) warnings.push((p.circ === "gravity" ? "Bosim yetmaydi, bu tizim nasossiz ishlamaydi." : "Elektr uzilganda to'liq issiqlik yetmaydi.") + (out.gravity_hint ? " " + out.gravity_hint : ""));
  }
  return out;
}

// Tanlangan sxema nimaga e'tibor talab qilishini aytadi
function schemeWarnings(p) {
  const w = [], solid = p.fuel === "solid", grav = p.circ !== "pump";
  if (!solid && grav) w.push("Oddiy devorga osma gaz qozoni elektrsiz ishlamaydi. Elektrga bog'liq bo'lmagan gaz qozoni kerak.");
  if (solid && p.loop === "closed" && p.circ !== "gravity") w.push("Yopiq tizimda qattiq yoqilg'i qozoni elektr uzilganda qizib ketishi mumkin. Xavfsizlik guruhi va termik to'kish klapani shart.");
  if (solid && p.loop === "closed" && p.circ === "gravity") w.push("Yopiq tizimda qattiq yoqilg'i qozoniga termik to'kish klapani shart.");
  if (solid && p.circ === "pump") w.push("Elektr uzilsa, suv aylanmaydi, qozon esa yonishda davom etadi. Zaxira quvvat manbai kerak.");
  if (p.loop === "open") w.push("Ochiq tizimda suvga havo tegadi: bakdagi suv sathini kuzating.");
  if (solid) w.push("PPR 95 °C dan oshsa buziladi. Qozon suvi 90 °C dan oshmasligi kerak: faqat armaturali PN25 quvur va harorat cheklovi ishlating.");
  return w;
}

// Tanlangan tizim tarkibi, sahifada ro'yxat bo'lib chiqadi
export function schemeParts(p, h) {
  const a = [];
  const wallGas = p.fuel !== "solid" && p.circ === "pump";
  a.push(p.fuel === "solid" ? `Qattiq yoqilg'i qozoni ${h.boilerKw} kW, havo ventilyatori bilan` : wallGas ? `Devorga osiladigan gaz qozoni ${h.boilerKw} kW: nasos, 8 l membranali bak va xavfsizlik guruhi ichida` : `Polga qo'yiladigan gaz qozoni ${h.boilerKw} kW, elektrga bog'liq emas`);
  if (p.circ === "pump") a.push(...(wallGas ? [] : ["Aylanma nasos, ikki tomonida kran"]), "Quvurlar polda, ikkala liniya pastda");
  if (p.circ === "gravity") a.push("Nasos yo'q, elektrga bog'liq emas", "Issiq suv cherdakdan tushadi, qaytish polda");
  if (p.circ === "hybrid") a.push("Nasos bypass tarmog'ida, kranlar bilan", "Teskari klapan: tok o'chsa suv nasosni aylanib o'tadi", "Issiq suv cherdakdan tushadi, qaytish polda");
  if (p.loop === "open") a.push(`Ochiq kengayish baki ${h.tank || 20} l, eng baland nuqtada, izolyatsiyali`, "Qozondan bakka kengayish quvuri: unga kran qo'yilmaydi", "To'kish quvuri bakdan pastga", "Havo bak orqali chiqadi");
  else if (wallGas) a.push((h.vessel || 0) > 8 ? `Qozondagi bak yetmaydi: qo'shimcha membranali bak kerak` : "Qozondagi membranali bak tizimga yetadi");
  else a.push(`Yopiq membranali bak ${h.vessel || 18} l, servis krani bilan`, "Xavfsizlik guruhi to'plami qozon chiqishida: klapan 3 bar, avtomatik havo chiqargich, manometr. Klapan bilan qozon orasida kran bo'lmaydi", "Klapan to'kish quvuri kanalizatsiyaga");
  if (p.fuel === "solid" && p.loop === "closed") a.push("Termik to'kish klapani, sovuq suv bilan sovitadi");
  if (p.fuel === "solid" && p.circ === "pump") a.push("Uch yo'lli klapan 55 °C: qozon qaytishini isitib, kondensat va smola hosil bo'lishidan saqlaydi");
  const sec = (p.radType || "cast") !== "panel" || (p.radiators || []).some((r) => r.kind && r.kind !== "panel");
  a.push(...(p.fuel === "solid" ? ["Qozonda termometr bor, qaytish liniyasida qo'shimcha termometr"] : []), "Loyqa filtr qaytish liniyasida, qozon oldida", "To'ldirish krani teskari klapan bilan, to'kish krani eng past nuqtada",
    sec ? "Har radiatorda ikki kran, seksiyali radiatorda Mayevskiy krani" : "Har radiatorda ikki kran. Panel radiator havo chiqargich, probka va kronshteyn bilan keladi",
    "PPR PN25 armaturali quvur", ...(h.steelPipe ? [`Qozon oldida po'lat quvur Ø${h.steelPipe.dn}, har liniyada 2 m`] : ["Qozon PPR quvurga amerikanka bilan to'g'ridan ulanadi"]),
    p.fuel === "solid" ? "Izolyatsiyali tutun quvuri, tortish regulyatori bilan" : wallGas ? "Koaksial tutun quvuri" : "Zanglamas tutun quvuri");
  return a;
}

export function heatingBom(p, h) {
  const rows = [];
  if (!h.rads.length && !h.ufh?.length) return rows;
  const G = "Isitish", solid = p.fuel === "solid";
  // Faqat nasosli tizimdagi gaz qozoni devorga osiladi: nasos, membranali bak va xavfsizlik guruhi uning ichida bo'ladi
  const wallGas = !solid && p.circ === "pump";
  const boilerName = solid ? "Qattiq yoqilg'i qozoni" : wallGas ? "Devorga osiladigan gaz qozoni (nasos, bak va xavfsizlik guruhi ichida)" : "Polga qo'yiladigan gaz qozoni, elektrga bog'liq emas";
  rows.push({ g: G, k: "boiler", name: boilerName, spec: `${h.boilerKw} kW`, unit: "dona", qty: 1 });
  for (const kind of ["cast", "bimetal"]) {
    const n = h.rads.filter((r) => r.kind === kind).reduce((a, r) => a + r.sec, 0);
    if (n) rows.push({ g: G, k: "rad_" + kind, name: `${RAD_KINDS[kind].name} radiator`, spec: "o'qi 500 mm", unit: "seksiya", qty: n });
  }
  const panels = {};
  h.rads.filter((r) => r.kind === "panel").forEach((r) => (panels[r.label] = (panels[r.label] || 0) + 1));
  for (const [spec, n] of Object.entries(panels)) rows.push({ g: G, k: "panel_" + spec, name: "Po'lat panel radiator", spec, unit: "dona", qty: n });
  // Har bir radiator uchun mayda qismlar. Panel radiator havo chiqargich, probka va kronshteynlari bilan keladi
  const R = h.rads.length, secR = h.rads.filter((r) => r.kind !== "panel");
  if (R) {
    rows.push({ g: G, k: "radval", name: "Radiator krani, amerikanka bilan", spec: "1/2\", to'la kesimli", unit: "dona", qty: R * 2 });
    if (secR.length) {
      rows.push({ g: G, k: "mayev", name: "Mayevskiy krani (havo chiqargich)", spec: "1/2\"", unit: "dona", qty: secR.length });
      rows.push({ g: G, k: "plugs", name: "Radiator probka va zaglushkalari to'plami", spec: "1\" × 1/2\"", unit: "to'plam", qty: secR.length });
      rows.push({ g: G, k: "brack", name: "Radiator kronshteyni", spec: "devorga", unit: "dona", qty: secR.reduce((a, r) => a + (r.sec > 10 ? 4 : 3), 0) });
    }
  }
  for (const dn of Object.keys(h.lens).sort((a, b) => a - b)) {
    if (h.lens[dn] < 0.1) continue;
    rows.push({ g: G, k: "pipe" + dn, name: "PPR PN25 armaturali quvur", spec: `Ø${dn}`, unit: "m", qty: Math.ceil(h.lens[dn] * 1.1) });
  }
  if (h.steelPipe) {
    rows.push({ g: G, k: "steel", name: "Po'lat quvur, qozon oldida", spec: `Ø${h.steelPipe.dn}`, unit: "m", qty: STEEL_M });
    rows.push({ g: G, k: "adapter", name: "Po'latdan PPR ga o'tish muftasi", spec: "rezbali", unit: "dona", qty: 2 });
  }
  const conn = h.topSupply ? p.h / 100 + 1 : 2.5, connDn = p.pipeRule !== "calc" || p.circ !== "pump" ? 25 : 20;
  if (h.rads.length && p.radScheme !== "collector") rows.push({ g: G, k: "conn", name: "Radiator ulanishi, PPR PN25", spec: `Ø${connDn}`, unit: "m", qty: Math.ceil(h.rads.length * conn) });
  for (const [dn, len] of Object.entries(h.starLens || {})) {
    rows.push({ g: G, k: "pexal" + dn, name: "Metalloplastik quvur, kollektordan radiatorga", spec: `${dn}×2`, unit: "m", qty: Math.ceil(len * 1.1) });
  }
  for (const m of h.manifolds || []) {
    rows.push({ g: G, k: `man_${m.ports}`, name: "Kollektor, rasxodomer va kranlar bilan", spec: `${m.ports} chiqishli`, unit: "dona", qty: 1 });
    rows.push({ g: G, k: "mancab", name: "Kollektor shkafi", spec: "devorga", unit: "dona", qty: 1 });
    if (m.ufhPorts) rows.push({ g: G, k: "mix", name: "Iliq pol aralashtirish uzeli, nasosi bilan", spec: p.ufhRegime || "45/35", unit: "dona", qty: 1 });
  }
  if (h.ufh?.length) {
    const area = h.ufh.reduce((a, u) => a + roomArea(u.room) / 1e4, 0);
    const per = h.ufh.reduce((a, u) => a + roomPer(u.room) / 100, 0);
    const G2 = "Iliq pol";
    rows.push({ g: G2, k: "pex16", name: "PEX quvur, kislorod to'sig'i bilan", spec: "16×2", unit: "m", qty: Math.ceil(h.ufhPipe * 1.05) });
    rows.push({ g: G2, k: "eps", name: "Issiqlik izolyatsiyasi plitasi", spec: "30 mm", unit: "m²", qty: Math.ceil(area * 1.05) });
    rows.push({ g: G2, k: "damper", name: "Demfer lenta", spec: "devor bo'ylab", unit: "m", qty: Math.ceil(per) });
    rows.push({ g: G2, k: "clips", name: "Quvur mahkamlagich", spec: "", unit: "dona", qty: Math.ceil(h.ufhPipe * 3) });
    rows.push({ g: G2, k: "screed", name: "Beton qoplama (styajka)", spec: "50 mm", unit: "m²", qty: Math.ceil(area) });
    rows.push({ g: "Isitish ishi", k: "l_ufh", name: "Iliq pol yotqizish", unit: "m²", qty: Math.ceil(area), labor: true });
  }
  if (h.manifolds?.length) rows.push({ g: "Isitish ishi", k: "l_man", name: "Kollektorni o'rnatish va sozlash", unit: "dona", qty: h.manifolds.length, labor: true });
  // PPR fitinglari quvur yo'lidan, diametr bo'yicha. Issiq liniya cherdakdan alohida yursa, har liniya o'zicha sanaladi,
  // aks holda ikkalasi bir xil yo'ldan: qaytish liniyasi ikki marta olinadi
  const pipeL = h.pipeTotal || 0, mainDn = h.steelPipe?.dn || Math.max(...Object.keys(h.lens).map(Number), 25);
  if (pipeL) {
    const F = "Isitish: PPR fitinglar", fit = (k, name, spec, q) => q > 0 && rows.push({ g: F, k, name, spec, unit: "dona", qty: Math.ceil(q) });
    const roots = [{ x: h.boiler.x, y: h.boiler.y, floor: h.boiler.floor || 0 }, ...(h.risers || []).map((q) => ({ x: q.x, y: q.y, floor: q.to }))];
    const lineFit = (segs, taps) => {
      const f = treeFittings(segs, roots);
      // Magistral yonidan o'tgan radiatorlar uchun troynik: magistraldan radiator ulanishiga
      for (const t of taps || []) { const s = t.dn === connDn ? `Ø${t.dn}` : `Ø${t.dn}×${connDn}×${t.dn}`; f.tee[s] = (f.tee[s] || 0) + 1; }
      return f;
    };
    const ret = lineFit(h.segs, h.taps), hot = h.supSegs ? lineFit(h.supSegs, h.supTaps) : ret;
    const add = (k) => { const o = {}; for (const src of [ret[k], hot[k]]) for (const [x, n] of Object.entries(src)) o[x] = (o[x] || 0) + n; return o; };
    const tf = { bend: add("bend"), half: add("half"), tee: add("tee"), red: add("red") };
    const sortDn = (o) => Object.entries(o).sort((a, b) => parseFloat(a[0].replace("Ø", "")) - parseFloat(b[0].replace("Ø", "")));
    // Har radiatorga ikki liniya: devordan radiatorga ikkitadan otvod
    const bend = { ...tf.bend };
    if (R && p.radScheme !== "collector") bend[connDn] = (bend[connDn] || 0) + R * 4;
    for (const [dn, q] of sortDn(bend)) fit("hbend" + dn, "Otvod (tirsak) 90°", `Ø${dn}`, q);
    for (const [dn, q] of sortDn(tf.half)) fit("hhalf" + dn, "Polotvod (yarim tirsak) 45°", `Ø${dn}`, q);
    for (const [s, q] of sortDn(tf.tee)) fit("htee" + s, s.includes("×") ? "Troynik, o'tuvchi (perexodnoy)" : "Troynik, teng", s, q);
    for (const [s, q] of sortDn(tf.red)) fit("hred" + s, "O'tish muftasi (perexodnik)", s, q);
    for (const [dn, l] of sortDn(h.lens)) {
      if (l < 0.1) continue;
      fit("hcoup" + dn, "Mufta (ulash)", `Ø${dn}`, Math.floor(l / 4) + 1);
      fit("hclip" + dn, "Quvur qisqichi (klips)", `Ø${dn}`, l / 0.7);
    }
    if (R && p.radScheme !== "collector") fit("hadapt", "Adapter, radiator kraniga", `Ø${connDn} × 1/2"`, R * 2);
    // Cherdak isitilmaydi: u yerdagi issiq liniya to'liq izolyatsiya qilinadi
    const attic = (h.supSegs || []).filter((s) => (s.floor || 0) === (p.floors || 1) - 1).reduce((a, s) => a + s.len, 0);
    rows.push({ g: G, k: "hins", name: h.supSegs ? "Quvur izolyatsiyasi: cherdakdagi issiq liniya va issiq bo'lmagan joylar" : "Quvur izolyatsiyasi, issiq bo'lmagan joylarda", spec: "Ø25–" + mainDn, unit: "m", qty: Math.ceil(Math.min(pipeL, 6 + (p.loop === "open" ? p.h / 100 + 2 : 0)) + attic * 1.05) });
  }
  // Qozon uzeli
  rows.push({ g: G, k: "bunion", name: "Qozon ulash amerikankasi", spec: wallGas ? "3/4\"" : mainDn >= 40 ? "1 1/2\"" : "1 1/4\"", unit: "dona", qty: 2 });
  if (p.loop === "closed") rows.push({ g: G, k: "bval", name: "Qozon kranlari (servis uchun)", spec: "to'la kesimli", unit: "dona", qty: 2 });
  rows.push({ g: G, k: "filter", name: "Loyqa filtr (gryazevik), qaytishda", spec: `Ø${mainDn}`, unit: "dona", qty: 1 });
  // Qozonning o'zida termometr bor; qattiq yoqilg'ida qaytish haroratini ko'rish uchun qo'shimcha termometr
  if (solid) rows.push({ g: G, k: "thermo", name: "Termometr, qaytish liniyasida", spec: "0–120 °C", unit: "dona", qty: 1 });
  if (!wallGas) rows.push({ g: G, k: "fill", name: "To'ldirish krani va teskari klapan, sovuq suvdan", spec: "1/2\"", unit: "to'plam", qty: 1 });
  rows.push({ g: G, k: "drain", name: "To'kish krani, eng past nuqtada", spec: "1/2\"", unit: "dona", qty: 1 });
  if (p.circ !== "gravity" && !wallGas) {
    rows.push({ g: G, k: "pump", name: "Aylanma nasos", spec: "25-60", unit: "dona", qty: 1 });
    rows.push({ g: G, k: "pumpval", name: "Nasos kranlari, amerikanka bilan", spec: "to'la kesimli", unit: "dona", qty: 2 });
    if (solid && p.circ === "pump") rows.push({ g: G, k: "antic", name: "Uch yo'lli termostatik klapan, qozon qaytishiga", spec: "55 °C", unit: "dona", qty: 1 });
    if (solid && p.circ === "pump") rows.push({ g: G, k: "ups", name: "Zaxira quvvat manbai (UPS) nasos uchun", spec: "300–500 VA", unit: "dona", qty: 1 });
  }
  if (p.circ === "hybrid") {
    rows.push({ g: G, k: "check", name: "Bypass teskari klapani", spec: "past qarshilikli", unit: "dona", qty: 1 });
    rows.push({ g: G, k: "bypval", name: "Bypass krani", spec: "to'la kesimli", unit: "dona", qty: 1 });
  }
  if (p.loop === "open") {
    rows.push({ g: G, k: "tank", name: "Ochiq kengayish baki, qopqoqli", spec: `${h.tank || 20} l`, unit: "dona", qty: 1 });
    rows.push({ g: G, k: "tankins", name: "Bak izolyatsiyasi (cherdakda muzlamasligi uchun)", spec: "", unit: "dona", qty: 1 });
    rows.push({ g: G, k: "exp", name: "Kengayish quvuri, qozondan bakka (kransiz)", spec: "Ø25", unit: "m", qty: Math.ceil(((p.floors || 1) * (p.h + (p.slab ?? 30))) / 100 + 1.5) });
    rows.push({ g: G, k: "over", name: "To'kish (signal) quvuri, bakdan pastga", spec: "Ø20", unit: "m", qty: Math.ceil(((p.floors || 1) * p.h) / 100 + 4) });
  } else {
    // Devorga osiladigan qozon ichida 8 l bak bor; tizimga kattaroq kerak bo'lsa, farqi qo'shimcha bak bilan
    const vessel = wallGas ? [8, 12, 18, 24, 35, 50, 80].find((v) => v >= (h.vessel || 0) - 8) : h.vessel || 18;
    if (!wallGas || (h.vessel || 0) > 8) {
      rows.push({ g: G, k: "vessel", name: wallGas ? "Qo'shimcha membranali bak (qozondagisi yetmaydi)" : "Yopiq membranali bak", spec: `${vessel} l`, unit: "dona", qty: 1 });
      rows.push({ g: G, k: "vesval", name: "Membranali bak servis krani", spec: "3/4\"", unit: "dona", qty: 1 });
      rows.push({ g: G, k: "vesbr", name: "Membranali bak kronshteyni", spec: "", unit: "dona", qty: 1 });
    }
    // Xavfsizlik guruhi bitta to'plam bo'lib sotiladi
    if (!wallGas) {
      rows.push({ g: G, k: "safety", name: "Xavfsizlik guruhi to'plami: 3 bar klapan, avtomatik havo chiqargich, manometr", spec: "1\"", unit: "to'plam", qty: 1 });
      rows.push({ g: G, k: "sgdrain", name: "Xavfsizlik klapani to'kish quvuri, kanalizatsiyaga", spec: "Ø20", unit: "m", qty: 2 });
    }
    if (h.risers?.length) rows.push({ g: G, k: "sgvent", name: "Avtomatik havo chiqargich, stoyak tepasida", spec: "1/2\"", unit: "dona", qty: h.risers.length });
    if (solid) {
      rows.push({ g: G, k: "thermal", name: "Termik to'kish klapani", spec: "95 °C", unit: "dona", qty: 1 });
      rows.push({ g: G, k: "thermalw", name: "Termik klapan uchun sovuq suv kirishi va filtr", spec: "1/2\"", unit: "to'plam", qty: 1 });
    }
  }
  // Tutun yo'li
  const flueH = Math.ceil(((p.floors || 1) * (p.h + (p.slab ?? 30))) / 100 + 2);
  if (solid) {
    rows.push({ g: G, k: "flue", name: "Tutun quvuri (dymohod), zanglamas, izolyatsiyali", spec: "Ø150–180", unit: "m", qty: flueH });
    rows.push({ g: G, k: "flueb", name: "Tutun quvuri tirsagi va reviziya troynigi", spec: "Ø150–180", unit: "dona", qty: 2 });
    rows.push({ g: G, k: "fluer", name: "Tomdan o'tish va qalpoq", spec: "Ø150–180", unit: "to'plam", qty: 1 });
    rows.push({ g: G, k: "draft", name: "Tortish regulyatori (termoregulyator)", spec: "", unit: "dona", qty: 1 });
  } else if (wallGas) {
    rows.push({ g: G, k: "coax", name: "Koaksial tutun quvuri to'plami", spec: "60/100", unit: "to'plam", qty: 1 });
    rows.push({ g: G, k: "gasv", name: "Gaz krani va gaz filtri", spec: "1/2\"", unit: "to'plam", qty: 1 });
  } else {
    rows.push({ g: G, k: "flue", name: "Tutun quvuri, zanglamas", spec: "Ø115–130", unit: "m", qty: flueH });
    rows.push({ g: G, k: "fluer", name: "Tomdan o'tish va qalpoq", spec: "Ø115–130", unit: "to'plam", qty: 1 });
    rows.push({ g: G, k: "gasv", name: "Gaz krani va gaz filtri", spec: "1/2\"", unit: "to'plam", qty: 1 });
  }
  rows.push({ g: "Isitish ishi", k: "l_boiler", name: "Qozonni o'rnatish va ulash", unit: "dona", qty: 1, labor: true });
  if (!wallGas || (h.vessel || 0) > 8) rows.push({ g: "Isitish ishi", k: "l_safety", name: p.loop === "open" ? "Kengayish bakini o'rnatish" : wallGas ? "Qo'shimcha membranali bakni o'rnatish" : "Xavfsizlik guruhi va membranali bakni o'rnatish", unit: "dona", qty: 1, labor: true });
  if (h.rads.length) rows.push({ g: "Isitish ishi", k: "l_rad", name: "Radiatorni osish va ulash", unit: "dona", qty: h.rads.length, labor: true });
  if (h.risers?.length) rows.push({ g: "Isitish ishi", k: "l_riser", name: "Qavatlararo stoyak", unit: "dona", qty: h.risers.length * 2, labor: true });
  rows.push({ g: "Isitish ishi", k: "l_pipe", name: "Quvur yotqizish", unit: "m", qty: Math.ceil((h.pipeTotal || 0) * 1.1), labor: true });
  rows.push({ g: "Isitish ishi", k: "l_start", name: "Sinov va ishga tushirish", unit: "dona", qty: 1, labor: true });
  return rows;
}
