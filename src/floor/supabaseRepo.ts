// FloorRepo on Supabase (0001–0006). Every change goes through an RPC that checks the role and prices lines on
// the server (send_order_lines), so the screens never send a price. Realtime on orders, lines, notices and
// tables reloads every device; the floor state is one call (get_floor_state, 0008).
// Not exercised against a live project yet: the screens run on createMemoryFloorRepo; the SQL is tested on a
// local Postgres 16 (supabase/tests). Who is calling comes from the staff session (src/auth, 0006).

import type { SupabaseClient } from '@supabase/supabase-js'
import { SAMPLE_SHOP } from '../cashier/config'
import { cleanNetworkTarget } from '../cashier/paper'
import { discountAmount, type PayMethod } from '../lib/billing'
import type { VatGroup } from '../lib/pricing'
import type { Menu } from '../menu/types'
import { newId } from '../menu/repo'
import { liveTables } from '../lib/live'
import { DEFAULT_SHIP, type ShipRules } from '../lib/ship'
import * as E from './engine'
import type { FloorRepo } from './repo'
import type { Actor, BankAccount, BankFeedStatus, BankTxn, Bill, BillPlace, CallChips, FloorState, GuestRequest, GuestRequestStatus, OnlineOrder, OnlineStatus, SendLineInput, Line, LineMod, LineStatus, Notice, Order, Role, Shift, SidePart, SoldLine } from './types'

type Row = Record<string, unknown>
type Res<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>

async function rows(q: Res<Row[]>): Promise<Row[]> {
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return data ?? []
}
function feedFromRow(r: Row): BankFeedStatus {
  return { on: r.on === true, token: typeof r.token === 'string' ? r.token : '', lastAt: typeof r.last_at === 'string' ? r.last_at : null, countToday: Number(r.count_today) || 0 }
}

async function rpc<T = Row>(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}
async function ok(q: PromiseLike<{ error: { message: string } | null }>): Promise<void> {
  const { error } = await q
  if (error) throw new Error(error.message)
}

const s = (v: unknown) => (v == null ? '' : String(v))
const sn = (v: unknown) => (v == null ? null : String(v))
const n = (v: unknown) => Number(v ?? 0)
const nn = (v: unknown) => (v == null ? null : Number(v))
const idOf = (r: unknown) => s((r as Row | null)?.id)

function onlineFromRow(r: Row, name: (id: unknown) => string): OnlineOrder {
  return {
    id: s(r.id), lines: (r.lines as SendLineInput[] | null) ?? [], note: s(r.note), customerName: s(r.customer_name), phone: s(r.phone), address: s(r.address),
    lat: nn(r.lat), lng: nn(r.lng), distanceM: nn(r.distance_m), shipEstimate: nn(r.ship_estimate), payMethod: r.pay_method === 'cod' ? 'cod' : 'transfer',
    foodTotal: nn(r.food_total), shipFee: nn(r.ship_fee), carrier: s(r.carrier) as OnlineOrder['carrier'], status: r.status as OnlineStatus, reason: s(r.reason),
    createdAt: s(r.created_at), decidedAt: sn(r.decided_at), decidedBy: r.decided_by ? name(r.decided_by) : '', orderId: sn(r.order_id),
  }
}

/** branch_settings.online_ship (0027). */
export function shipFrom(v: unknown): ShipRules {
  const r = (v as Row | null) ?? {}
  return r.base_fee == null ? DEFAULT_SHIP : { baseKm: Number(r.base_km), baseFee: Number(r.base_fee), perKm: Number(r.per_km), maxKm: Number(r.max_km) }
}

/** branch_settings.guest_call_chips (0025): only the lists that are there (a missing one = the default). */
export function chipsFrom(v: unknown): Partial<CallChips> {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  const list = (x: unknown) => (Array.isArray(x) ? x.map(String) : undefined)
  const out: Partial<CallChips> = {}
  if (list(o.service)) out.service = list(o.service)
  if (list(o.bill)) out.bill = list(o.bill)
  return out
}

