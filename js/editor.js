// 2D reja muharriri (SVG). Tahrirlash xona, ochilma va jihozlar ustida ishlaydi.
import { ITEM_KINDS, ROOM_TYPES, item, kindOf, opening, room, uid } from "./model.js";
import { stairLines, stairPlan, stairTurns } from "./stairs.js";
import { autoMode, dimBounds, dimGeo, floorDims, offAt, snapDim } from "./dims.js";
import { bounds, columnRects, cornerAngle, fitBeams, floorOf, fv, nearestSide, nearestWall, neighbour, onBeam, openingRect, roomAt, sharedSpan, sideInfo, sidesOf } from "./geometry.js";
import { badShape, edgeDist, fromPoints, labelPoint, outline, pins, repin, roomArea, setSagitta, setVerts, sideKeys, sideOf as wallOf, verts } from "./shape.js";

const SNAP = 10;
const snap = (v) => Math.round(v / SNAP) * SNAP;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const ONE_ONLY = new Set(["boiler", "panel", "waterin", "sewerout", "heater", "tank"]);
const mid = (pts) => {
  // Polilinyaning o'rtasidagi nuqta va yo'nalishi
  const L = pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0);
  let r = L / 2;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (r <= l && l > 0) return { x: a[0] + (b[0] - a[0]) * r / l, y: a[1] + (b[1] - a[1]) * r / l, h: Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]), L };
    r -= l;
  }
  return { x: pts[0][0], y: pts[0][1], h: true, L };
};
const TAB_GROUP = { plan: "build", heat: "heat", elec: "elec", plumb: "plumb" };
const onFloor = (s, f) => floorOf(s) === f;

const LIGHT_LETTER = { chandelier: "L", ledpanel: "P", ledspot: "S", halogen: "G", bulb: "", sconce: "B", strip: "T" };

// Rejadagi shartli belgilar
function symbol(kind, k) {
  const w = k.w / 2, d = k.d / 2, c = k.color;
  switch (kind) {
    case "manifold": {
      let s = `<path d="M${-w + 4} -3H${w - 4}M${-w + 4} 3H${w - 4}"/>`;
      for (let x = -w + 10; x < w - 4; x += 10) s += `<path d="M${x} ${-d}V${d}"/>`;
      return s;
    }
    case "riser": return `<circle r="${w - 6}"/><path d="M-9 -9L9 9M9 -9L-9 9"/>`;
    case "sink": return `<ellipse cx="0" cy="3" rx="${w - 6}" ry="${d - 6}"/><circle cx="0" cy="3" r="3"/>`;
    case "toilet": return `<rect x="${-w}" y="${-d}" width="${k.w}" height="16"/><ellipse cx="0" cy="10" rx="${w - 3}" ry="${d - 14}"/>`;
    case "squat": return `<rect x="${-w + 6}" y="${-d + 6}" width="${k.w - 12}" height="${k.d - 12}" rx="8"/><ellipse cx="0" cy="-4" rx="10" ry="15"/><path d="M${-w + 10} ${d - 18}h12M${w - 22} ${d - 18}h12"/>`;
    case "wudu": return `<rect x="${-w + 4}" y="${-d + 4}" width="${k.w - 8}" height="${k.d - 8}"/><rect x="-6" y="-6" width="12" height="12"/><path d="M-10 ${-d + 4}v8h20v-8"/>`;
    case "bathtub": if (k.btype === "corner") return `<path d="M${-w + 6} ${-d + 6}H${w - 6}A${k.w - 12} ${k.d - 12} 0 0 1 ${-w + 6} ${d - 6}Z"/><path d="M${-w + 14} ${-d + 14}H${w - 26}A${k.w - 40} ${k.d - 40} 0 0 1 ${-w + 14} ${d - 26}Z"/><circle cx="${-w + 34}" cy="${-d + 34}" r="4"/>`;
      return `<rect x="${-w + 7}" y="${-d + 7}" width="${k.w - 14}" height="${k.d - 14}" rx="22"/><circle cx="${w - 24}" cy="0" r="4"/>`;
    case "shower": return `<path d="M${-w} ${-d}L${w} ${d}M${w} ${-d}L${-w} ${d}"/><circle r="6"/>`;
    case "washer": return `<circle r="${w - 9}"/><circle r="${w - 17}"/>`;
    case "heater": return `<circle r="${w - 8}"/><path d="M-9 0H9M0 -9V9"/>`;
    case "boiler": return `<rect x="${-w + 6}" y="${-d + 6}" width="${k.w - 12}" height="${k.d - 12}" style="fill:${c}"/><path d="M${-w + 6} ${-d + 6}L${w - 6} ${d - 6}M${w - 6} ${-d + 6}L${-w + 6} ${d - 6}"/>`;
    case "panel": return `<rect x="${-w}" y="${-d}" width="${k.w}" height="${k.d}" style="fill:${c}"/>`;
    case "jbox": return `<rect x="${-w + 2}" y="${-d + 2}" width="${k.w - 4}" height="${k.d - 4}" style="fill:${c}"/><path d="M${-w + 2} ${-d + 2}L${w - 2} ${d - 2}M${w - 2} ${-d + 2}L${-w + 2} ${d - 2}"/>`;
    case "light": return `<circle r="${w - 3}"/><path d="M-9 -9L9 9M9 -9L-9 9"/>`;
    case "switch": return `<circle r="5" style="fill:${c}"/><path d="M0 0L9 -9"/>`;
    case "socket": return `<path d="M-8 3A8 8 0 0 1 8 3Z" style="fill:${c}"/><path d="M0 -5V-11"/>`;
    case "power": return `<path d="M-10 4A10 10 0 0 1 10 4Z" style="fill:${c}"/><path d="M-4 -6V-12M4 -6V-12"/>`;
    case "waterin": return `<circle r="${w}" style="fill:${c}"/>`;
    case "sewerout": return `<circle r="${w}" style="fill:${c}"/><circle r="${w - 6}"/>`;
    case "tank": return `<circle r="${w - 6}"/><circle r="${w - 16}" style="fill:${c};opacity:.35"/><path d="M${-w + 18} 0H${w - 18}"/>`;
    default: return "";
  }
}
// Devorga osiladigan jihozlar eng yaqin devorga orqasi bilan buriladi: shchit, kollektor, qozon, santexnika
const WALL_ITEMS = new Set(["panel", "manifold", "boiler", "sink", "toilet", "squat", "wudu", "bathtub", "washer", "shower"]);
function wallAngle(p, i, k) {
  if (!WALL_ITEMS.has(i.kind)) return 0;
  const w = nearestWall(p, i.x, i.y);
  if (w.d === undefined || w.d > Math.max(k.w, k.d) / 2 + 40) return 0;
  // Belgining orqasi yuqorida (-y): uni devor tomonga, ya'ni ichki normalning teskarisiga buramiz
  return Math.round((Math.atan2(-w.ix, w.iz) * 180) / Math.PI);
}
function openSymbol(p, o, z) {
  const r = p.rooms.find((x) => x.id === o.room), L = o.w;
  if (z.f) return slantSymbol(p, o, z.f);
  if (o.kind === "beam") {
    // To'sin tepada: chetlari uzuq chiziq bilan, ustunlar to'ldirilgan kvadrat
    const h = z.axis === "h", cx = z.x + z.w / 2, cy = z.y + z.d / 2;
    return `<path class="sym beam" d="${h ? `M${z.x} ${z.y}h${z.w}M${z.x} ${z.y + z.d}h${z.w}` : `M${z.x} ${z.y}v${z.d}M${z.x + z.w} ${z.y}v${z.d}`}"/>` +
      columnRects(p, o).map((c) => `<rect class="col" x="${c.x}" y="${c.y}" width="${c.w}" height="${c.d}"/>`).join("") +
      (L >= 120 ? `<text class="bt" x="${cx}" y="${cy + 5}" ${h ? "" : `transform="rotate(-90 ${cx} ${cy})"`}${columnRects(p, o).length % 2 ? ` dx="${-Math.min(L / 4, 90)}"` : ""}>Rigel</text>` : "");
  }
  if (o.kind === "window") {
    return z.axis === "h"
      ? `<path class="sym" d="M${z.x} ${z.y + z.d / 2}h${z.w}"/>`
      : `<path class="sym" d="M${z.x + z.w / 2} ${z.y}v${z.d}"/>`;
  }
  const s = sideOf(o);
  const hx = z.axis === "h" ? z.x : s.x(r, p), hy = z.axis === "h" ? s.y(r, p) : z.y;
  if (z.axis === "h") {
    const dir = o.side === "n" ? 1 : -1, e = hy + dir * L, sw = o.side === "n" ? 0 : 1;
    return `<path class="sym" d="M${hx} ${hy}V${e}A${L} ${L} 0 0 ${sw} ${hx + L} ${hy}"/>`;
  }
  const dir = o.side === "w" ? 1 : -1, e = hx + dir * L, sw = o.side === "w" ? 1 : 0;
  return `<path class="sym" d="M${hx} ${hy}H${e}A${L} ${L} 0 0 ${sw} ${hx} ${hy + L}"/>`;
}
// Qiya va yoy devordagi ochilma: mahalliy o'qda chiziladi (x devor bo'ylab, y xona ichiga), keyin buriladi
const slantAt = (f) => `matrix(${f.tx} ${f.ty} ${-f.nx} ${-f.ny} ${f.cx} ${f.cy})`;
function slantSymbol(p, o, f) {
  const L = f.len, a = -L / 2, t = f.t / 2;
  let s;
  if (o.kind === "window") s = `<path class="sym" d="M${a} 0h${L}"/>`;
  else if (o.kind === "beam") {
    const cols = columnRects(p, o);
    s = `<path class="sym beam" d="M${a} ${-t}h${L}M${a} ${t}h${L}"/>` + (L >= 120 ? `<text class="bt" transform="${f.tx < -0.01 ? "rotate(180)" : ""}" y="5" ${cols.length % 2 ? `dx="${-Math.min(L / 4, 90)}"` : ""}>Rigel</text>` : "");
    return `<g transform="${slantAt(f)}">${s}</g>` + cols.map((c) => `<rect class="col" transform="${slantAt(c.f)}" x="${-c.f.len / 2}" y="${-c.f.t / 2}" width="${c.f.len}" height="${c.f.t}"/>`).join("");
  } else s = `<path class="sym" d="M${a} ${t}V${t + L}A${L} ${L} 0 0 0 ${a + L} ${t}"/>`;
  return `<g transform="${slantAt(f)}">${s}</g>`;
}
const polyPts = (q) => q.map((a) => `${a[0].toFixed(1)},${a[1].toFixed(1)}`).join(" ");
const sideOf = (o) => ({
  x: (r) => (o.side === "w" ? r.x : r.x + r.w),
  y: (r) => (o.side === "n" ? r.y : r.y + r.d),
});

