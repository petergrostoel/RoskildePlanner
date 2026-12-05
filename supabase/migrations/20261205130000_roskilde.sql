-- Roskilde Planner – databaseopsætning.
-- Ligger i samme Supabase-projekt som Wine Cellar. Alle tabeller starter med rf_.
-- Kør hele filen i Supabase: SQL Editor → New query → indsæt → Run.
-- Filen kan køres flere gange uden at skade noget.

-- ------------------------------------------------------------
-- Par: Peter og Ditte hører til samme par og kan se hinandens scorer.
-- ------------------------------------------------------------
create table if not exists public.rf_couples (
  id          uuid primary key default gen_random_uuid(),
  invite_code text not null unique,
  created_at  timestamptz not null default now()
);

create table if not exists public.rf_members (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  couple_id    uuid not null references public.rf_couples (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 30),
  joined_at    timestamptz not null default now()
);

create index if not exists rf_members_couple_idx on public.rf_members (couple_id);

-- Brugere i mit par (inkl. mig selv). security definer, så den kan bruges i policies
-- uden at policies på rf_members kalder sig selv.
create or replace function public.rf_my_couple()
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select couple_id from public.rf_members where user_id = auth.uid()
$$;

create or replace function public.rf_couple_users()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select m.user_id from public.rf_members m
  where m.couple_id = (select couple_id from public.rf_members where user_id = auth.uid())
$$;

