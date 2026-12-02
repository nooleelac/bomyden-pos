-- Bò Mỹ Đen POS 0042: két theo máy, ca chốt mỗi ngày, phục vụ/bếp chỉ thu chuyển khoản Pay2S.
--
--   * Két: each device works at one drawer (Trong nhà, Ngoài trời…, chosen on Ca, kept in the browser) and sends it
--     as p_register (0005 already keeps one open shift per register and branch). Nothing changes here for that.
--   * Only whoever keeps a drawer (shift.manage: thu ngân, quản lý, chủ) takes cash, card or a transfer confirmed by
--     hand. Others (phục vụ, bếp) take only transfers the bank reported (ref p2s:…, 0030); such a bill joins this
--     device's drawer if it has an open shift, else the earliest open shift of the branch (it adds no cash).
--   * A shift opened before today's business day start (branch_settings.business_day_start, shop time) takes no more
--     money: close it and open a new one. Same rules as payOrder in src/floor/engine.ts.

-- When today's business day began (shop time, UTC+7), for this session's branch.
create or replace function _business_day_start() returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when now() >= d then d else d - interval '1 day' end
  from (select ((now() at time zone 'Asia/Ho_Chi_Minh')::date
                + coalesce((select business_day_start from branch_settings where branch_id = my_branch_id()), '06:00'::time))
               at time zone 'Asia/Ho_Chi_Minh' as d) x
$$;
revoke execute on function _business_day_start() from public, anon, authenticated;

create or replace function pg_temp.patch(p_fn text, p_old text, p_new text) returns void
language plpgsql as $$
declare
  r record;
  v_def text;
  v_n int := 0;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = p_fn loop
    v_def := replace(pg_get_functiondef(r.oid), E'\r\n', E'\n');
    if position(p_old in v_def) > 0 then
      execute replace(v_def, p_old, p_new);
      v_n := v_n + 1;
    end if;
  end loop;
  if v_n = 0 then raise exception '0042: % does not contain: %', p_fn, p_old; end if;
end $$;

select pg_temp.patch('pay_order',
  $x$  v_code text := 'BMD' || upper(left(replace(p_order::text, '-', ''), 6));
begin$x$,
  $x$  v_code text := 'BMD' || upper(left(replace(p_order::text, '-', ''), 6));
  v_p2s boolean;
begin$x$);

select pg_temp.patch('pay_order',
  $x$  select * into v_shift from shifts where register = p_register and closed_at is null and branch_id = my_branch_id() for share;
  if not found then raise exception 'Chưa mở ca thu ngân: mở ca trước khi thu tiền'; end if;$x$,
  $x$  -- 0042: cash, card and transfers confirmed by hand only for whoever keeps a drawer
  v_p2s := jsonb_typeof(p_payments) = 'array' and jsonb_array_length(p_payments) > 0
           and not exists (select 1 from jsonb_array_elements(p_payments) x
                            where x.value ->> 'method' is distinct from 'bank' or btrim(coalesce(x.value ->> 'ref', '')) not like 'p2s:%');
  if not v_p2s and not has_perm('shift.manage') then
    raise exception 'Tiền mặt, thẻ và chuyển khoản xác nhận tay: đưa khách sang thu ngân. Bạn chỉ thu được chuyển khoản ngân hàng tự báo về (Pay2S).';
  end if;
  select * into v_shift from shifts where register = p_register and closed_at is null and branch_id = my_branch_id() for share;
  if not found and v_p2s then
    select * into v_shift from shifts where closed_at is null and branch_id = my_branch_id() order by opened_at limit 1 for share;
  end if;
  if not found then raise exception 'Chưa mở ca két %: mở ca trước khi thu tiền', p_register; end if;
  if v_shift.opened_at < _business_day_start() then
    raise exception 'Ca két % mở từ hôm trước chưa chốt: chốt ca rồi mở ca mới trước khi thu tiền', v_shift.register;
  end if;$x$);
