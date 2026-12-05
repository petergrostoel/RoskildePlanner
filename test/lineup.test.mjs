// Kør: node test/lineup.test.mjs  (tester tolkningen mod gemte sider i snapshots/)
import fs from "fs"; import assert from "assert";
const src = fs.readFileSync(new URL("../supabase/functions/rf-lineup/index.ts", import.meta.url), "utf8")
  .replace(/^import .*$/m, "").replace(/\(\{ site_new, \.\.\.b \}\)/, "(x)");
const tmp = new URL("./.lineup-tmp.mjs", import.meta.url); fs.writeFileSync(tmp, src);
const L = await import(tmp.href); fs.unlinkSync(tmp);
const snap = (f) => fs.readFileSync(new URL("../snapshots/" + f, import.meta.url), "utf8");
assert.equal(L.dateForWeekday("Wednesday", 2027), "2027-06-30");
assert.equal(L.dateForWeekday("Saturday", 2027), "2027-07-03");
const list = L.parseList(snap("www_roskilde_festival_dk_program.html"), 2027);
console.log(list.length, "navne;", list.slice(0, 3).map((b) => `${b.name} ${b.country} ${b.play_date} ${b.stage}`).join(" | "));
assert(list.length > 20);
const billie = list.find((b) => b.slug === "billie-eilish");
assert.equal(billie.stage, "Orange"); assert.equal(billie.play_date, "2027-06-30"); assert.equal(billie.country, "US");
const det = L.parseDetail(snap("www_roskilde_festival_dk_en_line_up_music_adela.html"));
console.log("Adéla:", JSON.stringify(det));
assert.equal(det.play_date, "2027-06-30"); assert(!det.starts_at); assert(/open\.spotify\.com\/artist\//.test(det.spotify_url));
// Når tidspunkterne kommer
const fake = snap("www_roskilde_festival_dk_en_line_up_music_billie_eilish.html")
  .replace('"startTime":"0001-01-01T00:00:00"', '"startTime":"0001-01-01T23:30:00"').replace('"endTime":"0001-01-01T00:00:00"', '"endTime":"0001-01-01T01:00:00"');
const d2 = L.parseDetail(fake);
console.log("Billie med tid:", d2.starts_at, d2.ends_at, d2.stage);
assert.equal(d2.starts_at, "2027-06-30T21:30:00.000Z"); assert.equal(d2.ends_at, "2027-06-30T23:00:00.000Z");
console.log("lineup-tests ok");
