// Live-test af genre-opslag mod MusicBrainz (køres af GitHub Action "Test genre").
import fs from "fs";
const src = fs.readFileSync(new URL("../supabase/functions/rf-lineup/index.ts", import.meta.url), "utf8")
  .replace(/^import .*$/m, "").replace(/\(\{ site_new, \.\.\.b \}\)/, "(x)");
const tmp = new URL("./.g-tmp.mjs", import.meta.url); fs.writeFileSync(tmp, src);
const L = await import(tmp.href); fs.unlinkSync(tmp);
const bands = [
  { name: "Adéla", country: "SK", spotify_url: "https://open.spotify.com/artist/2qanRMyA5bNuTvz1dK45OP" },
  { name: "Billie Eilish", country: "US" }, { name: "Tame Impala", country: "AU" },
  { name: "Neurosis", country: "US" }, { name: "Karpe", country: "NO" }, { name: "Icekiid", country: "DK" },
];
const dbg = async (url) => {
  await new Promise((r) => setTimeout(r, 1100));
  const r = await fetch(url, { headers: { "User-Agent": "RoskildePlanner/1.0 ( https://github.com/petergrostoel/RoskildePlanner )", Accept: "application/json" } });
  const t = await r.text(); console.log("  ", r.status, url.slice(30, 140), t.slice(0, 160).replace(/\s+/g, " "));
  return r.ok ? JSON.parse(t) : null;
};
for (const b of bands) console.log(b.name, "→", await L.findGenre(dbg, b));
