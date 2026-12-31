-- R6 reader, quicker after a large import (found by the R11 speed test, SC-005). Right after thousands of
-- rows arrive for a user, the planner still expects none, and the extra condition on t.user_id made it look
-- up every posting's transaction through the user's whole list (45 s for 20,000). A posting belongs to the
-- same user as its transaction (it is written from it by trigger), so p.user_id alone decides whose it is.
create or replace function app.category_payee_totals(p_from date, p_to date)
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
    select jsonb_agg(jsonb_build_object('kind', x.kind, 'categoryId', x.category_id, 'payeeId', x.payee_id,
                                        'totalMinor', x.total::text))
      from (select p.category_kind as kind, p.category_id, t.payee_id, sum(p.effect) as total
              from private.transaction_postings p
              join public.transactions t on t.id = p.transaction_id
             where p.user_id = v_user and p.posting_type = 'category' and p.counted
               and p.date between p_from and p_to
             group by p.category_kind, p.category_id, t.payee_id
            having sum(p.effect) <> 0) x), '[]'::jsonb);
end;
$$;
