// Zina shakllari. Mahalliy o'q: markazi (0,0), y pastga, odam pastki chetdan (-y tomonga) ko'tarila boshlaydi. O'lchamlar sm.
export const STAIR_TYPES = {
  straight: "To'g'ri",
  L: "Burilib chiqadigan (L)",
  U: "Borib qaytadigan (U)",
  T: "O'rtadan chiqib, ikki yonga burilib",
  E: "O'rtadan chiqib, ikki yondan orqaga qaytib",
};
const GAP = 10; // yonma-yon marshlar orasi
export const stairTurns = (i) => (i.rot === true ? 1 : +i.rot || 0) % 4;

// runs: marshlar {x0,y0,x1,y1, dx,dy yo'nalishi, n pog'ona, k birinchi pog'ona raqami}, pads: maydonchalar, k ularning pog'ona raqami
export function stairPlan(i, p) {
  const type = STAIR_TYPES[i.stype] ? i.stype : "straight", rise = p.h + (p.slab ?? 30);
  const n = Math.max(3, Math.round(rise / 18)), sw = Math.max(60, i.sw || 100), st = i.st || (type === "straight" ? 300 / n : 27);
  // Maydoncha ham bitta pog'ona, qolgani ikki marshga bo'linadi. Ikkinchisi kalta bo'lmaydi: qaytadigan zinada u yopma chetiga yetib boradi
  const a = Math.floor((n - 1) / 2), b = n - 1 - a, A = a * st, B = b * st, end = B - A;
  const runs = [], pads = [], paths = [];
  let outline;
  const run = (x0, y0, x1, y1, dx, dy, cnt, k) => runs.push({ x0, y0, x1, y1, dx, dy, n: cnt, k });
  if (type === "straight") {
    run(0, -n * st, sw, 0, 0, -1, n, 1);
    paths.push([[sw / 2, 0], [sw / 2, -n * st]]);
    outline = [[0, -n * st], [sw, -n * st], [sw, 0], [0, 0]];
  } else if (type === "L") {
    const c = sw / 2, t = -A - sw;
    run(0, -A, sw, 0, 0, -1, a, 1); pads.push({ x0: 0, y0: t, x1: sw, y1: -A, k: a + 1 });
    run(sw, t, sw + B, -A, 1, 0, b, a + 2);
    paths.push([[c, 0], [c, t + c], [sw + B, t + c]]);
    outline = [[0, t], [sw + B, t], [sw + B, -A], [sw, -A], [sw, 0], [0, 0]];
  } else if (type === "U") {
    const W = 2 * sw + GAP, t = -A - sw, x = sw + GAP;
    run(0, -A, sw, 0, 0, -1, a, 1); pads.push({ x0: 0, y0: t, x1: W, y1: -A, k: a + 1 });
    run(x, -A, W, -A + B, 0, 1, b, a + 2);
    paths.push([[sw / 2, 0], [sw / 2, t + sw / 2], [x + sw / 2, t + sw / 2], [x + sw / 2, -A + B]]);
    outline = [[0, t], [W, t], [W, end], [0, end]];
  } else if (type === "T") {
    const c = sw / 2, t = -A - sw;
    run(0, -A, sw, 0, 0, -1, a, 1); pads.push({ x0: 0, y0: t, x1: sw, y1: -A, k: a + 1 });
    run(sw, t, sw + B, -A, 1, 0, b, a + 2); run(-B, t, 0, -A, -1, 0, b, a + 2);
    paths.push([[c, 0], [c, t + c], [sw + B, t + c]], [[c, t + c], [-B, t + c]]);
    outline = [[-B, t], [sw + B, t], [sw + B, -A], [sw, -A], [sw, 0], [0, 0], [0, -A], [-B, -A]];
  } else {
    const c = sw / 2, t = -A - sw, r = sw + GAP;
    run(0, -A, sw, 0, 0, -1, a, 1); pads.push({ x0: -r, y0: t, x1: sw + r, y1: -A, k: a + 1 });
    run(r, -A, r + sw, -A + B, 0, 1, b, a + 2); run(-r, -A, -GAP, -A + B, 0, 1, b, a + 2);
    paths.push([[c, 0], [c, t + c], [c + r, t + c], [c + r, -A + B]], [[c, t + c], [c - r, t + c], [c - r, -A + B]]);
    outline = [[-r, t], [sw + r, t], [sw + r, end], [-r, end]];
  }
  const xs = outline.map((q) => q[0]), ys = outline.map((q) => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const f = i.flip ? -1 : 1, pt = ([x, y]) => [(x - cx) * f, y - cy];
  const box = (q) => { const [u, v] = [pt([q.x0, q.y0]), pt([q.x1, q.y1])]; return { ...q, x0: Math.min(u[0], v[0]), x1: Math.max(u[0], v[0]), y0: u[1], y1: v[1], ...(q.dx !== undefined ? { dx: q.dx * f } : {}) }; };
  return { type, rise, n, sw, st, w: x1 - x0, d: y1 - y0, runs: runs.map(box), pads: pads.map(box), paths: paths.map((q) => q.map(pt)), outline: outline.map(pt) };
}
// Mahalliy nuqtani rejaga o'tkazadi: soat yo'nalishida 90° dan buriladi
export function stairAt(i) {
  const k = stairTurns(i);
  return ([x, y]) => { for (let j = 0; j < k; j++) [x, y] = [-y, x]; return [i.x + x, i.y + y]; };
}
export const stairOutline = (i, p) => stairPlan(i, p).outline.map(stairAt(i));
// Zina egallagan to'rtburchaklar rejada: L va T shaklda burchaklari bo'sh qoladi
export function stairRects(i, p) {
  const s = stairPlan(i, p), at = stairAt(i), full = s.type !== "L" && s.type !== "T";
  return (full ? [{ x0: -s.w / 2, y0: -s.d / 2, x1: s.w / 2, y1: s.d / 2 }] : [...s.runs, ...s.pads]).map((q) => {
    const [u, v] = [at([q.x0, q.y0]), at([q.x1, q.y1])], x = Math.min(u[0], v[0]), y = Math.min(u[1], v[1]);
    return { x, y, w: Math.abs(u[0] - v[0]), d: Math.abs(u[1] - v[1]) };
  });
}
// Rejadagi chiziqlar: pog'onalar va ko'tarilish yo'nalishi (mahalliy o'qda)
export function stairLines(s) {
  const treads = [];
  for (const r of s.runs) for (let j = 0; j <= r.n; j++) {
    const u = j * s.st;
    treads.push(r.dx ? [[r.dx > 0 ? r.x0 + u : r.x1 - u, r.y0], [r.dx > 0 ? r.x0 + u : r.x1 - u, r.y1]] : [[r.x0, r.dy > 0 ? r.y0 + u : r.y1 - u], [r.x1, r.dy > 0 ? r.y0 + u : r.y1 - u]]);
  }
  const heads = s.paths.map((q) => {
    const [a, b] = q.slice(-2), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
    return [[b[0] - ux * 18 - uy * 11, b[1] - uy * 18 + ux * 11], b, [b[0] - ux * 18 + uy * 11, b[1] - uy * 18 - ux * 11]];
  });
  return { treads, arrows: [...s.paths, ...heads] };
}
