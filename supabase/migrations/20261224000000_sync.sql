-- Tracker: Sync. Keeps the devices of an account equal through encrypted blocks.
--
-- Flow: each device groups its rows into blocks (a month of food, a month of workouts, all diets...),
-- compresses and encrypts each block with a key made from a recovery code, and writes it with
-- put_sync_block(). The others read what is new with pull_sync_blocks() and merge it.
--
--  * The server never sees the code, so it cannot read the blocks. A block's id is a hash that says
--    nothing about what is inside. What it does see: whose blocks they are, their sizes and versions.
--  * Rows are visible to their owner only, and deleted with the account.
--  * A write names the version it replaces: if another device wrote first, nothing is written and the
--    device reads again. Versions of one account are given out one at a time, so a reader that asks
--    for "everything after N" cannot miss one.
--  * Free tier (500 MB for the whole database): at most 10 MB per account and 300 MB in all. A year
--    takes about 0.15 to 0.3 MB. The three older tables go from 175, 200 and 200 MB down to 50 each,
--    so that everything fits together.

create sequence sync_versions;

create table sync_blocks (
  owner_id uuid   not null references auth.users on delete cascade,
  id       text   not null check (id ~ '^[0-9a-f]{64}$'),
  version  bigint not null,
  payload  bytea  not null check (octet_length(payload) between 1 and 1000000),
  primary key (owner_id, id)
);
create index sync_blocks_new on sync_blocks (owner_id, version);
alter table sync_blocks alter column payload set storage external;   -- encrypted data does not compress

alter table sync_blocks enable row level security;   -- no policies: only the functions below reach it
revoke all on sync_blocks from anon, authenticated;
revoke all on sequence sync_versions from anon, authenticated;

-- The next 20 blocks written after version p_after, oldest first, without the versions in p_skip
-- (the ones the device wrote itself).
create function pull_sync_blocks(p_after bigint, p_skip bigint[])
returns table (id text, version bigint, payload text)
language sql security definer set search_path = '' stable as $$
  select b.id, b.version, pg_catalog.encode(b.payload, 'base64')
  from public.sync_blocks b
  where b.owner_id = (select auth.uid()) and b.version > p_after and b.version <> all (coalesce(p_skip, '{}'))
  order by b.version
  limit 20;
$$;

-- Replaces version p_base of a block (0: a new block). Returns the new version, or null when the
-- server has another version than p_base.
create function put_sync_block(p_id text, p_base bigint, p_payload text)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  bytes bytea := pg_catalog.decode(p_payload, 'base64');
  current_version bigint;
  mine record;
  next_version bigint;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  -- one write at a time per account
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sync/' || me::text, 0));
  select b.version into current_version from public.sync_blocks b where b.owner_id = me and b.id = p_id;
  if coalesce(current_version, 0) <> p_base then
    return null;
  end if;
  select count(*) as blocks, coalesce(sum(pg_catalog.octet_length(b.payload)), 0) as size into mine
  from public.sync_blocks b where b.owner_id = me and b.id <> p_id;
  if mine.blocks >= 2000 or mine.size + pg_catalog.octet_length(bytes) > 10000000
     or (select coalesce(sum(pg_catalog.octet_length(b.payload)), 0) from public.sync_blocks b
         where not (b.owner_id = me and b.id = p_id)) + pg_catalog.octet_length(bytes) > 300000000 then
    raise exception 'sync storage is full' using errcode = 'check_violation';
  end if;
  next_version := pg_catalog.nextval('public.sync_versions');
  insert into public.sync_blocks as b (owner_id, id, version, payload) values (me, p_id, next_version, bytes)
  on conflict (owner_id, id) do update set version = excluded.version, payload = excluded.payload;
  return next_version;
end $$;

-- Deletes everything the account has synced.
create function clear_sync_blocks() returns void
language sql security definer set search_path = '' as $$
  delete from public.sync_blocks where owner_id = (select auth.uid());
$$;

revoke execute on function pull_sync_blocks(bigint, bigint[]) from public, anon;
revoke execute on function put_sync_block(text, bigint, text) from public, anon;
revoke execute on function clear_sync_blocks() from public, anon;
grant execute on function pull_sync_blocks(bigint, bigint[]) to authenticated;
grant execute on function put_sync_block(text, bigint, text) to authenticated;
grant execute on function clear_sync_blocks() to authenticated;

-- ---------------------------------------------------------------------------------------
-- Lower ceilings for the older tables. Only the limits change; nothing stored is deleted.
-- ---------------------------------------------------------------------------------------
create or replace function put_transfer(p_id text, p_payload text, p_ttl_minutes int default 60)
returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  max_rows constant int := 285;                -- 285 x 175 KB = 50 MB worst case
  max_puts_per_hour constant int := 20;
  sender_address text := coalesce(nullif(split_part(current_setting('request.headers', true)::json->>'x-forwarded-for', ',', 1), ''), 'unknown');
  expiry timestamptz := now() + make_interval(mins => greatest(5, least(coalesce(p_ttl_minutes, 60), 1440)));
begin
  delete from transfers where expires_at <= now();
  delete from transfer_puts where created_at <= now() - interval '1 hour';
  if (select count(*) from transfer_puts where client = sender_address) >= max_puts_per_hour then
    raise exception 'too many transfers from this connection, try again later' using errcode = 'check_violation';
  end if;
  if (select count(*) from transfers) >= max_rows then
    raise exception 'transfer inbox is full, try again later' using errcode = 'check_violation';
  end if;
  insert into transfer_puts (client) values (sender_address);
  insert into transfers (id, payload, expires_at) values (p_id, p_payload, expiry);
  return expiry;
end $$;

create or replace function put_device_link(p_id text, p_part int, p_parts int, p_payload text)
returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  max_bytes constant bigint := 50000000;       -- 50 MB for the whole table
  expiry timestamptz;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  delete from device_links where expires_at <= now();
  if p_part = 0 then
    delete from device_links where owner_id = me;
    expiry := now() + interval '30 minutes';
  else
    select expires_at into expiry from device_links where id = p_id and part = 0 and owner_id = me and parts = p_parts;
    if expiry is null then
      raise exception 'link not started' using errcode = 'check_violation';
    end if;
  end if;
  if (select coalesce(sum(char_length(payload)), 0) from device_links) + char_length(p_payload) > max_bytes then
    raise exception 'device link storage is full, try again later' using errcode = 'check_violation';
  end if;
  insert into device_links (id, part, parts, owner_id, payload, expires_at)
  values (p_id, p_part, p_parts, me, p_payload, expiry);
  return expiry;
end $$;

create or replace function public_plans_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text, 0));
    if (select count(*) from public_plans where owner_id = new.owner_id) >= 30 then
      raise exception 'You can publish at most 30 plans. Remove one first.' using errcode = 'check_violation';
    end if;
    if (select count(*) from public_plans where owner_id = new.owner_id and created_at > now() - interval '1 hour') >= 5 then
      raise exception 'You are publishing too fast. Try again in a while.' using errcode = 'check_violation';
    end if;
    if (select coalesce(sum(pg_column_size(payload)), 0) from public_plans) + pg_column_size(new.payload) > 50000000 then
      raise exception 'The plan library is full. Try again later.' using errcode = 'check_violation';
    end if;
    new.hidden := false;
  else
    new.updated_at := now();
    new.owner_id := old.owner_id;
    new.created_at := old.created_at;
    -- Only moderation (the dashboard, or the report trigger) may hide or unhide.
    if new.hidden is distinct from old.hidden and current_user in ('anon', 'authenticated') then
      new.hidden := old.hidden;
    end if;
  end if;
  return new;
end $$;
