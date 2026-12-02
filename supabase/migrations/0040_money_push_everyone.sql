-- Bò Mỹ Đen POS 0040: thông báo tiền lại gửi cho mọi người như trước 0039 (chủ quán chọn giữ cho toàn bộ nhân viên).
-- _push_queue as in 0015, _pay_devices as in 0032 (everyone who takes payments); _money_devices is dropped.

create or replace function _push_queue(p_kind text, p_title text, p_body text, p_url text, p_tag text, p_lines uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from push_subscriptions) then return; end if;
  insert into push_outbox (kind, title, body, url, tag, actor, exclude_device, lines)
  values (p_kind, p_title, p_body, p_url, p_tag, _push_actor(), my_device_id(), p_lines);
exception when others then
  raise warning 'push queue: %', sqlerrm;
end $$;

create or replace function _pay_devices() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(d.device_id), '{}')
  from (select distinct on (ss.device_id) ss.device_id, ss.staff_id
          from staff_sessions ss
         where ss.device_id in (select device_id from push_subscriptions)
         order by ss.device_id, ss.started_at desc) d
  join staff st on st.id = d.staff_id
  where st.active and role_can(st.role::text, 'pay.collect')
$$;
revoke execute on function _pay_devices() from public, anon, authenticated;

drop function if exists _money_devices(uuid);
