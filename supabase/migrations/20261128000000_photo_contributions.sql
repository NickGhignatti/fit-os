-- Tracker: meal photos people choose to share, to retrain the food recogniser.
--
-- Flow: after logging a meal from a photo, the app of someone who said yes uploads a small copy
-- (448 px, re-encoded, so no location or camera data) named "<uuid>.<food>.<food>.jpg", where the
-- foods are the recogniser's class ids the person confirmed. tools/food-model reads the bucket with
-- the service key, using only photos older than seven days, so there is a week to look through
-- them in the dashboard (Storage, photo-contributions) and delete any that should not be there.
--
--  * No accounts and no device ids: the photo is the only thing stored.
--  * Anyone may add a photo; nobody may list, read, change or delete one through the API.
--  * Free tier: at most 8000 photos of at most 100 KB, so at most 800 MB of the 1 GB of storage,
--    and at most 300 a day, so one sender cannot fill it in a day. When full, new photos are refused
--    until old ones are removed.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photo-contributions', 'photo-contributions', false, 100000, array['image/jpeg'])
on conflict (id) do nothing;

-- Counts every photo, so it runs as the owner: through the API the caller sees none of them.
create or replace function photo_contributions_have_room() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from storage.objects where bucket_id = 'photo-contributions') < 8000
     and (select count(*) from storage.objects where bucket_id = 'photo-contributions'
          and created_at > now() - interval '1 day') < 300
$$;
revoke execute on function photo_contributions_have_room() from public;
grant execute on function photo_contributions_have_room() to anon, authenticated;

create policy "anyone can add a meal photo"
on storage.objects for insert to anon, authenticated
with check (
  bucket_id = 'photo-contributions'
  and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9-]+){1,12}\.jpg$'
  and public.photo_contributions_have_room()
);
