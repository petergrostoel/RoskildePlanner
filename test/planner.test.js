// Kør: node test/planner.test.js
const P = require("../planner.js");
const assert = require("assert");
const POS = { Orange: [0, 0], Arena: [6, 4], Avalon: [3, 7], Apollo: [9, 1], Pavilion: [7, 8], Gloria: [4, 3] };
const walk = {};
for (const a in POS) { walk[a] = {}; for (const b in POS) { const dx = POS[a][0] - POS[b][0], dy = POS[a][1] - POS[b][1]; walk[a][b] = a === b ? 0 : 3 + Math.round(1.2 * Math.hypot(dx, dy)); } }
const fre = [
  { id: 9, name: "Gul Støj", stage: "Pavilion", s: 900, e: 960 },
  { id: 10, name: "Atlas Ensemble", stage: "Arena", s: 1020, e: 1095 },
  { id: 11, name: "Sorte Hav", stage: "Avalon", s: 1050, e: 1110 },
  { id: 12, name: "Pixel Hearts", stage: "Apollo", s: 1140, e: 1200 },
  { id: 13, name: "Okra Sound", stage: "Gloria", s: 1155, e: 1215 },
  { id: 14, name: "Grand Meridian", stage: "Orange", s: 1260, e: 1365 },
  { id: 15, name: "Neon Ritual", stage: "Arena", s: 1290, e: 1350 },
  { id: 16, name: "Midnatsklub", stage: "Apollo", s: 1380, e: 1470 },
];
const S = { P: { 9: 4, 10: 4, 11: 3, 12: 4, 13: 3, 14: 5, 15: 4, 16: 3 }, K: { 9: 2, 10: 4, 11: 5, 12: 2, 13: 4, 14: 5, 15: 3 } };
const ctx = (extra = {}) => Object.assign({
  walk, bonus: 5, people: ["P", "K"], score: (p, id) => S[p][id],
  rules: { P: {}, K: {} }, skip: { P: new Set(), K: new Set() }, take: { P: new Set(), K: new Set() }, rejected: new Set(),
}, extra);
const names = (pl) => pl.map((b) => b.name);

let r = P.planDay(ctx(), fre, []);
console.log("P:", names(r.plans.P).join(", "));
console.log("K:", names(r.plans.K).join(", "));
assert(r.together.includes(14), "Grand Meridian sammen");
assert(r.plans.P.some((b) => b.id === 11) && r.together.includes(11), "Peter går tidligt fra Atlas for Dittes Must Sorte Hav");
assert(!r.plans.K.some((b) => b.id === 9), "Ditte går ikke med til Skidt");

// Privat begivenhed med Ditte kl. 18:45–19:30 skal med for begge, fra start til slut.
const ev = { id: "e1", isEvent: true, name: "Burger med Alma", stage: "Dixie Burger", s: 1125, e: 1170, owner: "P", withPartner: true };
r = P.planDay(ctx(), fre, [ev]);
assert(r.plans.P.some((b) => b.id === "e1") && r.plans.K.some((b) => b.id === "e1"), "begivenhed i begge planer");
assert(r.together.includes("e1"));
console.log("med burger P:", names(r.plans.P).join(", "));

// Alene (ingen partner endnu)
r = P.planDay(ctx({ people: ["P"] }), fre, []);
assert(r.plans.P.length >= 4);
// Skip
r = P.planDay(ctx({ skip: { P: new Set([14]), K: new Set() } }), fre, []);
assert(!r.plans.P.some((b) => b.id === 14), "sprunget over");
// Aflyst
r = P.planDay(ctx(), fre.map((b) => (b.id === 14 ? { ...b, cancelled: true } : b)), []);
assert(!r.plans.P.some((b) => b.id === 14));
console.log("alle tests ok");
