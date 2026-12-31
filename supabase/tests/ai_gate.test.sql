-- R11 T004 What a connected assistant can and cannot do (FR-004, FR-005, FR-014, FR-018; SC-004).
begin;
select plan(41);
grant usage on schema tests, extensions to ft_assistant;
grant execute on all functions in schema tests to ft_assistant;
grant usage on all sequences in schema tests to ft_assistant;

select tests.as_superuser();
update public.profiles set role = 'member' where role = 'owner';
-- The worst case: the assistant of the app's owner.
select tests.create_user('aig.owner@example.com', 'owner') as owner_id \gset
select tests.create_user('aig.ravi@example.com') as ravi_id \gset
select tests.tx_world(:'owner_id') as w \gset
select tests.tx_world(:'ravi_id') as wr \gset
select tests.connect_ai(:'owner_id', 'read') as cr \gset
select tests.connect_ai(:'owner_id', 'write', true) as cw \gset

-- ---------------------------------------------------------------- the whole reach of the role
select tests.as_superuser();
select is((select array_agg(distinct table_name::text order by table_name::text) from information_schema.role_column_grants
            where grantee in ('ft_assistant', 'PUBLIC') and table_schema in ('public', 'app', 'private', 'audit', 'sync')),
          array['account_groups', 'accounts', 'ai_reports', 'categories', 'payees', 'plan_items', 'plan_occurrences', 'tags',
                'transaction_templates', 'transactions', 'user_preferences'],
          'tables an assistant can reach (a new one needs a decision, research R11-03)');
select is((select array_agg(distinct privilege_type::text) from information_schema.role_column_grants
            where grantee = 'ft_assistant'), array['SELECT'], 'and only to read');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app') and has_function_privilege('ft_assistant', p.oid, 'execute')
              and p.prorettype <> 'trigger'::regtype
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
          array['ai_record', 'ai_report_save', 'ai_touch', 'balance_movements', 'category_month_totals', 'category_payee_totals',
                'day_totals', 'is_active_user', 'month_totals', 'redact_details', 'search_transactions', 'to_confirm_count'],
          'functions an assistant can reach');
select is((select count(*)::int from pg_auth_members m join pg_roles r on r.oid = m.member where r.rolname = 'ft_assistant'), 0,
          'the role inherits nothing');
select is((select rolbypassrls or rolsuper or rolcanlogin or rolcreaterole from pg_roles where rolname = 'ft_assistant'), false, 'and has no special rights');
select ok(exists (select 1 from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
                   where r.rolname = 'authenticator' and 'pgrst.db_pre_request=app.ai_gate' = any(s.setconfig)), 'the gate runs before each request');

-- ---------------------------------------------------------------- the gate
select set_config('request.headers', '{"x-ft-assistant": "wrong"}', true);
select throws_ok($$ select app.ai_gate() $$, 'PT401', 'AI_KEY_INVALID', 'an unknown key is refused');
select set_config('request.headers', '{}', true);
select tests.authenticate_as(:'owner_id');
select lives_ok($$ select app.ai_gate() $$, 'without a key the gate does nothing');
select is(current_user::text, 'authenticated', 'and the user stays who they are');
select tests.as_assistant('read');
select is(current_user::text, 'ft_assistant', 'with a key the request becomes the limited role');
select is(app.ai_touch() ->> 'userId', :'owner_id', 'for the key''s user');

-- ---------------------------------------------------------------- reading
select is((select count(*)::int from public.accounts), 3, 'it reads the user''s accounts and nobody else''s');
select is((select count(*)::int from public.payees where user_id = :'ravi_id'), 0, 'not another user''s');
select is(jsonb_array_length(app.search_transactions() -> 'rows'), 0, 'the search works');
select is(app.to_confirm_count(), 0, 'so does the count to confirm');
select is(app.day_totals('2026-10-01', '2026-10-31'), '[]'::jsonb, 'and the daily totals');
select throws_ok('select * from public.profiles', '42501', null, 'no profiles (email, role)');
select throws_ok('select * from public.invitations', '42501', null, 'no invitations');
select throws_ok('select * from public.audit_events', '42501', null, 'no history');
select throws_ok('select * from public.attachments', '42501', null, 'no attachments');
select throws_ok('select * from public.ai_connections', '42501', null, 'no list of assistants');
select throws_ok('select server_seq from public.accounts', '42501', null, 'no internal columns');
select throws_ok('select * from private.ai_keys', '42501', null, 'no keys');

