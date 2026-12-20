// Kør: node test/missed.test.mjs  (tester prompt og tolkning af svar i rf-missed)
import fs from "fs"; import assert from "assert";
const src = fs.readFileSync(new URL("../supabase/functions/rf-missed/index.ts", import.meta.url), "utf8").replace(/^import .*$/gm, "");
const tmp = new URL("./.missed-tmp.mjs", import.meta.url); fs.writeFileSync(tmp, src);
const M = await import(tmp.href); fs.unlinkSync(tmp);
const low = [{ id: "a1", name: "Band A", country: "DK", genre: "indie", score: 2 }, { id: "b2", name: "Band B", score: null }, { id: "c3", name: "C", score: 3 }];
const liked = [{ id: "z", name: "Liked", genre: "rock", score: 5 }];
const p = M.buildPrompt(low, liked);
assert(p.user.includes("a1 | Band A | DK | indie | Skidt")); assert(p.user.includes("b2 | Band B | ikke scoret")); assert(p.user.includes("Liked | rock | Must"));
const ans = 'Tekst før\n```json\n{"recommendations":[{"band_id":"a1","why":"Fordi","live":"GAFFA: 5 stjerner","like":["Liked"],"sources":[{"title":"GAFFA","url":"https://gaffa.dk/x"},{"title":"bad","url":"javascript:alert(1)"}]},{"band_id":"nope","why":"x"},{"band_id":"a1","why":"dublet"},{"band_id":"b2","why":"Også"}]}\n```';
const r = M.parseAnswer(ans, low);
assert.equal(r.length, 2); assert.equal(r[0].band_id, "a1"); assert.equal(r[0].sources.length, 1); assert.equal(r[1].band_id, "b2");
assert.deepEqual(M.parseAnswer("ingen json", low), []);
console.log("missed ok");
