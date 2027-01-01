-- T003 R11 What a connected assistant can do in the database (research R11-02, R11-03).
--
-- REVIEW (security): a request with an assistant's key becomes the role `ft_assistant` with the user's own
-- id, for that request only. The role can do exactly what is granted to it below and nothing else: tables
-- and functions added later are closed to it until granted here. supabase/tests/ai_gate.test.sql lists
-- everything the role can reach, so an accidental grant fails the tests. If the gate were ever missing the
-- request would stay anonymous, which can read nothing.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'ft_assistant') then
    create role ft_assistant nologin noinherit;
  end if;
end;
$$;
grant ft_assistant to authenticator;
grant ft_assistant to postgres;
grant usage on schema public, app to ft_assistant;

-- ---------------------------------------------------------------- the gate
create or replace function app.ai_identify(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('sub', x.user_id, 'role', 'ft_assistant', 'assistant_id', x.id, 'assistant_name', x.name)
    from private.ai_keys k
    join public.ai_connections x on x.id = k.connection_id
    join public.profiles p on p.user_id = x.user_id
   where k.key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex')
     and k.kind = 'access' and k.expires_at > now() and x.revoked_at is null and p.status = 'active';
$$;

-- Runs before every API request (PostgREST db_pre_request). Not security definer: such a function may not
-- change the role.
create or replace function app.ai_gate()
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_key    text := nullif(current_setting('request.headers', true), '')::json ->> 'x-ft-assistant';
  v_claims jsonb;
begin
  if v_key is null then
    return;
  end if;
  v_claims := app.ai_identify(v_key);
  if v_claims is null then
    raise sqlstate 'PT401' using message = 'AI_KEY_INVALID';
  end if;
  perform set_config('request.jwt.claims', v_claims::text, true);
  perform set_config('request.jwt.claim.sub', v_claims ->> 'sub', true);
  perform set_config('statement_timeout', '8s', true);
  perform set_config('role', 'ft_assistant', true);
end;
$$;

revoke execute on function app.ai_identify(text) from public;
revoke execute on function app.ai_gate() from public;
grant execute on function app.ai_identify(text) to anon, authenticated, service_role;
grant execute on function app.ai_gate() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'app.ai_gate';
notify pgrst, 'reload config';

-- ---------------------------------------------------------------- reading: own rows, needed columns
do $$
declare
  t record;
begin
  for t in select * from (values
    ('accounts', 'id, user_id, name, type, opening_balance_minor, opening_balance_date, currency, colour, icon, sort_key, group_id, include_in_net_worth, notes, credit_limit_minor, state'),
    ('account_groups', 'id, user_id, name, sort_key, state'),
    ('categories', 'id, user_id, name, kind, parent_id, colour, icon, hidden, state'),
    ('tags', 'id, user_id, name, state'),
    ('payees', 'id, user_id, name, kind, default_category_id, notes, hidden, opening_balance_minor, opening_balance_date, include_in_net_worth, state, interest_mode, statement_sign'),
    ('transactions', 'id, user_id, date, time_of_day, kind, flow, account_id, to_account_id, amount_minor, payee_id, person_action, category_id, lines, tag_ids, notes, reference, status, confirmed, generated, interest_month, user_edited, state, created_at, plan_item_id, plan_month, warranty_until, warranty_note, warranty_dismissed'),
    ('plan_items', 'id, user_id, name, target, payee_id, category_id, card_account_id, person_action, frequency, interval_months, start_month, end_month, amount_varies, terms, notes, state, created_at'),
    ('plan_occurrences', 'id, user_id, item_id, month, amount_minor, skipped, state'),
    ('transaction_templates', 'id, user_id, name, kind, flow, account_id, to_account_id, amount_minor, payee_id, person_action, category_id, lines, tag_ids, notes, plan_item_id, sort_key, hidden, state'),
    ('user_preferences', 'user_id, base_currency, number_format, date_format, fy_start_month, timezone, accounts_view, categories_start, buffer_minor, plan_nudge, plan_checked_month, warranty_first_days, warranty_second_days')
  ) as v(name, cols) loop
    execute format('grant select (%s) on public.%I to ft_assistant', t.cols, t.name);
    execute format('create policy %I on public.%I for select to ft_assistant
                    using (user_id = (select auth.uid()) and (select app.is_active_user()))', t.name || '_assistant', t.name);
  end loop;
end;
$$;

-- Both already select only the caller's rows (`user_id = auth.uid()`); run with the database's rights, they
-- need no rights of the caller's role. Nothing changes for signed-in users.
alter function app.search_transactions(jsonb, jsonb, int) security definer;
alter function app.to_confirm_count() security definer;

grant execute on function app.is_active_user() to ft_assistant;
grant execute on function app.search_transactions(jsonb, jsonb, int) to ft_assistant;
grant execute on function app.to_confirm_count() to ft_assistant;
grant execute on function app.balance_movements() to ft_assistant;
grant execute on function app.category_payee_totals(date, date) to ft_assistant;
grant execute on function app.month_totals(date, date) to ft_assistant;

-- ---------------------------------------------------------------- the assistant itself
create or replace function app.ai_touch()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := (auth.jwt() ->> 'assistant_id')::uuid;
  v    public.ai_connections%rowtype;
begin
  update public.ai_connections x set last_used_at = now()
   where x.id = v_id and x.user_id = auth.uid() and x.revoked_at is null
     and (x.last_used_at is null or x.last_used_at < now() - interval '1 minute');
  select * into v from public.ai_connections x where x.id = v_id and x.user_id = auth.uid() and x.revoked_at is null;
  if not found then
    raise exception 'AI_KEY_INVALID';
  end if;
  return jsonb_build_object('connectionId', v.id, 'userId', v.user_id, 'name', v.name, 'clientId', v.client_id, 'canRecord', v.can_record);
end;
$$;

-- Recording: only with the user's permission on this connection, only transactions, only adding or editing,
-- a few at a time, through the same appliers as the app (constitution VIII).
create or replace function app.ai_record(p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user    uuid := auth.uid();
  v_change  jsonb;
  v_results jsonb := '[]'::jsonb;
begin
  if v_user is null or not app.is_active_user() then
    raise exception 'USER_INACTIVE';
  end if;
  if not exists (select 1 from public.ai_connections x
                  where x.id = (auth.jwt() ->> 'assistant_id')::uuid and x.user_id = v_user
                    and x.revoked_at is null and x.can_record) then
    raise exception 'AI_RECORDING_OFF';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'VALIDATION_FAILED';
  end if;
  if jsonb_array_length(p_changes) not between 1 and 10 then
    raise exception 'VALIDATION_FAILED';
  end if;
  for v_change in select e.value from jsonb_array_elements(p_changes) e loop
    if v_change ->> 'entity' is distinct from 'transaction' or coalesce(v_change ->> 'kind', '') not in ('create', 'update') then
      raise exception 'AI_NOT_ALLOWED';
    end if;
  end loop;

  perform set_config('app.device_type', 'web', true);
  for v_change in select e.value from jsonb_array_elements(p_changes) with ordinality e order by e.ordinality loop
    v_results := v_results || jsonb_build_array(app._apply_one(v_user, v_change, now()));
  end loop;
  perform set_config('app.change_context', '', true);
  perform set_config('app.device_type', '', true);
  return v_results;
end;
$$;

revoke execute on function app.ai_touch() from public, anon, authenticated;
revoke execute on function app.ai_record(jsonb) from public, anon, authenticated;
grant execute on function app.ai_touch() to ft_assistant;
grant execute on function app.ai_record(jsonb) to ft_assistant;

-- ---------------------------------------------------------------- the history names the assistant (FR-018)
-- As 20261013000007_audit.sql, plus `assistant`. Only the gate puts that name in the claims.
create or replace function app.write_audit(
  p_action      public.audit_action,
  p_actor_id    uuid,
  p_actor_ref   text,
  p_target_type text,
  p_target_id   uuid,
  p_target_ref  text,
  p_device_type text default null,
  p_details     jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assistant text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'assistant_name';
begin
  insert into public.audit_events
    (actor_id, actor_ref, action, target_type, target_id, target_ref, device_type, details)
  values
    (p_actor_id, p_actor_ref, p_action, p_target_type, p_target_id, p_target_ref, p_device_type,
     app.redact_details(p_details)
       || (case when v_assistant is null then '{}'::jsonb else jsonb_build_object('assistant', v_assistant) end));
end;
$$;
