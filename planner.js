// Planlæggeren: regner hver persons plan og den fælles plan ud fra scorer,
// gåtid, ankomstregler, private begivenheder og valg. Ingen DOM her, så filen
// kan testes for sig (node test/planner.test.js).
(function (root) {
  "use strict";

  // Vægt pr. score. Must slår altid flere Gerne; Skidt planlægges aldrig.
  const WEIGHT = { 3: 1, 4: 4, 5: 15 };
  const LOCK = 1000;          // låste ting (begivenheder, "tag den") skal med
  const MIN_STAY = 20;        // bliv mindst 20 min, hvis man går tidligt
  const DEFAULT_WALK = 10;    // ukendt sted
  const DEFAULT_RULES = {     // minutter før start: { score: min }
    _: { 5: 20, 4: 10, 3: 0 },
    Arena: { 5: 30, 4: 15, 3: 0 },
    Pavilion: { 5: 30, 4: 15, 3: 0 },
    Gloria: { 5: 30, 4: 15, 3: 0 },
  };

  function walkTime(walk, a, b) {
    if (!a || !b || a === b) return 0;
    const v = (walk[a] && walk[a][b]) ?? (walk[b] && walk[b][a]);
    return v == null ? DEFAULT_WALK : v;
  }

  function rule(rules, stage, score) {
    const r = (rules && rules[stage]) || DEFAULT_RULES[stage] || DEFAULT_RULES._;
    const d = DEFAULT_RULES[stage] || DEFAULT_RULES._;
    return r[score] ?? d[score] ?? 0;
  }

  // ctx: { walk, bonus, people: [a, b?], score(p, id), rules[p], skip[p]:Set, take[p]:Set,
  //        events: [{id, s, e, stage, owner, withPartner}], rejected:Set }
  function makeHelpers(ctx) {
    const other = (p) => ctx.people.find((x) => x !== p);
    const sc = (item, p) => (item.isEvent ? 0 : ctx.score(p, item.id) ?? 0);
    const early = (item, p) => (item.isEvent ? 0 : sc(item, p) >= 3 ? rule(ctx.rules[p], item.stage, sc(item, p)) : 0);
    const walk = (a, b) => walkTime(ctx.walk, a, b);
    const feasible = (a, b, p) => a.e + walk(a.stage, b.stage) + early(b, p) <= b.s;
    const leaveAt = (a, b, p) => b.s - early(b, p) - walk(a.stage, b.stage);
    // Gå tidligt kun for egen Must, en fælles koncert der er partnerens Must, eller en privat begivenhed.
    const mayLeaveFor = (b, p, tog) => b.isEvent || sc(b, p) === 5 || (tog.includes(b.id) && other(p) && sc(b, other(p)) === 5);
    const transition = (a, b, p, tog) => {
      if (feasible(a, b, p)) return { ok: true, pen: 0 };
      if (a.isEvent || !mayLeaveFor(b, p, tog)) return { ok: false };
      const lv = leaveAt(a, b, p);
      if (lv - a.s < MIN_STAY) return { ok: false };
      return { ok: true, pen: (WEIGHT[sc(a, p)] || 0) * (a.e - lv) / (a.e - a.s) };
    };
    return { other, sc, early, walk, feasible, leaveAt, transition };
  }

  // Bedste rækkefølge for én person på én dag (vægtet intervalplanlægning med gåtid).
  function solve(ctx, h, p, bands, events, locks, tog) {
    const items = bands
      .filter((b) => !b.cancelled && !ctx.skip[p].has(b.id) && h.sc(b, p) !== 2 && (h.sc(b, p) >= 3 || locks.includes(b.id)))
      .concat(events.filter((ev) => ev.owner === p || (ev.withPartner && ctx.people.length > 1)))
      .sort((a, b) => a.s - b.s);
    const f = [], prev = [];
    items.forEach((b, i) => {
      const wt = (WEIGHT[h.sc(b, p)] || 0) + (b.isEvent || locks.includes(b.id) ? LOCK : 0);
      let best = 0, bp = -1;
      for (let j = 0; j < i; j++) {
        const tr = h.transition(items[j], b, p, tog);
        if (tr.ok && f[j] - tr.pen > best) { best = f[j] - tr.pen; bp = j; }
      }
      f[i] = wt + best; prev[i] = bp;
    });
    let bi = -1, bv = 0;
    f.forEach((v, i) => { if (v > bv) { bv = v; bi = i; } });
    const plan = [];
    while (bi >= 0) { plan.unshift(items[bi]); bi = prev[bi]; }
    const lockedIn = plan.filter((b) => b.isEvent || locks.includes(b.id)).length;
    const needed = locks.filter((id) => items.some((b) => b.id === id)).length + items.filter((b) => b.isEvent).length;
    return { plan, total: bv - LOCK * lockedIn, ok: lockedIn === needed };
  }

  // Hele dagen for parret (eller én person).
  function planDay(ctx, bands, events) {
    const h = makeHelpers(ctx);
    const [A, B] = ctx.people;
    const take = (p) => [...ctx.take[p]].filter((id) => bands.some((b) => b.id === id));
    if (!B) {
      const r = solve(ctx, h, A, bands, events, take(A), []);
      return { plans: { [A]: r.plan }, base: { [A]: r.plan }, together: [], tagAlong: {}, auto: [], helpers: h };
    }
    const baseA = solve(ctx, h, A, bands, events, take(A), []).plan;
    const baseB = solve(ctx, h, B, bands, events, take(B), []).plan;
    let T = baseA.filter((b) => !b.isEvent && baseB.some((x) => x.id === b.id)).map((b) => b.id);
    const auto = T.slice();
    const evalT = (ids) => {
      const a = solve(ctx, h, A, bands, events, ids.concat(take(A)), ids);
      const k = solve(ctx, h, B, bands, events, ids.concat(take(B)), ids);
      return { ok: a.ok && k.ok, val: a.total + k.total + ctx.bonus * ids.length, a, k };
    };
    let cur = evalT(T);
    const cands = bands.filter((b) => !b.cancelled && h.sc(b, A) >= 3 && h.sc(b, B) >= 3 && !ctx.rejected.has(b.id));
    for (let guard = 0; guard < 8; guard++) {
      let best = null;
      for (const c of cands) {
        if (T.includes(c.id)) continue;
        const e = evalT(T.concat([c.id]));
        if (e.ok && e.val > cur.val + 0.01 && (!best || e.val > best.e.val)) best = { c, e };
      }
      if (!best) break;
      T = T.concat([best.c.id]); cur = best.e;
    }
    const plans = { [A]: cur.a.plan.slice(), [B]: cur.k.plan.slice() };
    const together = T.filter((id) => plans[A].some((b) => b.id === id) && plans[B].some((b) => b.id === id));
    // Går med: har den ene Gerne/Must og den anden intet Gerne/Must samtidig, går I sammen
    // (ikke hvis den anden har givet Skidt). Den andens Måske viger.
    const tagAlong = {};
    for (const p of [A, B]) {
      const o = h.other(p);
      plans[p].filter((b) => !b.isEvent && h.sc(b, p) >= 4 && !together.includes(b.id)).forEach((b) => {
        if (h.sc(b, o) === 2 || ctx.skip[o].has(b.id)) return;
        const clash = plans[o].filter((x) => !(h.feasible(x, b, o) || h.feasible(b, x, o)));
        if (clash.some((x) => x.isEvent || h.sc(x, o) >= 4)) return;
        plans[o] = plans[o].filter((x) => !clash.includes(x)).concat([b]).sort((x, y) => x.s - y.s);
        together.push(b.id); tagAlong[b.id] = o;
      });
    }
    events.filter((ev) => ev.withPartner && plans[A].some((b) => b.id === ev.id) && plans[B].some((b) => b.id === ev.id))
      .forEach((ev) => together.push(ev.id));
    return { plans, base: { [A]: baseA, [B]: baseB }, together, tagAlong, auto, helpers: h };
  }

  // Bedste alternativer lige nu: hvad kan jeg nå herfra, og hvor meget af det.
  function alternatives(ctx, p, bands, nowItem, here, t) {
    const h = makeHelpers(ctx);
    return bands
      .filter((b) => !b.cancelled && (!nowItem || b.id !== nowItem.id) && h.sc(b, p) >= 3)
      .map((b) => {
        const w = h.walk(here, b.stage);
        const caught = b.e - Math.max(b.s, t + w);
        return { band: b, walk: w, caught, val: WEIGHT[h.sc(b, p)] * caught / (b.e - b.s) };
      })
      .filter((a) => a.caught >= 20 && a.band.s < t + 90)
      .sort((x, y) => y.val - x.val)
      .slice(0, 3);
  }

  const api = { WEIGHT, MIN_STAY, DEFAULT_RULES, walkTime, rule, planDay, alternatives, makeHelpers };
  if (typeof module !== "undefined") module.exports = api;
  else root.RF_PLANNER = api;
})(this);
