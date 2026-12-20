// Roskilde Planner – skærmene. Vanilla JS, ingen build-trin.
// Data: Supabase (rf_-tabeller). Offline: alt caches i localStorage, og ændringer
// lægges i en kø, der sendes, når der er net igen.
(function () {
  "use strict";
  const CFG = window.RF_CONFIG, STAGES = window.RF_STAGES, PL = window.RF_PLANNER;
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "rf-auth" },
  });
  const $ = (s, el = document) => el.querySelector(s);
  const TZ = "Europe/Copenhagen";
  const VERSION = 11; // tæl op ved hver udgivelse (også ?v= i index.html og CACHE i sw.js)

  // ---------------------------------------------------------------- små hjælpere
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* fuld eller privat */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* */ } },
  };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16);
  }));

  const SCORES = [
    { v: 2, word: "Skidt", icon: "👎" },
    { v: 3, word: "Måske", icon: "✋" },
    { v: 4, word: "Gerne", icon: "👍" },
    { v: 5, word: "Must", icon: "🤘" },
  ];
  const WORD = { 2: "Skidt", 3: "Måske", 4: "Gerne", 5: "Must" };

  // Lande på dansk; længere end 15 tegn → kort form.
  const COUNTRY = {
    DK: "Danmark", SE: "Sverige", NO: "Norge", IS: "Island", FI: "Finland", FO: "Færøerne", GL: "Grønland",
    DE: "Tyskland", GB: "Storbritannien", UK: "Storbritannien", IE: "Irland", US: "USA", CA: "Canada",
    AU: "Australien", NZ: "New Zealand", FR: "Frankrig", ES: "Spanien", IT: "Italien", NL: "Holland",
    BE: "Belgien", LU: "Luxembourg", AT: "Østrig", CH: "Schweiz", PL: "Polen", PT: "Portugal",
    CZ: "Tjekkiet", SK: "Slovakiet", HU: "Ungarn", GR: "Grækenland", RO: "Rumænien", BG: "Bulgarien",
    RS: "Serbien", HR: "Kroatien", SI: "Slovenien", BA: "Bosnien", EE: "Estland", LV: "Letland", LT: "Litauen",
    UA: "Ukraine", RU: "Rusland", BY: "Hviderusland", TR: "Tyrkiet", IL: "Israel", PS: "Palæstina",
    LB: "Libanon", SY: "Syrien", IQ: "Irak", IR: "Iran", AE: "UAE", SA: "Saudi-Arabien", EG: "Egypten",
    MA: "Marokko", DZ: "Algeriet", TN: "Tunesien", ML: "Mali", SN: "Senegal", NG: "Nigeria", GH: "Ghana",
    CI: "Elfenbenskysten", KE: "Kenya", ET: "Etiopien", TZ: "Tanzania", UG: "Uganda", ZA: "Sydafrika",
    ZW: "Zimbabwe", AO: "Angola", CV: "Kap Verde", CD: "DR Congo", CG: "Congo", NE: "Niger", MZ: "Mozambique",
    JP: "Japan", KR: "Sydkorea", CN: "Kina", TW: "Taiwan", HK: "Hongkong", IN: "Indien", PK: "Pakistan",
    BD: "Bangladesh", TH: "Thailand", VN: "Vietnam", ID: "Indonesien", PH: "Filippinerne", MY: "Malaysia",
    MN: "Mongoliet", BR: "Brasilien", AR: "Argentina", CL: "Chile", CO: "Colombia", PE: "Peru",
    MX: "Mexico", CU: "Cuba", JM: "Jamaica", PR: "Puerto Rico", TT: "Trinidad", VE: "Venezuela", UY: "Uruguay",
  };
  const country = (c) => String(c || "").split(/[\/,]/).map((x) => x.trim().toUpperCase()).filter(Boolean)
    .map((x) => { const n = COUNTRY[x]; return n && n.length <= 15 ? n : x === "GB" || x === "UK" ? "UK" : x; }).join(" / ");

  // ---------------------------------------------------------------- tid (festivaldag)
  // En festivaldag løber fra 06:00 til 06:00. Tider regnes i minutter efter dagens midnat
  // (kan være over 1440 efter midnat).
  const fmtParts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  function cph(ms) {
    const p = {}; fmtParts.formatToParts(new Date(ms)).forEach((x) => (p[x.type] = x.value));
    return { date: `${p.year}-${p.month}-${p.day}`, h: +p.hour, m: +p.minute };
  }
  const dayKey = (ms) => cph(ms - 6 * 3600e3).date;
  function minsOf(ms) { const c = cph(ms), k = dayKey(ms); return c.h * 60 + c.m + (c.date !== k ? 1440 : 0); }
  function addDays(key, n) { const d = new Date(key + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function cphToUtc(date, h, m) {
    const [y, mo, d] = date.split("-").map(Number);
    let guess = Date.UTC(y, mo - 1, d, h, m);
    for (let i = 0; i < 2; i++) {
      const c = cph(guess), [cy, cm, cd] = c.date.split("-").map(Number);
      const off = Date.UTC(cy, cm - 1, cd, c.h, c.m) - guess;
      guess = Date.UTC(y, mo - 1, d, h, m) - off;
    }
    return guess;
  }
  // "HH:MM" på festivaldagen → tidsstempel (før 06:00 = efter midnat).
  function festTs(key, hhmm) { const [h, m] = hhmm.split(":").map(Number); return cphToUtc(h < 6 ? addDays(key, 1) : key, h, m); }
  const hm = (mins) => { const x = ((Math.round(mins) % 1440) + 1440) % 1440; return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0"); };
  const DAYS = ["Søn", "Man", "Tir", "Ons", "Tor", "Fre", "Lør"];
  const dayLabel = (key) => { const d = new Date(key + "T12:00:00Z"); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`; };
  const now = () => Date.now();
  store.del("rf-demo"); store.del("rf-now"); // rester fra den tidligere testindstilling

  // ---------------------------------------------------------------- tilstand
  const S = {
    user: null, me: null, partner: null, code: null,
    tab: store.get("rf-tab", "bands"), filter: "all", q: "", shown: 40, day: null, planView: "mine",
    bands: [], ratings: {}, rules: {}, checkins: {}, choices: {}, rejected: new Set(), events: [],
    syncedAt: null, online: navigator.onLine, syncing: false, newIds: [],
    missed: null, missedBusy: false, missedErr: null,
  };
  const missedKey = () => `rf-missed-${S.user.id}-${year()}`;
  const year = () => CFG.year;
  const cacheKey = () => `rf-cache-${S.user.id}-${year()}`;
  const queueKey = () => `rf-queue-${S.user.id}`;
  const seenKey = () => `rf-seen-${S.user.id}-${year()}`;

  function saveCache() {
    store.set(cacheKey(), {
      me: S.me, partner: S.partner, code: S.code, bands: S.bands, ratings: S.ratings, rules: S.rules, checkins: S.checkins,
      choices: S.choices, rejected: [...S.rejected], events: S.events, syncedAt: S.syncedAt, lineupLog: S.lineupLog,
    });
  }
  function loadCache() {
    const c = store.get(cacheKey(), null);
    if (!c) return false;
    Object.assign(S, c, { rejected: new Set(c.rejected || []) });
    return true;
  }

  // ---------------------------------------------------------------- skrivekø
  function queue(op) {
    const q = store.get(queueKey(), []);
    q.push(op); store.set(queueKey(), q);
    saveCache(); flush();
  }
  let flushing = false;
  async function flush() {
    if (flushing || !S.user) return;
    flushing = true;
    try {
      let q = store.get(queueKey(), []);
      while (q.length) {
        const op = q[0];
        let res;
        if (op.k === "up") res = await sb.from(op.t).upsert(op.row, { onConflict: op.on });
        else if (op.k === "ins") res = await sb.from(op.t).insert(op.row);
        else { let b = sb.from(op.t).delete(); for (const [c, v] of Object.entries(op.match)) b = b.eq(c, v); res = await b; }
        if (res.error) {
          if (isNetwork(res.error)) { S.online = false; break; }
          console.warn("Ændring afvist", op, res.error);
          toast("En ændring blev afvist af databasen: " + res.error.message, true);
        }
        q = store.get(queueKey(), []); q.shift(); store.set(queueKey(), q);
        S.online = true;
      }
    } catch (e) { S.online = false; }
    flushing = false;
    syncLabel();
  }
  const isNetwork = (e) => /fetch|network|Failed|Load failed/i.test(e.message || "") || e.status === 0;

  // ---------------------------------------------------------------- hent fra databasen
  async function fetchAll() {
    S.syncing = true; syncLabel();
    try {
      await flush();
      const uid = S.user.id;
      const mem = await sb.from("rf_members").select("user_id, couple_id, display_name");
      if (mem.error) throw mem.error;
      S.me = mem.data.find((m) => m.user_id === uid) || null;
      S.partner = mem.data.find((m) => m.user_id !== uid) || null;
      if (!S.me) { S.syncing = false; return "nocouple"; }
      const [cp, bands, rat, rul, chk, cho, rej, ev] = await Promise.all([
        sb.from("rf_couples").select("invite_code").maybeSingle(),
        sb.from("rf_bands").select("*").eq("year", year()).order("name"),
        sb.from("rf_ratings").select("user_id, band_id, score"),
        sb.from("rf_rules").select("user_id, stage, score, minutes"),
        sb.from("rf_checkins").select("user_id, band_id, checked_in"),
        sb.from("rf_plan_choices").select("user_id, band_id, choice"),
        sb.from("rf_rejected").select("band_id"),
        sb.from("rf_events").select("*"),
      ]);
      for (const r of [cp, bands, rat, rul, chk, cho, rej, ev]) if (r.error) throw r.error;
      S.code = cp.data && cp.data.invite_code;
      S.bands = bands.data;
      const byUser = (rows, f) => { const o = {}; rows.forEach((r) => { (o[r.user_id] ||= {}); f(o[r.user_id], r); }); return o; };
      S.ratings = byUser(rat.data, (o, r) => (o[r.band_id] = r.score));
      S.rules = byUser(rul.data, (o, r) => ((o[r.stage] ||= {})[r.score] = r.minutes));
      S.checkins = byUser(chk.data, (o, r) => (o[r.band_id] = r.checked_in));
      S.choices = byUser(cho.data, (o, r) => (o[r.band_id] = r.choice));
      S.rejected = new Set(rej.data.map((r) => r.band_id));
      S.events = ev.data;
      const lg = await sb.from("rf_import_log").select("ran_at, ok, bands, message").order("ran_at", { ascending: false }).limit(1).maybeSingle();
      S.lineupLog = lg.error ? { ok: false, message: "Lineup-tabellen mangler: kør 20261205150000_lineup.sql" } : lg.data;
      applyQueueLocally();
      markNew();
      S.syncedAt = Date.now(); S.online = true;
      saveCache();
      return "ok";
    } catch (e) {
      if (isNetwork(e)) S.online = false;
      else toast("Kunne ikke hente data: " + (e.message || e), true);
      return "fail";
    } finally {
      S.syncing = false; syncLabel();
    }
  }
  // Ændringer, der stadig venter i køen, skal stadig ses efter en hentning.
  function applyQueueLocally() {
    for (const op of store.get(queueKey(), [])) applyOp(op);
  }
  function applyOp(op) {
    const r = op.row || op.match, u = S.user.id;
    if (op.t === "rf_ratings") { (S.ratings[u] ||= {}); if (op.k === "del") delete S.ratings[u][r.band_id]; else S.ratings[u][r.band_id] = r.score; }
    if (op.t === "rf_plan_choices") { (S.choices[u] ||= {}); if (op.k === "del") delete S.choices[u][r.band_id]; else S.choices[u][r.band_id] = r.choice; }
    if (op.t === "rf_checkins") { (S.checkins[u] ||= {}); S.checkins[u][r.band_id] = r.checked_in; }
    if (op.t === "rf_rules") { (S.rules[u] ||= {}); (S.rules[u][r.stage] ||= {})[r.score] = r.minutes; }
    if (op.t === "rf_rejected") { if (op.k === "del") S.rejected.delete(r.band_id); else S.rejected.add(r.band_id); }
    if (op.t === "rf_events") { S.events = S.events.filter((e) => e.id !== r.id); if (op.k !== "del") S.events.push(r); }
  }
  function write(op) { applyOp(op); bump(); queue(op); }

  // Nye navne: bands, vi ikke har set før på denne telefon.
  function markNew() {
    const seen = store.get(seenKey(), null);
    const ids = S.bands.map((b) => b.id);
    if (!seen) { store.set(seenKey(), ids); S.newIds = []; return; }
    const before = new Set(S.newIds);
    S.newIds = ids.filter((id) => !seen.includes(id));
    const fresh = S.newIds.filter((id) => !before.has(id));
    if (fresh.length && S.started) {
      const names = fresh.map((id) => bandById(id)?.name).filter(Boolean);
      notify("Nye navne på Roskilde", names.slice(0, 5).join(", ") + (names.length > 5 ? ` og ${names.length - 5} mere` : ""));
    }
  }
  function markSeen() { store.set(seenKey(), S.bands.map((b) => b.id)); S.newIds = []; render(); }

  // ---------------------------------------------------------------- afledte data
  let ver = 0; const memo = new Map();
  const bump = () => { ver++; memo.clear(); };
  const bandById = (id) => S.bands.find((b) => b.id === id);
  const unrated = () => S.bands.filter((b) => !b.cancelled && !(S.ratings[S.user.id] || {})[b.id]).length;
  const myScore = (id) => (S.ratings[S.user.id] || {})[id];
  const theirScore = (id) => S.partner && (S.ratings[S.partner.user_id] || {})[id];
  const pName = () => (S.partner ? S.partner.display_name : "Partner");
  const mName = () => (S.me ? S.me.display_name : "Mig");

  function days() {
    const k = new Set();
    S.bands.forEach((b) => b.starts_at && k.add(dayKey(Date.parse(b.starts_at))));
    S.events.forEach((e) => k.add(dayKey(Date.parse(e.starts_at))));
    return [...k].sort();
  }
  function currentDay() {
    const ds = days();
    if (S.day && ds.includes(S.day)) return S.day;
    const today = dayKey(now());
    return ds.includes(today) ? today : ds.find((d) => d > today) || ds[0] || null;
  }
  function dayBands(key) {
    return S.bands.filter((b) => b.starts_at && b.ends_at && b.stage && dayKey(Date.parse(b.starts_at)) === key)
      .map((b) => ({ id: b.id, name: b.name, stage: b.stage, s: minsOf(Date.parse(b.starts_at)), e: minsOf(Date.parse(b.ends_at)), cancelled: b.cancelled }));
  }
  function dayEvents(key) {
    return S.events.filter((e) => dayKey(Date.parse(e.starts_at)) === key)
      .map((e) => ({ id: e.id, isEvent: true, name: e.title, stage: e.place || "Ukendt sted", s: minsOf(Date.parse(e.starts_at)), e: minsOf(Date.parse(e.ends_at)), owner: e.owner_id, withPartner: e.with_partner }));
  }
  function ctx() {
    const people = [S.user.id].concat(S.partner ? [S.partner.user_id] : []);
    const rules = {}, skip = {}, take = {};
    for (const p of people) {
      rules[p] = {};
      for (const st of STAGES.names) rules[p][st] = Object.assign({}, PL.DEFAULT_RULES[st] || PL.DEFAULT_RULES._, (S.rules[p] || {})[st]);
      const ch = S.choices[p] || {};
      skip[p] = new Set(Object.keys(ch).filter((k) => ch[k] === "skip"));
      take[p] = new Set(Object.keys(ch).filter((k) => ch[k] === "take"));
    }
    return { walk: STAGES.walk, bonus: 5, people, score: (p, id) => (S.ratings[p] || {})[id], rules, skip, take, rejected: S.rejected };
  }
  function plan(key) {
    if (!memo.has(key)) { const c = ctx(); memo.set(key, Object.assign(PL.planDay(c, dayBands(key), dayEvents(key)), { ctx: c })); }
    return memo.get(key);
  }

  // ---------------------------------------------------------------- UI-byggesten
  function chip(score, who) {
    const w = who ? `${esc(who)}: ` : "";
    return score ? `<span class="chip c${score}">${w}${WORD[score]}</span>` : `<span class="chip none">${w}Ikke scoret</span>`;
  }
  function scoreKeys(id, cur) {
    return `<div class="scorekeys">${SCORES.map((s) => `<button type="button" class="key s${s.v}${cur === s.v ? " on" : ""}" data-act="score" data-id="${id}" data-v="${s.v}" aria-pressed="${cur === s.v}"><span class="lamp"></span><span style="font-size:20px">${s.icon}</span>${s.word}</button>`).join("")}</div>`;
  }
  const spotify = (b) => b.spotify_url || `https://open.spotify.com/search/${encodeURIComponent(b.name)}`;
  const youtube = (b) => b.youtube_url || `https://www.youtube.com/results?search_query=${encodeURIComponent(b.name + " live")}`;
  function when(b) {
    if (!b.starts_at || !b.stage) {
      if (!b.play_date) return `<span class="when unknown">Dag ikke annonceret endnu</span>`;
      return `<span class="when">${b.cancelled ? "<b>AFLYST</b> · " : ""}${dayLabel(b.play_date)} · ${b.stage ? esc(b.stage) : "scene ikke ude"} <span class="unknown">· tidspunkt kommer</span></span>`;
    }
    const s = Date.parse(b.starts_at), e = b.ends_at ? Date.parse(b.ends_at) : null;
    return `<span class="when">${b.cancelled ? "<b>AFLYST</b> · " : ""}${dayLabel(dayKey(s))} ${hm(minsOf(s))}${e ? "–" + hm(minsOf(e)) : ""} · ${esc(b.stage)}</span>`;
  }
  const tilt = (i) => "t" + ((i % 4) + 1);
  // Små ting på kortene. Samme band får altid den samme ting; omkring hvert ottende kort er tomt.
  const DECO = {
    ring: `<svg width="58" height="58" viewBox="0 0 58 58"><circle cx="29" cy="29" r="24" fill="none" stroke="#8B5A2B" stroke-width="3.5" stroke-dasharray="120 8 14 9" opacity=".55"/><circle cx="29" cy="29" r="22" fill="none" stroke="#6E4520" stroke-width="1" opacity=".35"/></svg>`,
    clip: `<svg width="18" height="50" viewBox="0 0 18 50"><path d="M5 12 V40 a4 4 0 0 0 8 0 V8 a6 6 0 0 0 -12 0 V42 a8 8 0 0 0 16 0 V14" fill="none" stroke="#9AA3AB" stroke-width="2" stroke-linecap="round"/><path d="M5 12 V40 a4 4 0 0 0 8 0" fill="none" stroke="#E8EDF0" stroke-width=".7"/></svg>`,
    eraser: `<svg width="46" height="22" viewBox="0 0 46 22"><rect x="0" y="0" width="46" height="22" rx="3" fill="#F2A7B5"/><rect x="0" y="0" width="46" height="22" rx="3" fill="url(#rfEr)"/><rect x="26" y="0" width="12" height="22" fill="#3C67B0"/><rect x="2" y="2" width="20" height="3" rx="1.5" fill="#fff" opacity=".45"/><defs><linearGradient id="rfEr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset="1" stop-color="#000" stop-opacity=".12"/></linearGradient></defs></svg>`,
    sharpener: `<svg width="30" height="22" viewBox="0 0 30 22"><defs><linearGradient id="rfMe" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E4E7EA"/><stop offset=".5" stop-color="#9EA4AA"/><stop offset="1" stop-color="#C8CDD1"/></linearGradient></defs><path d="M2 3 H26 L29 7 V19 H2 Z" fill="url(#rfMe)" stroke="#7A8086" stroke-width=".8"/><circle cx="9" cy="12" r="4" fill="#3A3D40"/><circle cx="9" cy="12" r="2" fill="#1C1D1F"/><rect x="15" y="6" width="11" height="3" fill="#6A7076"/><circle cx="21" cy="14" r="1.3" fill="#5A5F64"/><path d="M4 5 H24" stroke="#fff" stroke-width=".8" opacity=".7"/></svg>`,
    curl: "",
    // Frimærke med takket kant og en lille scene i solnedgang
    stamp: `<svg width="40" height="48" viewBox="0 0 40 48"><defs><mask id="rfPerf"><rect width="40" height="48" fill="#fff"/>${[...Array(9)].map((_, i) => `<circle cx="${2 + i * 4.5}" cy="0" r="1.6"/><circle cx="${2 + i * 4.5}" cy="48" r="1.6"/>`).join("")}${[...Array(11)].map((_, i) => `<circle cx="0" cy="${2 + i * 4.4}" r="1.6"/><circle cx="40" cy="${2 + i * 4.4}" r="1.6"/>`).join("")}</mask></defs><g mask="url(#rfPerf)"><rect width="40" height="48" fill="#FBF6E9"/><rect x="4" y="4" width="32" height="34" fill="#F3B04B"/><circle cx="20" cy="30" r="9" fill="#E8542A"/><path d="M4 38 L12 26 L18 31 L26 22 L36 34 V38 Z" fill="#2E3A4A"/><path d="M14 38 V31 Q20 26 26 31 V38" fill="#FF6A13" stroke="#16120F" stroke-width="1"/><text x="20" y="45" font-size="5" text-anchor="middle" font-family="Oswald, sans-serif" fill="#2E3A4A">DANMARK 27</text></g><path d="M-4 12 q6 -4 12 0 t12 0 t12 0 t12 0 M-4 17 q6 -4 12 0 t12 0 t12 0 t12 0" fill="none" stroke="#2A2A2A" stroke-width=".9" opacity=".45"/></svg>`,
    // Gammelt gummistempel, lidt ujævnt i farven
    postmark: `<svg width="62" height="62" viewBox="0 0 62 62"><defs><path id="rfArc" d="M31 31 m-21 0 a21 21 0 1 1 42 0 a21 21 0 1 1 -42 0"/><filter id="rfInk"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -1.6 1.25"/><feComposite in="SourceGraphic" operator="in"/></filter></defs><g filter="url(#rfInk)" fill="none" stroke="#C0392B" opacity=".75"><circle cx="31" cy="31" r="28" stroke-width="2.2"/><circle cx="31" cy="31" r="15" stroke-width="1.4"/><text font-size="7.6" font-family="Oswald, sans-serif" font-weight="700" letter-spacing="1.3" fill="#C0392B" stroke="none"><textPath href="#rfArc" startOffset="2%">ROSKILDE ★ FESTIVAL ★</textPath></text><text x="31" y="29" font-size="7" text-anchor="middle" font-family="Oswald, sans-serif" font-weight="700" fill="#C0392B" stroke="none">RF</text><text x="31" y="37" font-size="6" text-anchor="middle" font-family="Oswald, sans-serif" fill="#C0392B" stroke="none">2027</text></g></svg>`,
  };
  function deco(id) {
    let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const k = ["ring", "clip", "eraser", "curl", "sharpener", "stamp", "postmark", null][h % 8];
    return k ? `<span class="deco ${k}" aria-hidden="true">${DECO[k]}</span>` : "";
  }

  function bandCard(b, i) {
    const mine = myScore(b.id);
    return `<div class="band" data-band="${b.id}">
      <div class="jcard ${tilt(i)}">
        ${deco(b.id)}
        <div class="row-wrap" style="justify-content:space-between">
          <button type="button" class="name" data-act="band" data-id="${b.id}">${esc(b.name)}</button>
          ${S.newIds.includes(b.id) ? `<span class="new">NY</span>` : ""}
        </div>
        <span class="meta">${esc([country(b.country), b.genre].filter(Boolean).join(" · "))}</span>
        ${when(b)}
        <div class="row-wrap">${S.partner ? chip(theirScore(b.id), pName()) : ""}
          <a class="listen" href="${esc(spotify(b))}" target="_blank" rel="noopener">▶ Lyt</a></div>
      </div>
      ${scoreKeys(b.id, mine)}
    </div>`;
  }

  // ---------------------------------------------------------------- faneblad: Bands
  function viewBands() {
    const q = S.q.trim().toLowerCase();
    const filters = [["all", "Alle"], ["unrated", "Ikke scoret"], ["new", "Nye"], ["must", "Mine Must"], ["split", "Uenige"], ["missed", "Missede"]];
    let list = S.bands.filter((b) => !q || (b.name + " " + (b.genre || "") + " " + country(b.country)).toLowerCase().includes(q));
    if (S.filter === "unrated") list = list.filter((b) => !myScore(b.id));
    if (S.filter === "new") list = list.filter((b) => S.newIds.includes(b.id));
    if (S.filter === "must") list = list.filter((b) => myScore(b.id) === 5);
    if (S.filter === "split") list = list.filter((b) => { const a = myScore(b.id), t = theirScore(b.id); return a && t && Math.abs(a - t) >= 2; });
    const rated = S.bands.filter((b) => myScore(b.id)).length;
    if (S.filter === "missed") list = [];
    const more = list.length > S.shown;
    return `
      <div class="lcd"><span class="mid">${rated} AF ${S.bands.length} SCORET</span></div>
      <div class="progress"><div style="width:${S.bands.length ? (100 * rated) / S.bands.length : 0}%"></div></div>
      <input type="search" id="q" placeholder="SØG BAND, GENRE, LAND" value="${esc(S.q)}" autocomplete="off">
      <div class="row-wrap">${filters.map(([k, l]) => `<button type="button" class="key${S.filter === k ? " on" : ""}" data-act="filter" data-v="${k}">${l}${k === "new" && S.newIds.length ? ` (${S.newIds.length})` : ""}</button>`).join("")}</div>
      ${S.filter === "new" && S.newIds.length ? `<button type="button" class="ghost" data-act="seen">Markér alle som set</button>` : ""}
      ${!S.bands.length ? `<div class="empty">Ingen bands for ${year()} endnu.<br>Lineup hentes fra roskilde-festival.dk.<br><br>Tryk "Hent opdateringer" under Festival.</div>` : ""}
      ${S.filter === "missed" ? viewMissed() : S.bands.length && !list.length ? `<div class="empty">Ingen bands her.</div>` : ""}
      ${list.slice(0, S.shown).map(bandCard).join("")}
      ${more ? `<button type="button" class="key wide" data-act="more">Vis flere (${list.length - S.shown})</button>` : ""}`;
  }

  // ---------------------------------------------------------------- Missede bands
  // Claude gennemgår bands med Skidt, Måske eller uden score, læser live-anmeldelser og omtale
  // og foreslår 3, du bør lytte til igen. Søgningen sker kun, når du trykker på knappen.
  const MISSED_KEEP_H = 12; // så længe vises sidste svar igen i stedet for en ny (betalt) søgning
  function missedOpen() {
    const m = S.missed;
    return !!(m && m.recs && m.recs.some((r) => !r.decision) && Date.now() - Date.parse(m.at) < MISSED_KEEP_H * 3600e3);
  }
  async function findMissed() {
    if (S.missedBusy) return;
    if (!navigator.onLine) { S.missedErr = "Kræver net. Søgningen læser anmeldelser på nettet."; render(); return; }
    S.missedBusy = true; S.missedErr = null; render();
    try {
      const { data, error } = await sb.functions.invoke("rf-missed", { body: { year: year() } });
      if (error) {
        let why = error.message || String(error);
        try { const b = await error.context.clone().json(); why = b.error || b.message || why; } catch (_) { /* */ }
        throw new Error(why);
      }
      if (!data || typeof data !== "object" || !Array.isArray(data.recommendations)) {
        // Fx Supabases "Hello"-skabelon i stedet for rf-missed, eller en fejl uden tekst.
        throw new Error("Uventet svar fra funktionen rf-missed: " + JSON.stringify(data).slice(0, 160));
      }
      if (!data.recommendations.length && data.message) { S.missedErr = data.message; S.missed = null; }
      else S.missed = { at: data.at || new Date().toISOString(), recs: data.recommendations, considered: data.considered };
      store.set(missedKey(), S.missed);
    } catch (e) {
      S.missedErr = "Søgningen fejlede: " + (e.message || e);
    } finally { S.missedBusy = false; render(); }
  }
  function decideMissed(id, decision) {
    const r = S.missed && S.missed.recs.find((x) => x.band_id === id);
    if (!r || r.decision) return;
    r.decision = decision; store.set(missedKey(), S.missed);
    queue({ t: "rf_second_chance", k: "up", on: "user_id,band_id", row: { user_id: S.user.id, band_id: id, decision, decided_at: new Date().toISOString() } });
  }
  function viewMissed() {
    const btn = (l) => `<button type="button" class="key wide" data-act="findmissed"${S.missedBusy ? " disabled" : ""}>${l}</button>`;
    if (S.missedBusy) return `<div class="empty">Claude læser anmeldelser og sammenligner med din smag …<br>Det tager typisk 1–2 minutter.</div>`;
    const err = S.missedErr ? `<p class="notice error">${esc(S.missedErr)}</p>` : "";
    const m = S.missed;
    if (!m || !m.recs || !m.recs.length) return err + `<div class="empty">Find bands med Skidt, Måske eller uden score, som du måske har undervurderet.</div>` + btn("Find 3 bands, jeg har misset");
    const at = new Date(m.at).toLocaleString("da-DK", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });
    return err + `<span class="muted">Anbefalet ${at}${m.considered ? ` ud fra ${m.considered} bands` : ""}. Score bandet igen, eller bekræft din score, så anbefales det ikke igen.</span>`
      + m.recs.map((r, i) => {
        const b = bandById(r.band_id); if (!b) return "";
        const cur = myScore(b.id);
        const verdict = r.decision ? `<span class="chip c4">${r.decision === "kept" ? "Bekræftet" : "Scoret igen"} · anbefales ikke igen</span>`
          : cur ? `<span>Du gav ${chip(cur)}. Mener du det?</span><button type="button" class="ghost" data-act="keepmissed" data-id="${b.id}">Ja, behold ${WORD[cur]}</button>`
          : `<span class="muted">Du har ikke scoret det endnu.</span><button type="button" class="ghost" data-act="keepmissed" data-id="${b.id}">Nej tak, anbefal ikke igen</button>`;
        return `${bandCard(b, i)}
          <div class="panel missed">
            <span class="kicker">Derfor</span><span>${esc(r.why)}</span>
            ${r.like && r.like.length ? `<span class="muted">Minder om: ${r.like.map(esc).join(", ")}</span>` : ""}
            ${r.live ? `<span class="kicker">Live</span><span>${esc(r.live)}</span>` : ""}
            ${r.sources && r.sources.length ? `<span class="muted small">${r.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(" · ")}</span>` : ""}
            <div class="row-wrap">${verdict}</div>
          </div>`;
      }).join("") + btn("Find 3 nye");
  }

  function bandSheet(id) {
    const b = bandById(id); if (!b) return;
    openSheet(`
      ${b.image_url ? `<img src="${esc(b.image_url)}" alt="" onerror="this.remove()" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:6px">` : ""}
      <div class="jcard t2">
        <span class="name">${esc(b.name)}</span>
        ${b.info ? `<span style="font-size:14px">${esc(b.info)}</span>` : ""}
        <span class="meta">${esc([country(b.country), b.genre].filter(Boolean).join(" · "))}</span>
        ${when(b)}
      </div>
      ${scoreKeys(b.id, myScore(b.id))}
      ${S.partner ? `<div class="row-wrap">${chip(theirScore(b.id), pName())}</div>` : ""}
      <div class="panel">
        <span class="kicker">Seneste udgivelse</span><span>${esc(b.latest_release || "Ikke hentet endnu")}</span>
        <span class="kicker">Mest spillet lige nu</span><span>${esc(b.top_track || "Ikke hentet endnu")}</span>
      </div>
      <div class="row-wrap">
        <a class="listen" href="${esc(spotify(b))}" target="_blank" rel="noopener">▶ Spotify</a>
        <a class="ghost" href="${esc(youtube(b))}" target="_blank" rel="noopener" style="text-decoration:none">Live på YouTube</a>
        ${b.source_url ? `<a class="ghost" href="${esc(b.source_url)}" target="_blank" rel="noopener" style="text-decoration:none">Festivalens side</a>` : ""}
      </div>
      <button type="button" class="key wide" data-act="close">Luk</button>`);
  }

  // ---------------------------------------------------------------- faneblad: Sammen
  function viewTogether() {
    if (!S.partner) return pairInfo();
    const both = (f) => S.bands.filter((b) => { const a = myScore(b.id), t = theirScore(b.id); return a && t && f(a, t); });
    const pos = both((a, t) => a >= 4 && t >= 4), neg = both((a, t) => a === 2 && t === 2);
    const split = both((a, t) => (a >= 4 && t === 2) || (a === 2 && t >= 4));
    const ds = days();
    const list = (arr) => arr.slice(0, 30).map((b) => `<div class="row-wrap" style="justify-content:space-between"><button type="button" class="ghost" data-act="band" data-id="${b.id}">${esc(b.name)}</button><span class="row-wrap">${chip(myScore(b.id))}${chip(theirScore(b.id), pName())}</span></div>`).join("");
    let html = `
      <div class="lcd"><span class="mid">${pos.length} FÆLLES GERNE/MUST · ${split.length} UENIGE</span></div>
      <h2>I er enige om</h2><div class="panel">${pos.length ? list(pos) : `<span class="muted">Ingen endnu. Score flere bands.</span>`}</div>
      <h2>I er uenige om</h2><div class="panel">${split.length ? list(split) : `<span class="muted">Ingen store uenigheder.</span>`}</div>
      <h2>I gider ingen af jer</h2><div class="panel">${neg.length ? `<span class="muted">${neg.map((b) => esc(b.name)).join(", ")}</span>` : `<span class="muted">Ingen.</span>`}</div>`;
    if (!ds.length) return html + `<div class="empty">Når spilleplanen er ude, foreslår appen her, hvad I skal høre sammen.</div>`;
    const key = currentDay();
    const r = plan(key);
    const tog = r.together.map(bandById).filter(Boolean);
    const rej = dayBands(key).filter((b) => S.rejected.has(b.id));
    html += `<h2>Sammen ${dayLabel(key)}</h2>${dayKeys(key)}
      <div class="panel">${tog.length ? tog.map((b) => `<div class="row-wrap" style="justify-content:space-between">
        <span><b>${esc(b.name)}</b> <span class="muted">${hm(minsOf(Date.parse(b.starts_at)))} · ${esc(b.stage)}${r.tagAlong[b.id] ? ` · ${r.tagAlong[b.id] === S.user.id ? "du går med" : pName() + " går med"}` : ""}</span></span>
        <span class="row-wrap">${chip(myScore(b.id))}${chip(theirScore(b.id), pName())}${r.auto.includes(b.id) ? "" : `<button type="button" class="ghost" data-act="reject" data-id="${b.id}">Nej tak</button>`}</span></div>`).join("")
        : `<span class="muted">Ingen fælles koncerter denne dag.</span>`}</div>
      ${rej.length ? `<div class="panel"><span class="kicker">Sagt nej tak</span>${rej.map((b) => `<div class="row-wrap" style="justify-content:space-between"><span>${esc(b.name)}</span><button type="button" class="ghost" data-act="unreject" data-id="${b.id}">Fortryd</button></div>`).join("")}</div>` : ""}`;
    return html;
  }
  function pairInfo() {
    return `<div class="panel"><span class="kicker">Du er alene i appen</span>
      <span>Giv ${S.code ? `koden <b style="font-family:var(--mono);font-size:24px;color:var(--lcd)">${esc(S.code)}</b>` : "din parkode"} til din partner. Når hun eller han har oprettet en konto og skrevet koden, ser I hinandens scorer og får en fælles plan.</span></div>`;
  }
  function dayKeys(cur) {
    return `<div class="row-wrap">${days().map((d) => `<button type="button" class="key${d === cur ? " on" : ""}" data-act="day" data-v="${d}">${dayLabel(d)}</button>`).join("")}</div>`;
  }

  // ---------------------------------------------------------------- faneblad: Plan
  function viewPlan() {
    const ds = days();
    const sub = `<div class="row-wrap">${[["mine", "Min plan"], ["both", "Begge"], ["rules", "Ankomstregler"]].map(([k, l]) => `<button type="button" class="key${S.planView === k ? " on" : ""}" data-act="planview" data-v="${k}">${l}</button>`).join("")}</div>`;
    if (S.planView === "rules") return sub + viewRules();
    if (!ds.length) return sub + `<div class="empty">Spilleplanen er ikke ude endnu. Indtil da kan du score bands og sætte dine ankomstregler.</div>`;
    const key = currentDay();
    return sub + dayKeys(key) + (S.planView === "both" ? viewBoth(key) : viewMine(key));
  }

  function viewMine(key) {
    const r = plan(key), me = S.user.id, h = r.helpers, mine = r.plans[me];
    const all = dayBands(key), ch = S.choices[me] || {};
    let out = "", prev = null;
    if (!mine.length) out += `<div class="empty">Ingen koncerter i din plan denne dag. Giv nogle bands Måske, Gerne eller Must.</div>`;
    mine.forEach((b, i) => {
      if (prev) out += travelLine(prev, b, h, me);
      out += planItem(b, i, r);
      prev = b;
    });
    const cancelled = all.filter((b) => b.cancelled && myScore(b.id) >= 3);
    const missed = all.filter((b) => !b.cancelled && myScore(b.id) >= 3 && ch[b.id] !== "skip" && !mine.some((x) => x.id === b.id));
    const skipped = all.filter((b) => ch[b.id] === "skip");
    if (cancelled.length) out = `<div class="notice error">Aflyst: ${cancelled.map((b) => esc(b.name)).join(", ")}</div>` + out;
    if (missed.length) out += `<h2>Kommer du ikke til</h2>` + missed.map((b) => `<div class="missed"><span><b>${esc(b.name)}</b><br><span class="muted">${hm(b.s)}–${hm(b.e)} · ${esc(b.stage)} · ${WORD[myScore(b.id)]}</span></span><button type="button" class="ghost" data-act="take" data-id="${b.id}">Tag den</button></div>`).join("");
    if (skipped.length) out += `<h2>Sprunget over</h2>` + skipped.map((b) => `<div class="missed"><span>${esc(b.name)}</span><button type="button" class="ghost" data-act="unchoose" data-id="${b.id}">Fortryd</button></div>`).join("");
    return out;
  }
  function travelLine(a, b, h, p) {
    const w = h.walk(a.stage, b.stage), early = h.early(b, p);
    if (h.feasible(a, b, p)) {
      const lv = b.s - early - w;
      return `<div class="travel">${w ? `Gå senest ${hm(lv)} · ${w} min til ${esc(b.stage)}` : `Bliv ved ${esc(b.stage)}`}${early ? ` · vær der ${early} min før` : ""}</div>`;
    }
    return `<div class="travel" style="color:var(--must)">Gå fra ${esc(a.name)} kl. ${hm(h.leaveAt(a, b, p))} (før slut) · ${w} min til ${esc(b.stage)}</div>`;
  }
  function planItem(b, i, r) {
    const me = S.user.id, tog = r.together.includes(b.id), ch = (S.choices[me] || {})[b.id];
    if (b.isEvent) {
      const own = b.owner === me;
      return `<div class="item"><div class="jcard ${tilt(i)}" style="background:#D8D0BC">
        <div class="top"><span class="name">${esc(b.name)}</span>${tog ? `<span class="chip together">Med ${esc(own ? pName() : mName())}</span>` : ""}</div>
        <span class="when">${hm(b.s)}–${hm(b.e)} · ${esc(b.stage)} · privat aftale${own ? "" : ` fra ${esc(pName())}`}</span>
        ${own ? `<button type="button" class="ghost" style="color:var(--ink);border-color:#8F847A" data-act="delevent" data-id="${b.id}">Slet aftale</button>` : ""}</div></div>`;
    }
    const tag = r.tagAlong[b.id];
    return `<div class="item"><div class="jcard ${tilt(i)}">
      <div class="top"><button type="button" class="name" data-act="band" data-id="${b.id}">${esc(b.name)}</button>${chip(myScore(b.id))}</div>
      <span class="when">${hm(b.s)}–${hm(b.e)} · ${esc(b.stage)}</span>
      <div class="row-wrap">${S.partner ? (tog ? `<span class="chip together">Sammen</span>${chip(theirScore(b.id), pName())}${tag ? `<span class="muted small">${tag === me ? "Du går med" : pName() + " går med"}</span>` : ""}` : `<span class="chip alone">Alene</span>`) : ""}
        ${ch === "take" ? `<button type="button" class="ghost" style="color:var(--ink);border-color:#8F847A" data-act="unchoose" data-id="${b.id}">Fjern låsning</button>`
          : `<button type="button" class="ghost" style="color:var(--ink);border-color:#8F847A" data-act="skip" data-id="${b.id}">Spring over</button>`}</div>
    </div></div>`;
  }

  function viewBoth(key) {
    const r = plan(key), me = S.user.id, h = r.helpers;
    const cols = [[me, mName(), "var(--me)"]].concat(S.partner ? [[S.partner.user_id, pName(), "var(--partner)"]] : []);
    const items = cols.flatMap(([p]) => r.plans[p]);
    if (!items.length) return `<div class="empty">Ingen planer denne dag endnu.</div>`;
    const start = Math.floor((Math.min(...items.map((b) => b.s - h.early(b, me))) - 30) / 60) * 60;
    const end = Math.ceil(Math.max(...items.map((b) => b.e)) / 60) * 60;
    const k = 1.3, W = 100 / cols.length;
    let hours = "";
    for (let t = start; t <= end; t += 60) hours += `<div class="hour" style="top:${(t - start) * k}px">${hm(t)}</div>`;
    let blocks = "";
    cols.forEach(([p], ci) => r.plans[p].forEach((b, i, pl) => {
      const sc = b.isEvent ? 0 : (S.ratings[p] || {})[b.id], pre = h.early(b, p), tog = r.together.includes(b.id);
      const nx = pl[i + 1], stop = nx && !h.feasible(b, nx, p) ? h.leaveAt(b, nx, p) : b.e; // går tidligt
      const bg = b.isEvent ? "var(--cream)" : `var(--${["", "", "skidt", "maaske", "gerne", "must"][sc] || "cream"})`;
      blocks += `<div class="block" style="top:${(b.s - pre - start) * k}px;height:${(stop - b.s + pre) * k}px;left:calc(40px + (100% - 40px) * ${(ci * W) / 100} + 2px);width:calc((100% - 40px) * ${W / 100} - 4px);background:${bg};${tog ? "outline:2px solid var(--text);" : ""}">
        ${pre ? `<div class="pre" style="height:${pre * k}px">${pre} min før</div>` : ""}
        <div class="main"><b>${esc(b.name)}</b><span>${hm(b.s)} ${esc(b.stage)}${tog ? " · SAMMEN" : ""}${stop < b.e ? " · gå " + hm(stop) : ""}</span></div></div>`;
    }));
    return `<div class="row-wrap">${cols.map(([, n, c]) => `<span class="chip" style="background:${c};color:#16120F">${esc(n)}</span>`).join("")}<span class="muted small">Hvid kant = sammen</span></div>
      <div class="timeline" style="height:${(end - start) * k + 10}px">${hours}${blocks}</div>`;
  }

  const RULE_STEPS = [0, 5, 10, 15, 20, 30, 45, 60, 90];
  function viewRules() {
    const c = ctx(), me = S.user.id;
    return `<div class="panel"><span class="muted">Hvor mange minutter før start vil du være ved scenen? Tryk for at skifte. Gælder kun dig.</span>
      <div class="rules"><span></span>${[3, 4, 5].map((s) => `<span class="chip c${s}" style="text-align:center">${WORD[s]}</span>`).join("")}
      ${STAGES.names.map((st) => `<span style="font-family:var(--label);letter-spacing:1px">${esc(st.toUpperCase())}</span>` +
        [3, 4, 5].map((s) => `<button type="button" class="key" data-act="rule" data-stage="${esc(st)}" data-v="${s}">${c.rules[me][st][s]} min</button>`).join("")).join("")}
      </div></div>`;
  }

  // ---------------------------------------------------------------- faneblad: Festival
  function viewFestival() {
    const ds = days(), t0 = now(), key = currentDay();
    let out = "";
    if (key) {
      const r = plan(key), me = S.user.id, h = r.helpers, mine = r.plans[me];
      const t = dayKey(t0) === key ? minsOf(t0) : null;
      if (t != null) {
        const cur = mine.find((b) => b.s - h.early(b, me) <= t && t < b.e);
        const next = mine.find((b) => b.s > t && b !== cur);
        const last = [...mine].reverse().find((b) => b.e <= t);
        const here = store.get("rf-here", null) || (cur || last || {}).stage || "Orange";
        out += `<div class="lcd"><span class="mid">NU ${hm(t)}</span>
          <span class="big">${cur ? esc(cur.name) : "PAUSE"}</span>
          <span class="mid">${cur ? `${esc(cur.stage)} til ${hm(cur.e)}` : ""}</span>
          ${next ? `<span class="mid">NÆSTE: ${esc(next.name)} ${hm(next.s)} · GÅ ${hm(next.s - h.early(next, me) - h.walk(here, next.stage))}</span>` : `<span class="mid">INTET MERE I DAG</span>`}</div>`;
        // Check-in, når en planlagt koncert er gået i gang
        const ci = S.checkins[me] || {};
        const started = mine.find((b) => !b.isEvent && b.s <= t && t < b.s + 30 && ci[b.id] === undefined);
        if (started) out += `<div class="banner"><b>Er du ved ${esc(started.name)}?</b><span>Koncerten startede ${hm(started.s)} på ${esc(started.stage)}.</span>
          <div class="row-wrap" style="margin-top:6px"><button type="button" class="key" data-act="checkin" data-id="${started.id}" data-v="1">Jeg er her</button><button type="button" class="key" data-act="checkin" data-id="${started.id}" data-v="0">Ikke her</button></div></div>`;
        const tog = cur && r.together.includes(cur.id) && S.partner && !cur.isEvent;
        if (tog) out += `<div class="row-wrap">${chip(myScore(cur.id))}${chip(theirScore(cur.id), pName())}</div>`;
        const alts = PL.alternatives(r.ctx, me, dayBands(key), cur, here, t);
        out += `<div class="panel"><span class="kicker">Dårlig koncert? Bedste alternativ herfra</span>
          <label class="field">Jeg er ved<select id="here">${STAGES.names.map((s) => `<option${s === here ? " selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
          ${alts.length ? alts.map((a) => `<div class="row-wrap" style="justify-content:space-between"><span><b>${esc(a.band.name)}</b><br><span class="muted">${esc(a.band.stage)} · ${a.walk} min væk · du når ${a.caught} min</span></span>${chip(myScore(a.band.id))}</div>`).join("") : `<span class="muted">Intet bedre at nå lige nu.</span>`}</div>`;
      }
    }
    out += `<h2>Private aftaler</h2>${ds.length ? dayKeys(key) : ""}`;
    const evs = S.events.filter((e) => !key || dayKey(Date.parse(e.starts_at)) === key).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    out += `<div class="panel">${evs.length ? evs.map((e) => `<div class="row-wrap" style="justify-content:space-between"><span><b>${esc(e.title)}</b><br><span class="muted">${dayLabel(dayKey(Date.parse(e.starts_at)))} ${hm(minsOf(Date.parse(e.starts_at)))}–${hm(minsOf(Date.parse(e.ends_at)))} · ${esc(e.place || "Ukendt sted")}${e.with_partner ? " · med " + esc(e.owner_id === S.user.id ? pName() : mName()) : ""}</span></span>${e.owner_id === S.user.id ? `<button type="button" class="ghost" data-act="delevent" data-id="${e.id}">Slet</button>` : ""}</div>`).join("") : `<span class="muted">Ingen aftaler${key ? " denne dag" : ""}.</span>`}
      <button type="button" class="key" data-act="addevent">+ Tilføj privat aftale</button></div>`;
    // Efter festivalen: hvad var I til
    const ci = S.checkins[S.user.id] || {};
    const been = S.bands.filter((b) => ci[b.id] === true);
    if (been.length) out += `<h2>Du har været til ${been.length}</h2><div class="panel">${been.map((b) => `<div class="row-wrap" style="justify-content:space-between"><span>${esc(b.name)}</span><a class="listen" href="${esc(spotify(b))}" target="_blank" rel="noopener">▶ Lyt</a></div>`).join("")}
      <span class="muted small">Spotify-playliste med top 3 pr. band kommer, når Spotify-login er sat op.</span></div>`;
    out += `<div class="panel"><span class="kicker">Opdateringer</span>
      <span class="muted">${S.syncedAt ? `Sidst hentet ${new Date(S.syncedAt).toLocaleString("da-DK", { timeZone: TZ, dateStyle: "short", timeStyle: "short" })}.` : "Ikke hentet endnu."} Appen virker uden net; tryk her, når du har dækning, for at få aflysninger og ændringer.</span>
      ${S.lineupLog ? `<span class="muted small">Festivalens program tjekket ${new Date(S.lineupLog.ran_at || Date.now()).toLocaleString("da-DK", { timeZone: TZ, dateStyle: "short", timeStyle: "short" })}: ${S.lineupLog.ok ? `${S.lineupLog.bands} navne` : "fejl – " + esc(S.lineupLog.message || "")}</span>` : `<span class="muted small">Festivalens program er ikke tjekket endnu.</span>`}
      ${S.lineupMsg ? `<span class="notice ${/^Fejl|Uventet/.test(S.lineupMsg) ? "error" : "ok"}" style="font-size:13px">${esc(S.lineupMsg)}</span>` : ""}
      <button type="button" class="key primary wide" data-act="refresh">Hent opdateringer</button>
      ${"Notification" in window && Notification.permission !== "granted" ? `<button type="button" class="key wide" data-act="notif">Slå påmindelser til</button><span class="muted small">Påmindelser virker, mens appen er åben (på iPhone: føj appen til hjemmeskærmen først).</span>` : ""}
    </div>`;
    return out;
  }

  function eventSheet() {
    const ds = days(), key = currentDay() || dayKey(now());
    const opts = (ds.length ? ds : [key]).map((d) => `<option value="${d}"${d === key ? " selected" : ""}>${dayLabel(d)}</option>`).join("");
    openSheet(`<h2>Privat aftale</h2>
      <form id="event-form" class="panel">
        <label class="field">Hvad (maks 24 tegn)<input name="title" type="text" maxlength="24" required placeholder="BURGER MED ALMA"></label>
        <label class="field">Hvor<input name="place" type="text" maxlength="24" list="stage-list" placeholder="DIXIE BURGER"></label>
        <datalist id="stage-list">${STAGES.names.map((s) => `<option value="${esc(s)}">`).join("")}</datalist>
        <label class="field">Dag<select name="day">${opts}</select></label>
        <div class="row-wrap"><label class="field grow">Fra<input name="from" type="time" required value="18:00"></label><label class="field grow">Til<input name="to" type="time" required value="19:00"></label></div>
        ${S.partner ? `<label class="row-wrap"><input name="with" type="checkbox" checked style="width:22px;height:22px"> Med ${esc(pName())}</label>` : ""}
        <span class="muted small">Planlægges som en fast aftale: du er der fra start til slut. Ukendte steder regnes som 10 min at gå.</span>
        <button type="submit" class="key primary wide">Gem</button>
        <button type="button" class="key wide" data-act="close">Annullér</button>
      </form>`);
    $("#event-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target), d = f.get("day");
      const s = festTs(d, f.get("from")); let en = festTs(d, f.get("to"));
      if (en <= s) { toast("Sluttid skal være efter starttid.", true); return; }
      write({ t: "rf_events", k: "up", on: "id", row: {
        id: uuid(), owner_id: S.user.id, couple_id: S.me.couple_id, title: String(f.get("title")).trim().slice(0, 24),
        place: String(f.get("place") || "").trim().slice(0, 24) || null, starts_at: new Date(s).toISOString(), ends_at: new Date(en).toISOString(),
        with_partner: !!f.get("with"),
      } });
      S.day = d; closeSheet(); render();
    });
  }

  // ---------------------------------------------------------------- konto
  function accountSheet() {
    openSheet(`<h2>Konto</h2>
      <div class="panel"><span>Logget ind som <b>${esc(mName())}</b> <span class="muted">(${esc(S.user.email)})</span></span>
        ${S.partner ? `<span>Parret med <b style="color:var(--partner)">${esc(pName())}</b></span>` : pairInfo()}
        ${S.code && S.partner ? `<span class="muted small">Parkode: ${esc(S.code)}</span>` : ""}</div>
      <div class="panel"><span class="kicker">Data på telefonen</span>
        <span class="muted small">${store.get(queueKey(), []).length} ændringer venter på at blive sendt.</span>
        <button type="button" class="key" data-act="resetcache">Hent alt forfra</button></div>
      <span class="muted small">App-version ${VERSION}</span>
      <button type="button" class="key wide" data-act="logout">Log ud</button>
      <button type="button" class="key wide" data-act="close">Luk</button>`);
  }

  // ---------------------------------------------------------------- par-skærm
  function viewPairing() {
    $("#side-label").textContent = "SIDE A · VELKOMMEN";
    $("#nav").hidden = true;
    $("#main").innerHTML = `
      <div class="panel"><span class="kicker">Først: hvem er du?</span>
        <label class="field">Dit navn i appen<input id="pname" type="text" maxlength="30" placeholder="PETER"></label></div>
      <div class="panel"><span class="kicker">Første af jer</span>
        <span class="muted">Opret jeres par og få en kode, som du giver til din partner.</span>
        <button type="button" class="key primary wide" data-act="create">Opret par</button></div>
      <div class="panel"><span class="kicker">Har du fået en kode?</span>
        <label class="field">Parkode<input id="pcode" type="text" maxlength="6" autocapitalize="characters" placeholder="ABC123"></label>
        <button type="button" class="key wide" data-act="join">Bliv en del af parret</button></div>
      <p id="pair-msg" class="notice error" hidden></p>
      <button type="button" class="ghost" data-act="logout">Log ud</button>`;
  }
  async function pair(kind) {
    const name = $("#pname").value.trim(), msg = $("#pair-msg");
    msg.hidden = true;
    if (!name) { msg.textContent = "Skriv dit navn."; msg.hidden = false; return; }
    const res = kind === "create" ? await sb.rpc("rf_create_couple", { p_name: name })
      : await sb.rpc("rf_join_couple", { p_code: $("#pcode").value.trim().toUpperCase(), p_name: name });
    if (res.error) { msg.textContent = res.error.message; msg.hidden = false; return; }
    await enterApp();
  }

  // ---------------------------------------------------------------- render
  const TABS = [
    ["bands", "◀◀", "Bands", "SIDE A · BANDS"], ["together", "▶", "Sammen", "SIDE A · SAMMEN"],
    ["plan", "▶▶", "Plan", "SIDE B · PLAN"], ["festival", "●", "Festival", "SIDE B · FESTIVAL"],
  ];
  function render() {
    if (!S.me) return;
    const tab = TABS.find((t) => t[0] === S.tab) || TABS[0];
    $("#side-label").textContent = tab[3];
    $("#account-btn").textContent = (mName() + (S.partner ? " + " + pName() : "")).toUpperCase();
    const nav = $("#nav"); nav.hidden = false;
    nav.innerHTML = TABS.map(([k, sym, l]) => `<button type="button" class="key${S.tab === k ? " on" : ""}" data-act="tab" data-v="${k}"><span class="sym">${sym}</span>${l}${k === "bands" && unrated() ? `<span class="badge">${unrated()}</span>` : ""}</button>`).join("");
    const y = window.scrollY, active = document.activeElement && document.activeElement.id;
    const main = $("#main");
    main.innerHTML = { bands: viewBands, together: viewTogether, plan: viewPlan, festival: viewFestival }[tab[0]]();
    if (active === "q") { const q = $("#q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
    window.scrollTo(0, y);
    syncLabel();
  }
  function syncLabel() {
    const el = $("#sync-label"); if (!el) return;
    const n = S.user ? store.get(queueKey(), []).length : 0;
    $("#cassette").classList.toggle("syncing", S.syncing);
    const at = S.syncedAt ? new Date(S.syncedAt).toLocaleTimeString("da-DK", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "–";
    el.textContent = (S.syncing ? "Henter…" : S.online ? `Synk ${at}` : `Offline · data fra ${at}`) + (n ? ` · ${n} venter` : "");
  }
  function toast(text, bad) {
    const n = document.createElement("p");
    n.className = "notice " + (bad ? "error" : "ok"); n.textContent = text;
    n.style.cssText = "position:fixed;left:14px;right:14px;bottom:96px;z-index:20;max-width:492px;margin:0 auto";
    document.body.appendChild(n); setTimeout(() => n.remove(), 4000);
  }
  function openSheet(html) { $("#sheet-body").innerHTML = html; $("#sheet").hidden = false; }
  function closeSheet() { $("#sheet").hidden = true; $("#sheet-body").innerHTML = ""; }

  // ---------------------------------------------------------------- handlinger
  async function act(el) {
    const a = el.dataset.act, id = el.dataset.id, v = el.dataset.v, me = S.user && S.user.id;
    switch (a) {
      case "tab": S.tab = v; store.set("rf-tab", v); S.shown = 40; render(); window.scrollTo(0, 0); break;
      case "filter": S.filter = v; S.shown = 40; if (v === "missed") { S.missedErr = null; if (!missedOpen()) { findMissed(); break; } } render(); break;
      case "findmissed": findMissed(); break;
      case "keepmissed": decideMissed(id, "kept"); render(); break;
      case "more": S.shown += 40; render(); break;
      case "seen": markSeen(); break;
      case "score": {
        const val = +v, cur = myScore(id);
        const rescored = S.missed && S.missed.recs && S.missed.recs.some((r) => r.band_id === id && !r.decision);
        if (rescored) decideMissed(id, "rescored");
        if (cur === val) write({ t: "rf_ratings", k: "del", match: { user_id: me, band_id: id } });
        else write({ t: "rf_ratings", k: "up", on: "user_id,band_id", row: { user_id: me, band_id: id, score: val, updated_at: new Date().toISOString() } });
        // Opdater tasterne på stedet (uden at hoppe i listen)
        document.querySelectorAll(`.scorekeys .key[data-id="${id}"]`).forEach((k) => { const on = myScore(id) === +k.dataset.v; k.classList.toggle("on", on); k.setAttribute("aria-pressed", on); });
        const lcd = $("#main .lcd .mid");
        const badge = $('#nav [data-v="bands"] .badge'), n = unrated();
        if (badge && n) badge.textContent = n; else if (badge) badge.remove(); else if (n) $('#nav [data-v="bands"]').insertAdjacentHTML("beforeend", `<span class="badge">${n}</span>`);
        if (rescored && S.filter === "missed") { render(); break; }
        if (lcd && S.tab === "bands") lcd.textContent = `${S.bands.filter((b) => myScore(b.id)).length} AF ${S.bands.length} SCORET`;
        break;
      }
      case "band": bandSheet(id); break;
      case "close": closeSheet(); render(); break;
      case "day": S.day = v; render(); break;
      case "planview": S.planView = v; render(); break;
      case "skip": write({ t: "rf_plan_choices", k: "up", on: "user_id,band_id", row: { user_id: me, band_id: id, choice: "skip" } }); render(); break;
      case "take": write({ t: "rf_plan_choices", k: "up", on: "user_id,band_id", row: { user_id: me, band_id: id, choice: "take" } }); render(); break;
      case "unchoose": write({ t: "rf_plan_choices", k: "del", match: { user_id: me, band_id: id } }); render(); break;
      case "reject": write({ t: "rf_rejected", k: "up", on: "couple_id,band_id", row: { couple_id: S.me.couple_id, band_id: id } }); render(); break;
      case "unreject": write({ t: "rf_rejected", k: "del", match: { couple_id: S.me.couple_id, band_id: id } }); render(); break;
      case "rule": {
        const st = el.dataset.stage, cur = ctx().rules[me][st][v];
        const nx = RULE_STEPS[(RULE_STEPS.indexOf(cur) + 1) % RULE_STEPS.length] ?? 0;
        write({ t: "rf_rules", k: "up", on: "user_id,stage,score", row: { user_id: me, stage: st, score: +v, minutes: nx } });
        el.textContent = nx + " min"; break;
      }
      case "checkin": write({ t: "rf_checkins", k: "up", on: "user_id,band_id", row: { user_id: me, band_id: id, checked_in: v === "1", at: new Date().toISOString() } }); render(); break;
      case "addevent": eventSheet(); break;
      case "delevent": write({ t: "rf_events", k: "del", match: { id }, row: { id } }); render(); break;
      case "refresh": { await checkLineup(true); const r = await fetchAll(); bump(); render(); if (r !== "ok") toast("Ingen forbindelse. Du ser de gemte data.", true); break; }
      case "notif": if ("Notification" in window) { await Notification.requestPermission(); render(); } break;
      case "resetcache": store.del(cacheKey()); closeSheet(); await enterApp(); break;
      case "logout": closeSheet(); await sb.auth.signOut(); break;
      case "create": case "join": await pair(a); break;
    }
  }

  // ---------------------------------------------------------------- påmindelser
  async function notify(title, body) {
    try {
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
      if (reg) reg.showNotification(title, { body, icon: "icons/icon-192.png" });
      else new Notification(title, { body });
    } catch { /* ignorer */ }
  }
  function tick() {
    if (!S.me) return;
    const t0 = now(), key = dayKey(t0);
    if (!days().includes(key)) return;
    const r = plan(key), me = S.user.id, h = r.helpers, mine = r.plans[me], t = minsOf(t0);
    const sent = store.get("rf-notified", []);
    mine.forEach((b, i) => {
      const prev = mine[i - 1];
      const leave = prev && !h.feasible(prev, b, me) ? h.leaveAt(prev, b, me) : b.s - h.early(b, me) - h.walk(prev ? prev.stage : b.stage, b.stage);
      const tag = `${b.id}@${leave}`;
      if (t >= leave && t < leave + 5 && !sent.includes(tag)) {
        sent.push(tag);
        notify(`Gå mod ${b.stage} nu`, `${b.name} starter ${hm(b.s)}`);
        toast(`Gå mod ${b.stage} nu: ${b.name} starter ${hm(b.s)}`);
      }
    });
    store.set("rf-notified", sent.slice(-200));
    if (S.tab === "festival" && $("#sheet").hidden) render();
  }

  // Henter lineup fra roskilde-festival.dk via Supabase-funktionen rf-lineup.
  async function checkLineup(force) {
    if (!navigator.onLine) { S.lineupMsg = "Ingen forbindelse til festivalens program."; return null; }
    store.set("rf-lineup-check", Date.now());
    S.syncing = true; syncLabel();
    try {
      const { data, error } = await sb.functions.invoke("rf-lineup", { body: { year: year(), force } });
      if (error) {
        let why = error.message || String(error);
        const st = error.context && error.context.status;
        try { const b = await error.context.clone().json(); why = b.error || b.message || b.msg || why; } catch (_) {
          try { why = (await error.context.text()).slice(0, 200) || why; } catch (__) { /* */ }
        }
        if (st) why += ` (svar ${st})`;
        S.lineupMsg = "Fejl: " + why;
        console.warn("Lineup", why); if (force) toast("Kunne ikke hente lineup: " + why, true); return null;
      }
      S.lineupMsg = data && data.skipped ? "Tjekket for lidt siden." : data && data.ok ? `Svar: ${data.bands} navne, ${data.details} kunstnersider, ${data.genres || 0} genrer fundet.` : "Uventet svar: " + JSON.stringify(data).slice(0, 200);
      if (force && data && data.skipped) toast("Festivalens program blev tjekket for under et minut siden.");
      if (force && data && data.ok && !(data.added || []).length) toast(`Festivalens program tjekket: ${data.bands} navne.`);
      if (data && data.added && data.added.length) toast(`${data.added.length} nye navne: ${data.added.slice(0, 4).join(", ")}${data.added.length > 4 ? " …" : ""}`);
      return data;
    } catch (e) { S.lineupMsg = "Fejl: " + (e.message || e); return null; } finally { S.syncing = false; syncLabel(); }
  }

  // ---------------------------------------------------------------- opstart og login
  async function enterApp() {
    $("#auth-view").hidden = true; $("#app-view").hidden = false;
    bump();
    const cached = loadCache();
    S.missed = store.get(missedKey(), null);
    if (cached && S.me) render();
    else { $("#main").innerHTML = `<div class="empty">Henter…</div>`; $("#nav").hidden = true; }
    const r = await fetchAll();
    bump();
    if (r === "nocouple") return viewPairing();
    if (!S.me) { $("#main").innerHTML = `<div class="empty">Ingen forbindelse, og intet gemt på telefonen endnu. Prøv igen, når du har net.</div><button type="button" class="key wide" data-act="refresh">Prøv igen</button>`; return; }
    S.started = true;
    render();
    // Spørg festivalens hjemmeside om nye navne og datoer (højst hvert 20. minut).
    if (r === "ok" && Date.now() - store.get("rf-lineup-check", 0) > 20 * 60e3) {
      const res = await checkLineup(false);
      if (res && res.ok && !res.skipped) { await fetchAll(); bump(); render(); }
    }
  }
  function showAuth() {
    S.user = null; S.me = null; S.partner = null; S.started = false; S.missed = null; S.missedErr = null;
    $("#app-view").hidden = true; $("#auth-view").hidden = false; closeSheet();
  }
  function translateAuthError(m) {
    if (/Invalid login/i.test(m)) return "Forkert e-mail eller adgangskode.";
    if (/already registered/i.test(m)) return "Der findes allerede en konto med den e-mail. Log ind i stedet.";
    if (/Email not confirmed/i.test(m)) return "Bekræft din e-mail først (se din indbakke).";
    if (/Password should/i.test(m)) return "Adgangskoden skal være mindst 8 tegn.";
    if (/Signups not allowed/i.test(m)) return "Nye konti er slået fra i databasen. Bed Peter oprette din konto i Supabase (Authentication → Users → Add user).";
    if (/fetch|network/i.test(m)) return "Ingen forbindelse.";
    return m;
  }
  let authMode = "signin";
  document.querySelectorAll("#auth-form button[type=submit]").forEach((b) => b.addEventListener("click", () => (authMode = b.dataset.mode)));
  $("#auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), msg = $("#auth-msg");
    msg.hidden = true;
    const creds = { email: String(f.get("email")).trim(), password: String(f.get("password")) };
    const res = authMode === "signup"
      ? await sb.auth.signUp({ ...creds, options: { emailRedirectTo: location.origin + location.pathname } })
      : await sb.auth.signInWithPassword(creds);
    if (res.error) { msg.className = "notice error"; msg.textContent = translateAuthError(res.error.message); msg.hidden = false; return; }
    if (authMode === "signup" && !res.data.session) {
      msg.className = "notice ok"; msg.textContent = "Tjek din e-mail og klik på linket for at bekræfte kontoen. Log derefter ind her."; msg.hidden = false;
    }
  });

  let lastUid = null;
  sb.auth.onAuthStateChange((ev, session) => {
    const u = session && session.user;
    if (!u) { lastUid = null; showAuth(); return; }
    if (u.id === lastUid) { S.user = u; return; }
    lastUid = u.id; S.user = u;
    setTimeout(enterApp, 0); // ikke inde i auth-callbacken
  });

  // Klik, søgning og valg
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (el) { e.preventDefault(); act(el); return; }
    if (e.target.id === "sheet") { closeSheet(); render(); }
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "q") { S.q = e.target.value; S.shown = 40; render(); }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "here") { store.set("rf-here", e.target.value); render(); }
  });
  $("#account-btn").addEventListener("click", accountSheet);
  window.addEventListener("online", () => { S.online = true; flush(); });
  window.addEventListener("offline", () => { S.online = false; syncLabel(); });
  setInterval(tick, 60e3);
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});

  // Til test i konsollen
  window.RF_APP = { S, plan, dayKey, minsOf, festTs };
})();
