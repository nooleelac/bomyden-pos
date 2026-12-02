-- Bò Mỹ Đen POS 0043: thông báo cho chủ quán và quản lý theo người bật thông báo; thông báo chốt ca đầy đủ.
--
--   * A device got the money notices (thu tiền, tiền về, mở / chốt ca, 0041) and the alerts (két lệch…, 0029) only
--     while its LAST signed-in person was chủ quán / quản lý: an owner's phone that a phục vụ had just used missed the
--     chốt ca of 02/12. Now push_subscriptions remembers who turned notifications on (staff_id, set by push_subscribe
--     and by push_claim, "Luôn nhận thông báo của tôi trên máy này"); such a device gets them whoever is signed in.
--     The last signed-in rule stays for the others.
--   * 🔒 Chốt ca says who closed which drawer, counted vs expected and the difference, and opens Báo cáo chốt ca.

alter table push_subscriptions add column if not exists staff_id uuid references staff(id) on delete set null;

-- Devices with notifications on that belong to someone who sees revenue (audit.view): turned on by them, or last
-- signed in by them.
create or replace function _boss_devices() returns setof uuid
language sql stable security definer set search_path = public as $$
  select d.device_id
  from (select distinct on (ss.device_id) ss.device_id, ss.staff_id
          from staff_sessions ss
         where ss.device_id in (select device_id from push_subscriptions)
         order by ss.device_id, ss.started_at desc) d
  join staff st on st.id = d.staff_id
  where st.active and role_can(st.role::text, 'audit.view')
  union
  select ps.device_id from push_subscriptions ps join staff st on st.id = ps.staff_id
  where st.active and role_can(st.role::text, 'audit.view')
$$;
revoke execute on function _boss_devices() from public, anon, authenticated;

-- 0041: thu tiền, mở / chốt ca for this branch's bosses
create or replace function _money_devices(p_except uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(b.id), '{}')
  from (select distinct x as id from _boss_devices() x) b
  join devices dv on dv.id = b.id
  where dv.branch_id is not distinct from my_branch_id() and b.id is distinct from p_except
$$;
revoke execute on function _money_devices(uuid) from public, anon, authenticated;

-- 0041 / 0032: tiền về
create or replace function _pay_devices() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x), '{}') from _boss_devices() x
$$;
revoke execute on function _pay_devices() from public, anon, authenticated;

-- 0029: cảnh báo kiểm soát
create or replace function _alert_devices(p_except uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct x), '{}') from _boss_devices() x where x is distinct from p_except
$$;
revoke execute on function _alert_devices(uuid) from public, anon, authenticated;

-- Turning notifications on records who did it.
create or replace function push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
declare v_device uuid := my_device_id();
begin
  if v_device is null then raise exception 'Máy chưa được đăng ký'; end if;
  insert into push_subscriptions (endpoint, p256dh, auth, device_id, staff_id) values (p_endpoint, p_p256dh, p_auth, v_device, my_staff_id())
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, device_id = excluded.device_id, staff_id = excluded.staff_id;
end $$;

-- "Luôn nhận thông báo của tôi trên máy này": this device's notifications belong to the signed-in person.
create or replace function push_claim(p_endpoint text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_staff_id() is null then raise exception 'Đăng nhập trước'; end if;
  update push_subscriptions set staff_id = my_staff_id() where endpoint = p_endpoint and device_id = my_device_id();
  if not found then raise exception 'Máy này chưa bật thông báo: bấm Bật thông báo trước'; end if;
end $$;
revoke execute on function push_claim(text) from public, anon;
grant execute on function push_claim(text) to authenticated;

-- Whose notifications this device keeps ('' when nobody claimed it).
create or replace function push_owner(p_endpoint text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select st.name from push_subscriptions ps join staff st on st.id = ps.staff_id
                    where ps.endpoint = p_endpoint and ps.device_id = my_device_id()), '')
$$;
revoke execute on function push_owner(text) from public, anon;
grant execute on function push_owner(text) to authenticated;

create or replace function push_on_shift() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_actor text := _push_actor();
  v_diff int;
begin
  if tg_op = 'INSERT' then
    perform _push_queue('shift', '🔓 Mở ca ' || new.register, coalesce(nullif(v_actor, '') || ' ', '') || 'mở ca két ' || new.register
                          || ' (tiền lẻ ' || _push_vnd(new.opening_float) || ')', '#/bao-cao-ca', 'shift-' || new.id);
  elsif new.closed_at is not null and old.closed_at is null then
    v_diff := coalesce(new.counted_cash, 0) - coalesce(new.expected_cash, 0);
    perform _push_queue('shift',
      '🔒 Chốt ca ' || new.register || case when v_diff = 0 then ' · khớp' when v_diff < 0 then ' · thiếu ' || _push_vnd(-v_diff) else ' · dư ' || _push_vnd(v_diff) end,
      coalesce(nullif(v_actor, '') || ' ', '') || 'chốt ca: đếm ' || _push_vnd(coalesce(new.counted_cash, 0))
        || ', dự kiến ' || _push_vnd(coalesce(new.expected_cash, 0))
        || coalesce(' · ' || nullif(left(btrim(new.note), 60), ''), ''),
      '#/bao-cao-ca/' || new.id, 'shift-close-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'push shift: %', sqlerrm;
  return null;
end $$;
