// Supabase Edge Function "rf-lineup": henter Roskilde Festivals program og gemmer det i rf_bands.
// Appen kalder den, når den åbnes, og når man trykker "Hent opdateringer".
// Den bruger projektets egen service-nøgle (findes automatisk i funktionen) – ingen nøgler i koden.
import { createClient } from "npm:@supabase/supabase-js@2";

const BASE = "https://www.roskilde-festival.dk";
const LIST = BASE + "/program";
const MIN_GAP_MIN = 20;          // højst én hentning pr. 20 min (med "force": 1 min)
const UA = "Mozilla/5.0 (RoskildePlanner; privat planlægningsapp for to personer)";
const WEEKDAYS = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 };
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// ---------- tolkning af festivalens sider (Next.js lægger data i __NEXT_DATA__) ----------
export function nextData(html) {
  const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  return m ? JSON.parse(m[1]) : null;
}
export const stageName = (s) => (s || "").replace(/^[,\s]+/, "").replace(/\s+(Scene|Stage)$/i, "").trim() || null;
const slugOf = (url) => (url || "").split("/").filter(Boolean).pop();

// Ugedag → dato i festivalens sidste uge (musikdagene ligger sidst).
export function dateForWeekday(name, year) {
  const wd = WEEKDAYS[name];
  if (wd == null) return null;
  // Festivalen slutter den første lørdag i juli (eller sidste lørdag i juni, hvis 1/7 er søndag).
  const d = new Date(Date.UTC(year, 6, 1));
  while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1);
  if (d.getUTCDate() > 6) d.setUTCDate(d.getUTCDate() - 7);
  while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function parseList(html, year) {
  const d = nextData(html);
  const mod = d && (d.props.pageProps.modules || []).find((m) => m.data && Array.isArray(m.data.items));
  if (!mod) return [];
  return mod.data.items.filter((it) => it.headline && it.url).map((it) => ({
    year, slug: slugOf(it.url), name: it.headline.trim(), country: it.superscript || null,
    stage: stageName(it.text), play_date: dateForWeekday((it.filterIds || [])[0], year),
    info: it.subheader || null, image_url: it.image && it.image.url || null, source_url: BASE + it.url,
    site_new: !!it.newInLineup,
  }));
}

// Dansk tid "2027-07-01" + "21:30" → ISO med korrekt sommertid.
function cphIso(date, hhmm) {
  const [y, mo, d] = date.split("-").map(Number), [h, mi] = hhmm.split(":").map(Number);
  let t = Date.UTC(y, mo - 1, d, h, mi);
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  for (let i = 0; i < 2; i++) {
    const p = {}; f.formatToParts(new Date(t)).forEach((x) => (p[x.type] = x.value));
    t = Date.UTC(y, mo - 1, d, h, mi) - (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t);
  }
  return new Date(t).toISOString();
}

export function parseDetail(html) {
  const d = nextData(html);
  if (!d) return null;
  const mods = d.props.pageProps.modules || [];
  const hero = (mods.find((m) => m.name === "ArticleHero") || {}).data || {};
  const out = {};
  const ap = (hero.appearences || [])[0];
  if (ap) {
    if (ap.startDate) out.play_date = ap.startDate.slice(0, 10);
    if (ap.stage) out.stage = stageName(ap.stage);
    const st = (ap.startTime || "").slice(11, 16), et = (ap.endTime || "").slice(11, 16);
    const real = (x) => x && !(x === "00:00" && /^0001/.test(ap.startTime));
    if (out.play_date && real(st)) {
      out.starts_at = cphIso(out.play_date, st);
      if (real(et)) {
        let ed = ap.endDate && ap.endDate.slice(0, 10) >= out.play_date ? ap.endDate.slice(0, 10) : out.play_date;
        let e = cphIso(ed, et);
        if (e <= out.starts_at) { const n = new Date(ed + "T12:00:00Z"); n.setUTCDate(n.getUTCDate() + 1); e = cphIso(n.toISOString().slice(0, 10), et); }
        out.ends_at = e;
      }
    }
    if ((ap.labels || []).some((l) => /aflyst|cancel/i.test(JSON.stringify(l)))) out.cancelled = true;
  }
  const links = ((mods.find((m) => m.name === "SoMeLinks") || {}).data || {}).items || [];
  const sp = links.find((l) => /open\.spotify\.com\/artist\//.test(l.url || ""));
  const embed = ((mods.find((m) => m.name === "Spotify") || {}).data || {}).spotifyEmbedCode || "";
  const em = /open\.spotify\.com\/embed\/artist\/([A-Za-z0-9]+)/.exec(embed);
  if (sp) out.spotify_url = sp.url.split("?")[0];
  else if (em) out.spotify_url = "https://open.spotify.com/artist/" + em[1];
  const yt = links.find((l) => /youtube\.com|youtu\.be/.test(l.url || ""));
  if (yt) out.youtube_url = yt.url;
  return out;
}

// ---------- selve funktionen ----------
async function get(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "da" } });
  if (!r.ok) throw new Error(`${r.status} fra ${url}`);
  return r.text();
}

