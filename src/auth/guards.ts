// Which screens a person may open (hash routes), from the permissions the owner gave their role (permissions.ts,
// Nhân viên → Phân quyền). The server enforces the same permissions with RLS and has_perm() in every RPC (0009);
// these guards only keep people off screens they cannot use.

import { roleCan, roleCanAny, type Perm, type PermMatrix } from './permissions'
import { ROLES, type Role } from './types'

/** Manager or owner by role (labels only; what someone may do comes from their permissions). */
export const isManager = (r: Role | null | undefined): boolean => r === 'manager' || r === 'owner'

export type Screen = 'floor' | 'floor-setup' | 'kitchen' | 'cashier' | 'shift' | 'staff' | 'menu-order' | 'menu-soldout' | 'menu-admin' | 'settings' | 'payment-settings' | 'print-settings' | 'receipt-template' | 'branches' | 'opening-hours' | 'guest-qr' | 'online-settings' | 'notify-settings' | 'theme-settings' | 'orders' | 'bills' | 'revenue' | 'control' | 'shift-reports'

/** A screen opens with any one of these permissions. */
const ACCESS: Record<Screen, Perm[]> = {
  floor: ['order.take'],
  'floor-setup': ['tables.edit', 'tables.temp'],
  kitchen: ['kitchen.work'],
  cashier: ['pay.collect'],
  shift: ['shift.manage'],
  staff: ['staff.manage', 'devices.manage', 'audit.view', 'settings.edit'],
  'menu-order': ['order.take'],
  'menu-soldout': ['order.take', 'menu.soldout'],
  'menu-admin': ['menu.edit'],
  settings: ['order.take', 'shift.manage', 'menu.soldout', 'menu.edit', 'tables.edit', 'tables.temp', 'staff.manage', 'devices.manage', 'audit.view', 'settings.edit'],
  'payment-settings': ['settings.edit'],
  // the printer is set per device, by whoever works the till
  'print-settings': ['pay.collect', 'shift.manage', 'settings.edit'],
  'receipt-template': ['settings.edit'],
  // the owner's only (canOpen), whatever the permission table says
  branches: [],
  'opening-hours': ['settings.edit'],
  // printing the QR stickers goes with the tables; turning guest ordering on / off with the shop settings
  'guest-qr': ['tables.edit', 'settings.edit'],
  'online-settings': ['settings.edit'],
  // per device: anyone who works the floor, the kitchen or the till chooses their own notices
  'notify-settings': ['order.take', 'kitchen.work', 'pay.collect', 'shift.manage', 'settings.edit', 'audit.view'],
  // the branch's colours: whoever sets the shop up (owner, manager)
  'theme-settings': ['settings.edit'],
  orders: ['order.take'],
  // Lịch sử hoá đơn and Doanh thu go with Xem nhật ký (owner and manager by default); thu ngân only reprints the
  // bills it just took, from Thu ngân (billVisible)
  bills: ['audit.view'],
  revenue: ['audit.view'],
  // Báo cáo chốt ca: every drawer's counts and differences, for whoever sees revenue
  'shift-reports': ['audit.view'],
  // huỷ món, giảm giá, in lại, két lệch, xoá: for whoever reads the audit log (0029)
  control: ['audit.view'],
}

export const SCREEN_LABEL: Record<Screen, string> = {
  floor: 'Sơ đồ bàn',
  'floor-setup': 'Cài đặt bàn',
  kitchen: 'Màn hình bếp',
  cashier: 'Thu ngân',
  shift: 'Ca thu ngân',
  staff: 'Nhân viên',
  'menu-order': 'Gọi món',
  'menu-soldout': 'Hết món',
  'menu-admin': 'Quản lý thực đơn',
  settings: 'Cài đặt',
  'payment-settings': 'Thanh toán',
  'print-settings': 'Máy in',
  'receipt-template': 'Mẫu in',
  branches: 'Chi nhánh',
  'opening-hours': 'Giờ làm việc',
  'guest-qr': 'Mã QR gọi món',
  'online-settings': 'Đặt hàng online',
  'notify-settings': 'Thông báo',
  'theme-settings': 'Giao diện',
  orders: 'Đơn',
  bills: 'Quản lý hoá đơn',
  revenue: 'Quản lý doanh thu',
  control: 'Kiểm soát thất thoát',
  'shift-reports': 'Báo cáo chốt ca',
}

