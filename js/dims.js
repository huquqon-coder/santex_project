// Foydalanuvchi qo'ygan o'lcham chiziqlari. Uchlari devor, burchak, eshik yoki jihozga bog'lanadi va ular bilan birga siljiydi.
// p.dims = [{ id, floor, a, b, m, off }]: a, b uchlar {x, y, ref}, m "a" (nuqtalar orasida), "h" yoki "v", off chiziqning a uchidan uzoqligi
import { floorOf, fv, openingRect, roomAt } from "./geometry.js";
import { stairOutline } from "./stairs.js";
import { sideKeys, sideOf, verts } from "./shape.js";

const near5 = (v) => Math.round(v / 5) * 5;

// Bog'langan nuqtaning hozirgi joyi. null: obyekt o'chirilgan, stale: xona shakli o'zgargan, qayta bog'lash kerak
function resolve(p, e) {
  const f = e.ref, old = { x: e.x, y: e.y };
  if (!f) return old;
  if (f.i) { const i = p.items.find((q) => q.id === f.i); if (!i) return null; const c = f.c !== undefined && i.kind === "stairs" && stairOutline(i, p)[f.c]; return c ? { x: c[0], y: c[1] } : { x: i.x, y: i.y }; }
  if (f.o) {
    const o = p.openings.find((q) => q.id === f.o), z = o && openingRect(p, o);
    if (!z) return null;
    if (z.f) { const g = z.f, u = (f.k * g.len) / 2, n = (f.m * g.t) / 2; return { x: g.cx + g.tx * u + g.nx * n, y: g.cy + g.ty * u + g.ny * n }; }
    const [u, n] = [(f.k + 1) / 2, (f.m + 1) / 2];
    return z.axis === "h" ? { x: z.x + u * z.w, y: z.y + n * z.d } : { x: z.x + n * z.w, y: z.y + u * z.d };
  }
  const r = p.rooms.find((q) => q.id === f.r);
  if (!r) return null;
  if (f.v !== undefined || f.s !== undefined) {
    if (!r.pts || r.pts.length !== f.n) return { ...old, stale: true };
    if (f.v !== undefined) { const v = verts(r)[f.v]; return { x: v[0], y: v[1] }; }
    const w = sideOf(r, f.s, f.at * sideOf(r, f.s).len), q = w.at(f.at * w.len), t = f.out * p.wallT;
    return { x: q[0] + w.nx * t, y: q[1] + w.ny * t };
  }
  if (r.pts && !f.free) return { ...old, stale: true };
  return { x: r.x + f.ex * r.w + f.ox * p.wallT + f.dx, y: r.y + f.ey * r.d + f.oy * p.wallT + f.dy };
}

// Kursorga eng yaqin nuqta: avval burchak va chetlar, keyin devor yuzasi, bo'lmasa bo'sh joy. from: ikkinchi uch, u bilan bir chiziqqa yopishadi
export function snapDim(p, floor, q, tol, from, exact) {
  const v = fv(p, floor), t = p.wallT;
  let best = null;
  const add = (ref) => {
    const c = resolve(p, { ref, x: 0, y: 0 }); if (!c) return;
    const d = Math.hypot(c.x - q.x, c.y - q.y);
    if (d <= tol && (!best || d < best.d - 0.01)) best = { d, e: { x: c.x, y: c.y, ref } };
  };
  for (const r of v.rooms) {
    if (r.pts) r.pts.forEach((_, i) => add({ r: r.id, v: i, n: r.pts.length }));
    else for (const o of [0, 1]) for (const ex of [0, 1]) for (const ey of [0, 1]) add({ r: r.id, ex, ey, ox: o * (2 * ex - 1), oy: o * (2 * ey - 1), dx: 0, dy: 0 });
  }
  for (const o of v.openings) for (const k of [-1, 1]) for (const m of [-1, 1]) add({ o: o.id, k, m });
  for (const i of v.items) { if (i.kind === "stairs") stairOutline(i, p).forEach((_, c) => add({ i: i.id, c })); else add({ i: i.id }); }
  if (best) return best.e;

  // Devor yuzasi: har o'q alohida yopishadi
  const X = { d: tol, c: null }, Y = { d: tol, c: null };
  for (const o of [0, 1]) for (const r of v.rooms) if (!r.pts) {
    if (q.y > r.y - t - tol && q.y < r.y + r.d + t + tol) for (const ex of [0, 1]) {
      const c = r.x + ex * r.w + o * (2 * ex - 1) * t, d = Math.abs(c - q.x);
      if (d < X.d) Object.assign(X, { d, c, r, ex, ox: o * (2 * ex - 1) });
    }
    if (q.x > r.x - t - tol && q.x < r.x + r.w + t + tol) for (const ey of [0, 1]) {
      const c = r.y + ey * r.d + o * (2 * ey - 1) * t, d = Math.abs(c - q.y);
      if (d < Y.d) Object.assign(Y, { d, c, r, ey, oy: o * (2 * ey - 1) });
    }
  }
  if (X.c === null && Y.c === null) {
    // Qiya va yoy devorlar
    let w = null;
    for (const r of v.rooms) if (r.pts) for (const s of sideKeys(r)) {
      const g = sideOf(r, s), k = g.proj(q.x, q.y), h = sideOf(r, s, k.off);
      for (const out of [0, 1]) {
        const x = k.x + h.nx * t * out, y = k.y + h.ny * t * out, d = Math.hypot(x - q.x, y - q.y);
        if (d < tol && (!w || d < w.d)) w = { d, e: { x, y, ref: { r: r.id, s, n: r.pts.length, at: k.off / (g.len || 1), out } } };
      }
    }
    if (w) return w.e;
  }
  const line = (S, val, f) => (S.c !== null ? S.c : from && Math.abs(from[f] - val) < tol ? from[f] : exact ? val : near5(val));
  const x = line(X, q.x, "x"), y = line(Y, q.y, "y"), r = X.r || Y.r || roomAt(v, x, y);
  if (!r) return { x, y };
  const ex = X.r === r ? X.ex : x > r.x + r.w / 2 ? 1 : 0, ey = Y.r === r ? Y.ey : y > r.y + r.d / 2 ? 1 : 0;
  const ox = X.r === r ? X.ox : 0, oy = Y.r === r ? Y.oy : 0;
  return { x, y, ref: { r: r.id, ex, ey, ox, oy, dx: x - r.x - ex * r.w - ox * t, dy: y - r.y - ey * r.d - oy * t, ...(r.pts ? { free: 1 } : {}) } };
}

