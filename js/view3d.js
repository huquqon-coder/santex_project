// 3D ko'rinish. Ma'lumot rejadan olinadi, o'lchamlar metrga o'tkaziladi.
import { ITEM_KINDS, LIGHT_TYPES, ROOM_TYPES, TANK_DIAM, WALL_COLOR, kindOf, mountH, tankBase, tankVol } from "./model.js";
import { FIX, hotOf, pumped } from "./plumbing.js";

// Pol ostidagi qatlamlar, m (toza pol sathi 0): iliq pol stяжkada, suv quvurlari undan pastroqda,
// kanalizatsiya eng pastda. Isitish magistrali pol ustida plintus bo'ylab qoladi.
const Y_UFH = -0.035, Y_WATER = -0.07, Y_SEWER = { 50: -0.14, 110: -0.22 };
import { bounds, columnRects, cornerAngle, floorList, floorOf, fv, nearestWall, openingRect, roomAt, sideInfo, wallBoxes, wallQuads } from "./geometry.js";
import { outline } from "./shape.js";
import * as P from "./models3d.js";

const THREE = window.THREE;
const m = (v) => v / 100;

// Pol va devor uchun chizilgan teksturalar
function texture(draw, size = 256) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  draw(c.getContext("2d"), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  return t;
}
const planks = (x, s) => {
  x.fillStyle = "#b08a5c"; x.fillRect(0, 0, s, s);
  for (let i = 0; i < 6; i++) {
    x.fillStyle = `hsl(${30 + (i * 7) % 6}, 38%, ${48 + ((i * 13) % 9)}%)`; x.fillRect(0, (i * s) / 6, s, s / 6 - 2);
    x.fillStyle = "rgba(60,40,20,.35)"; x.fillRect(((i * 97) % s), (i * s) / 6, 2, s / 6);
  }
};
const tiles = (base, joint) => (x, s) => {
  x.fillStyle = joint; x.fillRect(0, 0, s, s);
  x.fillStyle = base; x.fillRect(2, 2, s / 2 - 4, s / 2 - 4); x.fillRect(s / 2 + 2, 2, s / 2 - 4, s / 2 - 4);
  x.fillRect(2, s / 2 + 2, s / 2 - 4, s / 2 - 4); x.fillRect(s / 2 + 2, s / 2 + 2, s / 2 - 4, s / 2 - 4);
};
const roofTiles = (x, s) => {
  x.fillStyle = "#7d4f3b"; x.fillRect(0, 0, s, s);
  x.strokeStyle = "rgba(40,20,10,.5)"; x.lineWidth = 3;
  for (let r = 0; r < 4; r++) for (let i = 0; i < 5; i++) {
    x.beginPath(); x.arc((i + (r % 2) / 2) * (s / 4), (r + 1) * (s / 4), s / 8, Math.PI, 0); x.stroke();
  }
};