/** The screen a route opens: #/ban, #/ban/caidat, #/bep/…, #/thu-ngan/…, #/ca, #/nhan-vien, #/cai-dat, menu routes. */
export function screenOf(route: string[]): Screen {
  const [top = '', sub] = route
  if (top === '' || top === 'ban') return sub === 'caidat' ? 'floor-setup' : 'floor'
  if (top === 'bep') return 'kitchen'
  if (top === 'thu-ngan') return 'cashier'
  if (top === 'ca') return 'shift'
  if (top === 'nhan-vien') return 'staff'
  if (top === 'cai-dat') return sub === 'thanh-toan' ? 'payment-settings' : sub === 'may-in' ? 'print-settings' : sub === 'mau-in' ? 'receipt-template' : sub === 'chi-nhanh' ? 'branches' : sub === 'gio-lam' ? 'opening-hours' : sub === 'ma-qr' ? 'guest-qr' : sub === 'dat-hang' ? 'online-settings' : sub === 'thong-bao' ? 'notify-settings' : sub === 'giao-dien' ? 'theme-settings' : 'settings'
  if (top === 'don') return 'orders'
  if (top === 'hoa-don') return 'bills'
  if (top === 'doanh-thu') return 'revenue'
  if (top === 'kiem-soat') return 'control'
  if (top === 'bao-cao-ca') return 'shift-reports'
  if (top === 'soldout') return 'menu-soldout'
  if (top === 'categories' || top === 'items' || top === 'groups') return 'menu-admin'
  return 'menu-order'
}

/** With the shop's current permissions, or with `m` (the owner's unsaved edits on Phân quyền). */
export function canOpen(role: Role | null | undefined, route: string[] | Screen, m?: PermMatrix): boolean {
  if (!role) return false
  const screen = Array.isArray(route) ? screenOf(route) : route
  if (screen === 'branches') return role === 'owner'
  return roleCanAny(role, ACCESS[screen], m)
}

/** Permissions that open a screen (for "cần quyền …" on the blocked screen). */
export const screenPerms = (screen: Screen): Perm[] => [...ACCESS[screen]]

/** Roles that may open a screen with the shop's current permissions. */
export const allowedRoles = (screen: Screen): Role[] => ROLES.filter(r => canOpen(r, screen))

/** Where a person lands after signing in: their role's usual screen, else the first one they may open. */
export function homeRoute(role: Role): string {
  const usual = role === 'kitchen' ? 'bep' : role === 'cashier' ? 'thu-ngan' : 'ban'
  const order = [usual, 'ban', 'thu-ngan', 'bep', 'cai-dat']
  return order.find(r => canOpen(role, [r])) ?? usual
}

export interface NavItem {
  href: string
  label: string
  icon: string
  screen: Screen
}

/** Tabs at the bottom, in order: the work screens only; the setup screens sit behind ☰ → Cài đặt. */
export function navFor(role: Role): NavItem[] {
  const all: NavItem[] = [
    { href: '#/don', label: 'Đơn', icon: '🧾', screen: 'orders' },
    { href: '#/ban', label: 'Bàn', icon: '🍽️', screen: 'floor' },
    { href: '#/bep', label: 'Bếp', icon: '🔥', screen: 'kitchen' },
    { href: '#/thu-ngan', label: 'Thu ngân', icon: '💵', screen: 'cashier' },
  ]
  return all.filter(l => canOpen(role, l.screen))
}