/** payments.bank_account (0020): the account a transfer went to, null for older rows. */
function toBank(v: unknown): BankAccount | null {
  const a = v as Row | null
  return a && typeof a === 'object' ? { id: s(a.id), bin: s(a.bin), bankName: s(a.bank_name), account: s(a.account), holder: s(a.holder) } : null
}

/** A bills row with its payments; `name` turns a staff id into the name. */
function billFromRow(b: Row, name: (id: unknown) => string): Bill {
  return {
    id: s(b.id), orderId: s(b.order_id), billNo: s(b.bill_no), tableLabel: s(b.table_label), subtotal: n(b.subtotal), discount: n(b.discount),
    discountReason: s(b.discount_reason), serviceCharge: n(b.service_charge), vatAdded: n(b.vat_added), vatTotal: n(b.vat_total), rounding: n(b.rounding),
    total: n(b.total),
    vatLines: ((b.vat_lines as Row[] | null) ?? []).map((v): VatGroup => ({ vatRate: n(v.vat_rate), priceIncludesVat: v.price_includes_vat !== false, base: n(v.base), vat: n(v.vat) })),
    payments: ((b.payments as Row[] | null) ?? []).map(p => ({
      id: s(p.id), method: p.method as PayMethod, amount: n(p.amount), tendered: nn(p.tendered), ref: s(p.ref), bankAccount: toBank(p.bank_account),
      receivedBy: name(p.received_by), receivedAt: s(p.received_at ?? b.paid_at),
    })),
    cashier: name(b.cashier_id), paidAt: s(b.paid_at), shiftId: sn(b.shift_id), printCount: n(b.print_count),
    lastPrintAt: sn(b.last_print_at), lastPrintBy: b.last_print_by ? name(b.last_print_by) : '',
  }
}

export interface SupabaseFloorOptions {
  /** The loaded menu, for this device's own changes shown before the server answers (engine transitions). */
  menu?: () => Menu | null
  /** Who is signed in on this tab. */
  actor?: () => Actor
}