export class View3D {
  // still: true bo'lsa ekranga chiqmaydi, faqat rasm olish uchun (hisobot)
  constructor(el, { still = false } = {}) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: still });
    this.renderer.setPixelRatio(still ? 1 : Math.min(devicePixelRatio, 2));
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcfe0e8);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 300);
    this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9498, 0.85));
    const sun = new THREE.DirectionalLight(0xfff3e4, 0.8);
    sun.position.set(14, 24, 16); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004;
    Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, far: 80 });
    this.sun = sun; this.scene.add(sun, sun.target);
    const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
    this.tex = { wood: texture(planks), tile: texture(tiles("#d8dcd8", "#9ea5a3")), bath: texture(tiles("#a9c9d6", "#e8eeee")), roof: texture(roofTiles) };
    this.mat = {
      wall: std(0xece7dc), cold: std(0x9a9c98), ground: std(0x7d8b6c),
      hot: std(0xd8392c, { roughness: 0.4 }), blue: std(0x2574cc, { roughness: 0.4 }),
      sewer: std(0xc8652b, { roughness: 0.5 }), cable: std(0xe2b52c), over: std(0x7fb6c2, { roughness: 0.4 }),
      roof: new THREE.MeshStandardMaterial({ map: this.tex.roof, side: THREE.DoubleSide, roughness: 0.8 }),
      beam: new THREE.MeshStandardMaterial({ color: 0x8f9a9f, transparent: true, opacity: 0.5, depthWrite: false }),
      ghost: new THREE.MeshStandardMaterial({ color: 0x8a9aa2, transparent: true, opacity: 0.14, depthWrite: false }),
    };
    this.root = this.group = new THREE.Group(); this.scene.add(this.root);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    this.resize();
    if (still) return;
    const loop = () => { this.controls.update(); this.renderer.render(this.scene, this.camera); requestAnimationFrame(loop); };
    loop();
  }
  dispose() {
    this.ro.disconnect();
    this.root.traverse((n) => n.geometry?.dispose());
    this.renderer.dispose(); this.renderer.forceContextLoss();
    this.el.remove();
  }
  // Kamerani joylab bitta kadr chizadi va JPEG qaytaradi
  shot(cam) {
    const { width: w, height: h } = this.renderer.domElement;
    cam.updateMatrixWorld();
    this.renderer.render(this.scene, cam);
    const url = this.renderer.domElement.toDataURL("image/jpeg", 0.86);
    return { w, h, data: atob(url.slice(url.indexOf(",") + 1)) };
  }
  // To'g'ri burchakli proeksiya: dir tomondan qaraladi, butun model kadrga sig'adi
  ortho(dir, up = new THREE.Vector3(0, 1, 0), box = new THREE.Box3().setFromObject(this.root)) {
    const { width: w, height: h } = this.renderer.domElement, c = box.getCenter(new THREE.Vector3());
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
    cam.up.copy(up); cam.position.copy(c).addScaledVector(dir.clone().normalize(), 200); cam.lookAt(c); cam.updateMatrixWorld();
    const inv = cam.matrixWorldInverse, lo = new THREE.Vector3(Infinity, Infinity, 0), hi = new THREE.Vector3(-Infinity, -Infinity, 0);
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const q = new THREE.Vector3(x, y, z).applyMatrix4(inv);
      lo.min(q); hi.max(q);
    }
    let cw = (hi.x - lo.x) * 1.08, ch = (hi.y - lo.y) * 1.08;
    if (cw / ch < w / h) cw = ch * (w / h); else ch = cw / (w / h);
    const mx = (hi.x + lo.x) / 2, my = (hi.y + lo.y) / 2;
    Object.assign(cam, { left: mx - cw / 2, right: mx + cw / 2, top: my + ch / 2, bottom: my - ch / 2 });
    cam.updateProjectionMatrix();
    this.sun.target.position.copy(c);
    return this.shot(cam);
  }
  // Istiqbolli ko'rinish: markazdan az (0 = janub) burchakda, elev balandlikdan
  persp(center, radius, az, elev, k = 1.02) {
    const { width: w, height: h } = this.renderer.domElement, fov = 38;
    const cam = new THREE.PerspectiveCamera(fov, w / h, 0.05, 500);
    const dist = (radius / Math.sin(((fov / 2) * Math.PI) / 180)) * k;
    const a = (az * Math.PI) / 180, e = (elev * Math.PI) / 180;
    cam.position.set(center.x + Math.cos(e) * Math.sin(a) * dist, center.y + Math.sin(e) * dist, center.z + Math.cos(e) * Math.cos(a) * dist);
    cam.lookAt(center);
    this.sun.target.position.copy(center);
    return this.shot(cam);
  }
  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  box(x, y, z, w, h, d, mat) {
    if (w <= 0 || h <= 0 || d <= 0) return null;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    b.position.set(x + w / 2, y + h / 2, z + d / 2);
    b.castShadow = mat !== this.mat.ghost; b.receiveShadow = true;
    this.group.add(b); return b;
  }
  // Ko'pburchak asosli jism: pts rejada, sm; y dan h balandlikka. holes: ichidagi teshiklar
  prism(pts, y, h, mat, holes = []) {
    if (h <= 0) return null;
    const path = (Q, S) => { Q.forEach(([a, b], i) => (i ? S.lineTo(m(a), m(b)) : S.moveTo(m(a), m(b)))); S.closePath(); return S; };
    const s = path(pts, new THREE.Shape());
    for (const q of holes) s.holes.push(path(q, new THREE.Path()));
    const b = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }), mat);
    b.rotation.x = Math.PI / 2; b.position.y = y + h;
    b.castShadow = mat !== this.mat.ghost; b.receiveShadow = true;
    this.group.add(b); return b;
  }
  // Devor yo'nalishi bo'yicha burilgan quti; f - openingRect dagi yo'nalish
  slab3(f, y, h, mat) {
    if (h <= 0) return null;
    const b = new THREE.Mesh(new THREE.BoxGeometry(m(f.len), h, m(f.t)), mat);
    b.position.set(m(f.cx), y + h / 2, m(f.cy)); b.rotation.y = Math.atan2(-f.ty, f.tx);
    b.castShadow = mat !== this.mat.ghost; b.receiveShadow = true;
    this.group.add(b); return b;
  }
  tube(a, b, r, mat) {
    const d = b.clone().sub(a), len = d.length();
    if (len < 0.001) return;
    const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), mat);
    t.position.copy(a).addScaledVector(d, 0.5);
    t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    t.castShadow = true;
    this.group.add(t);
    const j = new THREE.Mesh(new THREE.SphereGeometry(r * 1.15, 10, 8), mat);
    j.position.copy(b); this.group.add(j);
  }
  run(pts, y, r, mat, off = 0) {
    const v = pts.map((q) => new THREE.Vector3(m(q[0] + off), y, m(q[1] + off)));
    v.slice(1).forEach((q, i) => this.tube(v[i], q, r, mat));
  }
  place(obj, x, y, z, ix = 0, iz = 1) {
    obj.position.set(x, y, z); obj.rotation.y = Math.atan2(ix, iz); this.group.add(obj); return obj;
  }
  frame(p) {
    const b = bounds(p), cx = m(b.x0 + b.x1) / 2, cz = m(b.y0 + b.y1) / 2, R = Math.max(m(b.x1 - b.x0), m(b.y1 - b.y0));
    const up = ((p.floors || 1) - 1) * m(p.h + (p.slab ?? 30));
    this.camera.position.set(cx + R * 0.7, R * 0.85 + up, cz + R * 1.05);
    this.controls.target.set(cx, 0.3 + up / 2, cz);
    this.sun.target.position.set(cx, 0, cz);
  }
  // Yer: qozon chuquri joyi ochiq qoladi
  ground(pit) {
    if (this.groundMesh) { this.scene.remove(this.groundMesh); this.groundMesh.geometry.dispose(); }
    const s = new THREE.Shape(); s.moveTo(-90, -90); s.lineTo(90, -90); s.lineTo(90, 90); s.lineTo(-90, 90); s.closePath();
    if (pit) {
      const h = new THREE.Path();
      if (pit.pts) { pit.pts.forEach(([a, b], i) => (i ? h.lineTo(m(a), -m(b)) : h.moveTo(m(a), -m(b)))); h.closePath(); }
      else { h.moveTo(pit.x0, -pit.y1); h.lineTo(pit.x1, -pit.y1); h.lineTo(pit.x1, -pit.y0); h.lineTo(pit.x0, -pit.y0); h.closePath(); }
      s.holes.push(h);
    }
    const g = new THREE.Mesh(new THREE.ShapeGeometry(s), this.mat.ground);
    g.rotation.x = -Math.PI / 2; g.position.y = -0.3; g.receiveShadow = true;
    this.groundMesh = g; this.scene.add(g);
  }
  update(all, res, opt) {
    this.mat.wall.color.set(all.wallColor || WALL_COLOR);
    while (this.root.children.length) {
      const o = this.root.children.pop();
      o.traverse?.((n) => n.geometry?.dispose());
    }
    const H = m(all.h), slab = m(all.slab ?? 30), step = H + slab, list = floorList(all);
    const shown = opt.floor === "all" ? list : [+opt.floor];
    const last = shown[shown.length - 1];
    const boiler = res.heat.boiler;
    const base = boiler ? floorOf(boiler) : 0;
    const pitRoom = boiler && all.circ !== "pump" ? roomAt(fv(all, base), boiler.x, boiler.y) : null;
    this.ground(null);
    for (const f of shown) {
      const g = new THREE.Group(); g.position.y = f * step;
      this.root.add(g); this.group = g;
      this.floorScene(fv(all, f), all, res, opt, f, f === last, f === base ? pitRoom : null, slab);
    }
    this.group = this.root;
    this.risers(res, opt, step, H, shown);
  }
  risers(res, opt, step, H, shown) {
    const V = (x, y, z) => new THREE.Vector3(m(x), y, m(z));
    const draw = (q, y, mat, r, off = 0) => {
      if (!shown.includes(q.from) || !shown.includes(q.to)) return;
      this.tube(V(q.x + off, q.from * step + y, q.y + off), V(q.x + off, q.to * step + y, q.y + off), r, mat);
    };
    if (opt.heat) for (const q of res.heat.risers || []) {
      const r = Math.min(0.03, (q.id || 30) / 2000 + 0.006);
      draw(q, res.heat.topSupply ? H + 0.15 : 0.17, this.mat.hot, r, -5);
      draw(q, 0.08, this.mat.blue, r, 5);
    }
    if (opt.elec) for (const q of res.elec.risers || []) draw(q, H - 0.05, this.mat.cable, 0.009);
    if (opt.plumb) for (const q of res.plumb.risers || []) {
      if (q.kind === "sewer") draw(q, Y_SEWER[110], this.mat.sewer, 0.055, 12);
      else draw(q, Y_WATER, q.kind === "cold" ? this.mat.blue : this.mat.hot, 0.012, q.kind === "cold" ? -7 : 7);
    }
  }
  // Yopmada zina teshigini qoldirib plita chizadi
  slabPlate(rooms, y, th, mat, all, f) {
    const stairs = f > 0 ? all.items.filter((i) => i.kind === "stairs" && floorOf(i) < f) : [];
    for (const r of rooms) {
      if (r.pts) {
        const holes = stairs.filter((s) => roomAt({ rooms: [r] }, s.x, s.y)).map((s) => {
          const k = ITEM_KINDS.stairs, w = (s.rot ? k.d : k.w) / 2, d = (s.rot ? k.w : k.d) / 2;
          return [[s.x - w, s.y - d], [s.x + w, s.y - d], [s.x + w, s.y + d], [s.x - w, s.y + d]];
        }).filter((q) => q.every(([x, yy]) => roomAt({ rooms: [r] }, x, yy)));
        this.prism(outline(r).poly, y, th, mat, holes);
        continue;
      }
      let rects = [[r.x, r.y, r.w, r.d]];
      for (const s of stairs) {
        const k = ITEM_KINDS.stairs, w = s.rot ? k.d : k.w, d = s.rot ? k.w : k.d;
        const hx0 = s.x - w / 2, hy0 = s.y - d / 2, hx1 = hx0 + w, hy1 = hy0 + d;
        rects = rects.flatMap(([x, yy, rw, rd]) => {
          const x1 = x + rw, y1 = yy + rd;
          if (hx1 <= x || hx0 >= x1 || hy1 <= yy || hy0 >= y1) return [[x, yy, rw, rd]];
          const out = [];
          if (hy0 > yy) out.push([x, yy, rw, hy0 - yy]);
          if (hy1 < y1) out.push([x, hy1, rw, y1 - hy1]);
          const a = Math.max(yy, hy0), b = Math.min(y1, hy1);
          if (hx0 > x) out.push([x, a, hx0 - x, b - a]);
          if (hx1 < x1) out.push([hx1, a, x1 - hx1, b - a]);
          return out;
        });
      }
      for (const [x, yy, rw, rd] of rects) this.box(m(x), y, m(yy), m(rw), th, m(rd), mat);
    }
  }
  floorScene(p, all, res, opt, f, isLast, pitRoom, slab) {
    const H = m(p.h), mode = opt.mode, ghost = mode === "ghost", W = ghost ? this.mat.ghost : this.mat.wall;
    const wallH = mode === "cut" && isLast ? 1.2 : H;
    const heat = res.heat;
    const pitD = pitRoom ? m(p.pit) : 0;
    const under = f > 0 ? slab : 0;
    // Tizimlar ko'rinayotganda pol yarim shaffof: uning ostidagi quvurlar ko'rinadi
    const see = !ghost && mode !== "full" && (opt.heat || opt.plumb);
    const seeThrough = (mt) => { mt.transparent = true; mt.opacity = 0.5; mt.depthWrite = false; return mt; };

    const floorMat = (r) => {
      let mat = this.mat.cold;
      if (ghost) mat = this.mat.ghost;
      else if (ROOM_TYPES[r.type].heated) {
        const key = r.type === "bath" ? "bath" : r.type === "kitchen" ? "tile" : "wood";
        const t = this.tex[key].clone(); t.needsUpdate = true;
        // Ko'pburchak polda tekstura koordinatasi metrda
        if (r.pts) t.repeat.set(1 / 1.2, 1 / 1.2); else t.repeat.set(m(r.w) / 1.2, m(r.d) / 1.2);
        mat = new THREE.MeshStandardMaterial({ map: t, roughness: key === "wood" ? 0.7 : 0.35 });
      }
      return see ? seeThrough(mat === this.mat.cold ? mat.clone() : mat) : mat;
    };

    for (const b of wallBoxes(p)) this.box(m(b.x), -under, m(b.y), m(b.w), wallH + under, m(b.d), W);
    for (const q of wallQuads(p)) this.prism(q, -under, wallH + under, W);
    for (const o of p.openings) {
      const q = openingRect(p, o); if (!q) continue;
      if (q.f) {
        const F = q.f, top = m(o.sill + o.h), sill = m(o.sill), vis = Math.min(top, wallH);
        this.slab3(F, 0, Math.min(sill, wallH), W);
        this.slab3(F, top, wallH - top, W);
        if (o.kind === "beam") {
          if (top >= wallH) { const g = this.slab3(F, top, H - top, ghost ? this.mat.ghost : this.mat.beam); if (g) g.castShadow = false; }
          for (const c of columnRects(p, o)) this.slab3(c.f, -under, vis + under, W);
          const r = p.rooms.find((x) => x.id === o.room);
          this.slab3(F, -0.02, 0.02, floorMat({ type: r.type, w: F.len, d: F.t }));
          if (f > 0) this.slab3(F, -slab, slab - 0.02, ghost ? this.mat.ghost : see ? seeThrough(this.mat.cold.clone()) : this.mat.cold);
        } else if (!ghost) {
          const obj = o.kind === "window" ? P.windowFrame(m(F.len), Math.max(0, vis - sill)) : P.door(m(F.len), vis, o.kind);
          obj.position.set(m(F.cx), sill, m(F.cy)); obj.rotation.y = Math.atan2(-F.ty, F.tx);
          this.group.add(obj);
        }
        continue;
      }
      const [x, z, w, d] = [m(q.x), m(q.y), m(q.w), m(q.d)];
      const top = m(o.sill + o.h), sill = m(o.sill);
      if (o.sill) this.box(x, 0, z, w, Math.min(sill, wallH), d, W);
      if (top < wallH) this.box(x, top, z, w, wallH - top, d, W);
      if (o.kind === "beam") {
        // Rigel: to'sin, ustunlar va devor o'rnidagi pol. Devorlar kesilgan ko'rinishda to'sin shaffof
        if (top >= wallH) { const g = this.box(x, top, z, w, H - top, d, ghost ? this.mat.ghost : this.mat.beam); if (g) g.castShadow = false; }
        for (const c of columnRects(p, o)) this.box(m(c.x), -under, m(c.y), m(c.w), Math.min(top, wallH) + under, m(c.d), W);
        const r = p.rooms.find((q) => q.id === o.room);
        this.box(x, -0.02, z, w, 0.02, d, floorMat({ ...r, w: q.w, d: q.d }));
        if (f > 0) this.box(x, -slab, z, w, slab - 0.02, d, ghost ? this.mat.ghost : see ? seeThrough(this.mat.cold.clone()) : this.mat.cold);
        continue;
      }
      if (ghost) continue;
      const cx = x + w / 2, cz = z + d / 2, along = q.axis === "h", vis = Math.min(top, wallH);
      const len = along ? w : d;
      const obj = o.kind === "window" ? P.windowFrame(len, Math.max(0, vis - sill)) : P.door(len, vis, o.kind);
      obj.position.set(cx, sill, cz);
      if (!along) obj.rotation.y = Math.PI / 2;
      this.group.add(obj);
    }
    for (const r of p.rooms) {
      const lowered = r === pitRoom ? -pitD : 0, mat = floorMat(r);
      if (f === 0 && r.pts) this.prism(outline(r).poly, lowered - 0.02, 0.02, mat);
      else if (f === 0) this.box(m(r.x), lowered - 0.02, m(r.y), m(r.w), 0.02, m(r.d), mat);
      else this.slabPlate([r], -0.02, 0.02, mat, all, f);
    }
    if (f > 0) this.slabPlate(p.rooms, -slab, slab - 0.02, ghost ? this.mat.ghost : see ? seeThrough(this.mat.cold.clone()) : this.mat.cold, all, f);
    // Qozon chuquri: tashqi devorlar pastga davom etadi, tushish zinasi bilan
    if (pitRoom?.pts) {
      const Q = wallQuads({ ...p, rooms: [pitRoom], openings: [] });
      for (const q of Q) this.prism(q, -pitD, pitD, ghost ? this.mat.ghost : this.mat.cold);
      if (f === 0) this.ground({ pts: Q.map((q) => q[3]) });
    } else if (pitRoom) {
      const r = pitRoom, t = m(p.wallT), [x, y, w, d] = [m(r.x), m(r.y), m(r.w), m(r.d)];
      const c = ghost ? this.mat.ghost : this.mat.cold;
      this.box(x - t, -pitD, y - t, w + 2 * t, pitD, t, c);
      this.box(x - t, -pitD, y + d, w + 2 * t, pitD, t, c);
      this.box(x - t, -pitD, y, t, pitD, d, c);
      this.box(x + w, -pitD, y, t, pitD, d, c);
      const n = Math.max(2, Math.round(pitD / 0.2)), tread = Math.min(0.3, d / n), rise = pitD / n;
      for (let i = 0; i < n; i++) this.box(x + w - 0.7, -pitD, y + i * tread, 0.7, pitD - i * rise, tread, c);
      if (f === 0) this.ground({ x0: x - t, x1: x + w + t, y0: y - t, y1: y + d + t });
    }

    // Tepasida xona yo'q joylar yopiladi, eng yuqori qavatga tom qo'yiladi
    if (mode === "full" && f + 1 < (all.floors || 1)) {
      const up = fv(all, f + 1).rooms;
      for (const r of p.rooms) {
        if (up.some((q) => q.x < r.x + r.w && r.x < q.x + q.w && q.y < r.y + r.d && r.y < q.y + q.d)) continue;
        if (r.pts) { this.prism(outline({ ...r }).poly, H, 0.2, this.mat.cold); for (const w of wallQuads({ ...p, rooms: [r], openings: [] })) this.prism(w, H, 0.2, this.mat.cold); continue; }
        this.box(m(r.x) - 0.5, H, m(r.y) - 0.5, m(r.w) + 1, 0.2, m(r.d) + 1, this.mat.cold);
      }
    }
    if (mode === "full" && f + 1 >= (all.floors || 1)) {
      const b = bounds(p), ov = 0.4, x0 = m(b.x0) - ov, x1 = m(b.x1) + ov, z0 = m(b.y0) - ov, z1 = m(b.y1) + ov, zm = (z0 + z1) / 2, yr = H + (z1 - z0) * 0.22;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute([
        x0, H, z0, x1, H, z0, x1, yr, zm, x0, H, z0, x1, yr, zm, x0, yr, zm,
        x0, H, z1, x0, yr, zm, x1, yr, zm, x0, H, z1, x1, yr, zm, x1, H, z1,
        x0, H, z0, x0, yr, zm, x0, H, z1, x1, H, z0, x1, H, z1, x1, yr, zm], 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute([
        0, 0, 6, 0, 6, 3, 0, 0, 6, 3, 0, 3, 0, 0, 0, 3, 6, 3, 0, 0, 6, 3, 6, 0,
        0, 0, 1, 1, 2, 0, 0, 0, 2, 0, 1, 1], 2));
      g.computeVertexNormals();
      const roof = new THREE.Mesh(g, this.mat.roof); roof.castShadow = true; this.group.add(roof);
    }

    const here = (q) => floorOf(q) === f;
    this.items(p, res, opt, wallH, f, H + slab);
    if (opt.heat) this.heating(p, heat, H, pitD, f, all, opt);
    if (opt.elec) {
      for (const s of res.elec.segs.filter(here)) this.run(s.pts, wallH - 0.05, s.branch ? 0.006 : 0.009, this.mat.cable);
      for (const b of res.elec.boxes.filter(here)) {
        const w = nearestWall(p, b.x, b.y);
        this.place(P.junctionBox(), m(w.x), wallH - 0.2, m(w.y), w.ix, w.iz);
      }
    }
    if (opt.plumb) {
      const w = res.plumb;
      for (const s of w.cold.filter(here)) this.run(s.pts, Y_WATER, 0.012, this.mat.blue, -7);
      for (const s of w.hot.filter(here)) this.run(s.pts, Y_WATER, 0.012, this.mat.hot, 7);
      for (const s of w.sewer.filter(here)) this.run(s.pts, Y_SEWER[s.dn] ?? Y_SEWER[50], s.dn === 110 ? 0.055 : 0.03, this.mat.sewer);
      for (const s of (w.fill || []).filter(here)) this.run(s.pts, Y_WATER, 0.012, this.mat.blue);
      this.fixtureLinks(p, w, f);
      for (const q of (w.cleanouts || []).filter(here)) this.place(P.cleanout(), m(q.x), 0, m(q.y));
      const v = w.vent;
      if (v && here(v)) {
        const vx = m(v.x + 22), vz = m(v.y + 22), top = 0.05 + v.len - (v.roof ? 0 : 0.3);
        this.tube(new THREE.Vector3(vx, Y_SEWER[110], vz), new THREE.Vector3(vx, top, vz), 0.055, this.mat.sewer);
        this.place(P.ventCap(!v.roof), vx, top, vz);
      }
    }
  }
  // Pol ostidagi quvurdan jihozgacha: suv devor ichida tik ko'tariladi, kanalizatsiya sifondan pastga tushadi
  fixtureLinks(p, w, f) {
    const V = (x, y, z) => new THREE.Vector3(m(x), y, m(z));
    const hasHot = w.hot.some((s) => floorOf(s) === f);
    const rise = (x, y, h, off, mat) => {
      const n = nearestWall(p, x, y), tx = n.iz, tz = -n.ix;
      const wx = n.x + n.ix * 4 + tx * off, wz = n.y + n.iz * 4 + tz * off;
      this.tube(V(x + off, Y_WATER, y + off), V(wx, Y_WATER, wz), 0.01, mat);
      this.tube(V(wx, Y_WATER, wz), V(wx, h, wz), 0.01, mat);
    };
    for (const i of p.items.filter((q) => floorOf(q) === f)) {
      if (i.kind === "heater") {
        rise(i.x, i.y, 0.9, -7, this.mat.blue);
        if (hasHot) rise(i.x, i.y, 0.9, 7, this.mat.hot);
        continue;
      }
      const k = FIX[i.kind];
      if (!k) continue;
      if (k.cold) rise(i.x, i.y, k.conn, -7, this.mat.blue);
      if (hasHot && hotOf(i)) rise(i.x, i.y, k.conn, 7, this.mat.hot);
      if (w.sewer.some((s) => floorOf(s) === f)) this.tube(V(i.x, Y_SEWER[k.drain], i.y), V(i.x, 0, i.y), k.drain === 110 ? 0.05 : 0.025, this.mat.sewer);
    }
    // Ø50 shoxobchalar Ø110 quvurga tik tushib ulanadi
    const big = w.sewer.filter((s) => floorOf(s) === f && s.dn === 110).flatMap((s) => s.pts);
    for (const s of w.sewer.filter((q) => floorOf(q) === f && q.dn !== 110)) {
      for (const q of [s.pts[0], s.pts[s.pts.length - 1]]) {
        if (big.some((b) => Math.abs(b[0] - q[0]) < 1 && Math.abs(b[1] - q[1]) < 1)) this.tube(V(q[0], Y_SEWER[50], q[1]), V(q[0], Y_SEWER[110], q[1]), 0.03, this.mat.sewer);
      }
    }
  }
  items(p, res, opt, wallH, f, step) {
    for (const i of p.items) {
      const k = ITEM_KINDS[i.kind];
      if (!k || i.kind === "jbox" || i.kind === "boiler" || i.kind === "riser" || i.kind === "manifold") continue;
      if (i.kind === "stairs") {
        if (floorOf(i) !== f) continue;
        const s = P.stairs(m(k.w), m(k.d), step);
        s.position.set(m(i.x), 0, m(i.y)); if (i.rot) s.rotation.y = Math.PI / 2;
        this.group.add(s); continue;
      }
      if (k.group === "elec" && !opt.elec) continue;
      if (k.group === "plumb" && !opt.plumb) continue;
      const w = nearestWall(p, i.x, i.y), x = m(i.x), z = m(i.y), wx = m(w.x), wz = m(w.y);
      switch (i.kind) {
        case "socket": this.place(P.socket(false), wx, m(mountH(i, p)), wz, w.ix, w.iz); break;
        case "power": this.place(P.socket(true), wx, m(mountH(i, p)), wz, w.ix, w.iz); break;
        case "switch": this.place(P.wallSwitch(), wx, m(mountH(i, p)), wz, w.ix, w.iz); break;
        case "panel": this.place(P.panel(), wx, m(mountH(i, p)) - 0.5, wz, w.ix, w.iz); break;
        case "light": {
          const t = LIGHT_TYPES[i.ltype] ? i.ltype : "ledpanel", n = i.n ?? LIGHT_TYPES[t].n;
          if (LIGHT_TYPES[t].wall) this.place(P.light(t, n, 0), wx, m(mountH(i, p)), wz, w.ix, w.iz);
          else this.place(P.light(t, n, Math.min(0.5, wallH * 0.3)), x, Math.min(wallH, m(p.h)), z);
          break;
        }
        case "heater": this.place(P.heater(), wx, Math.min(1.1, Math.max(0.9, wallH - 0.9)), wz, w.ix, w.iz); break;
        case "sink": this.place(P.sink(), x, 0, z, w.ix, w.iz); break;
        case "toilet": this.place(P.toilet(), x, 0, z, w.ix, w.iz); if (i.hyg) this.place(P.hygShower(), x, 0, z, w.ix, w.iz); break;
        case "squat": this.place(P.squat(), x, 0, z, w.ix, w.iz); if (i.hyg) this.place(P.hygShower(), x, 0, z, w.ix, w.iz); break;
        case "wudu": this.place(P.wudu(), x, 0, z, w.ix, w.iz); break;
        case "bathtub": {
          const b = kindOf(i);
          if (b.btype === "corner") { const o = this.place(P.bathtubCorner(m(b.w)), x, 0, z); o.rotation.y = (-cornerAngle(p, i.x, i.y) * Math.PI) / 180; }
          else this.place(P.bathtub(m(b.w), m(b.d)), x, 0, z, w.ix, w.iz);
          break;
        }
        case "shower": this.place(P.shower(), x, 0, z, w.ix, w.iz); break;
        case "washer": this.place(P.washer(), x, 0, z, w.ix, w.iz); break;
        case "waterin": this.place(P.waterIn(), x, 0, z); break;
        case "sewerout": this.place(P.sewerOut(), x, 0, z); break;
        case "tank": {
          const vol = tankVol(i, p), d = (TANK_DIAM[vol] || 80) / 100, h = Math.max(0.6, vol / 1000 / (Math.PI * d * d / 4)), base = m(tankBase(i, p));
          const under = i.place === "underground";
          // Yer ostidagi bochka yotqizilgan holda ko'miladi, ustida faqat lyuk ko'rinadi
          const tank = this.place(P.waterTank(d, under ? Math.min(h, 1.8) : h, i.place === "stand" || i.place === "tower" ? base : 0), x, base, z);
          if (under) {
            tank.traverse((n) => { if (n.material) { n.material = n.material.clone(); n.material.transparent = true; n.material.opacity = 0.55; } });
            this.box(x - 0.35, -0.3, z - 0.35, 0.7, 0.33, 0.7, this.mat.cold);
          }
          // Bochkadan pastga tushuvchi yoki yer ostidan chiquvchi quvur va nasos stansiyasi
          if (base > 0.3) this.tube(new THREE.Vector3(x + d / 2 + 0.08, base + 0.08, z), new THREE.Vector3(x + d / 2 + 0.08, Y_WATER, z), 0.016, this.mat.blue);
          if (under) this.tube(new THREE.Vector3(x + d / 2 - 0.1, base + 0.2, z), new THREE.Vector3(x + d / 2 - 0.1, Y_WATER, z), 0.016, this.mat.blue);
          if (pumped(i)) this.place(P.pumpStation(), x + d / 2 + 0.5, 0, z);
          break;
        }
      }
    }
  }
  heating(p, h, H, pitD, f, all, opt = {}) {
    const top = h.topSupply, YA = H + 0.15, ySup = top ? YA : 0.17, yRet = 0.08;
    // Issiq liniya cherdakdan alohida yursa (supSegs), o'z yo'lida chiziladi; aks holda qaytish bilan bir yo'ldan, yonma-yon
    const segs = h.segs.filter((q) => floorOf(q) === f), hotSegs = h.supSegs ? h.supSegs.filter((q) => floorOf(q) === f) : segs;
    const sOff = h.supSegs ? 0 : -5, rOff = h.supSegs ? 0 : 5;
    const rad = (s) => Math.min(0.035, s.id / 2000 + 0.006);
    for (const s of hotSegs) this.run(s.pts, ySup, rad(s), this.mat.hot, sOff);
    for (const s of segs) this.run(s.pts, yRet, rad(s), this.mat.blue, rOff);
    // Ulanishlar quvurga to'g'ri burchak ostida keladi: avval bir o'q bo'ylab, keyin ikkinchisi bo'ylab
    const lines = (off, list = segs) => list.flatMap((s) => s.pts.slice(1).map((q, i) => [[m(s.pts[i][0] + off), m(s.pts[i][1] + off)], [m(q[0] + off), m(q[1] + off)]]));
    // Quvur uchlari (boshqa bo'lakka tegmaydigan nuqtalar): oxirgi radiator shu uchga ulanadi, dum qolmaydi
    const leaves = (L) => {
      const cnt = new Map(), k = (q) => q[0].toFixed(3) + ":" + q[1].toFixed(3);
      for (const [a, b] of L) for (const q of [a, b]) cnt.set(k(q), (cnt.get(k(q)) || 0) + 1);
      const inside = (q) => L.some(([a, b]) => (a[0] === b[0] ? Math.abs(q[0] - a[0]) < 1e-6 && q[1] > Math.min(a[1], b[1]) + 1e-6 && q[1] < Math.max(a[1], b[1]) - 1e-6
        : Math.abs(q[1] - a[1]) < 1e-6 && q[0] > Math.min(a[0], b[0]) + 1e-6 && q[0] < Math.max(a[0], b[0]) - 1e-6));
      return L.flatMap(([a, b]) => [a, b]).filter((q) => cnt.get(k(q)) === 1 && !inside(q));
    };
    const supL = lines(sOff, hotSegs), retL = lines(rOff), supE = leaves(supL), retE = leaves(retL);
    const near = (L, x, z, ends) => {
      const e = ends?.map((q) => ({ q, d: Math.hypot(q[0] - x, q[1] - z) })).sort((a, b) => a.d - b.d)[0];
      if (e && e.d < 0.45) return e.q;
      let best = null;
      for (const [a, b] of L) {
        const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
        const k = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
        const q = [a[0] + dx * k, a[1] + dz * k], d = Math.hypot(q[0] - x, q[1] - z);
        if (!best || d < best.d) best = { q, d };
      }
      return best?.q;
    };
    const V = (a, y, c) => new THREE.Vector3(a, y, c);
    const link = (a, b, y, r, mat, xFirst) => {
      if (!a || !b) return;
      const c = xFirst ? [b[0], a[1]] : [a[0], b[1]];
      this.tube(V(a[0], y, a[1]), V(c[0], y, c[1]), r, mat);
      this.tube(V(c[0], y, c[1]), V(b[0], y, b[1]), r, mat);
    };
    for (const r of h.rads.filter((q) => q.floor === f)) {
      const s = sideInfo(r.room, r.side, r.off), ix = -s.nx, iz = -s.ny, tx = iz, tz = -ix;
      const x = m(r.x), z = m(r.y), half = m(r.w) / 2 + 0.04;
      const model = r.kind === "panel" ? P.radiatorPanel(m(r.len), m(r.h - 4), r.ptype) : r.kind === "bimetal" ? P.radiatorBimetal(r.sec) : P.radiator(r.sec);
      this.place(model, x, 0, z, ix, iz);
      const end = (k) => [x + tx * k * half, z + tz * k * half];
      const A = end(-1), B = end(1);
      const yT = 0.13 + m(r.h) - 0.06, yB = 0.18, nx = Math.abs(s.nx) > 0.5;
      // Quvurdan radiator chizig'igacha devorga tik, keyin radiator bo'ylab uning chetigacha, so'ng tepaga
      link(near(supL, x, z, supE), A, ySup, 0.012, this.mat.hot, nx);
      this.tube(V(A[0], ySup, A[1]), V(A[0], yT, A[1]), 0.012, this.mat.hot);
      link(near(retL, x, z, retE), B, yRet, 0.012, this.mat.blue, nx);
      this.tube(V(B[0], yRet, B[1]), V(B[0], yB, B[1]), 0.012, this.mat.blue);
      const [ax, az] = A, [bx, bz] = B;
      this.place(P.ballValve(), ax, yT + 0.1, az, ix, iz);
      this.place(P.ballValve(), bx, yB - 0.03, bz, ix, iz);
    }
    // Iliq pol konturlari stяжka ichida, yarim shaffof pol ostida ko'rinadi; kollektor yo'llari ham shu qatlamda
    if (opt.ufh !== false) {
      for (const u of (h.ufh || []).filter((q) => q.floor === f)) {
        const v = u.pattern.flatMap((pts) => pts.slice(1).flatMap((q, i) => [pts[i], q])).map((q) => new THREE.Vector3(m(q[0]), Y_UFH, m(q[1])));
        const g = new THREE.BufferGeometry().setFromPoints(v);
        this.group.add(new THREE.LineSegments(g, this.ufhLine || (this.ufhLine = new THREE.LineBasicMaterial({ color: 0xff3b1f }))));
      }
    }
    for (const s of (h.starSegs || []).filter((q) => floorOf(q) === f)) {
      this.run(s.pts, Y_UFH, 0.008, this.mat.hot, -3); this.run(s.pts, Y_UFH, 0.008, this.mat.blue, 3);
    }
    for (const mf of (h.manifolds || []).filter((q) => q.floor === f)) {
      const w = nearestWall(p, mf.x, mf.y), wx = m(w.x), wz = m(w.y);
      this.place(P.manifold(mf.ports), wx, 0.25, wz, w.ix, w.iz);
      // Magistraldan kollektorgacha: issiq yuqori, qaytish pastki taroqqa
      const xs = Math.abs(w.ix) > 0.5;
      link(near(supL, wx, wz, supE), [wx - 0.05, wz - 0.05], ySup, 0.016, this.mat.hot, xs);
      link(near(retL, wx, wz, retE), [wx + 0.05, wz + 0.05], yRet, 0.016, this.mat.blue, xs);
    }
    // Qavatlararo stoyak shu qavatdagi magistralga ulanadi
    for (const q of (h.risers || []).filter((r) => r.from === f || r.to === f)) {
      const r = Math.min(0.03, (q.id || 30) / 2000 + 0.006);
      link(near(supL, m(q.x - 5), m(q.y - 5), supE), [m(q.x - 5), m(q.y - 5)], ySup, r, this.mat.hot, true);
      link(near(retL, m(q.x + 5), m(q.y + 5), retE), [m(q.x + 5), m(q.y + 5)], yRet, r, this.mat.blue, true);
    }
    const b = h.boiler;
    if (!b || floorOf(b) !== f) return;
    const w = nearestWall(p, b.x, b.y), bx = m(b.x), bz = m(b.y), y0 = -pitD, solid = p.fuel === "solid";
    this.place(solid ? P.boilerSolid() : P.boilerGas(), bx, y0, bz, w.ix, w.iz);
    const bTop = y0 + (solid ? 1.45 : 1.0);
    const sx = bx - 0.05, sz = bz - 0.05, rx = bx + 0.05, rz = bz + 0.05;
    const main = 0.03;
    // Qozon oldi 2 m po'lat, undan keyin PPR
    const yS = Math.min(bTop + 2, ySup), steel = h.steelPipe ? P.M.steel : this.mat.hot, steelR = h.steelPipe ? P.M.steel : this.mat.blue;
    this.tube(V(sx, bTop, sz), V(sx, yS, sz), main, steel);
    this.tube(V(sx, yS, sz), V(sx, ySup, sz), main, this.mat.hot);
    // Qozon stoyagi va qaytish tuguni magistralning boshiga ulanadi
    link([sx, sz], near(supL, sx, sz, supE), ySup, main, this.mat.hot, true);
    link([rx, rz], near(retL, rx, rz, retE), yRet, main, this.mat.blue, true);
    // Qaytish tuguni qozon yonida
    const yLow = y0 + 0.3, nx = rx + 0.75, nz = rz;
    this.tube(V(rx, yRet, rz), V(nx, yRet, nz), main, this.mat.blue);
    this.tube(V(nx, yRet, nz), V(nx, yLow, nz), main, this.mat.blue);
    this.tube(V(nx, yLow, nz), V(rx, yLow, rz), main, steelR);
    const mid = (yRet + yLow) / 2;
    if (p.circ === "hybrid") {
      const o = nx + 0.4, a = yRet - 0.08, c = yLow + 0.1;
      [[V(nx, a, nz), V(o, a, nz)], [V(o, a, nz), V(o, c, nz)], [V(o, c, nz), V(nx, c, nz)]].forEach(([q, e]) => this.tube(q, e, 0.022, this.mat.blue));
      this.place(P.checkValve(), nx, mid, nz);
      this.place(P.pump(), o, mid, nz);
      this.place(P.ballValve(), o, a - 0.1, nz); this.place(P.ballValve(), o, c + 0.1, nz);
    } else if (p.circ === "pump") {
      this.place(P.pump(), nx, mid, nz);
      this.place(P.ballValve(), nx, mid + 0.22, nz); this.place(P.ballValve(), nx, mid - 0.22, nz);
    }
    if (p.loop === "open") {
      const bnd = bounds(all), tz = m(bnd.y0 + bnd.y1) / 2, extra = ((all.floors || 1) - 1 - f) * (H + m(all.slab ?? 30)), ty = H + 0.85 + extra;
      // Kengayish quvuri qozon stoyagining davomi: tik yuqoriga, cherdakda bak tagigacha, so'ng bakka
      const y1 = top ? ySup : bTop, ya = H + 0.45 + extra, ox = sx + 0.42, yo = H + 0.3 + extra;
      this.tube(V(sx, y1, sz), V(sx, ya, sz), 0.018, this.mat.hot);
      this.tube(V(sx, ya, sz), V(sx, ya, tz), 0.018, this.mat.hot);
      this.tube(V(sx, ya, tz), V(sx, ty, tz), 0.018, this.mat.hot);
      this.place(P.openTank(), sx, ty, tz);
      // To'kish quvuri bak yonidan chiqadi va qozonxonaga tushadi
      this.tube(V(sx + 0.3, ty + 0.3, tz), V(ox, ty + 0.3, tz), 0.012, this.mat.over);
      this.tube(V(ox, ty + 0.3, tz), V(ox, yo, tz), 0.012, this.mat.over);
      this.tube(V(ox, yo, tz), V(ox, yo, sz), 0.012, this.mat.over);
      this.tube(V(ox, yo, sz), V(ox, y0 + 0.08, sz), 0.012, this.mat.over);
    } else {
      const vx = rx - 0.75;
      this.place(P.vessel(), vx, yLow - 0.25, rz);
      this.tube(V(vx, yLow + 0.22, rz), V(vx, yLow + 0.3, rz), 0.012, this.mat.blue);
      this.tube(V(vx, yLow + 0.3, rz), V(rx, yLow + 0.3, rz), 0.012, this.mat.blue);
      this.place(P.safetyGroup(), sx - 0.18, bTop + 0.18, sz);
      this.tube(V(sx - 0.12, bTop + 0.18, sz), V(sx, bTop + 0.18, sz), 0.012, this.mat.hot);
    }
    // Termomanometr chiqishda, termometr qaytishda, to'kish krani pastda, uch yo'lli klapan qozon qaytishida
    this.place(P.gauge(0.045), sx, Math.min(bTop + 0.6, yS - 0.1), sz, w.ix, w.iz);
    this.place(P.gauge(0.035), nx, mid + 0.3, nz, w.ix, w.iz);
    this.place(P.ballValve(), rx + 0.2, yLow - 0.06, rz);
    if (solid && p.circ === "pump") this.place(P.threeWay(), rx + 0.45, yLow, rz);
    if (solid) {
      const f = 0.09, fy = y0 + 1.65, cz = bz - w.iz * 1.1, cx = bx - w.ix * 1.1;
      this.tube(V(bx, fy, bz), V(cx, fy, cz), f, P.M.steel);
      this.tube(V(cx, fy, cz), V(cx, H + 2.4, cz), f, P.M.steel);
    }
  }
}

