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
for (const b of bands) console.log(b.name, "→", await L.findGenre(L.mbJson, b).catch((e) => "FEJL " + e.message));
