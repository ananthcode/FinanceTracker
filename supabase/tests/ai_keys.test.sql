-- R11 T002 Assistants' approvals and keys (FR-002, FR-003; research R11-01).
begin;
select plan(35);

select tests.as_superuser();
update public.profiles set role = 'member' where role = 'owner';
select tests.create_user('ai.owner@example.com', 'owner') as owner_id \gset
select tests.create_user('ai.asha@example.com') as asha_id \gset
select tests.create_user('ai.ravi@example.com') as ravi_id \gset

-- ---------------------------------------------------------------- registering
select throws_ok($$ select app.ai_register_client('X', array['http://evil.example.com/cb']) $$, 'P0001', 'VALIDATION_FAILED', 'plain http is refused');
select throws_ok($$ select app.ai_register_client('X', array['https://good.example.com@evil.example.com/cb']) $$, 'P0001', 'VALIDATION_FAILED', 'a disguised address is refused');
select throws_ok($$ select app.ai_register_client('X', array['javascript:alert(1)']) $$, 'P0001', 'VALIDATION_FAILED', 'other schemes are refused');
select throws_ok($$ select app.ai_register_client('X', array[]::text[]) $$, 'P0001', 'VALIDATION_FAILED', 'an address is required');
select app.ai_register_client('Claude', array['https://claude.example.com/callback']) as web \gset
select app.ai_register_client('Claude Code', array['http://localhost:4000/callback']) as code \gset
select ok(app._ai_redirect_known(array['http://localhost:4000/callback'], 'http://localhost:51234/callback'), 'this computer: any port');
select ok(not app._ai_redirect_known(array['http://localhost:4000/callback'], 'http://localhost:4000/other'), 'this computer: same path only');
select ok(not app._ai_redirect_known(array['http://localhost:4000/callback'], 'http://localhost.evil.example.com/callback'), 'a look-alike of this computer is refused');
select ok(not app._ai_redirect_known(array['https://claude.example.com/callback'], 'https://claude.example.com:8443/callback'), 'https must match exactly');

-- ---------------------------------------------------------------- approving
select tests.authenticate_as(:'asha_id');
select throws_ok(format($$ select app.ai_register_client('X', array['https://x.example.com/']) $$), '42501', null, 'users cannot register assistants directly');
select throws_ok(format($$ select app.ai_exchange_code(%L, 'x', 'x', 'x', 'x', 'x') $$, :'web'), '42501', null, 'users cannot issue keys');
select is(app.ai_client_for_approval(:'web', 'https://evil.example.com/callback'), null, 'the page shows nothing for an unknown address');
select is(app.ai_client_for_approval(:'web', 'https://claude.example.com/callback') ->> 'name', 'Claude', 'the page names the assistant');
select throws_ok(format($$ select app.ai_approve(%L, 'https://evil.example.com/callback', repeat('a', 43), repeat('b', 64), false) $$, :'web'),
                 'P0001', 'VALIDATION_FAILED', 'approval never goes to an unknown address');
select app.ai_approve(:'web', 'https://claude.example.com/callback', repeat('a', 43), tests.sha('code1'), false) as conn \gset
select is((select count(*)::int from public.ai_connections where id = :'conn' and not can_record and host = 'claude.example.com'), 1,
          'approved, recording off, and the address is kept');
select is(app.ai_approve(:'web', 'https://claude.example.com/callback', repeat('a', 43), tests.sha('code2'), false), :'conn'::uuid,
          'approving again keeps one connection');
select tests.authenticate_as(:'ravi_id');
select is((select count(*)::int from public.ai_connections), 0, 'nobody sees another user''s connections');
select ok(not app.ai_disconnect(:'conn'), 'nobody can disconnect another user''s assistant');
select ok(not app.ai_set_recording(:'conn', true), 'nobody can allow recording for another user');
select throws_ok(format($$ update public.ai_connections set can_record = true where id = %L $$, :'conn'), '42501', null, 'connections change only through the app');

-- ---------------------------------------------------------------- code to keys
select tests.as_superuser();
select is(app.ai_exchange_code(:'web', tests.sha('code1'), 'https://claude.example.com/callback', repeat('z', 43), tests.sha('x1'), tests.sha('x2')) ->> 'error',
          'invalid_grant', 'a wrong proof is refused');
select is(app.ai_exchange_code(:'code', tests.sha('code1'), 'https://claude.example.com/callback', repeat('a', 43), tests.sha('x1'), tests.sha('x2')) ->> 'error',
          'invalid_grant', 'another assistant cannot use the code');
select is(app.ai_exchange_code(:'web', tests.sha('code1'), 'https://claude.example.com/callback', repeat('a', 43), tests.sha('a1'), tests.sha('r1')) ->> 'ok',
          'true', 'the right assistant gets keys');
select is(app.ai_identify('a1') ->> 'sub', :'asha_id', 'the key is the user''s');
select is(app.ai_identify('r1'), null, 'a refresh key cannot read data');
select is(app.ai_identify('nope'), null, 'an unknown key is nobody');

-- ---------------------------------------------------------------- replacing keys
select is(app.ai_refresh(:'code', tests.sha('r1'), tests.sha('a2'), tests.sha('r2')) ->> 'error', 'invalid_grant', 'another assistant cannot refresh');
select is(app.ai_refresh(:'web', tests.sha('r1'), tests.sha('a2'), tests.sha('r2')) ->> 'ok', 'true', 'refreshing gives new keys');
select is(app.ai_refresh(:'web', tests.sha('r1'), tests.sha('a3'), tests.sha('r3')) ->> 'ok', 'true', 'a retry within a minute works');
update private.ai_keys set replaced_at = now() - interval '2 minutes' where key_hash = tests.sha('r1');
select is(app.ai_refresh(:'web', tests.sha('r1'), tests.sha('a4'), tests.sha('r4')) ->> 'error', 'invalid_grant', 'an old replaced key is refused');
select is(app.ai_identify('a3'), null, 'and the connection is ended');
select is((select count(*)::int from private.ai_keys where connection_id = :'conn'), 0, 'with all its keys');

-- ---------------------------------------------------------------- a used code, a disabled user, an expired key
select tests.connect_ai(:'asha_id', 'k5') as c5 \gset
select is(app.ai_exchange_code((:'c5'::jsonb ->> 'client')::uuid, tests.sha('c-k5'), 'https://claude.example.com/callback', repeat('a', 43), tests.sha('x5'), tests.sha('y5')) ->> 'error',
          'invalid_grant', 'a code works once');
select is(app.ai_identify('k5'), null, 'using it twice ends the connection');
select tests.connect_ai(:'asha_id', 'k6') as c6 \gset
update public.profiles set status = 'disabled' where user_id = :'asha_id';
select is(app.ai_identify('k6'), null, 'a disabled user''s assistant is refused at once');
update public.profiles set status = 'active' where user_id = :'asha_id';
update private.ai_keys set expires_at = now() - interval '1 second' where key_hash = tests.sha('k6');
select is(app.ai_identify('k6'), null, 'an expired key is refused');

select * from finish();
rollback;