export function createSupabaseFloorRepo(db: SupabaseClient, opts: SupabaseFloorOptions = {}): FloorRepo & { whoAmI(): Promise<Actor | null> } {
  const listeners = new Set<(state?: FloorState) => void>()
  let cache: FloorState | null = null // last loaded state, with this device's changes on top
  let loadNo = 0

  async function load(): Promise<FloorState> {
    const no = ++loadNo
    // one round trip (get_floor_state, 0008); the server keeps 4 hours of closed orders, tickets and notices (the
    // done list shows 2) and 7 days of shifts
    const t0 = Date.now()
    const st = await rpc<Record<string, Row[] | string>>(db, 'get_floor_state', {})
    const clockOffset = st.now ? new Date(st.now as string).getTime() - (t0 + Date.now()) / 2 : 0
    const list = (k: string) => (st[k] as Row[] | undefined) ?? []
    const [shop, stations, areas, tables, staff, orders, notices, tickets, shifts, bills, memberships, items] = [
      'shop', 'stations', 'areas', 'tables', 'staff', 'orders', 'notices', 'tickets', 'shifts', 'bills', 'order_tables', 'items',
    ].map(list)
    const names = new Map(staff.map(x => [x.id, s(x.name)]))
    const name = (id: unknown) => names.get(id) ?? ''

    const toOrder = (o: Row): Order => ({
      id: s(o.id), kind: o.kind === 'takeaway' ? 'takeaway' : 'dine_in', takeawayNo: nn(o.takeaway_no), customerName: s(o.customer_name),
      tableId: sn(o.table_id),
      tables: memberships.filter(m => m.order_id === o.id).map(m => ({ tableId: s(m.table_id), suffix: s(m.suffix), joinedAt: s(m.joined_at) })),
      guestCount: nn(o.guest_count), positionLabel: s(o.position_label), note: s(o.note), allergy: o.allergy === true,
      status: o.status as Order['status'], openedAt: s(o.opened_at), openedBy: name(o.opened_by), closedAt: sn(o.closed_at),
      mergedInto: sn(o.merged_into), rounds: n(o.rounds), billRequestedAt: sn(o.bill_requested_at), billPrintCount: n(o.bill_print_count),
      payingAt: sn(o.paying_at), payingBy: o.paying_by ? name(o.paying_by) : null, chasedAt: sn(o.chased_at), chaseCount: n(o.chase_count),
    })
    const toLine = (i: Row): Line => {
      const ms = (i.mods as Row[] | null) ?? []
      return {
        id: s(i.id), orderId: s(i.order_id), originOrderId: s(i.origin_order_id ?? i.order_id), menuItemId: s(i.menu_item_id), name: s(i.name),
        shortName: s(i.name).toUpperCase(), variantId: sn(i.variant_id), variantName: s(i.variant_name), qty: n(i.qty), price: n(i.price),
        stationId: s(i.station_id), status: i.status as LineStatus, note: s(i.note),
        mods: ms.map((m): LineMod => ({
          kind: m.kind as LineMod['kind'], name: s(m.name), kitchenName: s(m.kitchen_name), qty: n(m.qty), unitDelta: n(m.unit_delta), stationId: sn(m.station_id),
        })),
        sideParts: ((i.side_parts as Row[] | null) ?? []).map((p): SidePart => ({
          stationId: s(p.station_id), parts: ((p.parts as unknown[] | null) ?? []).map(s), status: p.status as LineStatus,
          startedAt: sn(p.started_at), readyAt: sn(p.ready_at), servedAt: sn(p.served_at),
        })),
        deliveryTableId: sn(i.delivery_table_id), round: n(i.round), sendBatch: s(i.send_batch), sentAt: s(i.sent_at), sentBy: name(i.created_by),
        rush: i.rush === true, rushReason: s(i.rush_reason), startedAt: sn(i.started_at), readyAt: sn(i.ready_at), servedAt: sn(i.served_at),
        voidReason: s(i.void_reason), voidedAt: sn(i.voided_at), voidStage: (i.void_stage as LineStatus | null) ?? null, replacedBy: sn(i.replaced_by),
        movedFromLabel: s(i.moved_from_label), movedAt: sn(i.moved_at),
        options: Object.fromEntries(ms.filter(m => m.option_id).map(m => [s(m.option_id), n(m.qty)])),
        removals: ms.filter(m => m.component_id).map(m => s(m.component_id)),
        vatRate: n(i.vat_rate), priceIncludesVat: i.price_includes_vat !== false, discountable: i.discountable !== false, serviceCharge: i.service_charge !== false,
      }
    }
    const toBill = (b: Row) => billFromRow(b, name)
    const toShift = (x: Row): Shift => ({
      id: s(x.id), register: s(x.register), openedBy: name(x.opened_by), openedAt: s(x.opened_at), openingFloat: n(x.opening_float),
      closedAt: sn(x.closed_at), closedBy: x.closed_by ? name(x.closed_by) : null, countedCash: nn(x.counted_cash),
      countedDetail: Object.fromEntries(Object.entries((x.counted_detail as Record<string, unknown> | null) ?? {}).map(([k, v]) => [k, n(v)])),
      expectedCash: nn(x.expected_cash), note: s(x.note),
    })
    const toNotice = (x: Row): Notice => ({
      id: s(x.id), kind: x.kind as Notice['kind'], orderId: s(x.order_id), lineId: sn(x.order_item_id), stationId: sn(x.station_id),
      sendBatch: sn(x.send_batch), text: s(x.text), before: s(x.before), createdAt: s(x.created_at), createdBy: name(x.created_by),
      ackAt: sn(x.ack_at), status: x.status as Notice['status'], payload: (x.payload as Notice['payload']) ?? null,
    })
    const sh = shop[0] ?? {}
    const out: FloorState = {
      settings: {
        maxOrdersPerTable: n(sh.max_orders_per_table ?? 4),
        maxMergeTables: n(sh.max_merge_tables ?? 30),
        waiterSeesAmounts: sh.waiter_sees_amounts === true,
        businessDayStart: s(sh.business_day_start || '06:00').slice(0, 5),
        voidApproval: sh.void_approval === 'started' ? 'started' : 'sent',
        // 0023: missing column (not migrated yet) reads as on; the QR page itself says when the server is not ready
        guestOrder: sh.guest_order !== false,
        guestCallChips: chipsFrom(sh.guest_call_chips),
        // 0044: a missing column (not migrated yet) reads as the default text
        qrSticker: { title: s((sh.qr_sticker as Row | null)?.title), hint: s((sh.qr_sticker as Row | null)?.hint) },
        guestGeo: { lat: nn(sh.guest_geo_lat), lng: nn(sh.guest_geo_lng), radius: nn(sh.guest_geo_radius) },
        // 0027: a missing column (not migrated yet) reads as off
        onlineOrder: sh.online_order === true,
        onlineShip: shipFrom(sh.online_ship),
        timing: Object.fromEntries(stations.map(st => [s(st.id), { warn: n(st.sla_warn_min), late: n(st.sla_late_min) }])),
      },
      areas: areas.map(a => ({ id: s(a.id), name: s(a.name), sort: n(a.sort), active: a.active !== false, printer: a.printer === undefined ? undefined : cleanNetworkTarget(a.printer) })),
      tables: tables.map(t => ({
        id: s(t.id), areaId: s(t.area_id), name: s(t.name), seats: n(t.seats ?? 4), sort: n(t.sort), active: t.active !== false,
        temporary: t.is_temporary === true, qrToken: sn(t.qr_token),
      })),
      orders: orders.map(toOrder),
      lines: items.map(toLine),
      notices: notices.map(toNotice),
      tickets: tickets.map(t => ({ key: s(t.key), bumpedAt: sn(t.bumped_at), recalledAt: sn(t.recalled_at), recallCount: n(t.recall_count) })),
      bills: bills.map(toBill),
      shifts: shifts.map(toShift),
      shop: {
        name: s(sh.shop_name) || SAMPLE_SHOP.name, address: s(sh.address), phone: s(sh.phone), taxCode: s(sh.tax_code),
        bankBin: s(sh.bank_bin), bankName: s(sh.bank_name), bankAccount: s(sh.bank_account), bankAccountName: s(sh.bank_account_name),
        // 0019: missing or empty = the one account above (bankAccounts() in cashier/config)
        bankAccounts: ((sh.bank_accounts as Row[] | null) ?? []).map((a, i): BankAccount => ({
          id: s(a.id) || `tk-${i + 1}`, bin: s(a.bin), bankName: s(a.bank_name), account: s(a.account), holder: s(a.holder),
        })),
        footer: s(sh.receipt_footer), serviceChargePct: n(sh.service_charge_pct), roundingMode: sh.rounding_mode === 'nearest' ? 'nearest' : 'down',
        roundingUnit: n(sh.rounding_unit ?? 1000) || 1000,
        // 0014: missing columns (not migrated yet) read as all methods on, VAT by menu group, VAT printed
        payMethods: { cash: sh.pay_cash !== false, bank: sh.pay_bank !== false, card: sh.pay_card !== false },
        vatRate: sh.vat_rate == null ? null : n(sh.vat_rate),
        showVat: sh.show_vat_on_receipt !== false,
        receiptTemplate: sh.receipt_template ?? undefined,
      },
      clockOffset,
      guestRequests: list('guest_requests').map((r): GuestRequest => ({
        id: s(r.id), kind: r.kind === 'bill' || r.kind === 'service' ? r.kind : 'order', tableId: s(r.table_id), lines: (r.lines as SendLineInput[] | null) ?? [], note: s(r.note), guestCount: nn(r.guest_count),
        status: r.status as GuestRequestStatus, reason: s(r.reason), createdAt: s(r.created_at), decidedAt: sn(r.decided_at),
        decidedBy: r.decided_by ? name(r.decided_by) : '', orderId: sn(r.order_id),
      })),
      onlineOrders: list('online_orders').map(r => onlineFromRow(r, name)),
      // 0030: missing before the migration = feed off, nothing reported
      bankFeed: (st.bank_feed as unknown) === true,
      transfers: list('transfers').map((t): BankTxn => ({
        id: s(t.id), amount: n(t.amount), content: s(t.content), code: sn(t.code), remitter: s(t.remitter), gateway: s(t.gateway),
        account: s(t.account), receivedAt: s(t.received_at),
      })),
    }
    if (no === loadNo) cache = out
    return out
  }

  // This device shows a change at once instead of after RPC → Realtime → reload: the engine's own transition (the
  // one the sample floor runs) is applied to the last loaded state, and the state is reloaded as soon as the RPC
  // returns. A guess the engine refuses is skipped (the server gives the real error); an RPC error reloads too,
  // which takes the guess back. Realtime still brings every other device's changes.
  // This device's calls go out one after another, so a dish sent right after "open table" (the screen opens before
  // the server answers) reaches the server after the order exists.
  let queue: Promise<unknown> = Promise.resolve()
  async function act<T>(run: () => Promise<T>, guess?: (st: FloorState, c: E.Ctx) => FloorState): Promise<T> {
    const menu = guess && cache ? opts.menu?.() : null
    if (guess && cache && menu) {
      try {
        const c: E.Ctx = { now: new Date(Date.now() + (cache.clockOffset ?? 0)), actor: opts.actor?.() ?? { name: '', role: 'waiter' }, menu, newId }
        const next = guess(cache, c)
        loadNo++ // a load already on its way predates this change
        cache = next
        listeners.forEach(f => f(next))
      } catch {
        /* the server decides */
      }
    }
    const mine = queue.then(run, run)
    queue = mine.catch(() => undefined)
    try {
      return await mine
    } finally {
      listeners.forEach(f => f())
    }
  }
  const call = (fn: string, args: Record<string, unknown>, guess?: (st: FloorState, c: E.Ctx) => FloorState) =>
    act(() => rpc(db, fn, args), guess).then(() => undefined)
  const callId = (fn: string, args: Record<string, unknown>) => act(() => rpc(db, fn, args)).then(idOf)

  return {
    source: 'supabase',
    load,
    async whoAmI() {
      const id = await rpc<string | null>(db, 'my_staff_id', {})
      if (!id) return null
      const r = await rows(db.from('staff').select('name, role').eq('id', id))
      return r[0] ? { name: s(r[0].name), role: r[0].role as Role } : null
    },
    subscribe(onChange) {
      const tables = ['orders', 'order_items', 'order_item_modifiers', 'order_tables', 'kitchen_notices', 'ticket_states', 'tables', 'areas', 'bills', 'shifts', 'branch_settings', 'guest_requests', 'online_orders', 'bank_txns']
      const off = liveTables(db, 'floor-changes', tables, () => onChange(), 15_000)
      listeners.add(onChange)
      return () => {
        listeners.delete(onChange)
        off()
      }
    },
    openTable: inp => {
      const id = inp.id ?? newId()
      const args = { p_table: inp.tableId, p_guests: inp.guestCount, p_extra: inp.extraTableIds ?? [], p_label: inp.positionLabel ?? null, p_id: id }
      return act(() => rpc(db, 'open_table', args), (st, c) => E.openTable(st, { ...inp, id }, c).state).then(idOf)
    },
    addSharedOrder: inp => callId('add_shared_order', { p_table: inp.tableId, p_guests: inp.guestCount, p_label: inp.positionLabel, p_existing: inp.existingLabels ?? {} }),
    openTakeaway: inp => {
      const id = inp.id ?? newId()
      return act(() => rpc(db, 'open_takeaway', { p_customer: inp.customerName ?? '', p_id: id }), (st, c) => E.openTakeaway(st, { ...inp, id }, c).state).then(idOf)
    },
    updateOrder(id, p) {
      const row: Row = {}
      if (p.guestCount !== undefined) row.guest_count = p.guestCount
      if (p.positionLabel !== undefined) row.position_label = p.positionLabel.trim() || null
      if (p.note !== undefined) row.note = p.note.trim()
      if (p.allergy !== undefined) row.allergy = p.allergy
      return act(() => ok(db.from('orders').update(row).eq('id', id)))
    },
    closeEmptyOrder: id => act(() => ok(db.from('orders').update({ status: 'void' }).eq('id', id))),
    sendLines: (orderId, lines, batch, o) =>
      call('send_order_lines', { p_order: orderId, p_lines: lines, p_batch: batch, p_rush_reason: o.rush ? o.rushReason : null }, (st, c) =>
        E.sendLines(st, orderId, lines, batch, o, c).state),
    // A non-manager passes the approval token from verify_manager_pin; void_item checks it again (0006).
    voidLine: (id, inp) => call('void_item', { p_line: id, p_qty: inp.qty, p_reason: inp.reason, p_note: inp.reasonNote ?? null, p_approval: inp.approval ?? null }),
    voidOrder: (id, inp) => call('void_order', { p_order: id, p_reason: inp.reason, p_note: inp.reasonNote ?? null, p_approval: inp.approval ?? null }),
    modifyLine: (id, line) => call('modify_item', { p_line: id, p_new: line }),
    decideModify: (id, accept) => call('decide_modify', { p_notice: id, p_accept: accept }),
    ackNotice: id => call('ack_notice', { p_notice: id }, (st, c) => E.ackNotice(st, id, c)),
    setLineStatus: (ids, to) => call('set_item_status', { p_ids: ids, p_to: to }, (st, c) => E.setLineStatus(st, ids, to, c)),
    setPartStatus: (parts, to) =>
      call('set_part_status', { p_parts: parts.map(p => ({ line_id: p.lineId, station_id: p.stationId })), p_to: to }, (st, c) => E.setPartStatus(st, parts, to, c)),
    bumpTicket: key => call('bump_ticket', { p_key: key }, (st, c) => E.bumpTicket(st, key, c)),
    recallTicket: key => call('recall_ticket', { p_key: key }, (st, c) => E.recallTicket(st, key, c)),
    chaseOrder: id => call('chase_order', { p_order: id }, (st, c) => E.chaseOrder(st, id, c)),
    mergeOrders: (target, sources) => call('merge_orders', { p_target: target, p_sources: sources }),
    moveOrder: inp =>
      call('move_order', {
        p_order: inp.orderId, p_to: inp.toTableId, p_from: inp.fromTableId ?? null, p_mode: inp.mode ?? 'move',
        p_label: inp.positionLabel ?? null, p_existing: inp.existingLabels ?? {},
      }),
    moveItems: (items, target) => call('move_items', { p_items: items, p_target: target }),
    splitOrder: inp =>
      callId('split_order', { p_order: inp.orderId, p_items: inp.items, p_position_label: inp.positionLabel, p_guest_count: inp.guestCount, p_source_label: inp.sourceLabel ?? null }),
    releaseTable: (orderId, tableId) => call('release_table', { p_order: orderId, p_table: tableId }),
    splitTableFromGroup: inp => callId('split_table_from_group', { p_order: inp.orderId, p_table: inp.tableId, p_guests: inp.guestCount }),
    requestBill: id => call('request_bill', { p_order: id }, (st, c) => E.requestBill(st, id, c)),
    beginPayment: id => call('begin_payment', { p_order: id }),
    cancelPayment: id => call('cancel_payment', { p_order: id }),
    // The screen sends the discount as an amount (a % is turned into đồng by billTotals, the same way calc_bill
    // would); the server recomputes the total and refuses payments that do not add up to it.
    // A cashier's discount carries the approval token (bound to this order and at most the approved amount).
    // The discount base comes from the loaded lines (what the cashier sees); a select only before the first load.
    async payOrder(id, inp) {
      const lines: Row[] = cache
        ? cache.lines.filter(l => l.orderId === id && l.status !== 'void').map(l => ({ price: l.price, qty: l.qty, discountable: l.discountable }))
        : await rows(db.from('order_items').select('price, qty, discountable').eq('order_id', id).neq('status', 'void'))
      const base = lines.filter(l => l.discountable !== false).reduce((t, l) => t + n(l.price) * n(l.qty), 0)
      const amount = discountAmount(base, inp.discount ?? null)
      return callId('pay_order', {
        p_order: id,
        p_discount: amount,
        p_payments: inp.payments.map(p => ({ method: p.method, amount: p.amount, ...(p.tendered != null ? { tendered: p.tendered } : {}), ref: p.ref ?? '',
          ...(p.method === 'bank' && p.bankAccount
            ? { bank_account: { id: p.bankAccount.id, bin: p.bankAccount.bin, bank_name: p.bankAccount.bankName, account: p.bankAccount.account, holder: p.bankAccount.holder } }
            : {}),
        })),
        p_discount_reason: inp.discountReason ?? null,
        p_register: inp.register ?? 'Quầy 1',
        p_approval: inp.approval ?? null,
      })
    },
    printBill: id => act(() => rpc<number>(db, 'print_bill', { p_bill: id })).then(n),
    openShift: inp => callId('open_shift', { p_float: inp.openingFloat, p_register: inp.register ?? 'Quầy 1' }),
    closeShift: inp => call('close_shift', { p_shift: inp.shiftId, p_detail: inp.countedDetail, p_note: inp.note ?? '' }),
    // Read policies decide who sees money (bills, payments: pay.collect or shift.manage, 0009). Pages of 1000 rows
    // (the API's cap); dishes by 200 orders per request so the URL stays short.
    async shiftHistory(from, to) {
      const raw = await rows(db.from('shifts').select('*').gte('opened_at', from).lt('opened_at', to).order('opened_at'))
      const staff = await rows(db.from('staff').select('id, name'))
      const names = new Map(staff.map(x => [x.id, s(x.name)]))
      const who = (v: unknown) => names.get(s(v)) ?? ''
      return raw.map((x): Shift => ({
        id: s(x.id), register: s(x.register), openedBy: who(x.opened_by), openedAt: s(x.opened_at), openingFloat: n(x.opening_float),
        closedAt: sn(x.closed_at), closedBy: x.closed_by ? who(x.closed_by) : null, countedCash: nn(x.counted_cash),
        countedDetail: Object.fromEntries(Object.entries((x.counted_detail as Record<string, unknown> | null) ?? {}).map(([k, v]) => [k, n(v)])),
        expectedCash: nn(x.expected_cash), note: s(x.note),
      }))
    },
    async billHistory(from, to) {
      const raw: Row[] = []
      for (let at = 0; ; at += 1000) {
        const page = await rows(db.from('bills').select('*, payments(*)').gte('paid_at', from).lt('paid_at', to).order('paid_at').range(at, at + 999))
        raw.push(...page)
        if (page.length < 1000) break
      }
      const staff = await rows(db.from('staff').select('id, name'))
      const names = new Map(staff.map(x => [x.id, s(x.name)]))
      const bills = raw.map(b => billFromRow(b, id => names.get(id) ?? ''))
      const orderIds = [...new Set(bills.map(b => b.orderId))]
      const lines: SoldLine[] = []
      const online: OnlineOrder[] = []
      for (let i = 0; i < orderIds.length; i += 200) {
        const part = await rows(db.from('online_orders').select('*').in('order_id', orderIds.slice(i, i + 200)))
        online.push(...part.map(r => onlineFromRow(r, id => names.get(id) ?? '')))
      }
      for (let i = 0; i < orderIds.length; i += 200) {
        const part = await rows(db.from('order_items').select('order_id, name, variant_name, qty, price').in('order_id', orderIds.slice(i, i + 200)).neq('status', 'void'))
        lines.push(...part.map(l => ({ orderId: s(l.order_id), name: s(l.name), variantName: s(l.variant_name), qty: n(l.qty), amount: n(l.price) * n(l.qty) })))
      }
      const places: BillPlace[] = []
      for (let i = 0; i < orderIds.length; i += 200) {
        const part = await rows(db.from('orders').select('id, kind, table_id, opened_by').in('id', orderIds.slice(i, i + 200)))
        places.push(
          ...part.map((o): BillPlace => ({
            orderId: s(o.id), kind: o.kind === 'takeaway' ? 'takeaway' : 'dine_in', tableId: sn(o.table_id), openedBy: o.opened_by ? names.get(o.opened_by) ?? '' : '',
          })),
        )
      }
      return { bills, lines, online, places }
    },
    saveArea: a =>
      act(() => {
        const row: Record<string, unknown> = { id: a.id, name: a.name.trim(), sort: a.sort, active: a.active }
        // only sent when the screen set it, so saving an area still works before 0038 is applied
        if (a.printer !== undefined) {
          const p = cleanNetworkTarget(a.printer)
          row.printer = p && { agentId: p.agentId, agentName: p.agentName, host: p.host, port: p.port, name: p.name }
        }
        return ok(db.from('areas').upsert(row))
      }),
    saveShop: p =>
      act(async () => {
        const v = E.checkPaymentSettings(p)
        const d = v.bankAccounts[0]
        await ok(
          db.from('shop_settings').update({
            pay_cash: v.payMethods.cash, pay_bank: v.payMethods.bank, pay_card: v.payMethods.card,
            vat_rate: v.vatRate, show_vat_on_receipt: v.showVat,
            // the default account also in the 0001 columns (devices on an older build read those)
            bank_bin: d?.bin ?? '', bank_name: d?.bankName ?? '', bank_account: d?.account ?? '', bank_account_name: d?.holder ?? '',
            bank_accounts: v.bankAccounts.map(a => ({ id: a.id, bin: a.bin, bank_name: a.bankName, account: a.account, holder: a.holder })),
          }).eq('id', 1),
        )
      }),
    saveReceipt: p =>
      act(async () => {
        const v = E.checkReceiptSettings(p)
        await ok(
          db.from('shop_settings').update({
            shop_name: v.name, address: v.address, phone: v.phone, tax_code: v.taxCode, receipt_footer: v.footer, receipt_template: v.template,
          }).eq('id', 1),
        )
      }),
    adminDelete: (kind, id) => call('admin_delete', { p_kind: kind, p_id: id }),
    acceptGuest: id => act(() => rpc<string | null>(db, 'accept_guest_request', { p_id: id })).then(s),
    rejectGuest: (id, reason) => call('reject_guest_request', { p_id: id, p_reason: reason }, (st, c) => E.rejectGuestRequest(st, id, reason, c)),
    tableQrTokens: id => call('table_qr_tokens', { p_table: id }),
    quoteOnline: (id, p) => call('quote_online_order', { p_id: id, p_fee: p.fee, p_carrier: p.carrier, p_food_total: p.foodTotal }, (st, c) => E.quoteOnlineOrder(st, id, p, c)),
    acceptOnline: id => act(() => rpc<string | null>(db, 'accept_online_order', { p_id: id })).then(s),
    rejectOnline: (id, reason) => call('reject_online_order', { p_id: id, p_reason: reason }, (st, c) => E.rejectOnlineOrder(st, id, reason, c)),
    bankFeedStatus: () => rpc<Row>(db, 'bank_feed_status', {}).then(feedFromRow),
    setupBankFeed: (on, token) =>
      act(async () => feedFromRow(await rpc<Row>(db, 'bank_feed_setup', { p_on: on, p_token: token ?? null }))),
    setOnlineSettings: p =>
      call('set_online_settings', { p_on: p.on, p_ship: { base_km: p.ship.baseKm, base_fee: p.ship.baseFee, per_km: p.ship.perKm, max_km: p.ship.maxKm } }, (st, c) => E.setOnlineSettings(st, p, c)),
    setGuestOrder: on => call('set_guest_order', { p_on: on }, (st, c) => E.setGuestOrder(st, on, c)),
    setGuestGeo: p => {
      const v = E.checkGuestGeo(p)
      return call('set_guest_geo', { p_lat: v.lat, p_lng: v.lng, p_radius: v.radius }, (st, c) => E.setGuestGeo(st, v, c))
    },
    setGuestCallChips: p => {
      const v = E.checkCallChips(p)
      return call('set_guest_call_chips', { p: v }, (st, c) => E.setGuestCallChips(st, v, c))
    },
    setQrSticker: p => {
      const v = E.checkQrSticker(p)
      return call('set_qr_sticker', { p: v }, (st, c) => E.setQrSticker(st, v, c))
    },
    saveTable: t =>
      act(async () => {
        const row = { id: t.id, area_id: t.areaId, name: t.name.trim(), seats: t.seats, sort: t.sort, active: t.active, is_temporary: t.temporary }
        const exists = (await rows(db.from('tables').select('id').eq('id', t.id))).length > 0
        await ok(exists ? db.from('tables').update(row).eq('id', t.id) : db.from('tables').insert(row))
      }),
  }
}
