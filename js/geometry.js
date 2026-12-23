// Rejadagi geometriya: devorlar, tashqi tomonlar, ochilmalar.
import { ROOM_TYPES } from "./model.js";

// Bitta qavatning ko'rinishi: geometriya funksiyalari shu bilan ishlaydi. Zina va stoyak barcha qavatga tegishli.
export const floorOf = (e) => e.floor || 0;
export function fv(p, f) {
  const rooms = p.rooms.filter((r) => floorOf(r) === f), ids = new Set(rooms.map((r) => r.id));
  return {
    ...p, rooms,
    openings: p.openings.filter((o) => ids.has(o.room)),
    items: p.items.filter((i) => i.kind === "riser" || i.kind === "stairs" || floorOf(i) === f),
  };
}
export const floorList = (p) => Array.from({ length: p.floors || 1 }, (_, i) => i);

// Xonaning yuqori yoki pastki qavat bilan yopilgan ulushi
export function coverage(p, r, f) {
  const a = r.w * r.d; let s = 0;
  for (const q of p.rooms) {
    if (floorOf(q) !== f) continue;
    const w = Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x), d = Math.min(r.y + r.d, q.y + q.d) - Math.max(r.y, q.y);
    if (w > 0 && d > 0) s += w * d;
  }
  return Math.min(1, s / a);
}

export const inRoom = (r, x, y) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.d;
export const roomAt = (p, x, y) => p.rooms.find((r) => inRoom(r, x, y)) || null;

// Devor ortidagi qo'shni xona
export function neighbour(p, r, side, off) {
  const s = sideInfo(r, side), [x, y] = s.at(off), d = p.wallT + 8;
  return roomAt(p, x + s.nx * d, y + s.ny * d);
}
// Shu joydagi qo'shni xona bilan umumiy devor oralig'i: [boshi, oxiri], xona devori bo'ylab
export function sharedSpan(p, r, side, off) {
  const n = neighbour(p, r, side, off);
  if (!n) return null;
  const h = side === "n" || side === "s";
  return h ? [Math.max(0, n.x - r.x), Math.min(r.w, n.x + n.w - r.x)] : [Math.max(0, n.y - r.y), Math.min(r.d, n.y + n.d - r.y)];
}
// Rigellar xona o'lchami, shift balandligi va umumiy devorga moslashtiriladi
export function fitBeams(p) {
  for (const o of p.openings) {
    if (o.kind !== "beam") continue;
    o.h = p.h - (o.bh ?? 40);
    const r = p.rooms.find((q) => q.id === o.room);
    const sp = r && sharedSpan(fv(p, floorOf(r)), r, o.side, o.off);
    if (!sp) continue;
    const len = sp[1] - sp[0];
    if (o.full || o.w >= len) { o.w = len; o.off = (sp[0] + sp[1]) / 2; }
    else o.off = Math.max(sp[0] + o.w / 2, Math.min(sp[1] - o.w / 2, o.off));
  }
}
// Rigel ostidagi ustunlar: kiritilmagan bo'lsa har 6 m oraliqqa bittadan. Kvadrat, tomoni devor qalinligicha
export const beamCols = (o) => o.cols ?? Math.max(0, Math.ceil(o.w / 600) - 1);
export function columnRects(p, o) {
  const q = openingRect(p, o), n = beamCols(o), t = p.wallT;
  if (!q) return [];
  return Array.from({ length: n }, (_, i) => {
    const u = (o.w * (i + 1)) / (n + 1) - t / 2;
    return q.axis === "h" ? { x: q.x + u, y: q.y, w: t, d: t } : { x: q.x, y: q.y + u, w: t, d: t };
  });
}
// Xona devorining shu nuqtasida rigel bormi (devor yo'q). Rigel qaysi xonaga yozilganidan qat'i nazar
export function onBeam(p, r, side, off) {
  const s = sideInfo(r, side), [ax, ay] = s.at(off), x = ax + (s.nx * p.wallT) / 2, y = ay + (s.ny * p.wallT) / 2;
  return p.openings.some((o) => {
    if (o.kind !== "beam") return false;
    const q = openingRect(p, o);
    return q && x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.d;
  });
}
// Rigel orqali ochiq tutashgan isitiladigan xonalar: havosi umumiy. Xona id -> guruhdagi xonalar
export function openGroups(p) {
  const map = new Map(p.rooms.map((r) => [r.id, [r]]));
  for (const o of p.openings) {
    if (o.kind !== "beam") continue;
    const r = p.rooms.find((q) => q.id === o.room), n = r && neighbour(p, r, o.side, o.off);
    if (!n || !ROOM_TYPES[r.type].heated || !ROOM_TYPES[n.type].heated) continue;
    const a = map.get(r.id), b = map.get(n.id);
    if (a === b) continue;
    const g = [...a, ...b];
    for (const q of g) map.set(q.id, g);
  }
  return map;
}

// Jihozga eng yaqin devor: 3D da jihoz shu devorga orqa o'girib turadi. Rigel ochgan joy devor hisoblanmaydi
export function nearestWall(p, x, y) {
  const r = roomAt(p, x, y);
  if (!r) return { x, y, ix: 0, iz: 1 };
  const opts = [
    { d: y - r.y, x, y: r.y, ix: 0, iz: 1, s: "n", o: x - r.x }, { d: r.y + r.d - y, x, y: r.y + r.d, ix: 0, iz: -1, s: "s", o: x - r.x },
    { d: x - r.x, x: r.x, y, ix: 1, iz: 0, s: "w", o: y - r.y }, { d: r.x + r.w - x, x: r.x + r.w, y, ix: -1, iz: 0, s: "e", o: y - r.y },
  ].sort((a, b) => a.d - b.d);
  return opts.find((w) => !onBeam(p, r, w.s, w.o)) || opts[0];
}

