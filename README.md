# Roskilde Planner

Peter og Dittes app til at score bands og planlægge Roskilde Festival sammen.
Virker på telefonen som en app (føj til hjemmeskærm) og offline på festivalen.

- **Bands:** score alle navne som Skidt, Måske, Gerne eller Must. Filtre for ikke scoret, nye navne, mine Must og uenige.
- **Sammen:** hvad I er enige og uenige om, og hvilke koncerter appen foreslår, I hører sammen.
- **Plan:** din plan for dagen med gåtid, hvornår du skal gå, og hvornår det er værd at gå tidligt. "Begge" viser jeres planer side om side. Ankomstregler pr. scene og score.
- **Festival:** hvad der spiller nu og næste, check-in, bedste alternativ, private aftaler og "Hent opdateringer".

## Sådan sættes den op (én gang)

1. **Database:** åbn Supabase (vin-projektet) → SQL Editor → New query. Indsæt hele
   `supabase/migrations/20261205130000_roskilde.sql` og tryk Run. Tabellerne hedder alle `rf_…`
   og rører ikke vin-appens data.
2. **Testdata (valgfrit):** kør `supabase/seed_demo.sql` på samme måde. Slå derefter
   "Brug testdata" til under kontoen i appen (tryk på tapen øverst).
3. **Login-link:** Supabase → Authentication → URL Configuration → Redirect URLs: tilføj
   `https://petergrostoel.github.io/RoskildePlanner/`.
4. **Hosting:** GitHub → Settings → Pages → Source: *Deploy from a branch*, Branch: `main`, mappe `/ (root)`.
   Appen ligger så på https://petergrostoel.github.io/RoskildePlanner/
5. **Lineup fra festivalen:** kør `supabase/migrations/20261205150000_lineup.sql` i SQL Editor. Gå så til
   Edge Functions → Deploy a new function → Via Editor, kald den `rf-lineup`, indsæt hele
   `supabase/functions/rf-lineup/index.ts` og tryk Deploy. Under funktionens Details: slå
   "Verify JWT with legacy secret" fra (funktionen tjekker selv, at man er logget ind).
   Appen henter derefter nye navne, datoer, scener og senere tidspunkter, når den åbnes (højst hvert 20. minut),
   og når man trykker "Hent opdateringer".
6. **Par:** Peter og Ditte logger ind hver for sig. Den første trykker "Opret par" og giver koden til den anden.

## Filer

| Fil | Indhold |
| --- | --- |
| `index.html`, `styles.css` | Skærmene og ghettoblaster-udseendet |
| `app.js` | Login, data, offline-kø og alle faneblade |
| `planner.js` | Planlæggeren (ingen skærmkode; test: `node test/planner.test.js`) |
| `stages.js` | Scener og gåtid mellem dem |
| `config.js` | Supabase-adresse og den offentlige nøgle (aldrig secret/service_role) |
| `sw.js` | Gør appen tilgængelig offline |
| `supabase/` | Databaseopsætning og testdata |
| `supabase/functions/rf-lineup/` | Henter lineup fra roskilde-festival.dk (test: `node test/lineup.test.mjs`) |
| `.github/workflows/` | Gemmer festivalens sider i `snapshots/` til test (kør manuelt) |

## Mangler endnu

- Genre: festivalens sider har ingen genre; i stedet vises festivalens korte beskrivelse.
- Spotify-playliste efter festivalen (kræver en Spotify-app og login).
- Festivalens officielle kort med din position (kræver kortet/tilladelse fra festivalen).
- Påmindelser når appen er lukket (kræver en lille server; i dag virker de, mens appen er åben).