-- Opret et nyt par og få en invitationskode, som den anden bruger til at koble sig på.
create or replace function public.rf_create_couple(p_name text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_code text;
  v_couple uuid;
begin
  if auth.uid() is null then raise exception 'Ikke logget ind'; end if;
  if exists (select 1 from public.rf_members where user_id = auth.uid()) then
    select c.invite_code into v_code from public.rf_couples c
      join public.rf_members m on m.couple_id = c.id where m.user_id = auth.uid();
    return v_code;
  end if;
  loop
    v_code := upper(substr(md5(gen_random_uuid()::text), 1, 6));
    exit when not exists (select 1 from public.rf_couples where invite_code = v_code);
  end loop;
  insert into public.rf_couples (invite_code) values (v_code) returning id into v_couple;
  insert into public.rf_members (user_id, couple_id, display_name) values (auth.uid(), v_couple, trim(p_name));
  return v_code;
end;
$$;

create or replace function public.rf_join_couple(p_code text, p_name text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_couple uuid;
begin
  if auth.uid() is null then raise exception 'Ikke logget ind'; end if;
  select id into v_couple from public.rf_couples where invite_code = upper(trim(p_code));
  if v_couple is null then raise exception 'Ukendt kode'; end if;
  if (select count(*) from public.rf_members where couple_id = v_couple) >= 2 then
    raise exception 'Parret er allerede fuldt';
  end if;
  insert into public.rf_members (user_id, couple_id, display_name)
    values (auth.uid(), v_couple, trim(p_name))
    on conflict (user_id) do update set couple_id = excluded.couple_id, display_name = excluded.display_name;
end;
$$;

-- ------------------------------------------------------------
-- Bands: festivalens program. Fælles for alle; kun importen (service role) skriver.
-- ------------------------------------------------------------
create table if not exists public.rf_bands (
  id             uuid primary key default gen_random_uuid(),
  year           integer not null,
  slug           text not null,
  name           text not null,
  country        text,          -- landekode, fx DK, US, IS
  genre          text,
  stage          text,          -- null indtil spilleplanen er ude
  starts_at      timestamptz,
  ends_at        timestamptz,
  cancelled      boolean not null default false,
  latest_release text,
  top_track      text,
  spotify_url    text,
  youtube_url    text,
  source_url     text,
  announced_at   timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (year, slug)
);

-- ------------------------------------------------------------
-- Personlige data
-- ------------------------------------------------------------
-- score: 2 = Skidt, 3 = Måske, 4 = Gerne, 5 = Must
create table if not exists public.rf_ratings (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  band_id    uuid not null references public.rf_bands (id) on delete cascade,
  score      smallint not null check (score between 2 and 5),
  updated_at timestamptz not null default now(),
  primary key (user_id, band_id)
);

-- Ankomstregler: minutter før start pr. scene og score. Mangler en række, bruges standarden.
create table if not exists public.rf_rules (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  stage   text not null,
  score   smallint not null check (score between 3 and 5),
  minutes smallint not null check (minutes between 0 and 180),
  primary key (user_id, stage, score)
);

create table if not exists public.rf_checkins (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  band_id    uuid not null references public.rf_bands (id) on delete cascade,
  checked_in boolean not null,          -- true = var der, false = "ikke her"
  at         timestamptz not null default now(),
  primary key (user_id, band_id)
);

-- Koncerter jeg har valgt at springe over / tvinge ind i min plan.
create table if not exists public.rf_plan_choices (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  band_id uuid not null references public.rf_bands (id) on delete cascade,
  choice  text not null check (choice in ('skip', 'take')),
  primary key (user_id, band_id)
);

-- Fælles: forslag om at høre noget sammen, som parret har sagt nej tak til.
create table if not exists public.rf_rejected (
  couple_id uuid not null references public.rf_couples (id) on delete cascade,
  band_id   uuid not null references public.rf_bands (id) on delete cascade,
  primary key (couple_id, band_id)
);

-- Private begivenheder, fx "Burger med Alma".
create table if not exists public.rf_events (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  couple_id  uuid references public.rf_couples (id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 24),
  place      text check (char_length(place) <= 24),
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  with_partner boolean not null default true,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

-- Hold updated_at opdateret (genbruger vin-appens funktion, hvis den findes).
create or replace function public.rf_set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists rf_bands_updated on public.rf_bands;
create trigger rf_bands_updated before update on public.rf_bands
  for each row execute function public.rf_set_updated_at();
drop trigger if exists rf_ratings_updated on public.rf_ratings;
create trigger rf_ratings_updated before update on public.rf_ratings
  for each row execute function public.rf_set_updated_at();

-- ------------------------------------------------------------
-- Row Level Security
-- ------------------------------------------------------------
alter table public.rf_couples      enable row level security;
alter table public.rf_members      enable row level security;
alter table public.rf_bands        enable row level security;
alter table public.rf_ratings      enable row level security;
alter table public.rf_rules        enable row level security;
alter table public.rf_checkins     enable row level security;
alter table public.rf_plan_choices enable row level security;
alter table public.rf_rejected     enable row level security;
alter table public.rf_events       enable row level security;

drop policy if exists "rf: mit par" on public.rf_couples;
create policy "rf: mit par" on public.rf_couples for select to authenticated
  using (id = (select public.rf_my_couple()));

drop policy if exists "rf: medlemmer i mit par" on public.rf_members;
create policy "rf: medlemmer i mit par" on public.rf_members for select to authenticated
  using (user_id in (select public.rf_couple_users()));
drop policy if exists "rf: ret mit navn" on public.rf_members;
create policy "rf: ret mit navn" on public.rf_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "rf: læs bands" on public.rf_bands;
create policy "rf: læs bands" on public.rf_bands for select to authenticated using (true);

-- Scorer, check-ins og planvalg: læs mine og min partners, skriv kun mine egne.
do $$
declare t text;
begin
  foreach t in array array['rf_ratings', 'rf_checkins', 'rf_plan_choices', 'rf_rules'] loop
    execute format('drop policy if exists "rf: læs par" on public.%I', t);
    execute format('create policy "rf: læs par" on public.%I for select to authenticated using (user_id in (select public.rf_couple_users()))', t);
    execute format('drop policy if exists "rf: skriv egne" on public.%I', t);
    execute format('create policy "rf: skriv egne" on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('drop policy if exists "rf: ret egne" on public.%I', t);
    execute format('create policy "rf: ret egne" on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('drop policy if exists "rf: slet egne" on public.%I', t);
    execute format('create policy "rf: slet egne" on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end $$;

drop policy if exists "rf: parrets nej tak" on public.rf_rejected;
create policy "rf: parrets nej tak" on public.rf_rejected for all to authenticated
  using (couple_id = (select public.rf_my_couple()))
  with check (couple_id = (select public.rf_my_couple()));

drop policy if exists "rf: læs begivenheder" on public.rf_events;
create policy "rf: læs begivenheder" on public.rf_events for select to authenticated
  using (owner_id = (select auth.uid()) or (with_partner and couple_id = (select public.rf_my_couple())));
drop policy if exists "rf: opret begivenhed" on public.rf_events;
create policy "rf: opret begivenhed" on public.rf_events for insert to authenticated
  with check (owner_id = (select auth.uid()) and (couple_id is null or couple_id = (select public.rf_my_couple())));
drop policy if exists "rf: ret begivenhed" on public.rf_events;
create policy "rf: ret begivenhed" on public.rf_events for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "rf: slet begivenhed" on public.rf_events;
create policy "rf: slet begivenhed" on public.rf_events for delete to authenticated
  using (owner_id = (select auth.uid()));

-- ------------------------------------------------------------
-- Rettigheder (nye projekter giver ikke app-rollerne adgang automatisk)
-- ------------------------------------------------------------
grant select on public.rf_couples, public.rf_members, public.rf_bands to authenticated;
grant update (display_name) on public.rf_members to authenticated;
grant select, insert, update, delete on public.rf_ratings, public.rf_rules, public.rf_checkins,
  public.rf_plan_choices, public.rf_rejected, public.rf_events to authenticated;
revoke all on public.rf_couples, public.rf_members, public.rf_bands, public.rf_ratings, public.rf_rules,
  public.rf_checkins, public.rf_plan_choices, public.rf_rejected, public.rf_events from anon;

revoke all on function public.rf_create_couple(text) from public, anon;
revoke all on function public.rf_join_couple(text, text) from public, anon;
grant execute on function public.rf_create_couple(text) to authenticated;
grant execute on function public.rf_join_couple(text, text) to authenticated;
grant execute on function public.rf_my_couple() to authenticated;
grant execute on function public.rf_couple_users() to authenticated;
