// Supabase Edge Function "rf-missed": "Missede bands".
// Når man trykker på knappen i appen, gennemgår Claude de bands, man har givet Skidt eller Måske (og dem, man ikke har scoret endnu),
// søger efter anmeldelser af deres koncerter og omtale (Soundvenue, GAFFA, Rolling Stone m.fl.),
// sammenligner stilen med de bands, man har givet Gerne eller Must, og anbefaler 3, man bør lytte til igen.
// Bands, man har scoret igen eller bekræftet efter en anbefaling, anbefales ikke igen (rf_second_chance).
//
// Kræver hemmeligheden ANTHROPIC_API_KEY under Edge Functions → Secrets. Ingen nøgler i koden.
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk";

const MODEL = "claude-opus-5-5";
const PICKS = 3;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const WORD = { 2: "Skidt", 3: "Måske", 4: "Gerne", 5: "Must" };
const scoreWord = (s) => WORD[s] || "ikke scoret";

// ---------- prompt og svar (testes i test/missed.test.mjs) ----------
const line = (b) => [b.name, b.country, b.genre, b.info].filter(Boolean).join(" | ");

export function buildPrompt(low, liked) {
  const system = `Du er en musikjournalist med indgående kendskab til live-anmeldelser og musikpresse, især Soundvenue, GAFFA, Rolling Stone, Pitchfork, The Guardian, NME, Politiken og Information. Du hjælper en dansk festivalgænger med at finde bands på Roskilde Festival, som han har givet en lav score eller ikke har scoret endnu, men som han sandsynligvis har undervurderet eller overset. Skriv på dansk, kort og konkret, og tiltal ham med "du".`;
  const user = `Mine bands med lav score eller uden score endnu (id | navn | land | genre | festivalens beskrivelse | min score):
${low.map((b) => `${b.id} | ${line(b)} | ${scoreWord(b.score)}`).join("\n")}

Bands jeg gerne vil høre (navn | land | genre | min score):
${liked.map((b) => `${line({ ...b, info: null })} | ${WORD[b.score]}`).join("\n")}

Gør sådan:
1. Vælg ud fra din viden op til 6 af mine lavt scorede eller uscorede bands, der stilmæssigt ligner de bands, jeg gerne vil høre.
2. Søg på nettet efter anmeldelser af deres koncerter (live) og omtale af deres stil, fx hos Soundvenue, GAFFA, Rolling Stone eller andre musiksteder. Brug få, målrettede søgninger.
3. Vælg de ${PICKS} bands, du mener, jeg bør lytte til igen: dem der både får gode live-anmeldelser og ligner min smag mest.

Slut dit svar med præcis én JSON-blok og intet efter den:
\`\`\`json
{"recommendations": [{"band_id": "<id fra listen>", "why": "<højst 45 ord: hvorfor bandet er noget for mig>", "live": "<én sætning om hvad anmelderne siger om koncerterne, med mediets navn>", "like": ["<op til 3 af mine Gerne/Must-bands, det ligner>"], "sources": [{"title": "<medie og titel>", "url": "<adresse>"}]}]}
\`\`\`
Brug kun band_id fra listen over lavt scorede og uscorede bands. Find du intet om et bands koncerter, så skriv det ærligt i "live".`;
  return { system, user };
}