// Hisobot uchun rasmlar: uyning 6 proeksiyasi va har bir xonaning 4 ko'rinishi.
// Ekrandan tashqaridagi alohida oynada chiziladi, foydalanuvchining 3D kamerasiga tegmaydi.
// O'lchami PDF dagi 2 × 2 joyga mos: eni bo'yi taxminan 1,9 ga teng, bosmada ham aniq chiqadi
export async function snapshots(all, res, { w = 1400, h = 730, onStep, sys: only } = {}) {
  const el = document.createElement("div");
  Object.assign(el.style, { position: "fixed", left: "-20000px", top: "0", width: w + "px", height: h + "px" });
  document.body.appendChild(el);
  const v = new View3D(el, { still: true });
  v.renderer.setSize(w, h); v.camera.aspect = w / h; v.camera.updateProjectionMatrix();
  v.scene.background = new THREE.Color(0xf2f5f5);
  const V = (x, y, z) => new THREE.Vector3(x, y, z), tick = () => new Promise((ok) => setTimeout(ok, 0));
  const sys = { heat: true, elec: true, plumb: true, ...only };
  const out = { house: [], rooms: [] };
  try {
    v.update(all, res, { ...sys, mode: "full", floor: "all" });
    for (const [title, dir] of [["Old tomondan (janub)", V(0, 0, 1)], ["Orqa tomondan (shimol)", V(0, 0, -1)], ["Chap tomondan (g'arb)", V(-1, 0, 0)], ["O'ng tomondan (sharq)", V(1, 0, 0)]]) {
      out.house.push({ title, ...v.ortho(dir) }); onStep?.(); await tick();
    }
    const box = new THREE.Box3().setFromObject(v.root), c = box.getCenter(V(0, 0, 0)), R = box.getSize(V(0, 0, 0)).length() / 2;
    out.house.push({ title: "Izometriya (janubi-sharqdan)", ...v.persp(c, R * 0.72, 40, 32) }); onStep?.(); await tick();
    v.update(all, res, { ...sys, mode: "cut", floor: "all" });
    out.house.push({ title: "Ustidan (devorlar kesilgan)", ...v.ortho(V(0, 1, 0), V(0, 0, -1)) }); onStep?.(); await tick();
    // Har bir xona: kesilgan devorlar bilan, to'rt burchakdan
    const step = (all.h + (all.slab ?? 30)) / 100;
    for (const f of floorList(all)) {
      const rooms = fv(all, f).rooms;
      if (!rooms.length) continue;
      v.update(all, res, { ...sys, mode: "cut", floor: String(f) });
      for (const r of rooms) {
        const t = m(all.wallT), cx = m(r.x + r.w / 2), cz = m(r.y + r.d / 2), rad = Math.hypot(m(r.w) + 2 * t, m(r.d) + 2 * t, 1.2) / 2;
        // Faqat shu xona va uning devorlari ko'rinadi, qo'shni xonalar yashiriladi
        // Xona ichidan 5 sm tashqari: o'z devorlari kiradi, devor ortidagi qo'shni xona jihozlari kirmaydi
        const rb = new THREE.Box3(V(m(r.x) - 0.05, f * step - 3, m(r.y) - 0.05), V(m(r.x + r.w) + 0.05, f * step + 6, m(r.y + r.d) + 0.05));
        const bb = new THREE.Box3();
        // Joylar hali chizilmagan bo'lsa ham to'g'ri hisoblanishi uchun koordinatalar yangilanadi
        v.root.updateMatrixWorld(true);
        v.root.traverse((o) => { if (o.isMesh || o.isLine) o.visible = bb.setFromObject(o).intersectsBox(rb); });
        const imgs = [];
        for (const [title, az] of [["Janubi-sharqdan", 45], ["Shimoli-sharqdan", 135], ["Shimoli-g'arbdan", 225], ["Janubi-g'arbdan", 315]]) {
          imgs.push({ title, ...v.persp(V(cx, f * step + 0.4, cz), rad, az, 55, 0.8) }); onStep?.(); await tick();
        }
        v.root.traverse((o) => { o.visible = true; });
        out.rooms.push({ name: r.name, floor: f, w: r.w, d: r.d, area: outline(r).area, free: !!r.pts, imgs });
      }
    }
  } finally { v.dispose(); }
  return out;
}