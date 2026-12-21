// Materiallarning taxminiy bozor narxlari, so'm. Manba: Toshkent internet-do'konlari va e'lonlari (prom.uz, stroyka.uz,
// glotr.uz, olx.uz, 24stroy.uz), 2026-yil dekabr. Narxlar o'rtacha va taxminiy: foydalanuvchi har birini o'zgartira oladi.
export const PRICE_DATE = "2026-yil dekabr";

// Quvur va fiting narxi diametr bo'yicha
const PPR25 = { 20: 6000, 25: 9000, 32: 14000, 40: 22000, 50: 35000, 63: 55000, 75: 80000, 90: 120000 }; // armaturali PN25, 1 m
const PPR20 = { 20: 4500, 25: 7000, 32: 11000, 40: 17000, 50: 27000, 63: 42000, 75: 60000, 90: 90000 }; // PN20, 1 m
const FIT = { 20: 1500, 25: 2500, 32: 4500, 40: 8000, 50: 14000, 63: 25000, 75: 40000, 90: 60000 }; // PPR otvod
const CLIP = { 20: 800, 25: 1000, 32: 1500, 40: 2500, 50: 3500, 63: 5000, 75: 7000, 90: 9000 };
const STEEL = { 20: 45000, 25: 55000, 32: 70000, 40: 85000, 50: 110000, 65: 150000 };
const VESSEL = { 8: 300000, 12: 350000, 18: 420000, 24: 500000, 35: 650000, 50: 850000, 80: 1200000, 100: 1500000 };
// Kabel, 1 m: alyuminiy AVVGng va mis VVGng, 2 tomirli
const CABLE = { al: { 1.5: 2000, 2.5: 3000, 4: 4500, 6: 6500, 10: 10000, 16: 15000 }, cu: { 1.5: 6000, 2.5: 9000, 4: 14000, 6: 20000, 10: 32000, 16: 50000 } };
const LIGHTS = { chandelier: 600000, ledpanel: 90000, ledspot: 30000, halogen: 25000, bulb: 15000, sconce: 150000, strip: 25000 };

const num = (s) => { const m = String(s || "").match(/\d+(?:[.,]\d+)?/); return m ? parseFloat(m[0].replace(",", ".")) : 0; };
const dnOf = (r) => num(r.spec) || num(r.k) || 25;
// Jadvalda yo'q diametr bo'lsa eng yaqin kattasi olinadi
const byDn = (t, dn) => t[dn] ?? t[Object.keys(t).map(Number).sort((a, b) => a - b).find((d) => d >= dn) ?? Math.max(...Object.keys(t).map(Number))];

const FIXED = {
  // Isitish
  rad_cast: 85000, rad_bimetal: 75000, radval: 45000, mayev: 15000, plugs: 60000, brack: 15000,
  adapter: 25000, pexal16: 12000, pexal20: 18000, mancab: 450000, mix: 2500000,
  pex16: 8000, eps: 45000, damper: 3000, clips: 500, screed: 60000, hadapt: 15000, hins: 6000,
  bunion: 60000, bval: 70000, thermo: 60000, fill: 80000, drain: 30000, pump: 1200000, pumpval: 120000,
  antic: 1200000, ups: 2500000, check: 250000, bypval: 90000, tank: 400000, tankins: 100000,
  vesval: 80000, vesbr: 50000, safety: 450000, sgvent: 60000, thermal: 900000, thermalw: 120000,
  flueb: 400000, draft: 450000, coax: 650000, gasv: 150000,
  // Elektr
  input: 180000, rcd: 250000, jbox: 15000, wago2: 2500, wago3: 3000, wago5: 4000, podroz: 2000,
  e_socket: 35000, e_power: 55000, e_switch: 35000,
  // Santexnika
  tankstand: 1500000, tanktower: 4500000, tankpit: 2500000, tankhatch: 400000, float: 80000, tankval: 70000,
  tankover: 12000, tankfilter: 150000, pumpst: 2800000, pumpdry: 250000, pumpchk: 60000,
  inval: 80000, infilter: 150000, meter: 250000, inchk: 60000, reducer: 300000,
  pplate: 15000, padaptf: 12000, pamerh: 30000, pball: 45000, psleeve: 10000, pprins: 5000,
  anglev: 45000, flexh: 30000, cistern: 450000, sqtrap: 80000, floortrap: 120000, hyg: 650000, mixer: 450000,
  washv: 50000, heatval: 45000, pvc50: 9000, pvc110: 18000, sbend50: 6000, sbend110: 14000, stee50: 8000,
  stee110: 20000, sred: 8000, clean: 25000, trap: 60000, tcuff: 35000, sclip: 8000, ventpipe: 18000,
  venthood: 60000, ventroof: 150000, ventvalve: 180000,
  f_sink: 450000, f_toilet: 1300000, f_squat: 300000, f_shower: 2500000, f_heater: 1800000,
};