// Burchak vanna uchun burilish, gradus: vannaning orqa (yuqori) va chap tomoni eng yaqin ikki devorga tegadi
export function cornerAngle(p, x, y) {
  const r = roomAt(p, x, y);
  if (!r) return 0;
  const n = y - r.y < r.y + r.d - y, w = x - r.x < r.x + r.w - x;
  return n ? (w ? 0 : 90) : w ? -90 : 180;
}

export function overlaps(p) {
  const out = [];
  p.rooms.forEach((a, i) => p.rooms.slice(i + 1).forEach((b) => {
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d) out.push([a, b]);
  }));
  return out;
}

export function bounds(p) {
  const t = p.wallT;
  if (!p.rooms.length) return { x0: 0, y0: 0, x1: 1000, y1: 800 };
  return {
    x0: Math.min(...p.rooms.map((r) => r.x)) - t,
    y0: Math.min(...p.rooms.map((r) => r.y)) - t,
    x1: Math.max(...p.rooms.map((r) => r.x + r.w)) + t,
    y1: Math.max(...p.rooms.map((r) => r.y + r.d)) + t,
  };
}

// Devor ichki yuzasining uzunligi va tashqariga yo'nalishi
export function sideInfo(r, side) {
  switch (side) {
    case "n": return { len: r.w, nx: 0, ny: -1, at: (o) => [r.x + o, r.y] };
    case "s": return { len: r.w, nx: 0, ny: 1, at: (o) => [r.x + o, r.y + r.d] };
    case "w": return { len: r.d, nx: -1, ny: 0, at: (o) => [r.x, r.y + o] };
    case "e": return { len: r.d, nx: 1, ny: 0, at: (o) => [r.x + r.w, r.y + o] };
  }
}
export const SIDES = ["n", "e", "s", "w"];

// Devor ortida isitiladigan xona bo'lmasa, nuqta tashqi hisoblanadi
export function isExterior(p, r, side, off) {
  const s = sideInfo(r, side);
  const [x, y] = s.at(off);
  const d = p.wallT + 8;
  const n = roomAt(p, x + s.nx * d, y + s.ny * d);
  return !n || !ROOM_TYPES[n.type].heated;
}

export function extLength(p, r, side) {
  const s = sideInfo(r, side);
  let n = 0;
  for (let o = 5; o < s.len; o += 10) if (isExterior(p, r, side, o)) n += 10;
  return Math.min(n, s.len);
}

export function openingRect(p, o) {
  const r = p.rooms.find((q) => q.id === o.room);
  if (!r) return null;
  const t = p.wallT;
  const a = o.off - o.w / 2;
  switch (o.side) {
    case "n": return { x: r.x + a, y: r.y - t, w: o.w, d: t, axis: "h" };
    case "s": return { x: r.x + a, y: r.y + r.d, w: o.w, d: t, axis: "h" };
    case "w": return { x: r.x - t, y: r.y + a, w: t, d: o.w, axis: "v" };
    case "e": return { x: r.x + r.w, y: r.y + a, w: t, d: o.w, axis: "v" };
  }
}

export function nearestSide(p, x, y) {
  let best = null;
  for (const r of p.rooms) {
    for (const side of SIDES) {
      const h = side === "n" || side === "s";
      const s = sideInfo(r, side);
      const off = h ? x - r.x : y - r.y;
      if (off < 0 || off > s.len) continue;
      const [ax, ay] = s.at(off);
      const dist = Math.hypot(x - ax, y - ay);
      if (dist < 90 && (!best || dist < best.dist)) best = { room: r, side, off: Math.round(off / 5) * 5, dist };
    }
  }
  return best;
}

// Devor kataklari: xonani t ga kengaytirib, xonalarning o'zini va ochilmalarni olib tashlaymiz
export function wallBoxes(p) {
  const b = bounds(p), c = 10, t = p.wallT;
  const nx = Math.round((b.x1 - b.x0) / c), ny = Math.round((b.y1 - b.y0) / c);
  const cell = new Uint8Array(nx * ny);
  const rects = p.openings.map((o) => openingRect(p, o)).filter(Boolean);
  for (let j = 0; j < ny; j++) {
    const y = b.y0 + (j + 0.5) * c;
    for (let i = 0; i < nx; i++) {
      const x = b.x0 + (i + 0.5) * c;
      if (p.rooms.some((r) => inRoom(r, x, y))) continue;
      if (!p.rooms.some((r) => x > r.x - t && x < r.x + r.w + t && y > r.y - t && y < r.y + r.d + t)) continue;
      if (rects.some((q) => x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.d)) continue;
      cell[j * nx + i] = 1;
    }
  }
  const boxes = [];
  let open = new Map();
  for (let j = 0; j <= ny; j++) {
    const next = new Map();
    if (j < ny) {
      for (let i = 0; i < nx; ) {
        if (!cell[j * nx + i]) { i++; continue; }
        let e = i;
        while (e < nx && cell[j * nx + e]) e++;
        const key = `${i}:${e}`;
        const prev = open.get(key);
        if (prev) { prev.d += c; next.set(key, prev); open.delete(key); }
        else next.set(key, { x: b.x0 + i * c, y: b.y0 + j * c, w: (e - i) * c, d: c });
        i = e;
      }
    }
    for (const q of open.values()) boxes.push(q);
    open = next;
  }
  return boxes;
}
