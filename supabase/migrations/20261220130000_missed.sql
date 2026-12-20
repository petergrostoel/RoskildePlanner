-- Roskilde Planner – "Missede bands": anbefalinger af bands med lav score eller uden score.
-- Kør i Supabase SQL Editor. Kan køres flere gange.
--
-- Én række pr. bruger og band, der er blevet anbefalet. Når man har scoret bandet igen
-- (decision = 'rescored') eller bekræftet sin score (decision = 'kept'), anbefales det ikke igen.
create table if not exists public.rf_second_chance (
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  band_id        uuid not null references public.rf_bands (id) on delete cascade,
  why            text,
  live           text,
  "like"         jsonb,
  sources        jsonb,
  recommended_at timestamptz not null default now(),
  decision       text check (decision in ('rescored', 'kept')),
  decided_at     timestamptz,
  primary key (user_id, band_id)
);

alter table public.rf_second_chance enable row level security;
drop policy if exists "rf: egne anbefalinger" on public.rf_second_chance;
create policy "rf: egne anbefalinger" on public.rf_second_chance for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.rf_second_chance to authenticated;
revoke all on public.rf_second_chance from anon;
