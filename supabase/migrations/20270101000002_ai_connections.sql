-- T001, T003 R11 AI connections: assistants, a user's approvals, and their keys (research R11-01).
--
-- REVIEW (security): the app issues its own keys. The database only ever stores their SHA-256; the key
-- itself exists in the web server's response to the assistant and nowhere else. These functions answer
-- `{error}` instead of raising where a refusal must also disconnect (an exception would undo it).

create table private.ai_clients (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 1 and 80),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 5),
  created_at    timestamptz not null default now()
);

create table public.ai_connections (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  client_id    uuid not null references private.ai_clients (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 80),
  host         text not null check (char_length(host) between 1 and 255),
  can_record   boolean not null default false,
  approved_at  timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create unique index ai_connections_live on public.ai_connections (user_id, client_id) where revoked_at is null;

alter table public.ai_connections enable row level security;
revoke all on public.ai_connections from anon, authenticated;
grant select on public.ai_connections to authenticated;
create policy ai_connections_select_own on public.ai_connections
  for select to authenticated
  using (user_id = (select auth.uid()) and (select app.is_active_user()));

create table private.ai_codes (
  code_hash     text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  connection_id uuid not null references public.ai_connections (id) on delete cascade,
  redirect_uri  text not null,
  challenge     text not null,
  expires_at    timestamptz not null,
  used_at       timestamptz
);

create table private.ai_keys (
  key_hash      text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  connection_id uuid not null references public.ai_connections (id) on delete cascade,
  kind          text not null check (kind in ('access', 'refresh')),
  expires_at    timestamptz not null,
  replaced_at   timestamptz
);
create index ai_keys_connection_idx on private.ai_keys (connection_id);

alter table private.ai_clients enable row level security;
alter table private.ai_codes enable row level security;
alter table private.ai_keys enable row level security;

-- ---------------------------------------------------------------- where an approval may go back to
-- https, or this computer (a local assistant such as Claude Code picks a free port each time, RFC 8252).
create or replace function app._ai_redirect_valid(p_uri text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(char_length(p_uri) <= 500 and p_uri !~ '[\s#@\\]'
                  and (p_uri ~ '^https://[a-z0-9.-]+(:[0-9]+)?(/|\?|$)'
                       or p_uri ~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?(/|\?|$)'), false);
$$;

create or replace function app._ai_redirect_known(p_uris text[], p_uri text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select app._ai_redirect_valid(p_uri)
     and exists (select 1 from unnest(p_uris) u
                  where u = p_uri
                     or (p_uri like 'http://%'
                         and regexp_replace(u, '^(http://(?:localhost|127\.0\.0\.1|\[::1\])):[0-9]+', '\1')
                           = regexp_replace(p_uri, '^(http://(?:localhost|127\.0\.0\.1|\[::1\])):[0-9]+', '\1')));
$$;

-- ---------------------------------------------------------------- registering (server only)
create or replace function app.ai_register_client(p_name text, p_redirect_uris text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_redirect_uris is null or cardinality(p_redirect_uris) not between 1 and 5
     or exists (select 1 from unnest(p_redirect_uris) u where not app._ai_redirect_valid(u)) then
    raise exception 'VALIDATION_FAILED';
  end if;
  -- Registrations nobody approved are not kept.
  delete from private.ai_clients c
   where c.created_at < now() - interval '1 day'
     and not exists (select 1 from public.ai_connections x where x.client_id = c.id);
  insert into private.ai_clients (name, redirect_uris) values (p_name, p_redirect_uris) returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- the approval page (the signed-in user)
create or replace function app.ai_client_for_approval(p_client uuid, p_redirect_uri text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('name', c.name,
                            'connected', exists (select 1 from public.ai_connections x
                                                  where x.client_id = c.id and x.user_id = auth.uid() and x.revoked_at is null))
    from private.ai_clients c
   where c.id = p_client and app._ai_redirect_known(c.redirect_uris, p_redirect_uri) and app.is_active_user();
$$;

create or replace function app.ai_approve(p_client uuid, p_redirect_uri text, p_challenge text, p_code_hash text, p_can_record boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_client private.ai_clients%rowtype;
  v_host   text;
  v_id     uuid;
begin
  if v_user is null or not app.is_active_user() then
    raise exception 'USER_INACTIVE';
  end if;
  select * into v_client from private.ai_clients c where c.id = p_client;
  if not found or not app._ai_redirect_known(v_client.redirect_uris, p_redirect_uri)
     or p_challenge is null or p_challenge !~ '^[A-Za-z0-9_-]{43}$' or p_can_record is null then
    raise exception 'VALIDATION_FAILED';
  end if;
  v_host := substring(p_redirect_uri from '^https?://([^/?]+)');
  perform pg_advisory_xact_lock(hashtextextended('ai:' || v_user::text, 0));

  update public.ai_connections x set can_record = p_can_record, approved_at = now(), host = v_host
   where x.user_id = v_user and x.client_id = p_client and x.revoked_at is null
  returning x.id into v_id;
  if v_id is null then
    if (select count(*) from public.ai_connections x where x.user_id = v_user and x.revoked_at is null) >= 20 then
      raise exception 'LIMIT_REACHED';
    end if;
    insert into public.ai_connections (user_id, client_id, name, host, can_record)
    values (v_user, p_client, v_client.name, v_host, p_can_record) returning id into v_id;
  end if;
  insert into private.ai_codes (code_hash, connection_id, redirect_uri, challenge, expires_at)
  values (p_code_hash, v_id, p_redirect_uri, p_challenge, now() + interval '5 minutes');
  perform app.write_audit('ai_connected'::public.audit_action, v_user, null, 'ai_connection', v_id, null, 'web',
                          jsonb_build_object('ownerId', v_user, 'name', v_client.name, 'canRecord', p_can_record));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- ending a connection
create or replace function app._ai_disconnect(p_connection uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.ai_connections%rowtype;
begin
  update public.ai_connections x set revoked_at = now() where x.id = p_connection and x.revoked_at is null returning * into v;
  if not found then
    return false;
  end if;
  delete from private.ai_keys k where k.connection_id = p_connection;
  delete from private.ai_codes c where c.connection_id = p_connection;
  perform app.write_audit('ai_disconnected'::public.audit_action, v.user_id, null, 'ai_connection', v.id, null, 'web',
                          jsonb_build_object('ownerId', v.user_id, 'name', v.name, 'reason', p_reason));
  return true;
end;
$$;

create or replace function app.ai_disconnect(p_connection uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_active_user() then
    raise exception 'USER_INACTIVE';
  end if;
  if not exists (select 1 from public.ai_connections x where x.id = p_connection and x.user_id = auth.uid()) then
    return false;
  end if;
  return app._ai_disconnect(p_connection, 'user');
end;
$$;

create or replace function app.ai_set_recording(p_connection uuid, p_can_record boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.ai_connections%rowtype;
begin
  if auth.uid() is null or not app.is_active_user() then
    raise exception 'USER_INACTIVE';
  end if;
  if p_can_record is null then
    raise exception 'VALIDATION_FAILED';
  end if;
  select * into v from public.ai_connections x
   where x.id = p_connection and x.user_id = auth.uid() and x.revoked_at is null for update;
  if not found then
    return false;
  end if;
  if v.can_record is distinct from p_can_record then
    update public.ai_connections x set can_record = p_can_record where x.id = v.id;
    perform app.write_audit('ai_recording_changed'::public.audit_action, v.user_id, null, 'ai_connection', v.id, null, 'web',
                            jsonb_build_object('ownerId', v.user_id, 'name', v.name, 'canRecord', p_can_record));
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------- keys (server only)
create or replace function app._ai_issue(p_connection uuid, p_access_hash text, p_refresh_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.ai_keys k where k.connection_id = p_connection and k.expires_at < now();
  insert into private.ai_keys (key_hash, connection_id, kind, expires_at)
  values (p_access_hash, p_connection, 'access', now() + interval '1 hour'),
         (p_refresh_hash, p_connection, 'refresh', now() + interval '90 days');
$$;

-- p_challenge is the challenge computed by the server from the verifier the assistant sent (PKCE S256).
create or replace function app.ai_exchange_code(p_client uuid, p_code_hash text, p_redirect_uri text, p_challenge text,
                                                p_access_hash text, p_refresh_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.ai_codes%rowtype;
  x public.ai_connections%rowtype;
begin
  select * into c from private.ai_codes where code_hash = p_code_hash for update;
  if not found then
    return '{"error": "invalid_grant"}';
  end if;
  select * into x from public.ai_connections where id = c.connection_id;
  if c.used_at is not null then
    -- A code used twice may have been stolen: end the connection (OAuth 2.1 §4.1.3).
    perform app._ai_disconnect(x.id, 'code_reused');
    return '{"error": "invalid_grant"}';
  end if;
  if x.revoked_at is not null or x.client_id is distinct from p_client or c.expires_at < now()
     or c.redirect_uri is distinct from p_redirect_uri or c.challenge is distinct from p_challenge
     or not exists (select 1 from public.profiles p where p.user_id = x.user_id and p.status = 'active') then
    return '{"error": "invalid_grant"}';
  end if;
  update private.ai_codes set used_at = now() where code_hash = p_code_hash;
  perform app._ai_issue(x.id, p_access_hash, p_refresh_hash);
  return '{"ok": true}';
end;
$$;

create or replace function app.ai_refresh(p_client uuid, p_key_hash text, p_access_hash text, p_refresh_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k private.ai_keys%rowtype;
  x public.ai_connections%rowtype;
begin
  select * into k from private.ai_keys where key_hash = p_key_hash and kind = 'refresh' for update;
  if not found then
    return '{"error": "invalid_grant"}';
  end if;
  select * into x from public.ai_connections where id = k.connection_id;
  if x.client_id is distinct from p_client or x.revoked_at is not null or k.expires_at < now()
     or not exists (select 1 from public.profiles p where p.user_id = x.user_id and p.status = 'active') then
    return '{"error": "invalid_grant"}';
  end if;
  -- A replaced key works for 60 seconds more (a lost answer, tried again); after that it means a copy.
  if k.replaced_at < now() - interval '60 seconds' then
    perform app._ai_disconnect(x.id, 'key_reused');
    return '{"error": "invalid_grant"}';
  end if;
  update private.ai_keys set replaced_at = coalesce(replaced_at, now()) where key_hash = p_key_hash;
  perform app._ai_issue(x.id, p_access_hash, p_refresh_hash);
  return '{"ok": true}';
end;
$$;

-- The assistant ends its own connection (RFC 7009): any of its keys will do.
create or replace function app.ai_revoke(p_client uuid, p_key_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select x.id into v_id from private.ai_keys k join public.ai_connections x on x.id = k.connection_id
   where k.key_hash = p_key_hash and x.client_id = p_client;
  if v_id is not null then
    perform app._ai_disconnect(v_id, 'assistant');
  end if;
end;
$$;

revoke execute on function app._ai_redirect_valid(text) from public, anon, authenticated;
revoke execute on function app._ai_redirect_known(text[], text) from public, anon, authenticated;
revoke execute on function app._ai_disconnect(uuid, text) from public, anon, authenticated;
revoke execute on function app._ai_issue(uuid, text, text) from public, anon, authenticated;
revoke execute on function app.ai_register_client(text, text[]) from public, anon, authenticated;
revoke execute on function app.ai_exchange_code(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function app.ai_refresh(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function app.ai_revoke(uuid, text) from public, anon, authenticated;
revoke execute on function app.ai_client_for_approval(uuid, text) from public, anon;
revoke execute on function app.ai_approve(uuid, text, text, text, boolean) from public, anon;
revoke execute on function app.ai_disconnect(uuid) from public, anon;
revoke execute on function app.ai_set_recording(uuid, boolean) from public, anon;
grant execute on function app.ai_register_client(text, text[]) to service_role;
grant execute on function app.ai_exchange_code(uuid, text, text, text, text, text) to service_role;
grant execute on function app.ai_refresh(uuid, text, text, text) to service_role;
grant execute on function app.ai_revoke(uuid, text) to service_role;
grant execute on function app.ai_client_for_approval(uuid, text) to authenticated;
grant execute on function app.ai_approve(uuid, text, text, text, boolean) to authenticated;
grant execute on function app.ai_disconnect(uuid) to authenticated;
grant execute on function app.ai_set_recording(uuid, boolean) to authenticated;