export function parseAnswer(text, low) {
  const blocks = [...String(text).matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
  const raw = blocks.length ? blocks[blocks.length - 1] : String(text).slice(String(text).indexOf("{"), String(text).lastIndexOf("}") + 1);
  let data;
  try { data = JSON.parse(raw); } catch { return []; }
  const ids = new Set(low.map((b) => b.id));
  const seen = new Set();
  const str = (x, n) => String(x ?? "").trim().slice(0, n);
  return (Array.isArray(data && data.recommendations) ? data.recommendations : [])
    .filter((r) => r && ids.has(r.band_id) && !seen.has(r.band_id) && seen.add(r.band_id))
    .slice(0, PICKS)
    .map((r) => ({
      band_id: r.band_id,
      why: str(r.why, 400),
      live: str(r.live, 300),
      like: (Array.isArray(r.like) ? r.like : []).map((x) => str(x, 60)).filter(Boolean).slice(0, 3),
      sources: (Array.isArray(r.sources) ? r.sources : [])
        .filter((s) => s && /^https?:\/\//.test(String(s.url || "")))
        .slice(0, 4).map((s) => ({ title: str(s.title || s.url, 80), url: str(s.url, 500) })),
    }));
}

// ---------- selve funktionen ----------
async function askClaude(low, liked) {
  const client = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY"), timeout: 140_000, maxRetries: 1 });
  const { system, user } = buildPrompt(low, liked);
  const messages = [{ role: "user", content: user }];
  const req = {
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: "medium" },
    system,
    tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 8 }],
  };
  let msg, container;
  for (let i = 0; i < 4; i++) {
    msg = await client.beta.messages.stream({ ...req, messages, ...(container ? { container } : {}) }).finalMessage();
    if (msg.container && msg.container.id) container = msg.container.id;
    if (msg.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: msg.content });
  }
  if (msg.stop_reason === "refusal") throw new Error("Claude ville ikke svare på denne forespørgsel");
  if (msg.stop_reason === "pause_turn") throw new Error("Søgningen tog for lang tid – prøv igen");
  return msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
}

async function handler(req) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!Deno.env.get("ANTHROPIC_API_KEY")) return json({ error: "ANTHROPIC_API_KEY mangler under Edge Functions → Secrets" }, 500);
  const auth = req.headers.get("Authorization") || "";
  // Klient med brugerens eget login: Row Level Security sørger for, at vi kun ser og skriver hans egne data.
  const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false }, global: { headers: { Authorization: auth } },
  });
  const { data: u } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  if (!u || !u.user) return json({ error: "Log ind først" }, 401);
  const uid = u.user.id;

  const body = await req.json().catch(() => ({}));
  const year = Number(body.year) || new Date().getUTCFullYear();
  const [bands, rat, done] = await Promise.all([
    db.from("rf_bands").select("id, name, country, genre, info, cancelled").eq("year", year),
    db.from("rf_ratings").select("band_id, score").eq("user_id", uid),
    db.from("rf_second_chance").select("band_id").eq("user_id", uid).not("decision", "is", null),
  ]);
  for (const r of [bands, rat, done]) if (r.error) return json({ error: r.error.message }, 500);
  const score = new Map(rat.data.map((r) => [r.band_id, r.score]));
  const decided = new Set(done.data.map((r) => r.band_id));
  const all = bands.data.filter((b) => !b.cancelled).map((b) => ({ ...b, score: score.get(b.id) || null }));
  // Skidt, Måske og ikke scoret endnu.
  const low = all.filter((b) => (!b.score || b.score <= 3) && !decided.has(b.id));
  const liked = all.filter((b) => b.score >= 4);
  if (!liked.length) return json({ ok: true, recommendations: [], message: "Giv først nogle bands Gerne eller Must, så jeg kender din smag." });
  if (!low.length) return json({ ok: true, recommendations: [], message: "Der er ingen bands med Skidt, Måske eller uden score, som ikke allerede er blevet genovervejet." });

  try {
    const text = await askClaude(low, liked);
    const recs = parseAnswer(text, low);
    if (!recs.length) return json({ ok: false, error: "Fik ikke et brugbart svar. Prøv igen." }, 502);
    const now = new Date().toISOString();
    const { error } = await db.from("rf_second_chance").upsert(recs.map((r) => ({
      user_id: uid, band_id: r.band_id, why: r.why, live: r.live, like: r.like, sources: r.sources, recommended_at: now,
    })), { onConflict: "user_id,band_id" });
    if (error) console.warn("Kunne ikke gemme anbefalinger", error.message);
    return json({ ok: true, at: now, recommendations: recs, considered: low.length });
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: String((e && e.message) || e).slice(0, 300) }, 500);
  }
}

if (typeof Deno !== "undefined") Deno.serve(handler);
