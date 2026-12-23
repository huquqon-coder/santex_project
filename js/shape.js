// Xona shakli. Oddiy xona: x, y, w, d. Boshqa shaklda qo'shimcha r.pts bor: [[dx, dy, b], ...], x va y ga nisbatan, sm.
// Burchaklar soat mili bo'yicha (y pastga). b: shu burchakdan keyingi devor yoyi, qavariqlik / vatar nisbati:
// 0 to'g'ri devor, 0,5 yarim doira, manfiy ichkariga botiq. x, y, w, d har doim shaklni o'rab turgan to'rtburchak.
// r.pts joyida o'zgartirilmaydi, har safar yangi massiv yoziladi (kesh shunga tayanadi).

const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const area2 = (q) => q.reduce((s, a, i) => { const b = q[(i + 1) % q.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);

// Devor chizig'i: to'g'ri bo'lsa ikki nuqta, yoy bo'lsa qisqa bo'laklar
function curve(A, B, b = 0) {
  const c = Math.hypot(B[0] - A[0], B[1] - A[1]);
  if (Math.abs(b) < 0.004 || c < 1) return [A, B];
  const tx = (B[0] - A[0]) / c, ty = (B[1] - A[1]) / c, s = Math.abs(b) * c, sg = Math.sign(b), M = lerp(A, B, 0.5);
  const at = (u, v) => [M[0] + tx * u + ty * v * sg, M[1] + ty * u - tx * v * sg];
  const n = 2 * Math.max(3, Math.min(24, Math.ceil((c + 2 * s) / 50))), out = [];
  if (Math.abs(b) <= 0.5) {
    const R = (c * c / 4 + s * s) / (2 * s), al = 2 * Math.atan(2 * Math.abs(b));
    for (let i = 0; i <= n; i++) { const th = -al + (2 * al * i) / n; out.push(at(R * Math.sin(th), R * Math.cos(th) - (R - s))); }
  } else for (let i = 0; i <= n; i++) { const f = (Math.PI * i) / n; out.push(at((-c / 2) * Math.cos(f), s * Math.sin(f))); }
  out[0] = A; out[n] = B;
  return out;
}

const cache = new WeakMap();
// Shaklning devorlari va umumiy chizig'i (mutlaq koordinatada)
export function outline(r) {
  const h = cache.get(r);
  if (h && h.pts === r.pts && h.x === r.x && h.y === r.y && h.w === r.w && h.d === r.d) return h.v;
  const V = r.pts ? r.pts.map((q) => [r.x + q[0], r.y + q[1], q[2] || 0]) : [[r.x, r.y, 0], [r.x + r.w, r.y, 0], [r.x + r.w, r.y + r.d, 0], [r.x, r.y + r.d, 0]];
  const sides = V.map((a, i) => {
    const pts = curve(a.slice(0, 2), V[(i + 1) % V.length].slice(0, 2), a[2]), cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    return { pts, cum, len: cum[cum.length - 1], arc: pts.length > 2 };
  });
  const poly = sides.flatMap((s) => s.pts.slice(0, -1));
  const v = { V, sides, poly, area: Math.abs(area2(poly)) / 2, per: sides.reduce((a, s) => a + s.len, 0) };
  cache.set(r, { pts: r.pts, x: r.x, y: r.y, w: r.w, d: r.d, v });
  return v;
}
export const roomArea = (r) => (r.pts ? outline(r).area : r.w * r.d);
export const roomPer = (r) => (r.pts ? outline(r).per : 2 * (r.w + r.d));

export function inShape(r, x, y) {
  if (!(x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.d)) return false;
  if (!r.pts) return true;
  const q = outline(r).poly;
  let c = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    if (q[i][1] > y !== q[j][1] > y && x < ((q[j][0] - q[i][0]) * (y - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) c = !c;
  }
  return c;
}

// Devor (pts li xonada raqamli) bo'yicha: uzunlik, off dagi nuqta, tashqi normal, nuqtaning devordagi soyasi
export function sideOf(r, side, off) {
  const S = outline(r).sides, s = S[+side] || S[0];
  const seg = (o) => { let k = 1; while (k < s.pts.length - 1 && s.cum[k] < o) k++; return k; };
  const at = (o) => { const k = seg(o), l = s.cum[k] - s.cum[k - 1]; return lerp(s.pts[k - 1], s.pts[k], l ? (o - s.cum[k - 1]) / l : 0); };
  const k = seg(off ?? s.len / 2), l = s.cum[k] - s.cum[k - 1] || 1;
  const tx = (s.pts[k][0] - s.pts[k - 1][0]) / l, ty = (s.pts[k][1] - s.pts[k - 1][1]) / l;
  const proj = (x, y) => {
    let best = null;
    for (let i = 1; i < s.pts.length; i++) {
      const [a, b] = [s.pts[i - 1], s.pts[i]], L = s.cum[i] - s.cum[i - 1];
      if (!L) continue;
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, u = Math.max(0, Math.min(L, (x - a[0]) * ux + (y - a[1]) * uy));
      const px = a[0] + ux * u, py = a[1] + uy * u, d = Math.hypot(x - px, y - py);
      if (!best || d < best.d - 1e-9) best = { d, x: px, y: py, off: s.cum[i - 1] + u, nx: uy, ny: -ux };
    }
    return best || { d: Infinity, x, y, off: 0, nx: 0, ny: -1 };
  };
  return { len: s.len, arc: s.arc, nx: ty, ny: -tx, tx, ty, at, proj, pts: s.pts, cum: s.cum };
}
export const sideKeys = (r) => r.pts.map((_, i) => String(i));
// Nuqtadan xona devorlarigacha masofa
export function edgeDist(r, x, y) {
  if (!r.pts) return Math.min(x - r.x, r.x + r.w - x, y - r.y, r.y + r.d - y);
  return Math.min(...sideKeys(r).map((k) => sideOf(r, k).proj(x, y).d));
}
// Yozuv uchun joy: xona ichida, devorlardan eng uzoq nuqta (L-simon xonada o'rta nuqta tashqarida qolishi mumkin)
export function labelPoint(r) {
  if (!r.pts) return [r.x + r.w / 2, r.y + r.d / 2];
  let best = [r.x + r.w / 2, r.y + r.d / 2], bd = inShape(r, ...best) ? edgeDist(r, ...best) + 15 : -1;
  for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) {
    const x = r.x + (r.w * i) / 16, y = r.y + (r.d * j) / 16;
    if (!inShape(r, x, y)) continue;
    const d = edgeDist(r, x, y);
    if (d > bd + 0.5) { bd = d; best = [x, y]; }
  }
  return best;
}
// Nuqtani xona ichiga, devordan pad narida bo'ladigan joyga keltiradi
export function clampInto(r, x, y, pad) {
  if (inShape(r, x, y) && edgeDist(r, x, y) >= pad) return { x, y };
  const q = sideKeys(r).map((k) => sideOf(r, k).proj(x, y)).sort((a, b) => a.d - b.d)[0];
  const c = [q.x - q.nx * pad, q.y - q.ny * pad];
  if (inShape(r, ...c)) return { x: c[0], y: c[1] };
  const l = labelPoint(r);
  return { x: l[0], y: l[1] };
}
// Devor burchaklarda tashqi tomondan uzunroq: to'g'ri burchakda har devorga 1,5 qalinlik, boshqasida burchakka qarab
export function cornerExtra(r, side, t) {
  if (!r.pts) return t * 1.5;
  const S = outline(r).sides, n = S.length, i = +side, dir = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const turn = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  const first = (s) => dir(s.pts[0], s.pts[1]), last = (s) => dir(s.pts[s.pts.length - 2], s.pts[s.pts.length - 1]);
  const k = (a) => Math.max(-2, Math.min(2, Math.tan(a / 2)));
  const s = S[i];
  let bend = 0;
  for (let j = 2; j < s.pts.length; j++) bend += turn(dir(s.pts[j - 2], s.pts[j - 1]), dir(s.pts[j - 1], s.pts[j]));
  return t * (0.75 * (k(turn(last(S[(i + n - 1) % n]), first(s))) + k(turn(last(s), first(S[(i + 1) % n])))) + bend);
}
// Gorizontal (along) yoki vertikal chiziqning xona ichidagi bo'laklari
export function scan(r, c, along) {
  const q = outline(r).poly, a = along ? 1 : 0, b = 1 - a, xs = [];
  for (let i = 0; i < q.length; i++) {
    const m = q[i], n = q[(i + 1) % q.length];
    if (m[a] > c !== n[a] > c) xs.push(m[b] + ((n[b] - m[b]) * (c - m[a])) / (n[a] - m[a]));
  }
  xs.sort((m, n) => m - n);
  const out = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
  return out;
}

/* Shakl berish va tahrirlash */
export const SHAPES = {
  rect: "To'g'ri to'rtburchak", L: "L-simon", U: "П-simon", trap: "Trapetsiya", cut: "Bir burchagi kesik", bay: "Erkerli (qirrali)",
  round: "Bir tomoni yarim doira", hex: "Olti burchak", oct: "Sakkiz burchak", semi: "Yarim doira", circle: "Doira",
};
function preset(k, w, d) {
  const P = (list) => list.map(([x, y]) => [Math.round(x * w), Math.round(y * d), 0]);
  const h = Math.round(Math.min(d / 2, w / 2));
  switch (k) {
    case "L": return P([[0, 0], [0.5, 0], [0.5, 0.5], [1, 0.5], [1, 1], [0, 1]]);
    case "U": return P([[0, 0], [0.33, 0], [0.33, 0.5], [0.67, 0.5], [0.67, 0], [1, 0], [1, 1], [0, 1]]);
    case "trap": return P([[0.2, 0], [0.8, 0], [1, 1], [0, 1]]);
    case "cut": return P([[0, 0], [0.7, 0], [1, 0.3], [1, 1], [0, 1]]);
    case "bay": return P([[0, 0.25], [0.25, 0], [0.75, 0], [1, 0.25], [1, 1], [0, 1]]);
    case "round": return [[0, h, h / w], [w, h, 0], [w, d, 0], [0, d, 0]];
    case "hex": return P([[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]);
    case "oct": return P([[0.29, 0], [0.71, 0], [1, 0.29], [1, 0.71], [0.71, 1], [0.29, 1], [0, 0.71], [0, 0.29]]);
    case "semi": return [[0, d, d / w], [w, d, 0]];
    // Vatar qisqa o'q bo'ylab: cho'zilganda ham silliq ellips chiqadi
    case "circle": return w > d ? [[w / 2, 0, w / 2 / d], [w / 2, d, w / 2 / d]] : [[0, d / 2, d / 2 / w], [w, d / 2, d / 2 / w]];
    default: return null;
  }
}
// Mutlaq koordinatadagi burchaklarni xonaga yozadi, o'rab turgan to'rtburchakni qayta hisoblaydi
export function setVerts(r, V) {
  const q = outline({ x: 0, y: 0, w: 0, d: 0, pts: V }).poly, e = 1e-4;
  const x0 = Math.floor(Math.min(...q.map((a) => a[0])) + e), y0 = Math.floor(Math.min(...q.map((a) => a[1])) + e);
  r.w = Math.ceil(Math.max(...q.map((a) => a[0])) - e) - x0; r.d = Math.ceil(Math.max(...q.map((a) => a[1])) - e) - y0;
  r.x = x0; r.y = y0;
  r.pts = V.map((a) => [a[0] - x0, a[1] - y0, a[2] || 0]);
}
const verts = (r) => outline(r).V.map((a) => [...a]);
// Eshik, deraza va radiatorlarning hozirgi joyi: shakl o'zgargach eng yaqin devorga qayta biriktirish uchun
export function pins(p, r, info) {
  return [...p.openings, ...(p.radiators || [])].filter((o) => o.room === r.id).map((o) => {
    const s = info(r, o.side, o.off), [x, y] = s.at(o.off);
    return { o, x, y, nx: s.nx, ny: s.ny };
  });
}
export function repin(r, list, info, keys, sameSide) {
  for (const { o, x, y, nx, ny } of list) {
    let best = null;
    for (const k of sameSide ? [o.side] : keys(r)) {
      const s = info(r, k), q = s.proj(x, y), n = r.pts ? q : s, dist = q.d + 150 * (1 - (n.nx * nx + n.ny * ny));
      if (!best || dist < best.dist) best = { dist, k, off: q.off };
    }
    o.side = best.k; o.off = Math.round(best.off);
  }
}
export function applyShape(r, k) {
  if (k === "rect") { delete r.pts; delete r.shape; return; }
  if (k === "semi") { const d = Math.round(r.w / 2); r.y += r.d - d; r.d = d; }
  if (k === "circle") { const s = Math.min(r.w, r.d); r.x += Math.round((r.w - s) / 2); r.y += Math.round((r.d - s) / 2); r.w = r.d = s; }
  r.pts = preset(k, r.w, r.d); r.shape = k;
}
export function resizeRoom(r, w, d) {
  if (r.pts && r.shape === "circle") { r.w = w; r.d = d; r.pts = preset("circle", w, d); return; }
  if (r.pts) {
    const kx = w / r.w, ky = d / r.d, n = r.pts.length, S = (q) => [q[0] * kx, q[1] * ky];
    const V = r.pts.map((a, i) => {
      const b = r.pts[(i + 1) % n], A = S(a), B = S(b);
      let g = a[2] || 0;
      if (g) {
        // Yoyning eng baland nuqtasi ham cho'ziladi, yangi qavariqlik shundan
        const M = lerp(a, b, 0.5), P = S([M[0] + (b[1] - a[1]) * g, M[1] - (b[0] - a[0]) * g]), N = lerp(A, B, 0.5), c2 = (B[0] - A[0]) ** 2 + (B[1] - A[1]) ** 2;
        g = ((P[0] - N[0]) * (B[1] - A[1]) - (P[1] - N[1]) * (B[0] - A[0])) / c2;
      }
      return [r.x + Math.round(A[0]), r.y + Math.round(A[1]), g];
    });
    setVerts(r, V);
    return;
  }
  r.w = w; r.d = d;
}
export function rotateRoom(r) {
  const cx = r.x, cy = r.y, d = r.d;
  setVerts(r, r.pts.map((q) => [cx + d - q[1], cy + q[0], q[2]]));
  if (r.shape !== "circle") r.shape = "free";
}
// Ko'zgu aksi: burchaklar tartibi teskari bo'ladi, devor raqamlari ham almashadi
export function mirrorRoom(p, r) {
  const n = r.pts.length, x = r.x, w = r.w, len = sideKeys(r).map((k) => sideOf(r, k).len);
  for (const o of [...p.openings, ...(p.radiators || [])]) {
    if (o.room !== r.id) continue;
    const i = +o.side; o.off = Math.round(len[i] - o.off); o.side = String((2 * n - 2 - i) % n);
  }
  const V = verts(r);
  setVerts(r, V.map((_, k) => { const a = V[n - 1 - k], g = V[(2 * n - 2 - k) % n][2]; return [2 * x + w - a[0], a[1], g]; }));
  if (r.shape !== "circle") r.shape = "free";
}
// Devorning qavariqligi, sm: musbat tashqariga, manfiy ichkariga
export function sagitta(r, i) {
  const a = r.pts[i], b = r.pts[(i + 1) % r.pts.length];
  return Math.round((a[2] || 0) * Math.hypot(b[0] - a[0], b[1] - a[1]));
}
export function setSagitta(r, i, s) {
  const V = verts(r), a = V[i], b = V[(i + 1) % V.length], c = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  a[2] = Math.max(-1.5, Math.min(1.5, s / c));
  setVerts(r, V); r.shape = "free";
}
// Chiziq o'zini kesmaydimi va maydoni yetarlimi (kamida 1 m²)
export function badShape(r) {
  const q = outline(r).poly, n = q.length;
  if (area2(q) / 2 < 1e4) return "Xona juda kichik yoki chiziq teskari aylanib qolgan.";
  const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const [a, b, c, d] = [q[i], q[i + 1], q[j], q[(j + 1) % n]];
    // Bir chiziqda, lekin ustma-ust tushmagan devorlar (masalan, П-simon xonada) xato emas
    if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) continue;
    if (o(a, b, c) * o(a, b, d) <= 0 && o(c, d, a) * o(c, d, b) <= 0) return "Devorlar bir-birini kesib o'tdi.";
  }
  return "";
}
// Bosib chizilgan nuqtalardan xona: takror va bir chiziqdagi nuqtalar olinadi, tartib soat miliga keltiriladi
export function fromPoints(r, list) {
  let q = list.filter((a, i) => { const b = list[(i + 1) % list.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) >= 5; });
  q = q.filter((b, i) => { const a = q[(i + q.length - 1) % q.length], c = q[(i + 1) % q.length]; return Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) > 50; });
  if (q.length < 3) return "Kamida uchta burchak kerak.";
  if (area2(q) < 0) q.reverse();
  setVerts(r, q.map((a) => [a[0], a[1], 0])); r.shape = "free";
  return badShape(r);
}
export { verts };
