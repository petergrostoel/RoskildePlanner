-- Roskilde Planner – lineup fra festivalens hjemmeside.
-- Kør i Supabase SQL Editor efter den første fil. Kan køres flere gange.

alter table public.rf_bands add column if not exists play_date  date;  -- dagen, før tidspunktet er kendt
alter table public.rf_bands add column if not exists info       text;  -- festivalens korte beskrivelse
alter table public.rf_bands add column if not exists image_url  text;
alter table public.rf_bands add column if not exists details_at timestamptz; -- sidst hentet kunstnerside

-- Hvornår lineup sidst blev hentet (så appen ikke spørger festivalen hvert sekund).
create table if not exists public.rf_import_log (
  id      bigint generated always as identity primary key,
  ran_at  timestamptz not null default now(),
  ok      boolean not null,
  bands   integer,
  message text
);
alter table public.rf_import_log enable row level security;
drop policy if exists "rf: læs importlog" on public.rf_import_log;
create policy "rf: læs importlog" on public.rf_import_log for select to authenticated using (true);
grant select on public.rf_import_log to authenticated;
revoke all on public.rf_import_log from anon;

-- Lineup-funktionen (service role) skal kunne skrive bands og log.
grant select, insert, update, delete on public.rf_bands, public.rf_import_log to service_role;
grant usage, select on sequence public.rf_import_log_id_seq to service_role;
