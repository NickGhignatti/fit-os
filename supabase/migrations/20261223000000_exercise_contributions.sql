-- Tracker: exercises people choose to share, to grow the bundled catalogue.
--
-- Flow: when someone who said yes adds an exercise of their own, the app calls share_exercise() with
-- its name, muscles and equipment (never the notes). Nothing is shown to anyone until it is checked
-- by hand: set approved to true in the dashboard (Table editor, exercise_contributions), or delete
-- the row. tools/exercises/fetch_exercises.py then adds the approved ones to the catalogue.
--
--  * No accounts, device ids or addresses: only the exercise is stored.
--  * Anyone may share; nobody may list, read, change or delete through the API.
--  * The same name again only adds to `times`, so the list shows what is asked for most.
--  * At most 5000 exercises waiting or approved, and 200 new ones a day, so one sender cannot fill it in a day.

create table exercise_contributions (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (char_length(name) between 2 and 120 and name !~ '[[:cntrl:]]'),
  muscle            text check (muscle in (
    'abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms', 'glutes', 'hamstrings',
    'lats', 'lower_back', 'middle_back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps')),
  secondary_muscles text[] not null default '{}' check (cardinality(secondary_muscles) <= 17 and secondary_muscles <@ array[
    'abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms', 'glutes', 'hamstrings',
    'lats', 'lower_back', 'middle_back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps']),
  equipment         text check (equipment in (
    'body_only', 'barbell', 'dumbbell', 'kettlebells', 'cable', 'machine', 'bands',
    'e_z_curl_bar', 'medicine_ball', 'exercise_ball', 'foam_roll', 'other')),
  times             int not null default 1,
  approved          boolean not null default false,
  created_at        timestamptz not null default now()
);
create unique index exercise_contributions_name on exercise_contributions (lower(name));

alter table exercise_contributions enable row level security;   -- no policies: only share_exercise writes it
revoke all on exercise_contributions from anon, authenticated;
grant select on exercise_contributions to service_role;          -- for tools/exercises/fetch_exercises.py

create function share_exercise(p_name text, p_muscle text, p_secondary_muscles text[], p_equipment text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  clean_name constant text := btrim(regexp_replace(p_name, '\s+', ' ', 'g'));
begin
  -- the privacy policy promises this
  delete from public.exercise_contributions where not approved and created_at < now() - interval '3 years';
  update public.exercise_contributions set times = times + 1 where lower(name) = lower(clean_name);
  if found then return; end if;
  -- one at a time, so inserts at once cannot slip past the limits together
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('exercise_contributions', 0));
  if (select count(*) from public.exercise_contributions) >= 5000
     or (select count(*) from public.exercise_contributions where created_at > now() - interval '1 day') >= 200 then
    raise exception 'no room for more exercises, try again later' using errcode = 'check_violation';
  end if;
  insert into public.exercise_contributions as shared (name, muscle, secondary_muscles, equipment)
  values (clean_name, p_muscle, coalesce(p_secondary_muscles, '{}'), p_equipment)
  on conflict (lower(name)) do update set times = shared.times + 1;
end $$;

revoke execute on function share_exercise(text, text, text[], text) from public;
grant execute on function share_exercise(text, text, text[], text) to anon, authenticated;