// O'lcham chizig'i geometriyasi: a, b o'lchanadigan nuqtalar, p1, p2 chiziq uchlari, ang yozuv burchagi (gradus)
export function dimGeo(p, m) {
  const a = resolve(p, m.a), b = resolve(p, m.b);
  if (!a || !b) return null;
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
  if (L < 1) return null;
  const [ux, uy, nx, ny] = m.m === "h" ? [Math.sign(dx) || 1, 0, 0, 1] : m.m === "v" ? [0, Math.sign(dy) || 1, 1, 0] : [dx / L, dy / L, -dy / L, dx / L];
  const len = Math.abs(dx * ux + dy * uy), off = m.off || 0;
  const p1 = { x: a.x + nx * off, y: a.y + ny * off }, p2 = { x: p1.x + ux * len, y: p1.y + uy * len };
  let ang = (Math.atan2(uy, ux) * 180) / Math.PI;
  if (ang > 89.99) ang -= 180; else if (ang < -90.01) ang += 180;
  return { a, b, p1, p2, nx, ny, len, ang, mx: (p1.x + p2.x) / 2, my: (p1.y + p2.y) / 2 };
}
export const offAt = (g, q) => near5((q.x - g.a.x) * g.nx + (q.y - g.a.y) * g.ny);
// To'g'ri chiziqdagi ikki nuqta gorizontal yoki vertikal o'lcham bo'ladi: xona cho'zilsa ham qiyshaymaydi
export const autoMode = (a, b) => (Math.abs(a.y - b.y) < 0.5 ? "h" : Math.abs(a.x - b.x) < 0.5 ? "v" : "a");
export const floorDims = (p, f) => (p.dims || []).filter((m) => floorOf(m) === f);

// Har o'zgarishdan keyin: uchlar joyini yangilaydi, obyekti o'chirilgan o'lchamlarni olib tashlaydi
export function fitDims(p) {
  if (!p.dims?.length) return;
  p.dims = p.dims.filter((m) => {
    for (const k of ["a", "b"]) {
      const c = resolve(p, m[k]);
      if (!c) return false;
      m[k] = c.stale ? snapDim(p, floorOf(m), c, 3, null, true) : { ...m[k], x: c.x, y: c.y };
    }
    return true;
  });
}
// Burchaklar tartibi o'zgaradigan amaldan oldin (burish, ko'zgu, yangi shakl): uchlar joyi bo'yicha qayta bog'lanadi
export function loosenDims(p, room) {
  for (const m of p.dims || []) for (const k of ["a", "b"]) if (m[k].ref?.r === room && m[k].ref.n) m[k] = { ...m[k], ref: { ...m[k].ref, n: -1 } };
}
// Chegarani tashqariga chiqarilgan o'lchamlar sig'adigan qilib kengaytiradi
export function dimBounds(p, dims, b) {
  const e = { ...b };
  for (const m of dims) {
    const g = dimGeo(p, m); if (!g) continue;
    for (const q of [g.p1, g.p2]) { e.x0 = Math.min(e.x0, q.x - 30); e.x1 = Math.max(e.x1, q.x + 30); e.y0 = Math.min(e.y0, q.y - 30); e.y1 = Math.max(e.y1, q.y + 30); }
  }
  return e;
}
