-- R11 pgTAP helpers for connected assistants. LOCAL database only.
begin;
select plan(1);

create or replace function tests.sha(p_text text) returns text language sql immutable set search_path = ''
as $$ select encode(extensions.digest(p_text, 'sha256'), 'hex') $$;

-- Connects an assistant for a user as the app does; its access key is p_key, its refresh key 'r-' || p_key.
create or replace function tests.connect_ai(p_user uuid, p_key text, p_record boolean default false)
returns jsonb
language plpgsql
as $$
declare
  v_client uuid;
  v_conn   uuid;
begin
  perform tests.as_superuser();
  v_client := app.ai_register_client('Claude', array['https://claude.example.com/callback']);
  perform tests.authenticate_as(p_user);
  v_conn := app.ai_approve(v_client, 'https://claude.example.com/callback', repeat('a', 43), tests.sha('c-' || p_key), p_record);
  perform tests.as_superuser();
  perform app.ai_exchange_code(v_client, tests.sha('c-' || p_key), 'https://claude.example.com/callback', repeat('a', 43),
                               tests.sha(p_key), tests.sha('r-' || p_key));
  return jsonb_build_object('client', v_client, 'connection', v_conn);
end;
$$;

-- What PostgREST does for a request that carries an assistant's key: anonymous, then the gate.
create or replace function tests.as_assistant(p_key text)
returns void
language plpgsql
as $$
begin
  perform tests.as_superuser();
  perform set_config('request.headers', json_build_object('x-ft-assistant', p_key)::text, true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  perform app.ai_gate();
end;
$$;

grant execute on all functions in schema tests to anon, authenticated;
revoke execute on function tests.att_object(uuid, uuid, bigint, text, interval) from anon, authenticated;

select pass('AI helpers installed');
select * from finish();
commit;
