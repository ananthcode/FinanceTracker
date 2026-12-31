-- T003 R11 Saved reports, and the readers the report blocks need (research R11-05; FR-009, FR-012).

create table public.ai_reports (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 120),
  -- What to show, never the figures: they are calculated each time the report opens.
  design     jsonb not null check (jsonb_typeof(design) = 'object' and octet_length(design::text) <= 65536),
  -- The assistant that designed it, or null for the app's own example.
  made_by    text check (made_by is null or char_length(made_by) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_reports_user_idx on public.ai_reports (user_id, updated_at desc);

alter table public.ai_reports enable row level security;
revoke all on public.ai_reports from anon, authenticated;
grant select on public.ai_reports to authenticated, ft_assistant;
create policy ai_reports_select_own on public.ai_reports
  for select to authenticated, ft_assistant
  using (user_id = (select auth.uid()) and (select app.is_active_user()));

-- Saves a new report (p_id null) or changes one. The web server checks the design against its schema before
-- saving and again on opening, so a design saved any other way is at worst not shown.
create or replace function app.ai_report_save(p_id uuid, p_title text, p_design jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_id   uuid;
begin
  if v_user is null or not app.is_active_user() then
    raise exception 'USER_INACTIVE';
  end if;
  if p_id is null then
    perform pg_advisory_xact_lock(hashtextextended('ai:' || v_user::text, 0));
    if (select count(*) from public.ai_reports r where r.user_id = v_user) >= 200 then
      raise exception 'LIMIT_REACHED';
    end if;
    insert into public.ai_reports (user_id, title, design, made_by)
    values (v_user, p_title, p_design, auth.jwt() ->> 'assistant_name') returning id into v_id;
  else
    -- The words are now this assistant's.
    update public.ai_reports r set title = p_title, design = p_design, updated_at = now(),
                                   made_by = coalesce(auth.jwt() ->> 'assistant_name', r.made_by)
     where r.id = p_id and r.user_id = v_user returning r.id into v_id;
    if v_id is null then
      raise exception 'NOT_FOUND';
    end if;
  end if;
  perform app.write_audit('ai_report_saved'::public.audit_action, v_user, null, 'ai_report', v_id, null, 'web',
                          jsonb_build_object('ownerId', v_user, 'change', case when p_id is null then 'created' else 'edited' end));
  return v_id;
end;
$$;

-- Renaming and deleting are the user's own (FR-012): not granted to assistants.
create or replace function app.ai_report_rename(p_id uuid, p_title text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_active_user() then
    raise exception 'USER_INACTIVE';
  end if;
  update public.ai_reports r set title = p_title, design = jsonb_set(r.design, '{title}', to_jsonb(p_title)), updated_at = now()
   where r.id = p_id and r.user_id = auth.uid();
  if not found then
    return false;
  end if;
  perform app.write_audit('ai_report_saved'::public.audit_action, auth.uid(), null, 'ai_report', p_id, null, 'web',
                          jsonb_build_object('ownerId', auth.uid(), 'change', 'renamed'));
  return true;
end;
$$;

create or replace function app.ai_report_delete(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_active_user() then
    raise exception 'USER_INACTIVE';
  end if;
  delete from public.ai_reports r where r.id = p_id and r.user_id = auth.uid();
  if not found then
    return false;
  end if;
  perform app.write_audit('ai_report_deleted'::public.audit_action, auth.uid(), null, 'ai_report', p_id, null, 'web',
                          jsonb_build_object('ownerId', auth.uid()));
  return true;
end;
$$;

-- ---------------------------------------------------------------- readers for the blocks
-- Counted category postings per month and category: `trend` for chosen categories, and `matrix`.
create or replace function app.category_month_totals(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not app.is_active_user() then
    raise exception 'USER_INACTIVE';
  end if;
  perform app._report_range(p_from, p_to);
  return coalesce((
    select jsonb_agg(jsonb_build_object('month', to_char(x.month, 'YYYY-MM-DD'), 'kind', x.kind,
                                        'categoryId', x.category_id, 'totalMinor', x.total::text) order by x.month)
      from (select date_trunc('month', p.date)::date as month, p.category_kind as kind, p.category_id, sum(p.effect) as total
              from private.transaction_postings p
             where p.user_id = v_user and p.posting_type = 'category' and p.counted and p.date between p_from and p_to
             group by 1, 2, 3 having sum(p.effect) <> 0) x), '[]'::jsonb);
end;
$$;

-- Income and spending per day: `calendar`.
create or replace function app.day_totals(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not app.is_active_user() then
    raise exception 'USER_INACTIVE';
  end if;
  perform app._report_range(p_from, p_to);
  return coalesce((
    select jsonb_agg(jsonb_build_object('date', to_char(x.date, 'YYYY-MM-DD'), 'incomeMinor', x.income::text,
                                        'spendingMinor', x.spending::text) order by x.date)
      from (select p.date,
                   sum(case when p.category_kind = 'income' then p.effect else 0 end) as income,
                   sum(case when p.category_kind = 'expense' then p.effect else 0 end) as spending
              from private.transaction_postings p
             where p.user_id = v_user and p.posting_type = 'category' and p.counted and p.date between p_from and p_to
             group by p.date) x), '[]'::jsonb);
end;
$$;

revoke execute on function app.ai_report_save(uuid, text, jsonb) from public, anon;
revoke execute on function app.ai_report_rename(uuid, text) from public, anon;
revoke execute on function app.ai_report_delete(uuid) from public, anon;
revoke execute on function app.category_month_totals(date, date) from public, anon;
revoke execute on function app.day_totals(date, date) from public, anon;
grant execute on function app.ai_report_save(uuid, text, jsonb) to authenticated, ft_assistant;
grant execute on function app.ai_report_rename(uuid, text) to authenticated;
grant execute on function app.ai_report_delete(uuid) to authenticated;
grant execute on function app.category_month_totals(date, date) to authenticated, ft_assistant;
grant execute on function app.day_totals(date, date) to authenticated, ft_assistant;

-- ---------------------------------------------------------------- reset and erasure, as R9 plus R11
create or replace function app._reset_user_data(p_user uuid, p_device text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_removed jsonb;
  v_n       integer;
begin
  if p_device is null or p_device not in ('web', 'android') then
    raise exception 'VALIDATION_FAILED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sync:' || p_user::text, 0));

  -- R11: saved reports belong to the data they show.
  delete from public.ai_reports r where r.user_id = p_user;
  -- Children first: transactions (postings cascade) use plan items; plan items and rates use accounts,
  -- payees and categories.
  -- R9: attachment records first (their files are removed by the server route, research R9-03).
  delete from public.attachments a where a.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := jsonb_build_object('attachments', v_n);
  delete from public.transactions t where t.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := v_removed || jsonb_build_object('transactions', v_n);
  -- Templates use accounts, payees, categories and plan items.
  delete from public.transaction_templates x where x.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := v_removed || jsonb_build_object('templates', v_n);
  delete from public.plan_occurrences o where o.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := v_removed || jsonb_build_object('planMonths', v_n);
  delete from public.plan_items i where i.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := v_removed || jsonb_build_object('planItems', v_n);
  delete from public.person_rates r where r.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := v_removed || jsonb_build_object('rates', v_n);
  delete from public.payees y where y.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := v_removed || jsonb_build_object('payees', v_n);
  delete from public.tags t where t.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := v_removed || jsonb_build_object('tags', v_n);
  delete from public.categories c where c.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := v_removed || jsonb_build_object('categories', v_n);
  delete from public.accounts a where a.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := v_removed || jsonb_build_object('accounts', v_n);
  delete from public.account_groups g where g.user_id = p_user;
  get diagnostics v_n = row_count;
  v_removed := v_removed || jsonb_build_object('groups', v_n);

  -- Their history, as the R4 erasure does; and the replay memory of their changes.
  delete from public.audit_events e
   where e.target_type in ('account', 'account_group', 'category', 'tag', 'payee', 'transaction', 'person_rate',
                           'plan_item', 'plan_month', 'template', 'attachment', 'ai_report')
     and e.details ->> 'ownerId' = p_user::text;
  delete from private.applied_changes c where c.user_id = p_user;

  update public.user_preferences p set categories_start = null, plan_checked_month = null where p.user_id = p_user;
  -- The reset point (research R5-03): older cursors start over; older changes are refused.
  insert into private.data_resets (user_id, reset_at, reset_seq)
  values (p_user, now(), nextval('sync.seq'))
  on conflict (user_id) do update set reset_at = excluded.reset_at, reset_seq = excluded.reset_seq;

  perform app.write_audit('data_reset'::public.audit_action, auth.uid(), null, 'user', p_user, null, p_device,
                          jsonb_build_object('ownerId', p_user));
  return v_removed;
end;
$$;

create or replace function app.scrub_user_from_audit(p_user uuid, p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(p_email);
  v_ref text := 'erased:' || gen_random_uuid()::text;
  v_digest text := encode(extensions.digest(lower(p_email), 'sha256'), 'hex');
begin
  if exists (select 1 from public.profiles where user_id = p_user and role = 'owner') then
    raise exception 'CANNOT_TARGET_OWNER';
  end if;

  delete from public.audit_events
   where target_type in ('account', 'account_group', 'category', 'tag', 'payee', 'transaction', 'person_rate',
                         'plan_item', 'plan_month', 'template', 'attachment', 'ai_report', 'ai_connection')
     and details ->> 'ownerId' = p_user::text;

  update public.audit_events
     set actor_id  = case when actor_id = p_user then null else actor_id end,
         target_id = case when target_id = p_user then null else target_id end,
         actor_ref = case when actor_id = p_user or lower(actor_ref) = v_email then v_ref else actor_ref end,
         target_ref = case when target_id = p_user or lower(target_ref) = v_email then v_ref else target_ref end,
         details   = details - 'emailRef'
   where actor_id = p_user or target_id = p_user
      or lower(actor_ref) = v_email or lower(target_ref) = v_email
      or details ->> 'emailRef' = v_digest;

  delete from public.invitations where email = v_email;
  delete from private.sign_in_attempts where email = v_email;
  delete from private.rate_limits where bucket = 'reset:' || v_digest;
  return v_ref;
end;
$$;