/** Cards on #/cai-dat for the screens a person may open. Thực đơn opens the menu editor with menu.edit, Hết món otherwise. */
export function settingsFor(role: Role): (NavItem & { hint: string })[] {
  const all: (NavItem & { hint: string })[] = [
    { href: '#/ca', label: 'Ca', icon: '🕒', hint: 'Mở ca, đếm tiền, chốt ca, báo cáo ca', screen: 'shift' },
    roleCan(role, 'menu.edit')
      ? { href: '#/items', label: 'Thực đơn', icon: '📋', hint: 'Món, nhóm món, tuỳ chọn, giá, hết món', screen: 'menu-admin' }
      : { href: '#/soldout', label: 'Hết món', icon: '📋', hint: 'Báo món hết hôm nay', screen: 'menu-soldout' },
    { href: '#/ban/caidat', label: 'Bàn', icon: '🪑', hint: 'Khu vực, thêm bàn, bàn tạm', screen: 'floor-setup' },
    { href: '#/cai-dat/ma-qr', label: 'Mã QR gọi món', icon: '📱', hint: 'In mã QR dán bàn, khách tự quét gọi món, bật / tắt', screen: 'guest-qr' },
    { href: '#/cai-dat/dat-hang', label: 'Đặt hàng online', icon: '🛵', hint: 'Bật nhận đơn giao hàng, bảng giá ship, link cho khách', screen: 'online-settings' },
    { href: '#/cai-dat/thanh-toan', label: 'Thanh toán', icon: '💳', hint: 'Tiền mặt, ngân hàng, thẻ, thuế', screen: 'payment-settings' },
    { href: '#/cai-dat/thong-bao', label: 'Thông báo', icon: '🔔', hint: role === 'owner' ? 'Thông báo trên điện thoại, đọc to tiền về, Pay2S' : 'Thông báo trên điện thoại, đọc to tiền về', screen: 'notify-settings' },
    { href: '#/cai-dat/giao-dien', label: 'Giao diện', icon: '🎨', hint: 'Màu của app cho cả chi nhánh: bộ màu sẵn, màu chính, nền, thanh trên', screen: 'theme-settings' },
    { href: '#/cai-dat/may-in', label: 'Máy in', icon: '🖨', hint: 'Khổ giấy, cỡ chữ, in đậm, in thử', screen: 'print-settings' },
    { href: '#/cai-dat/mau-in', label: 'Mẫu in', icon: '🧾', hint: 'Tên quán, tiêu đề, lời cảm ơn, cỡ chữ từng phần', screen: 'receipt-template' },
    { href: '#/cai-dat/gio-lam', label: 'Giờ làm việc', icon: '⏰', hint: 'Giờ mở cửa từng ngày, chặn gọi món ngoài giờ, giờ chốt ngày', screen: 'opening-hours' },
    { href: '#/cai-dat/chi-nhanh', label: 'Chi nhánh', icon: '🏬', hint: 'Thêm chi nhánh, chép thực đơn, đổi chi nhánh làm việc', screen: 'branches' },
    { href: '#/nhan-vien', label: 'Nhân viên', icon: '👥', hint: role === 'owner' ? 'Nhân viên, phân quyền, PIN, máy, nhật ký' : 'Nhân viên, PIN, máy, nhật ký', screen: 'staff' },
  ]
  return all.filter(i => canOpen(role, i.screen))
}

/** Screens reached from Cài đặt: the top bar marks Cài đặt and shows a way back. */
export const isSettingsScreen = (s: Screen): boolean => !['floor', 'kitchen', 'cashier', 'orders', 'bills', 'revenue'].includes(s)

/** Menu module tabs a person sees. */
export function menuTabsFor(role: Role): ('order' | 'categories' | 'items' | 'groups' | 'stations' | 'soldout')[] {
  // dishes are ordered from the floor map (Sơ đồ bàn); #/order stays as a route but has no tab in Cài đặt
  if (roleCan(role, 'menu.edit')) return ['items', 'categories', 'groups', 'stations', 'soldout']
  return canOpen(role, 'menu-soldout') ? ['soldout'] : []
}

/** Nhân viên tabs: each needs its permission; Phân quyền is the owner's. */
export type StaffTab = '' | 'quyen' | 'may' | 'caidat' | 'nhatky'
export function staffTabsFor(role: Role): StaffTab[] {
  const tabs: [StaffTab, boolean][] = [
    ['', roleCan(role, 'staff.manage')],
    ['quyen', role === 'owner'],
    ['may', roleCan(role, 'devices.manage')],
    ['caidat', roleCan(role, 'settings.edit')],
    ['nhatky', roleCan(role, 'audit.view')],
  ]
  return tabs.filter(([, ok]) => ok).map(([t]) => t)
}

/** ☰ → Quản lý: invoices and revenue, for those who may see money. */
export function manageFor(role: Role): NavItem[] {
  const all: NavItem[] = [
    { href: '#/hoa-don', label: 'Quản lý hoá đơn', icon: '🧾', screen: 'bills' },
    { href: '#/doanh-thu', label: 'Quản lý doanh thu', icon: '📈', screen: 'revenue' },
    { href: '#/bao-cao-ca', label: 'Báo cáo chốt ca', icon: '🔒', screen: 'shift-reports' },
    { href: '#/kiem-soat', label: 'Kiểm soát thất thoát', icon: '🛡️', screen: 'control' },
  ]
  return all.filter(l => canOpen(role, l.screen))
}
