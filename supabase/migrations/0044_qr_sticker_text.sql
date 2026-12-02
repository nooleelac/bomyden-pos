-- Bò Mỹ Đen POS 0044: the text on the table QR stickers is the branch's own (Cài đặt → Mã QR gọi món → Chữ trên tem).
--
--   branch_settings.qr_sticker   {"title": "...", "hint": "..."}: title = the line above the QR (empty = tên quán),
--                                hint = the line under the table name (empty = "Quét mã để xem thực đơn và gọi món").
--                                title at most 40 characters, hint at most 80
--   set_qr_sticker(p)            settings.edit

alter table branch_settings add column qr_sticker jsonb not null default '{}'::jsonb;

create function qr_sticker_ok(p jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(p) = 'object'
     and not exists (select 1 from jsonb_object_keys(p) k where k not in ('title', 'hint'))
     and (p->'title' is null or (jsonb_typeof(p->'title') = 'string' and char_length(p->>'title') <= 40))
     and (p->'hint' is null or (jsonb_typeof(p->'hint') = 'string' and char_length(p->>'hint') <= 80))
$$;
alter table branch_settings add constraint branch_settings_qr_sticker check (qr_sticker_ok(qr_sticker));

create function set_qr_sticker(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _need('settings.edit');
  if not qr_sticker_ok(coalesce(p, '{}'::jsonb)) then
    raise exception 'Dòng trên mã tối đa 40 ký tự, dòng dưới tên bàn tối đa 80 ký tự';
  end if;
  update branch_settings set qr_sticker = coalesce(p, '{}'::jsonb) where branch_id = my_branch_id();
  perform _audit('qr_sticker', jsonb_build_object('text', p));
end $$;

revoke execute on function set_qr_sticker(jsonb), qr_sticker_ok(jsonb) from public, anon;
grant execute on function set_qr_sticker(jsonb), qr_sticker_ok(jsonb) to authenticated;

-- a new branch_settings column: show it in the shop_settings view too (see 0036)
create or replace view shop_settings with (security_invoker = true) as
  select * from branch_settings where branch_id = my_branch_id();
grant select, update on shop_settings to authenticated;