-- ---------------------------------------------------------------- never, even when it may record
select tests.as_assistant('write');
select throws_ok($$ select app.reset_my_data('web') $$, '42501', null, 'no reset');
select throws_ok($$ select app.load_demo_data('[]', 'web') $$, '42501', null, 'no demo load');
select throws_ok($$ select app.import_begin('web') $$, '42501', null, 'no import');
select throws_ok($$ select app.apply_changes('[]', 'web') $$, '42501', null, 'no general changes');
select throws_ok($$ update public.user_preferences set buffer_minor = 0 $$, '42501', null, 'no settings');
select throws_ok(format($$ select app.ai_set_recording(%L, true) $$, (:'cr'::jsonb ->> 'connection')), '42501', null, 'it cannot give itself permission');
select throws_ok($$ select app.ai_record(jsonb_build_array(tests.lchange('account', gen_random_uuid(), 'create', tests.account_fields('X', 'bank', '1')))) $$,
                 'P0001', 'AI_NOT_ALLOWED', 'recording is for transactions only');
select throws_ok($$ select app.ai_record(jsonb_build_array(tests.lchange('transaction', gen_random_uuid(), 'delete'))) $$,
                 'P0001', 'AI_NOT_ALLOWED', 'and never deletes');

-- ---------------------------------------------------------------- recording
select gen_random_uuid() as tx \gset
select tests.lchange('transaction', :'tx', 'create', tests.tx_fields('expense', (:'w'::jsonb ->> 'cash')::uuid, '45000')) as change \gset
select tests.as_assistant('read');
select throws_ok(format($$ select app.ai_record(jsonb_build_array(%L::jsonb)) $$, :'change'), 'P0001', 'AI_RECORDING_OFF', 'nothing is recorded without permission');
select tests.as_assistant('write');
select is(app.ai_record(jsonb_build_array(:'change'::jsonb)) -> 0 ->> 'status', 'applied', 'with permission it is recorded');
select is(app.ai_record(jsonb_build_array(:'change'::jsonb)) -> 0 ->> 'status', 'duplicate', 'the same change again is recorded once');
select tests.as_superuser();
select is((select details ->> 'assistant' from public.audit_events where target_id = :'tx' and action = 'transaction_created'), 'Claude',
          'the history names the assistant');
select is((select actor_id from public.audit_events where target_id = :'tx' and action = 'transaction_created'), :'owner_id'::uuid, 'and the user it acted for');
select tests.as_superuser();
select tests.authenticate_as(:'owner_id');
select app.ai_set_recording((:'cw'::jsonb ->> 'connection')::uuid, false);
select tests.as_assistant('write');
select throws_ok(format($$ select app.ai_record(jsonb_build_array(%L::jsonb)) $$, :'change'), 'P0001', 'AI_RECORDING_OFF', 'switching it off works at once');

-- ---------------------------------------------------------------- saved reports
select app.ai_report_save(null, 'My year', '{"title":"My year"}') as report \gset
select tests.as_superuser();
select is((select made_by from public.ai_reports where id = :'report'), 'Claude', 'a report says who designed it');
select tests.as_superuser();
select tests.authenticate_as(:'ravi_id');
select is((select count(*)::int from public.ai_reports), 0, 'reports are private');
select throws_ok(format($$ select app.ai_report_save(%L, 'Mine', '{}') $$, :'report'), 'P0001', 'NOT_FOUND', 'and cannot be changed by others');
select tests.as_superuser();
select tests.authenticate_as(:'owner_id');
select app.reset_my_data('web');
select is((select count(*)::int from public.ai_reports), 0, 'a data reset removes them');

select * from finish();
rollback;
