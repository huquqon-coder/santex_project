// Rejadagi geometriya: devorlar, tashqi tomonlar, ochilmalar.
import { ROOM_TYPES } from "./model.js";
import { cornerExtra, edgeDist, inShape, outline, roomArea, sideKeys, sideOf } from "./shape.js";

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
  const up = p.rooms.filter((q) => floorOf(q) === f);
  // Murakkab shaklda 20 sm li nuqtalar bo'yicha
  if (r.pts || up.some((q) => q.pts)) {
    let all = 0, hit = 0;
    for (let x = r.x + 10; x < r.x + r.w; x += 20) for (let y = r.y + 10; y < r.y + r.d; y += 20) {
      if (!inShape(r, x, y)) continue;
      all++; if (up.some((q) => inShape(q, x, y))) hit++;
    }
    return all ? hit / all : 0;
  }
  const a = r.w * r.d; let s = 0;
  for (const q of p.rooms) {
    if (floorOf(q) !== f) continue;
    const w = Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x), d = Math.min(r.y + r.d, q.y + q.d) - Math.max(r.y, q.y);
    if (w > 0 && d > 0) s += w * d;
  }
  return Math.min(1, s / a);
}

export const inRoom = inShape;
export const roomAt = (p, x, y) => p.rooms.find((r) => inRoom(r, x, y)) || null;