async function handler(req) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  // Kun brugere, der er logget ind i appen.
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await admin.auth.getUser(token);
  if (!u || !u.user) return json({ error: "Log ind først" }, 401);

  const body = await req.json().catch(() => ({}));
  const year = Number(body.year) || new Date().getUTCFullYear();
  // Kun vellykkede hentninger tæller; en fejl må gerne prøves igen med det samme.
  const { data: last } = await admin.from("rf_import_log").select("ran_at").eq("ok", true).order("ran_at", { ascending: false }).limit(1).maybeSingle();
  const gap = (body.force ? 1 : MIN_GAP_MIN) * 60e3;
  if (last && Date.now() - Date.parse(last.ran_at) < gap) return json({ skipped: true, last: last.ran_at });

  try {
    const list = parseList(await get(LIST), year);
    if (list.length < 5) throw new Error("Fandt kun " + list.length + " navne – siden ser anderledes ud end ventet");
    const { data: known } = await admin.from("rf_bands").select("slug, starts_at, spotify_url, details_at, cancelled").eq("year", year);
    const bySlug = new Map((known || []).map((b) => [b.slug, b]));
    const now = new Date().toISOString();

    // Kunstnersider: nye navne, navne uden tidspunkt, og ellers højst én gang i døgnet.
    const needs = list.filter((b) => {
      const k = bySlug.get(b.slug);
      return !k || !k.starts_at || !k.details_at || body.force || Date.now() - Date.parse(k.details_at) > 24 * 3600e3;
    });
    const details = new Map();
    for (let i = 0; i < needs.length; i += 6) {
      await Promise.all(needs.slice(i, i + 6).map(async (b) => {
        try { const det = parseDetail(await get(b.source_url)); if (det) details.set(b.slug, det); } catch (_) { /* springes over */ }
      }));
    }

    const rows = list.map(({ site_new, ...b }) => {
      const det = details.get(b.slug) || {};
      const row = { ...b, ...det, cancelled: det.cancelled || false, updated_at: now };
      if (details.has(b.slug)) row.details_at = now;
      for (const k of Object.keys(row)) if (row[k] == null && bySlug.has(b.slug)) delete row[k]; // overskriv ikke med tomt
      return row;
    });
    // Upsert i to hold, så alle rækker i et hold har de samme kolonner.
    const groups = new Map();
    rows.forEach((r) => { const key = Object.keys(r).sort().join(","); groups.set(key, (groups.get(key) || []).concat([r])); });
    for (const g of groups.values()) {
      const { error } = await admin.from("rf_bands").upsert(g, { onConflict: "year,slug" });
      if (error) throw error;
    }
    // Navne, der er forsvundet fra programmet, markeres som aflyst.
    const gone = [...bySlug.keys()].filter((s) => !list.some((b) => b.slug === s) && !bySlug.get(s).cancelled);
    if (gone.length) await admin.from("rf_bands").update({ cancelled: true, updated_at: now }).eq("year", year).in("slug", gone);

    const added = list.filter((b) => !bySlug.has(b.slug)).map((b) => b.name);
    await admin.from("rf_import_log").insert({ ok: true, bands: list.length, message: added.length ? "Nye: " + added.join(", ") : null });
    return json({ ok: true, bands: list.length, added, cancelled: gone, details: details.size });
  } catch (e) {
    await admin.from("rf_import_log").insert({ ok: false, message: String(e.message || e).slice(0, 500) });
    return json({ ok: false, error: String(e.message || e) }, 500);
  }
}

if (typeof Deno !== "undefined") Deno.serve(handler);
