-- Bò Mỹ Đen POS 0041: thông báo đẩy về tiền chỉ cho chủ quán và quản lý (như 0039; 0040 đã trả lại, nay chốt lại).
-- Thu ngân vẫn nghe đọc to tiền về ở màn Thu ngân: đó là app, không phải thông báo đẩy.
--
-- Money notices go only to devices whose last signed-in person may see revenue (audit.view: "Xem nhật ký và Quản lý
-- doanh thu", chủ quán and quản lý by default):
--   💵 Thu tiền (paid), 🔓 Mở ca / 🔒 Chốt ca with the cash counted (shift): devices of the branch where it happened;
--   🏦 Tiền về (bank, 0032): every such device, as before but no longer thu ngân.
-- Phục vụ, thu ngân and bếp keep the work notices: mở bàn, gửi bếp, món xong, huỷ, giục, gọi tính tiền, khách gọi.

-- Devices of this branch with notifications on whose last signed-in person sees revenue, except p_except.
create or replace function _money_devices(p_except uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(d.device_id), '{}')
  from (select distinct on (ss.device_id) ss.device_id, ss.staff_id
          from staff_sessions ss
         where ss.device_id in (select device_id from push_subscriptions)
         order by ss.device_id, ss.started_at desc) d
  join staff st on st.id = d.staff_id
  join devices dv on dv.id = d.device_id
  where st.active and role_can(st.role::text, 'audit.view')
    and dv.branch_id is not distinct from my_branch_id()
    and d.device_id is distinct from p_except
$$;
revoke execute on function _money_devices(uuid) from public, anon, authenticated;

create or replace function _push_queue(p_kind text, p_title text, p_body text, p_url text, p_tag text, p_lines uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_only uuid[];
begin
  if not exists (select 1 from push_subscriptions) then return; end if;
  if p_kind in ('paid', 'shift') then
    v_only := _money_devices(my_device_id());
    if cardinality(v_only) = 0 then return; end if;
  end if;
  insert into push_outbox (kind, title, body, url, tag, actor, exclude_device, lines, only_devices)
  values (p_kind, p_title, p_body, p_url, p_tag, _push_actor(), my_device_id(), p_lines, v_only);
exception when others then
  raise warning 'push queue: %', sqlerrm;
end $$;

-- 🏦 Tiền về: chủ quán and quản lý only (was everyone who takes payments). Thu ngân still hears it read aloud at the
-- till when "Đọc to tiền về" is on (Cài đặt → Thông báo), which is the app itself, not a push.
create or replace function _pay_devices() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(d.device_id), '{}')
  from (select distinct on (ss.device_id) ss.device_id, ss.staff_id
          from staff_sessions ss
         where ss.device_id in (select device_id from push_subscriptions)
         order by ss.device_id, ss.started_at desc) d
  join staff st on st.id = d.staff_id
  where st.active and role_can(st.role::text, 'audit.view')
$$;
revoke execute on function _pay_devices() from public, anon, authenticated;