export class Editor {
  constructor(svg, ctx) {
    this.svg = svg; this.ctx = ctx;
    this.vb = { x: -200, y: -200, w: 1500, h: 1100 };
    this.drag = null; this.preview = null; this.draft = null; this.hover = null; this.tap = null; this.dd = null;
    svg.addEventListener("pointerdown", (e) => this.down(e));
    svg.addEventListener("pointermove", (e) => this.move(e));
    svg.addEventListener("pointerup", (e) => this.up(e));
    svg.addEventListener("wheel", (e) => this.wheel(e), { passive: false });
    new ResizeObserver(() => this.applyVB()).observe(svg);
  }
  fit() {
    const p = this.ctx.p, b = dimBounds(p, p.dims || [], bounds(p)), pad = 130;
    const w = b.x1 - b.x0 + 2 * pad, h = b.y1 - b.y0 + 2 * pad;
    const r = this.svg.clientWidth / (this.svg.clientHeight || 1) || 1.4;
    const W = Math.max(w, h * r), H = W / r;
    this.vb = { x: (b.x0 + b.x1) / 2 - W / 2, y: (b.y0 + b.y1) / 2 - H / 2, w: W, h: H };
    this.applyVB();
  }
  applyVB() {
    const v = this.vb;
    this.svg.setAttribute("viewBox", `${v.x} ${v.y} ${v.w} ${v.h}`);
  }
  pt(e) {
    const m = this.svg.getScreenCTM().inverse();
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: q.x, y: q.y };
  }
  wheel(e) {
    e.preventDefault();
    const q = this.pt(e), k = e.deltaY > 0 ? 1.12 : 0.89, v = this.vb;
    v.x = q.x - (q.x - v.x) * k; v.y = q.y - (q.y - v.y) * k; v.w *= k; v.h *= k;
    this.applyVB();
  }
  down(e) {
    const c = this.ctx, q = this.pt(e), tool = c.tool, v = fv(c.p, c.floor);
    this.svg.setPointerCapture(e.pointerId);
    // Qo'l asbobi yoki sichqoncha o'rta tugmasi: butun chizma suriladi, obyektlarga tegilmaydi
    if (tool === "hand" || e.button === 1) {
      e.preventDefault();
      this.drag = { type: "pan", sx: e.clientX, sy: e.clientY, vx: this.vb.x, vy: this.vb.y };
      this.svg.classList.add("grab");
      return;
    }
    const onHandle = e.target.closest('[data-t="handle"]');
    if (tool === "room" && !onHandle && !roomAt(v, q.x, q.y)) {
      this.drag = { type: "new", x0: this.edge(q.x, "x"), y0: this.edge(q.y, "y") };
      return;
    }
    if (tool === "dim") { this.dimClick(q); return; }
    if (tool === "poly" && !onHandle) { this.addPoint(q); return; }
    if (tool === "door" || tool === "window" || tool === "entry") {
      const s = nearestSide(v, q.x, q.y);
      if (s) {
        c.commit();
        const o = opening(tool, s.room.id, s.side, s.off);
        c.p.openings.push(o); c.select({ type: "open", id: o.id }); c.changed();
      }
      return;
    }
    if (tool === "beam") {
      const s = nearestSide(v, q.x, q.y);
      if (!s) return;
      if (!neighbour(v, s.room, s.side, s.off)) return c.notice("Rigel ikki xona orasidagi devorga qo'yiladi. Bu devor ortida xona yo'q.");
      c.commit();
      const o = opening("beam", s.room.id, s.side, s.off);
      c.p.openings.push(o); fitBeams(c.p);
      // Ochilgan devordagi eshik va derazalar endi kerak emas
      const z = openingRect(v, o);
      const hit = v.openings.filter((x) => x !== o).filter((x) => { const y = openingRect(v, x); return y && y.x < z.x + z.w && z.x < y.x + y.w && y.y < z.y + z.d && z.y < y.y + y.d; });
      c.p.openings = c.p.openings.filter((x) => !hit.includes(x));
      c.select({ type: "open", id: o.id }); c.changed();
      return;
    }
    if (tool === "rad") {
      const s = nearestSide(v, q.x, q.y);
      if (s && onBeam(v, s.room, s.side, s.off)) return c.notice("Bu yer rigel bilan ochilgan, devor yo'q. Radiatorni boshqa devorga qo'ying.");
      if (s) c.addRadiator(s.room, s.side, s.off);
      return;
    }
    const radEl = e.target.closest('[data-t="rad"]');
    if (radEl) {
      const r2 = c.ensureManualRad(radEl.dataset.id);
      if (r2) {
        c.select({ type: "rad", id: r2.id });
        c.commit();
        this.drag = { type: "rad", e: r2, r: c.p.rooms.find((x) => x.id === r2.room) };
      }
      return;
    }
    if (ITEM_KINDS[tool] && !onHandle) {
      c.commit();
      if (ONE_ONLY.has(tool)) c.p.items = c.p.items.filter((i) => i.kind !== tool);
      const it = item(tool, snap(q.x), snap(q.y));
      it.floor = c.floor;
      c.p.items.push(it); c.select({ type: "item", id: it.id }); c.changed();
      return;
    }
    const t = e.target.closest("[data-t]");
    if (t) {
      const type = t.dataset.t, id = t.dataset.id;
      if (type === "handle") {
        c.commit();
        const r = c.p.rooms.find((x) => x.id === id);
        if (t.dataset.h[0] === "v" || t.dataset.h[0] === "m") { this.grabVertex(r, t.dataset.h, e.timeStamp); return; }
        this.drag = { type: "handle", r, h: t.dataset.h, x0: q.x, y0: q.y, o: { ...r } };
        return;
      }
      if (type === "dimend") {
        c.commit();
        this.drag = { type, m: c.p.dims.find((x) => x.id === id), k: t.dataset.h };
        return;
      }
      c.select({ type, id });
      c.commit();
      if (type === "dim") this.drag = { type, m: c.p.dims.find((x) => x.id === id) };
      if (type === "room") {
        const r = c.p.rooms.find((x) => x.id === id);
        this.drag = { type: "room", r, x0: q.x, y0: q.y, o: { x: r.x, y: r.y } };
      } else if (type === "item") {
        const i = c.p.items.find((x) => x.id === id);
        this.drag = { type: "item", i, x0: q.x, y0: q.y, o: { x: i.x, y: i.y } };
      } else if (type === "open") {
        this.drag = { type: "open", o: c.p.openings.find((x) => x.id === id) };
      }
      return;
    }
    c.select(null);
    this.drag = { type: "pan", sx: e.clientX, sy: e.clientY, vx: this.vb.x, vy: this.vb.y };
  }
  // O'lcham: birinchi va ikkinchi nuqta, keyin chiziq turadigan joy
  dimClick(q) {
    const c = this.ctx, D = this.dd;
    if (!D) { this.dd = { a: this.dimPoint(q) }; this.draw(); return; }
    if (!D.b) {
      const b = this.dimPoint(q, D.a);
      if (Math.hypot(b.x - D.a.x, b.y - D.a.y) < 1) return;
      this.dd = { a: D.a, b, m: autoMode(D.a, b), off: 0 }; this.draw(); return;
    }
    const m = { id: uid(), floor: c.floor, a: D.a, b: D.b, m: D.m, off: this.dimOff(D, q) };
    this.dd = null;
    c.commit(); c.p.dims = [...(c.p.dims || []), m]; c.select({ type: "dim", id: m.id }); c.changed();
  }
  dimPoint(q, from) { return snapDim(this.ctx.p, this.ctx.floor, q, Math.max(8, this.vb.w / 80), from); }
  dimOff(m, q) { const g = dimGeo(this.ctx.p, { ...m, off: 0 }); return g ? offAt(g, q) : m.off; }
  dimBack() { const D = this.dd; this.dd = D?.b ? { a: D.a } : null; this.draw(); }
  // Ko'pburchak chizish: har bosish bitta burchak, birinchi nuqtaga qaytish yoki Enter xonani yopadi
  addPoint(q) {
    const D = this.draft || (this.draft = []), k = this.vb.w / 60, a = this.draftSnap(q);
    if (D.length >= 3 && Math.hypot(q.x - D[0][0], q.y - D[0][1]) < k) return this.finishDraft();
    const l = D[D.length - 1];
    if (l && Math.hypot(a[0] - l[0], a[1] - l[1]) < 10) return D.length >= 3 ? this.finishDraft() : undefined;
    D.push(a); this.hover = a; this.draw();
  }
  finishDraft() {
    const c = this.ctx, D = this.draft;
    if (!D) return;
    const r = room("living", 0, 0, 100, 100), err = fromPoints(r, D);
    if (err) { c.notice(err); this.draw(); return; }
    this.draft = null; this.hover = null;
    c.commit(); r.floor = c.floor; c.p.rooms.push(r); c.select({ type: "room", id: r.id }); c.changed();
  }
  undoPoint() { this.draft?.pop(); if (!this.draft?.length) this.draft = null; this.draw(); }
  cancelDraft() { this.draft = null; this.hover = null; this.draw(); }
  // Qo'shni devorga, oldingi va birinchi nuqta bilan bir chiziqqa yopishadi
  draftSnap(q) {
    const D = this.draft || [], near = [D[D.length - 1], D[0]].filter(Boolean);
    const ax = (v, i, n) => { const s = near.find((a) => Math.abs(a[i] - v) < 14); return s ? s[i] : this.edge(v, n); };
    return [ax(q.x, 0, "x"), ax(q.y, 1, "y")];
  }
  // Burchak (v) yoki devor o'rtasi (m) tutqichi. Burchakni ikki marta bosish uni o'chiradi
  grabVertex(r, h, time) {
    const c = this.ctx, i = +h.slice(1), V = verts(r), keep = pins(c.p, r, sideInfo);
    if (h[0] === "v" && this.tap?.id === r.id + h && time - this.tap.time < 400) {
      this.tap = null;
      if (V.length <= 3) { c.discardCommit(); return c.notice("Xonada kamida uchta burchak qolishi kerak."); }
      const old = { ...r };
      setVerts(r, V.filter((_, k) => k !== i));
      const err = badShape(r);
      if (err) { Object.assign(r, old); c.discardCommit(); return c.notice(err); }
      r.shape = "free"; repin(r, keep, sideInfo, sidesOf); c.changed();
      return;
    }
    this.tap = { id: r.id + h, time };
    this.drag = { type: "vert", r, i, V, keep, bend: h[0] === "m" && !!V[i][2], add: h[0] === "m" && !V[i][2], old: { ...r } };
  }
  moveVertex(d, q) {
    const V = d.V.map((a) => [...a]);
    if (d.bend) {
      const s = wallOf(d.old, d.i), [a, b] = [V[d.i], V[(d.i + 1) % V.length]], c = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      setVerts(d.r, V);
      setSagitta(d.r, d.i, snap(((q.x - (a[0] + b[0]) / 2) * (b[1] - a[1]) - (q.y - (a[1] + b[1]) / 2) * (b[0] - a[0])) / c));
      return s;
    }
    const others = V.filter((_, k) => d.add || k !== d.i);
    const ax = (v, i, n) => { const s = others.find((a) => Math.abs(a[i] - v) < 12); return s ? s[i] : this.edge(v, n, d.r); };
    const at = [ax(q.x, 0, "x"), ax(q.y, 1, "y")];
    if (d.add) V.splice(d.i + 1, 0, [...at, 0]); else V[d.i] = [...at, V[d.i][2]];
    setVerts(d.r, V); d.r.shape = "free";
  }
  dropVertex(d) {
    const err = badShape(d.r);
    if (err) { for (const k of ["x", "y", "w", "d", "pts", "shape"]) d.r[k] = d.old[k]; this.ctx.discardCommit(); this.ctx.notice(err); this.draw(); return; }
    // Eshik va derazalar rejadagi joyida qoladi
    repin(d.r, d.keep, sideInfo, sidesOf, !d.add);
    this.ctx.changed();
  }
  move(e) {
    const d = this.drag;
    if (!d) {
      if (this.ctx.tool === "dim") {
        const q = this.pt(e), D = this.dd;
        if (D?.b) D.off = this.dimOff(D, q); else this.hover = this.dimPoint(q, D?.a);
        this.draw(); return;
      }
      if (this.ctx.tool === "poly" && this.draft) { this.hover = this.draftSnap(this.pt(e)); this.draw(); }
      return;
    }
    const q = this.pt(e);
    if (d.type === "vert") { this.moveVertex(d, q); d.moved = true; this.draw(); return; }
    if (d.type === "dim") { d.m.off = this.dimOff(d.m, q); d.moved = true; this.draw(); return; }
    if (d.type === "dimend") {
      const o = dimGeo(this.ctx.p, d.m), n = { ...d.m, [d.k]: this.dimPoint(q, d.m[d.k === "a" ? "b" : "a"]) };
      n.m = autoMode(n.a, n.b);
      // Uch surilganda chiziqning o'zi iloji boricha joyida qoladi
      if (o && dimGeo(this.ctx.p, n)) { n.off = this.dimOff(n, { x: o.mx, y: o.my }); Object.assign(d.m, n); }
      d.moved = true; this.draw(); return;
    }
    if (d.type === "pan") {
      const k = this.vb.w / this.svg.clientWidth;
      this.vb.x = d.vx - (e.clientX - d.sx) * k; this.vb.y = d.vy - (e.clientY - d.sy) * k;
      this.applyVB(); return;
    }
    if (d.type === "new") {
      const x = this.edge(q.x, "x"), y = this.edge(q.y, "y");
      this.preview = { x: Math.min(d.x0, x), y: Math.min(d.y0, y), w: Math.abs(x - d.x0), d: Math.abs(y - d.y0) };
    }
    if (d.type === "room") {
      const nx = d.o.x + q.x - d.x0, ny = d.o.y + q.y - d.y0;
      d.r.x = this.moveEdge(nx, d.r.w, "x", d.r);
      d.r.y = this.moveEdge(ny, d.r.d, "y", d.r);
    }
    if (d.type === "item") { d.i.x = snap(d.o.x + q.x - d.x0); d.i.y = snap(d.o.y + q.y - d.y0); }
    if (d.type === "rad") {
      // Radiator faqat o'z xonasining devorlari bo'ylab suriladi
      const r = d.r;
      if (r.pts) {
        const best = sideKeys(r).map((k) => ({ k, q: wallOf(r, k).proj(q.x, q.y) })).sort((a, b) => a.q.d - b.q.d)[0], len = wallOf(r, best.k).len;
        const rr = this.ctx.res.heat.rads.find((x) => x.id === d.e.id), half = Math.min(len / 2, (rr?.w || 60) / 2 + 5);
        d.e.side = best.k; d.e.off = Math.max(half, Math.min(len - half, snap(best.q.off)));
        if (rr) { const s = wallOf(r, best.k, d.e.off), [x, y] = s.at(d.e.off); Object.assign(rr, { side: best.k, off: d.e.off, x: x - s.nx * 9, y: y - s.ny * 9, ang: (Math.atan2(s.ty, s.tx) * 180) / Math.PI }); }
        d.moved = true; this.draw(); return;
      }
      const opts = [        ["n", q.x - r.x, Math.abs(q.y - r.y), r.w], ["s", q.x - r.x, Math.abs(q.y - r.y - r.d), r.w],
        ["w", q.y - r.y, Math.abs(q.x - r.x), r.d], ["e", q.y - r.y, Math.abs(q.x - r.x - r.w), r.d],
      ].sort((a, b) => a[2] - b[2]);
      const [side, off, , len] = opts[0];
      const rr = this.ctx.res.heat.rads.find((x) => x.id === d.e.id);
      const half = Math.min(len / 2, (rr?.w || 60) / 2 + 5);
      d.e.side = side; d.e.off = Math.max(half, Math.min(len - half, snap(off)));
      if (rr) {
        const o = d.e.off;
        rr.side = side; rr.horiz = side === "n" || side === "s";
        rr.x = side === "w" ? r.x + 9 : side === "e" ? r.x + r.w - 9 : r.x + o;
        rr.y = side === "n" ? r.y + 9 : side === "s" ? r.y + r.d - 9 : r.y + o;
      }
    }
    if (d.type === "open") {
      const r = this.ctx.p.rooms.find((x) => x.id === d.o.room);
      const h = d.o.side === "n" || d.o.side === "s";
      const w = sideInfo(r, d.o.side), len = w.len, half = d.o.w / 2;
      // Rigel faqat qo'shni xona bilan umumiy devor ichida suriladi
      const sp = (d.o.kind === "beam" && sharedSpan(fv(this.ctx.p, floorOf(r)), r, d.o.side, d.o.off)) || [0, len];
      d.o.off = Math.max(sp[0] + half, Math.min(sp[1] - half, snap(r.pts ? w.proj(q.x, q.y).off : h ? q.x - r.x : q.y - r.y)));
    }
    if (d.type === "handle") {
      const r = d.r, o = d.o, min = 100;
      const dx = q.x - d.x0, dy = q.y - d.y0;
      if (d.h.includes("e")) r.w = Math.max(min, this.edge(o.x + o.w + dx, "x", r) - o.x);
      if (d.h.includes("s")) r.d = Math.max(min, this.edge(o.y + o.d + dy, "y", r) - o.y);
      if (d.h.includes("w")) { const w = Math.max(min, o.x + o.w - this.edge(o.x + dx, "x", r)); r.x = o.x + o.w - w; r.w = w; }
      if (d.h.includes("n")) { const h = Math.max(min, o.y + o.d - this.edge(o.y + dy, "y", r)); r.y = o.y + o.d - h; r.d = h; }
    }
    d.moved = true;
    this.draw();
  }
  up() {
    const d = this.drag; this.drag = null; this.svg.classList.remove("grab");
    if (!d) return;
    if (d.type === "new") {
      const v = this.preview; this.preview = null;
      if (v && v.w >= 100 && v.d >= 100) {
        this.ctx.commit();
        const r = room("living", v.x, v.y, v.w, v.d);
        r.floor = this.ctx.floor;
        this.ctx.p.rooms.push(r); this.ctx.select({ type: "room", id: r.id }); this.ctx.changed();
      } else this.draw();
      return;
    }
    if (d.type === "vert") { if (d.moved) this.dropVertex(d); else this.ctx.discardCommit(); return; }
    if (d.type === "handle" && d.moved) this.keepOpenings(d);
    if (d.type === "pan") return;
    if (d.moved) this.ctx.changed(); else this.ctx.discardCommit();
  }
  // Chap yoki yuqori devor surilsa ham eshik va derazalar joyida qoladi
  keepOpenings(d) {
    const r = d.r, dx = r.x - d.o.x, dy = r.y - d.o.y;
    for (const o of this.ctx.p.openings) {
      if (o.room !== r.id) continue;
      const h = o.side === "n" || o.side === "s";
      o.off -= h ? dx : dy;
      const len = h ? r.w : r.d, half = o.w / 2;
      o.off = Math.max(half, Math.min(len - half, o.off));
    }
  }
  // Qo'shni xona devoriga yopishish: chekka yoki bir devor qalinligi narida
  edge(v, axis, self) {
    const t = this.ctx.p.wallT, best = { d: 16, c: snap(v) };
    for (const r of this.ctx.p.rooms) {
      if (r === self) continue;
      const a = axis === "x" ? r.x : r.y, b = a + (axis === "x" ? r.w : r.d);
      for (const c of [a, b, a - t, b + t]) {
        const dist = Math.abs(c - v);
        if (dist < best.d) { best.d = dist; best.c = c; }
      }
    }
    return best.c;
  }
  moveEdge(v, len, axis, self) {
    const a = this.edge(v, axis, self);
    if (a !== snap(v)) return a;
    const b = this.edge(v + len, axis, self);
    return b !== snap(v + len) ? b - len : a;
  }
  // Foydalanuvchi o'lchami: chiqish chiziqlari, o'lcham chizig'i, chetida qiya chiziqcha, ustida son
  dimLine(o, m, on) {
    const g = dimGeo(this.ctx.p, m); if (!g) return;
    const { a, b, p1, p2 } = g, n = (v) => v.toFixed(1), M = (q, r) => `M${n(q.x)} ${n(q.y)}L${n(r.x)} ${n(r.y)}`;
    const ext = (q, r) => { const l = Math.hypot(r.x - q.x, r.y - q.y); return l < 1 ? "" : M(q, { x: r.x + ((r.x - q.x) / l) * 8, y: r.y + ((r.y - q.y) / l) * 8 }); };
    const tick = (q) => `<path d="M-7 7L7 -7" transform="translate(${n(q.x)} ${n(q.y)}) rotate(${n(g.ang)})"/>`;
    o.push(`<g class="ud ${on ? "s" : ""}" ${m.id ? `data-t="dim" data-id="${m.id}"` : ""}><path class="uh" d="${M(p1, p2)}"/><path class="ue" d="${ext(a, p1)}${ext(b, p2)}"/><path d="${M(p1, p2)}"/>${tick(p1)}${tick(p2)}` +
      `<text transform="translate(${n(g.mx)} ${n(g.my)}) rotate(${n(g.ang)})" y="-7">${Math.round(g.len)}</text></g>`);
    if (on) for (const [k, q] of [["a", a], ["b", b]]) o.push(`<circle data-t="dimend" data-h="${k}" data-id="${m.id}" class="hd vx" cx="${n(q.x)}" cy="${n(q.y)}" r="${Math.max(9, this.vb.w / 120)}"><title>O'lchanadigan nuqtani boshqa joyga suring</title></circle>`);
  }
  dims(o, r) {
    const pad = this.vb.w / 40, fs = this.vb.w / 75;
    if (r.pts) {
      // Har devor uzunligi va raqami, xona tashqarisida
      sideKeys(r).forEach((k) => {
        const s = wallOf(r, k), [x, y] = s.at(s.len / 2);
        o.push(`<text class="ld" style="font-size:${fs}px" x="${x + s.nx * pad}" y="${y + s.ny * pad + fs / 3}">${+k + 1}: ${Math.round(s.len)}</text>`);
      });
      return;
    }
    o.push(`<text class="ld" style="font-size:${fs}px" x="${r.x + r.w / 2}" y="${r.y - pad / 2}">${r.w}</text>`);
    o.push(`<text class="ld" style="font-size:${fs}px" transform="rotate(-90 ${r.x - pad / 2} ${r.y + r.d / 2})" x="${r.x - pad / 2}" y="${r.y + r.d / 2}">${r.d}</text>`);
  }

  draw() {
    const { tab, sel, res, floor } = this.ctx;
    const p = fv(this.ctx.p, floor);
    const t = p.wallT, o = [];
    const b = bounds(p.rooms.length ? p : this.ctx.p);
    // Pastki qavat devorlari mo'ljal uchun xira ko'rinadi
    if (floor > 0) for (const r of fv(this.ctx.p, floor - 1).rooms) o.push(r.pts ? `<polygon class="under" points="${polyPts(outline(r).poly)}"/>` : `<rect class="under" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.d}"/>`);
    for (const r of p.rooms) o.push(r.pts ? `<polygon class="w pw" style="stroke-width:${2 * t}px" points="${polyPts(outline(r).poly)}"/>` : `<rect class="w" x="${r.x - t}" y="${r.y - t}" width="${r.w + 2 * t}" height="${r.d + 2 * t}"/>`);
    for (const r of p.rooms) {
      const s = sel?.type === "room" && sel.id === r.id;
      const hit = tab === "plan" ? `data-t="room" data-id="${r.id}"` : "";
      if (r.pts) {
        const [lx, ly] = labelPoint(r);
        o.push(`<polygon ${hit} class="r ${ROOM_TYPES[r.type].heated ? "" : "cold"} ${s ? "s" : ""}" points="${polyPts(outline(r).poly)}"/>`);
        o.push(`<text class="rn" x="${lx}" y="${ly - 6}">${esc(r.name)}</text><text class="rs" x="${lx}" y="${ly + 24}">${(roomArea(r) / 1e4).toFixed(1).replace(".", ",")} m²</text>`);
        continue;
      }
      o.push(`<rect ${hit} class="r ${ROOM_TYPES[r.type].heated ? "" : "cold"} ${s ? "s" : ""}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.d}"/>`);
      o.push(`<text class="rn" x="${r.x + r.w / 2}" y="${r.y + r.d / 2 - 6}">${esc(r.name)}</text>`);
      o.push(`<text class="rs" x="${r.x + r.w / 2}" y="${r.y + r.d / 2 + 24}">${r.w} × ${r.d}</text>`);
    }
    for (const q of p.openings) {
      const z = openingRect(p, q); if (!z) continue;
      const s = sel?.type === "open" && sel.id === q.id;
      if (z.f) o.push(`<rect ${tab === "plan" ? `data-t="open" data-id="${q.id}"` : ""} class="op ${q.kind} ${s ? "s" : ""}" transform="${slantAt(z.f)}" x="${-z.f.len / 2}" y="${-z.f.t / 2}" width="${z.f.len}" height="${z.f.t}"/>`);
      else o.push(`<rect ${tab === "plan" ? `data-t="open" data-id="${q.id}"` : ""} class="op ${q.kind} ${s ? "s" : ""}" x="${z.x}" y="${z.y}" width="${z.w}" height="${z.d}"/>`);
      o.push(openSymbol(p, q, z));
    }
    if (tab === "heat" && res) this.heat(o, res.heat);
    if (tab === "elec" && res) this.elec(o, res.elec);
    if (tab === "plumb" && res) this.plumb(o, res.plumb);
    for (const i of p.items) {
      const k = ITEM_KINDS[i.kind] && kindOf(i); if (!k) continue;
      const on = TAB_GROUP[tab] === k.group;
      if (!on && tab !== "plan") continue;
      const s = sel?.type === "item" && sel.id === i.id;
      const attr = on ? `data-t="item" data-id="${i.id}"` : "";
      const cls = `it ${on ? "" : "dim"} ${s ? "s" : ""}`;
      if (i.kind === "stairs") {
        const z = stairPlan(i, p), l = stairLines(z), path = (q) => "M" + q.map((a) => `${a[0].toFixed(1)} ${a[1].toFixed(1)}`).join("L");
        o.push(`<g class="${cls}" ${attr} transform="translate(${i.x} ${i.y}) rotate(${stairTurns(i) * 90})"><title>Zina, ${z.n} pog'ona</title><polygon class="bg" points="${polyPts(z.outline)}"/><path style="opacity:.55" d="${l.treads.map(path).join("")}"/><path d="${l.arrows.map(path).join("")}"/></g>`);
        continue;
      }
      const hit = k.round ? 2 + k.w / 2 : 0;
      const ang = k.btype === "corner" ? cornerAngle(p, i.x, i.y) : wallAngle(p, i, k);
      o.push(`<g class="${cls}" ${attr} transform="translate(${i.x} ${i.y})${ang ? ` rotate(${ang})` : ""}"><title>${k.name}</title>` +
        (hit ? `<circle class="bg" r="${hit}"/>` : `<rect class="bg" x="${-k.w / 2}" y="${-k.d / 2}" width="${k.w}" height="${k.d}"/>`) +
        symbol(i.kind, k) + (i.hyg ? `<circle cx="${k.w / 2 + 9}" cy="${-k.d / 2 + 9}" r="6"/><path d="M${k.w / 2 + 9} ${-k.d / 2 + 15}v8"/>` : "") + (i.kind === "light" ? `<text class="lt" y="${-k.w / 2 - 6}" style="fill:var(--fg);stroke:none;font:600 15px var(--mono);text-anchor:middle">${LIGHT_LETTER[i.ltype] || ""}</text>` : "") + `</g>`);
    }
    if (sel?.type === "room" && tab === "plan") {
      const r = p.rooms.find((x) => x.id === sel.id);
      if (r) {
        const h = Math.max(16, this.vb.w / 70), [X, Y, W, D] = [r.x, r.y, r.w, r.d];
        const list = [["n", X + W / 2, Y], ["s", X + W / 2, Y + D], ["w", X, Y + D / 2], ["e", X + W, Y + D / 2],
          ["nw", X, Y], ["ne", X + W, Y], ["sw", X, Y + D], ["se", X + W, Y + D]];
        if (r.pts) {
          list.length = 0;
          outline(r).V.forEach((a, i) => list.push([`v${i}`, a[0], a[1]]));
          sideKeys(r).forEach((k) => { const w = wallOf(r, k); if (w.len > 60) list.push([`m${k}`, ...w.at(w.len / 2)]); });
        }
        for (const [n, x, y] of list) {
          if (r.pts) {
            o.push(n[0] === "v" ? `<circle data-t="handle" data-h="${n}" data-id="${r.id}" class="hd vx" cx="${x}" cy="${y}" r="${h * 0.6}"><title>Burchakni suring, ikki marta bossangiz o'chadi</title></circle>`
              : `<path data-t="handle" data-h="${n}" data-id="${r.id}" class="hd md" d="M${x} ${y - h * 0.55}l${h * 0.55} ${h * 0.55}l${-h * 0.55} ${h * 0.55}l${-h * 0.55} ${-h * 0.55}z"><title>${r.pts[+n.slice(1)][2] ? "Yoy qavariqligini o'zgartirish" : "Suring: yangi burchak qo'shiladi"}</title></path>`);
            continue;
          }
          o.push(`<rect data-t="handle" data-h="${n}" data-id="${r.id}" class="hd ${n}" x="${x - h / 2}" y="${y - h / 2}" width="${h}" height="${h}"/>`);
        }
        this.dims(o, r);
      }
    }
    if (tab === "plan") for (const m of floorDims(p, floor)) this.dimLine(o, m, sel?.type === "dim" && sel.id === m.id);
    if (tab === "plan" && this.ctx.tool === "dim") {
      const D = this.dd, h = this.hover, dot = (q) => o.push(`<circle class="sn" cx="${q.x}" cy="${q.y}" r="${this.vb.w / 180}"/>`);
      if (D?.b) this.dimLine(o, D);
      else if (D && h) this.dimLine(o, { a: D.a, b: h, m: autoMode(D.a, h), off: 0 });
      if (D) dot(D.a);
      if (D?.b) dot(D.b); else if (h) dot(h);
    }
    if (this.draft && this.ctx.tool === "poly") {
      const D = this.draft, h = this.hover || D[D.length - 1], l = D[D.length - 1], fs = this.vb.w / 70, ln = Math.round(Math.hypot(h[0] - l[0], h[1] - l[1]));
      o.push(`<polygon class="pv" points="${polyPts([...D, h])}"/>`);
      D.forEach((a, i) => o.push(`<circle class="hd vx" cx="${a[0]}" cy="${a[1]}" r="${this.vb.w / (i ? 130 : 80)}"/>`));
      if (ln) o.push(`<text class="ld" style="font-size:${fs}px" x="${(h[0] + l[0]) / 2}" y="${(h[1] + l[1]) / 2 - fs / 2}">${ln}</text>`);
    }
    if (this.preview) {
      const v = this.preview;
      o.push(`<rect class="pv" x="${v.x}" y="${v.y}" width="${v.w}" height="${v.d}"/>`);
      this.dims(o, v);
    }
    if (p.rooms.length) {
      const e = tab === "plan" ? dimBounds(p, floorDims(p, floor), b) : b, y = e.y1 + 60, x = e.x0 - 60;
      o.push(`<line class="dm" x1="${b.x0}" x2="${b.x1}" y1="${y}" y2="${y}"/><text class="dt" x="${(b.x0 + b.x1) / 2}" y="${y - 10}">${b.x1 - b.x0}</text>`);
      o.push(`<line class="dm" y1="${b.y0}" y2="${b.y1}" x1="${x}" x2="${x}"/><text class="dt" transform="rotate(-90 ${x - 10} ${(b.y0 + b.y1) / 2})" x="${x - 10}" y="${(b.y0 + b.y1) / 2}">${b.y1 - b.y0}</text>`);
    }
    this.svg.innerHTML = o.join("");
  }
  line(pts, cls, off = 0, w) {
    const d = pts.map((q) => `${q[0] + off},${q[1] + off}`).join(" ");
    return `<polyline class="${cls}" points="${d}" ${w ? `style="stroke-width:${w}"` : ""}/>`;
  }
  heat(o, h) {
    const f = this.ctx.floor;
    // Magistral yo'g'onroq chiziladi, har bo'lak ustida quvur diametri
    // Issiq liniya cherdakdan alohida yursa, u uzuq chiziq bilan o'z yo'lida chiziladi
    for (const s of h.segs.filter((q) => onFloor(q, f))) {
      const w = s.main ? 6 : 4;
      if (!h.supSegs) o.push(this.line(s.pts, "ph", -5, w));
      o.push(this.line(s.pts, "pc", h.supSegs ? 0 : 5, w));
      this.tag(o, s.pts, `Ø${s.dn}`, "pl hd2", 16, 0.8);
    }
    for (const s of (h.supSegs || []).filter((q) => onFloor(q, f))) {
      o.push(this.line(s.pts, "ph attic", 0, s.main ? 6 : 4));
      this.tag(o, s.pts, `Ø${s.dn}`, "pl hd2", -16, 0.8);
    }
    for (const q of h.risers || []) o.push(`<circle class="rs2" cx="${q.x}" cy="${q.y}" r="13"><title>Stoyak, Ø${q.dn || ""}</title></circle>`);
    for (const u of (h.ufh || []).filter((q) => onFloor(q, f))) {
      for (const pts of u.pattern) o.push(this.line(pts, "pu"));
    }
    for (const s of (h.starSegs || []).filter((q) => onFloor(q, f))) { o.push(this.line(s.pts, "ph thin", -3)); o.push(this.line(s.pts, "pc thin", 3)); }
    const v = fv(this.ctx.p, f);
    for (const m of (h.manifolds || []).filter((q) => onFloor(q, f) && q.auto)) {
      const a = wallAngle(v, { kind: "manifold", x: m.x, y: m.y }, ITEM_KINDS.manifold);
      o.push(`<rect class="man" x="-30" y="-7" width="60" height="14" transform="translate(${m.x} ${m.y})${a ? ` rotate(${a})` : ""}"><title>Kollektor (avtomatik), ${m.ports} chiqish</title></rect>`);
    }
    const sel = this.ctx.sel;
    for (const r of h.rads.filter((q) => onFloor(q, f))) {
      if (r.ang !== undefined) {
        o.push(`<rect data-t="rad" data-id="${r.id}" class="rad ${r.kind} ${sel?.type === "rad" && sel.id === r.id ? "s" : ""}" transform="translate(${r.x} ${r.y}) rotate(${r.ang})" x="${-r.w / 2}" y="-8" width="${r.w}" height="16"><title>R${r.no}: ${r.label}, ${Math.round(r.power)} W</title></rect>`);
        const a = (r.ang * Math.PI) / 180;
        o.push(`<text class="rl" x="${r.x - Math.sin(a) * 24}" y="${r.y + Math.cos(a) * 24 + 5}">${r.short}</text>`);
        continue;
      }
      const W = r.horiz ? r.w : 16, D = r.horiz ? 16 : r.w, s = sel?.type === "rad" && sel.id === r.id;
      o.push(`<rect data-t="rad" data-id="${r.id}" class="rad ${r.kind} ${s ? "s" : ""}" x="${r.x - W / 2}" y="${r.y - D / 2}" width="${W}" height="${D}"><title>R${r.no}: ${r.label}, ${Math.round(r.power)} W</title></rect>`);
      o.push(`<text class="rl" x="${r.x}" y="${r.y + (r.horiz ? -18 : 5)}">${r.short}</text>`);
    }
  }
  // Quvur yoki kabel ustidagi yozuv, kalta bo'laklarga yozilmaydi
  tag(o, pts, text, cls, off = 0, min = 0.8) {
    const m = mid(pts);
    if (m.L / 100 < min) return;
    const x = m.x + (m.h ? 0 : off + 8), y = m.y + (m.h ? off - 8 : 0);
    o.push(`<text class="${cls}" x="${x}" y="${y}" ${m.h ? "" : `transform="rotate(-90 ${x} ${y})"`}>${esc(text)}</text>`);
  }
  elec(o, e) {
    const f = this.ctx.floor, sel = this.ctx.sel;
    // Viklyuchatel qaysi chiroqni yoqishi: egri uzuq chiziq
    for (const c of (e.controls || []).filter((q) => onFloor(q, f))) {
      const [a, b] = [c.a, c.b], mx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * 0.2, my = (a[1] + b[1]) / 2 + (b[0] - a[0]) * 0.2;
      o.push(`<path class="ctl" d="M${a[0]} ${a[1]}Q${mx} ${my} ${b[0]} ${b[1]}"/>`);
    }
    for (const s of e.segs.filter((q) => onFloor(q, f))) {
      o.push(this.line(s.pts, s.branch ? `pb ${s.role === "switch" ? "sw" : s.role === "light" ? "lt" : "so"}` : "pe"));
      if (s.spec) this.tag(o, s.pts, s.spec.replace(".", ","), "cl", 0, s.branch ? 0.6 : 1.5);
    }
    for (const b of e.boxes) {
      if (!onFloor(b, f)) continue;
      const s = sel?.type === "box" && sel.id === b.key;
      if (!b.manual) o.push(`<rect data-t="box" data-id="${esc(b.key)}" class="jb ${s ? "s" : ""}" x="${b.x - 14}" y="${b.y - 14}" width="28" height="28"><title>${esc(b.title)}. Ulanish sxemasi uchun bosing.</title></rect>`);
      if (b.label) o.push(`<text class="el kb" x="${b.x + 18}" y="${b.y + 24}">${esc(b.label)}</text>`);
    }
    for (const i of this.ctx.p.items.filter((q) => onFloor(q, f) && e.labels?.has(q.id))) {
      o.push(`<text class="el" x="${i.x + 14}" y="${i.y - 12}">${e.labels.get(i.id)}</text>`);
    }
  }
  plumb(o, w) {
    const f = this.ctx.floor;
    for (const s of w.sewer.filter((q) => onFloor(q, f))) {
      o.push(this.line(s.pts, "ps", 0, s.dn === 110 ? 9 : 5));
      this.tag(o, s.pts, `Ø${s.dn} i=${Math.round(s.slope * 100)}%`, "pl ps", 0, 1);
    }
    for (const s of (w.fill || []).filter((q) => onFloor(q, f))) o.push(this.line(s.pts, "pc fl", -7));
    for (const s of w.cold.filter((q) => onFloor(q, f))) { o.push(this.line(s.pts, "pc", -7)); this.tag(o, s.pts, `Ø${s.dn}`, "pl pc", -14, 1.2); }
    for (const s of w.hot.filter((q) => onFloor(q, f))) { o.push(this.line(s.pts, "ph", 7)); this.tag(o, s.pts, `Ø${s.dn}`, "pl ph", 22, 1.2); }
    for (const q of (w.cleanouts || []).filter((x) => onFloor(x, f))) {
      o.push(`<g class="co"><circle cx="${q.x}" cy="${q.y}" r="10"/><text x="${q.x}" y="${q.y + 5}">R</text><title>Reviziya, ${q.why}</title></g>`);
    }
    for (const q of w.risers || []) o.push(`<circle class="rs2" cx="${q.x}" cy="${q.y}" r="13"><title>Stoyak</title></circle>`);
    if (w.vent && onFloor(w.vent, f)) {
      const v = w.vent;
      o.push(`<g class="vt"><circle cx="${v.x + 22}" cy="${v.y + 22}" r="13"/><text x="${v.x + 22}" y="${v.y + 27}">V</text><title>${v.roof ? "Ventilyatsiya stoyagi tomdan chiqadi" : "Havo klapani"}, Ø110</title></g>`);
    }
  }
}
