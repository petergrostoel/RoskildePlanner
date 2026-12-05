-- Testdata: en fiktiv festival i 2099, så appen kan prøves af, før det rigtige program er ude.
-- Kør i Supabase SQL Editor. Slå "Brug testdata" til under kontoen i appen.
-- Kan køres igen; fjern med:  delete from public.rf_bands where year = 2099;
insert into public.rf_bands (year, slug, name, country, genre, stage, starts_at, ends_at) values
  (2099, 'grand-meridian', 'Grand Meridian', 'GB', 'Indie rock', 'Orange', '2099-07-02 20:00+02', '2099-07-02 21:15+02'),
  (2099, 'sorte-hav', 'Sorte Hav', 'DK', 'Post-punk', 'Apollo', '2099-07-03 20:00+02', '2099-07-03 21:00+02'),
  (2099, 'atlas-ensemble', 'Atlas Ensemble', 'US', 'Jazz', 'Eos', '2099-07-04 19:00+02', '2099-07-04 20:00+02'),
  (2099, 'pixel-hearts', 'Pixel Hearts', 'JP', 'Synthpop', 'Avalon', '2099-07-02 21:00+02', '2099-07-02 22:30+02'),
  (2099, 'okra-sound', 'Okra Sound', 'NG', 'Afrobeat', 'Gloria', '2099-07-03 22:00+02', '2099-07-03 23:00+02'),
  (2099, 'neon-ritual', 'Neon Ritual', 'SE', 'Techno', 'Arena', '2099-07-04 21:00+02', '2099-07-04 22:00+02'),
  (2099, 'midnatsklub', 'Midnatsklub', 'DK', 'Elektronisk', 'Pavilion', '2099-07-02 22:00+02', '2099-07-02 23:00+02'),
  (2099, 'gul-stoej', 'Gul Støj', 'DK', 'Noise', 'Orange', '2099-07-03 20:00+02', '2099-07-03 21:00+02'),
  (2099, 'fjordlys', 'Fjordlys', 'NO', 'Folk', 'Apollo', '2099-07-04 19:30+02', '2099-07-04 21:00+02'),
  (2099, 'vulkan-kor', 'Vulkan Kór', 'IS', 'Metal', 'Eos', '2099-07-02 21:30+02', '2099-07-02 22:30+02'),
  (2099, 'desert-bloom', 'Desert Bloom', 'AE', 'Psych rock', 'Avalon', '2099-07-03 18:00+02', '2099-07-03 19:00+02'),
  (2099, 'ciudad-perdida', 'Ciudad Perdida', 'MX', 'Cumbia', 'Gloria', '2099-07-04 19:00+02', '2099-07-04 20:30+02'),
  (2099, 'tidal-choir', 'Tidal Choir', 'AU', 'Shoegaze', 'Arena', '2099-07-02 22:30+02', '2099-07-03 00:00+02'),
  (2099, 'kobalt', 'Kobalt', 'DE', 'Krautrock', 'Pavilion', '2099-07-03 22:30+02', '2099-07-03 23:45+02'),
  (2099, 'lagos-lights', 'Lagos Lights', 'GH', 'Highlife', 'Orange', '2099-07-04 20:30+02', '2099-07-04 21:30+02'),
  (2099, 'paper-kites-club', 'Paper Kites Club', 'CA', 'Indie pop', 'Apollo', '2099-07-02 21:00+02', '2099-07-02 22:15+02'),
  (2099, 'roedt-lys', 'Rødt Lys', 'DK', 'Hiphop', 'Eos', '2099-07-03 21:00+02', '2099-07-03 22:15+02'),
  (2099, 'hollow-pines', 'Hollow Pines', 'US', 'Americana', 'Avalon', '2099-07-04 20:00+02', '2099-07-04 21:00+02'),
  (2099, 'seoul-static', 'Seoul Static', 'KR', 'Noise pop', 'Gloria', '2099-07-02 22:30+02', '2099-07-02 23:45+02'),
  (2099, 'maree-basse', 'Marée Basse', 'FR', 'Chanson', 'Arena', '2099-07-03 16:30+02', '2099-07-03 18:00+02'),
  (2099, 'iron-lagoon', 'Iron Lagoon', 'FI', 'Doom', 'Pavilion', '2099-07-04 18:00+02', '2099-07-04 19:30+02'),
  (2099, 'velvet-atlas', 'Velvet Atlas', 'BR', 'Tropicália', null, null, null),
  (2099, 'ghost-harbour', 'Ghost Harbour', 'IE', 'Punk', null, null, null),
  (2099, 'sahara-echo', 'Sahara Echo', 'ML', 'Desert blues', null, null, null)
on conflict (year, slug) do update set name = excluded.name, country = excluded.country, genre = excluded.genre,
  stage = excluded.stage, starts_at = excluded.starts_at, ends_at = excluded.ends_at;