// Devor ortidagi qo'shni xona
export function neighbour(p, r, side, off) {
  const s = sideInfo(r, side, off), [x, y] = s.at(off), d = p.wallT + 8;
  return roomAt(p, x + s.nx * d, y + s.ny * d);
}
// Shu joydagi qo'shni xona bilan umumiy devor oralig'i: [boshi, oxiri], xona devori bo'ylab
export function sharedSpan(p, r, side, off) {
  const n = neighbour(p, r, side, off);
  if (!n) return null;
  if (r.pts || n.pts) {
    // Murakkab shaklda umumiy devor chegarasi 1 sm qadam bilan topiladi
    const len = sideInfo(r, side).len;
    let a = off, b = off;
    while (a - 1 > 0 && neighbour(p, r, side, a - 1) === n) a--;
    while (b + 1 < len && neighbour(p, r, side, b + 1) === n) b++;
    return [a <= 2 ? 0 : a, b >= len - 2 ? len : b];
  }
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
    if (o.full || o.w >= len) { o.w = Math.round(len); o.off = (sp[0] + sp[1]) / 2; }
    else o.off = Math.max(sp[0] + o.w / 2, Math.min(sp[1] - o.w / 2, o.off));
  }
}
// Rigel ostidagi ustunlar: kiritilmagan bo'lsa har 6 m oraliqqa bittadan. Kvadrat, tomoni devor qalinligicha
export const beamCols = (o) => o.cols ?? Math.max(0, Math.ceil(o.w / 600) - 1);
export function columnRects(p, o) {
  const q = openingRect(p, o), n = beamCols(o), t = p.wallT;
  if (!q) return [];
  if (q.f) return Array.from({ length: n }, (_, i) => {
    const u = q.f.len * ((i + 1) / (n + 1) - 0.5);
    return { f: { ...q.f, cx: q.f.cx + q.f.tx * u, cy: q.f.cy + q.f.ty * u, len: t } };
  });
  return Array.from({ length: n }, (_, i) => {
    const u = (o.w * (i + 1)) / (n + 1) - t / 2;
    return q.axis === "h" ? { x: q.x + u, y: q.y, w: t, d: t } : { x: q.x, y: q.y + u, w: t, d: t };
  });
}
// Xona devorining shu nuqtasida rigel bormi (devor yo'q). Rigel qaysi xonaga yozilganidan qat'i nazar
export function onBeam(p, r, side, off) {
  const s = sideInfo(r, side, off), [ax, ay] = s.at(off), x = ax + (s.nx * p.wallT) / 2, y = ay + (s.ny * p.wallT) / 2;
  return p.openings.some((o) => {
    if (o.kind !== "beam") return false;
    const q = openingRect(p, o);
    return q && inOpening(q, x, y);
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
  return r ? wallNear(p, r, x, y) : { x, y, ix: 0, iz: 1 };
}
// Shu xonaning nuqtaga eng yaqin devori
export function wallNear(p, r, x, y) {
  if (r.pts) {
    const list = sideKeys(r).map((k) => { const q = sideOf(r, k).proj(x, y); return { d: q.d, x: q.x, y: q.y, ix: -q.nx, iz: -q.ny, s: k, o: q.off }; }).sort((a, b) => a.d - b.d);
    return list.find((w) => !onBeam(p, r, w.s, w.o)) || list[0];
  }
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
    if (!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d)) return;
    if (a.pts || b.pts) {
      let hit = false;
      for (let x = Math.max(a.x, b.x) + 5; x < Math.min(a.x + a.w, b.x + b.w) && !hit; x += 10) for (let y = Math.max(a.y, b.y) + 5; y < Math.min(a.y + a.d, b.y + b.d); y += 10) {
        if (inShape(a, x, y) && inShape(b, x, y)) { hit = true; break; }
      }
      if (!hit) return;
    }
    out.push([a, b]);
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
export function sideInfo(r, side, off) {
  if (r.pts) return sideOf(r, side, off);
  const s = rectSide(r, side) || rectSide(r, "n"), h = s.nx === 0;
  s.proj = (x, y) => { const o = Math.max(0, Math.min(s.len, h ? x - r.x : y - r.y)), [px, py] = s.at(o); return { off: o, x: px, y: py, d: Math.hypot(x - px, y - py) }; };
  return s;
}
function rectSide(r, side) {
  switch (side) {
    case "n": return { len: r.w, nx: 0, ny: -1, at: (o) => [r.x + o, r.y] };
    case "s": return { len: r.w, nx: 0, ny: 1, at: (o) => [r.x + o, r.y + r.d] };
    case "w": return { len: r.d, nx: -1, ny: 0, at: (o) => [r.x, r.y + o] };
    case "e": return { len: r.d, nx: 1, ny: 0, at: (o) => [r.x + r.w, r.y + o] };
  }
}
export const SIDES = ["n", "e", "s", "w"];
export const sidesOf = (r) => (r.pts ? sideKeys(r) : SIDES);
export { cornerExtra };

// Devor ortida isitiladigan xona bo'lmasa, nuqta tashqi hisoblanadi
export function isExterior(p, r, side, off) {
  const s = sideInfo(r, side, off);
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
  if (r.pts) {
    // Qiya yoki yoy devordagi ochilma: f - markazi, devor bo'ylab yo'nalishi (tx, ty), tashqi normali. Yoyda vatar bo'ylab
    const s = sideOf(r, o.side), A = s.at(Math.max(0, a)), B = s.at(Math.min(s.len, a + o.w)), len = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
    const tx = (B[0] - A[0]) / len, ty = (B[1] - A[1]) / len, nx = ty, ny = -tx;
    const f = { cx: (A[0] + B[0]) / 2 + (nx * t) / 2, cy: (A[1] + B[1]) / 2 + (ny * t) / 2, tx, ty, nx, ny, len, t };
    const w = Math.abs(tx) * len + Math.abs(nx) * t, d = Math.abs(ty) * len + Math.abs(ny) * t;
    return { x: f.cx - w / 2, y: f.cy - d / 2, w, d, axis: "o", f };
  }
  switch (o.side) {
    case "n": return { x: r.x + a, y: r.y - t, w: o.w, d: t, axis: "h" };
    case "s": return { x: r.x + a, y: r.y + r.d, w: o.w, d: t, axis: "h" };
    case "w": return { x: r.x - t, y: r.y + a, w: t, d: o.w, axis: "v" };
    case "e": return { x: r.x + r.w, y: r.y + a, w: t, d: o.w, axis: "v" };
  }
}

// Nuqta ochilma ichidami; pu devor bo'ylab, pv devorga ko'ndalang zaxira
export function inOpening(q, x, y, pu = 0, pv = pu) {
  if (q.f) {
    const f = q.f, dx = x - f.cx, dy = y - f.cy;
    return Math.abs(dx * f.tx + dy * f.ty) <= f.len / 2 + pu && Math.abs(dx * f.nx + dy * f.ny) <= f.t / 2 + pv;
  }
  const [px, py] = q.axis === "h" ? [pu, pv] : [pv, pu];
  return x >= q.x - px && x <= q.x + q.w + px && y >= q.y - py && y <= q.y + q.d + py;
}

export function nearestSide(p, x, y) {
  let best = null;
  for (const r of p.rooms) {
    if (r.pts) {
      for (const side of sideKeys(r)) {
        const q = sideOf(r, side).proj(x, y);
        if (q.d < 90 && (!best || q.d < best.dist)) best = { room: r, side, off: Math.round(q.off / 5) * 5, dist: q.d };
      }
      continue;
    }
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
      if (!p.rooms.some((r) => !r.pts && x > r.x - t && x < r.x + r.w + t && y > r.y - t && y < r.y + r.d + t)) continue;
      if (rects.some((q) => (q.f ? inOpening(q, x, y) : x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.d))) continue;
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

// Nuqta devor qalinligi ichidami (xona tashqarisida)
export function inWallOf(r, t, x, y) {
  if (!(x > r.x - t && x < r.x + r.w + t && y > r.y - t && y < r.y + r.d + t)) return false;
  return !r.pts || edgeDist(r, x, y) < t;
}
// Murakkab shakldagi xonalar devori: ochilmalar chiqarib tashlangan to'rtburchak bo'laklar, har biri [ichki a, ichki b, tashqi b, tashqi a]
export function wallQuads(p) {
  const t = p.wallT, out = [];
  const ops = p.openings.map((o) => ({ o, q: openingRect(p, o) })).filter((e) => e.q);
  const frame = (q) => q.f || (q.axis === "h" ? { cx: q.x + q.w / 2, cy: q.y + q.d / 2, tx: 1, ty: 0, len: q.w } : { cx: q.x + q.w / 2, cy: q.y + q.d / 2, tx: 0, ty: 1, len: q.d });
  for (const r of p.rooms.filter((q) => q.pts)) {
    const { sides, poly } = outline(r), n = poly.length;
    const nor = poly.map((a, i) => { const b = poly[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });
    // Burchakdagi tashqi nuqta: ikki devor tashqi chizig'i kesishgan joy, o'tkir burchakda cheklangan
    const O = poly.map((a, i) => {
      const u = nor[(i + n - 1) % n], v = nor[i], k = t / Math.max(0.35, 1 + u[0] * v[0] + u[1] * v[1]);
      return [a[0] + (u[0] + v[0]) * k, a[1] + (u[1] + v[1]) * k];
    });
    let base = 0;
    sides.forEach((s, si) => {
      const key = String(si), info = sideOf(r, key), cuts = [];
      for (const { o, q } of ops) {
        if (o.room === r.id && o.side === key) { cuts.push([o.off - o.w / 2, o.off + o.w / 2]); continue; }
        if (o.room === r.id) continue;
        // Qo'shni xonaga yozilgan ochilma ham shu devorni ochadi
        const f = frame(q);
        if (!s.arc && Math.abs(f.tx * info.tx + f.ty * info.ty) > 0.995) {
          const a = s.pts[0], dx = f.cx - a[0], dy = f.cy - a[1], v = dx * info.nx + dy * info.ny, u = dx * info.tx + dy * info.ty;
          if (v > -5 && v < t + 5) cuts.push([u - f.len / 2, u + f.len / 2]);
        } else for (let u = 2.5; u < s.len; u += 5) {
          const g = sideOf(r, key, u), [x, y] = g.at(u);
          if (inOpening(q, x + (g.nx * t) / 2, y + (g.ny * t) / 2)) cuts.push([u - 2.5, u + 2.5]);
        }
      }
      cuts.sort((a, b) => a[0] - b[0]);
      for (let k = 1; k < s.pts.length; k++) {
        const i = base + k - 1, A = s.pts[k - 1], B = s.pts[k], u0 = s.cum[k - 1], u1 = s.cum[k], [nx, ny] = nor[i];
        const put = (a, b) => {
          if (b - a < 0.5) return;
          const P = (u) => { const m = (u - u0) / (u1 - u0); return [A[0] + (B[0] - A[0]) * m, A[1] + (B[1] - A[1]) * m]; };
          const E = (u, c) => (Math.abs(u - (c ? u1 : u0)) < 0.01 ? O[(i + c) % n] : [P(u)[0] + nx * t, P(u)[1] + ny * t]);
          out.push([P(a), P(b), E(b, 1), E(a, 0)]);
        };
        let at = u0;
        for (const [a, b] of cuts) { if (b <= at || a >= u1) continue; put(at, Math.min(a, u1)); at = Math.max(at, b); if (at >= u1) break; }
        if (at < u1) put(at, u1);
      }
      base += s.pts.length - 1;
    });
  }
  return out;
}
// Ochilma va qo'lda qo'yilgan radiatorlar devor uzunligidan chiqib ketmasin (faqat murakkab shakllarda)
export function fitOpenings(p) {
  const by = new Map(p.rooms.filter((r) => r.pts).map((r) => [r.id, r]));
  for (const o of p.openings) {
    const r = by.get(o.room); if (!r) continue;
    const len = Math.floor(sideInfo(r, o.side).len);
    o.w = Math.max(20, Math.min(o.w, len)); o.off = Math.max(o.w / 2, Math.min(len - o.w / 2, o.off));
  }
  for (const e of p.radiators || []) {
    const r = by.get(e.room); if (!r) continue;
    const len = sideInfo(r, e.side).len;
    e.off = Math.max(Math.min(30, len / 2), Math.min(Math.max(len - 30, len / 2), e.off));
  }
}