// Kalit nomi bo'yicha qoidalar: [boshlanishi, narx funksiyasi]
const RULES = [
  ["boiler", (r) => {
    const kw = num(r.spec);
    if (/qattiq/i.test(r.name)) return 5000000 + 200000 * kw;
    if (/devorga/i.test(r.name)) return kw <= 24 ? 8500000 : kw <= 35 ? 11000000 : 14000000;
    return 7000000 + 150000 * kw;
  }],
  ["panel_", (r) => { const [t, h, l] = String(r.spec).split("-").map(Number); return Math.max(300000, Math.round(((t >= 33 ? 1500000 : t >= 22 ? 1000000 : 600000) * (l / 1000) * (h / 500)) / 1000) * 1000); }],
  ["pipe", (r) => byDn(PPR25, dnOf(r))], ["conn", (r) => byDn(PPR25, dnOf(r))],
  ["exp", () => PPR25[25]], ["over", () => PPR25[20]], ["sgdrain", () => PPR25[20]],
  ["steel", (r) => byDn(STEEL, dnOf(r))],
  ["man_", (r) => 400000 + 120000 * num(r.spec)],
  ["vessel", (r) => byDn(VESSEL, num(r.spec))], ["vesval", () => FIXED.vesval], ["vesbr", () => FIXED.vesbr],
  ["filter", (r) => 60000 + 1000 * dnOf(r)],
  ["fluer", (r) => (/150/.test(r.spec) ? 500000 : 350000)], ["flueb", () => FIXED.flueb],
  ["flue", (r) => (/150/.test(r.spec) ? 450000 : 250000)],
  // PPR fitinglar: isitish (h...) va santexnika (p...)
  [/^[hp]bend/, (r) => byDn(FIT, dnOf(r))], [/^[hp]half/, (r) => byDn(FIT, dnOf(r))],
  [/^[hp]tee/, (r) => Math.round(byDn(FIT, dnOf(r)) * 1.4)], [/^[hp]red/, (r) => Math.round(byDn(FIT, dnOf(r)) * 1.2)],
  [/^[hp]coup/, (r) => Math.round(byDn(FIT, dnOf(r)) * 0.7)], [/^[hp]clip/, (r) => byDn(CLIP, dnOf(r))],
  ["pcross", (r) => byDn(FIT, dnOf(r)) * 5],
  ["padapt", (r) => 8000 + 900 * dnOf(r)], ["pamer", (r) => 20000 + 1000 * dnOf(r)],
  ["pprc", (r) => byDn(PPR20, dnOf(r))], ["pprh", (r) => byDn(PPR25, dnOf(r))],
  // Elektr
  ["cable_", (r) => { const al = /AVVG/.test(r.k); const [c, mm] = String(r.k.split("_").pop()).split("×").map(Number); return Math.round(byDn(CABLE[al ? "al" : "cu"], mm) * (c >= 3 ? 1.45 : 1)); }],
  ["br", (r) => (num(r.spec) <= 32 ? 50000 : 80000)],
  ["box", (r) => 150000 + 8000 * num(r.spec)],
  ["lt_", (r) => LIGHTS[r.k.split("_")[1]] ?? 50000],
  // Santexnika
  ["tank_", (r) => Math.round((300000 + 1500 * num(r.spec)) * (/yer osti/i.test(r.name) ? 1.4 : 1))],
  ["bath_", (r) => (/corner/.test(r.k) ? 4000000 : 2500000)],
];

// Mahsulot uchun standart narx; topilmasa 0
export function marketPrice(r) {
  if (r.labor || r.extra) return 0;
  if (FIXED[r.k] !== undefined) return FIXED[r.k];
  for (const [m, f] of RULES) {
    if (typeof m === "string" ? r.k.startsWith(m) : m.test(r.k)) return f(r) || 0;
  }
  return 0;
}
