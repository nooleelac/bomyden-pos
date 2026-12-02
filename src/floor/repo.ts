// The floor map, order screen and kitchen display talk to this interface only.
// createMemoryFloorRepo runs on sample data now (engine.ts), shared between browser tabs through
// BroadcastChannel + localStorage so a waiter tab and a kitchen tab show the same orders.
// createSupabaseFloorRepo (supabaseRepo.ts) runs the same screens on the database with Realtime.

import { PERM_LABEL, roleCan } from '../auth/permissions'
import type { Carrier, ShipRules } from '../lib/ship'
import type { Menu } from '../menu/types'
import { newId } from '../menu/repo'
import * as E from './engine'
import { seedFloor } from './seed'
import type { Actor, Area, BankFeedStatus, BillHistory, BillPlace, CallChips, GuestGeoSettings, QrSticker, FloorState, LineStatus, PaymentSettings, ReceiptSettings, SendLineInput, Shift, Table } from './types'

export interface FloorRepo {
  readonly source: 'sample' | 'supabase'
  load(): Promise<FloorState>
  /**
   * Called whenever any device changes orders, lines or notices. Returns unsubscribe. With a state, this device's
   * own change is shown before the server confirms it (Supabase); without one, load again.
   */
  subscribe(onChange: (state?: FloorState) => void): () => void
  openTable(inp: E.OpenTableInput): Promise<string>
  addSharedOrder(inp: E.SharedOrderInput): Promise<string>
  openTakeaway(inp: { customerName?: string; id?: string }): Promise<string>
  updateOrder(id: string, p: { guestCount?: number; positionLabel?: string; note?: string; allergy?: boolean }): Promise<void>
  closeEmptyOrder(id: string): Promise<void>
  /** Gửi bếp. `batch` is the client id of this tap: resending it never doubles the ticket. */
  sendLines(orderId: string, lines: SendLineInput[], batch: string, opts: E.SendOptions): Promise<void>
  voidLine(lineId: string, inp: E.VoidInput): Promise<void>
  /** Huỷ cả đơn đã gửi bếp: one reason, one manager approval (token) unless a manager does it. */
  voidOrder(orderId: string, inp: { reason: string; reasonNote?: string; approval?: string }): Promise<void>
  modifyLine(lineId: string, line: SendLineInput): Promise<void>
  decideModify(noticeId: string, accept: boolean): Promise<void>
  ackNotice(id: string): Promise<void>
  setLineStatus(lineIds: string[], to: LineStatus): Promise<void>
  /** Phần đi kèm made at another station (salad at Quầy rau for a steak): the same steps as a line, set_part_status (0012). */
  setPartStatus(parts: E.PartRef[], to: LineStatus): Promise<void>
  bumpTicket(key: string): Promise<void>
  recallTicket(key: string): Promise<void>
  chaseOrder(orderId: string): Promise<void>
  mergeOrders(targetId: string, sourceIds: string[]): Promise<void>
  moveOrder(inp: Parameters<typeof E.moveOrder>[1]): Promise<void>
  moveItems(items: { id: string; qty?: number }[], targetOrderId: string): Promise<void>
  splitOrder(inp: Parameters<typeof E.splitOrder>[1]): Promise<string>
  releaseTable(orderId: string, tableId: string): Promise<void>
  splitTableFromGroup(inp: { orderId: string; tableId: string; guestCount: number }): Promise<string>
  requestBill(orderId: string): Promise<void>
  beginPayment(orderId: string): Promise<void>
  cancelPayment(orderId: string): Promise<void>
  /** Thanh toán (pay_order): one bill, split payments; resolves with the bill id. */
  payOrder(orderId: string, inp: E.PayInput): Promise<string>
  /** One more receipt printed (print_bill); resolves with the print count (2+ = IN LẠI). */
  printBill(billId: string): Promise<number>
  openShift(inp: { openingFloat: number; register?: string }): Promise<string>
  closeShift(inp: { shiftId: string; countedDetail: Record<string, number>; note?: string }): Promise<void>
  /** Bills paid from `from` (inclusive) to `to` (exclusive), ISO times, oldest first, with their dishes. */
  billHistory(from: string, to: string): Promise<BillHistory>
  /** Báo cáo chốt ca: shifts opened in [from, to), oldest first. */
  shiftHistory(from: string, to: string): Promise<Shift[]>
  saveArea(a: Area): Promise<void>
  saveTable(t: Table): Promise<void>
  /** Cài đặt → Thanh toán (settings.edit): payment methods, bank account, VAT rate, VAT on receipts. */
  saveShop(p: PaymentSettings): Promise<void>
  /** Cài đặt → Mẫu in (settings.edit): shop name, address, phone, tax code, thank-you line, receipt template. */
  saveReceipt(p: ReceiptSettings): Promise<void>
  /** Xoá vĩnh viễn (admin.delete, admin_delete in 0010). A bill is deleted with its order. */
  adminDelete(kind: E.FloorDeleteKind, id: string): Promise<void>
  /**
   * Khách gọi món qua QR, Nhận: the lines go to the kitchen on the table's order (opened if free); resolves with the order id.
   * A call (thanh toán, phục vụ): Đã xử lý; resolves with the table's order id, '' when none.
   */
  acceptGuest(requestId: string): Promise<string>
  /** Từ chối, with the reason the guest sees. */
  rejectGuest(requestId: string, reason: string): Promise<void>
  /** Mã QR: a token for every table without one (null), or a new token for one table (Đổi mã). */
  tableQrTokens(tableId: string | null): Promise<void>
  /** Cho khách tự gọi món qua QR (settings.edit). */
  setGuestOrder(on: boolean): Promise<void>
  /** Câu gợi ý khi khách gọi phục vụ / thanh toán (settings.edit). */
  setGuestCallChips(p: CallChips): Promise<void>
  /** Chữ trên tem QR dán bàn: dòng trên mã và dòng dưới tên bàn (settings.edit). */
  setQrSticker(p: QrSticker): Promise<void>
  /** Chống phá: the shop's position and the radius guests must be within (null radius = off) (settings.edit). */
  setGuestGeo(p: GuestGeoSettings): Promise<void>
  /** Sample only: a guest's request from the QR page of another tab (the database takes it through guest_place_order). */
  placeGuestOrder?(token: string, inp: E.GuestOrderInput): Promise<void>
  /** Sample only: Gọi thanh toán / Gọi phục vụ from the QR page; resolves with the id to follow. */
  placeGuestCall?(token: string, inp: E.GuestCallInput): Promise<string>
  /** Đơn online, Báo phí: the real fee from the delivery app and the food total the guest is asked to pay. */
  quoteOnline(id: string, p: { fee: number; carrier: Carrier; foodTotal: number }): Promise<void>
  /** Nhận: the lines go to the kitchen on a new takeaway order; resolves with its id. */
  acceptOnline(id: string): Promise<string>
  /** Từ chối, with the reason the guest sees. */
  rejectOnline(id: string, reason: string): Promise<void>
  /** Cài đặt → Đặt hàng online (settings.edit). */
  setOnlineSettings(p: { on: boolean; ship: ShipRules }): Promise<void>
  /** Sample only: the web page of another tab (the database takes these through the online_* RPCs of 0027). */
  placeOnline?(inp: E.OnlinePlaceInput): Promise<void>
  /** Tự xác nhận chuyển khoản (owner): on / off, the webhook token, when Pay2S last called (0030). */
  bankFeedStatus(): Promise<BankFeedStatus>
  /** Turn the feed on or off; `token` (from Pay2S → Webhook) replaces the stored one (0031). */
  setupBankFeed(on: boolean, token?: string): Promise<BankFeedStatus>
  /** Sample only: money in as if Pay2S reported it. */
  simulateTransfer?(inp: { amount: number; content: string; remitter?: string }): Promise<void>
  agreeOnline?(id: string, fee: number): Promise<void>
  cancelOnline?(id: string): Promise<void>
  /** Sample only: back to the sample evening. */
  reset?(): Promise<void>
  /** Supabase only: the signed-in staff member (role decides what the screens offer). */
  whoAmI?(): Promise<Actor | null>
}

export interface MemoryFloorOptions {
  initial?: FloorState
  menu: () => Promise<Menu> | Menu
  actor: () => Actor
  /** Checks manager approval tokens (the sample auth repo's consumeApproval). */
  approve?: E.Ctx['approve']
  now?: () => Date
  /** Sample bills of earlier days for the reports (Hoá đơn, Doanh thu); the floor state holds today's. */
  history?: () => BillHistory
  /** Share state with other tabs of this browser (off in tests). */
  sync?: { channel: string; storageKey: string; reset?: () => FloorState }
}

// 2: lines carry VAT flags, bills and shifts (0005); 3: settings.voidApproval, owner role (0006); 4: side parts (0012)
const STORAGE_VERSION = 4

/** The sample has no Pay2S: a made-up token, the last sample transfer as the last call. */
let sampleToken = ''

function sampleFeed(s: FloorState): BankFeedStatus {
  const list = s.transfers ?? []
  return { on: !!s.bankFeed, token: sampleToken, lastAt: list[list.length - 1]?.receivedAt ?? null, countToday: list.length }
}

export function createMemoryFloorRepo(opts: MemoryFloorOptions): FloorRepo {
  const now = opts.now ?? (() => new Date())
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach(l => l())
  let state: FloorState = structuredClone(opts.initial ?? seedFloor())
  // orders deleted for good, so the sample bills of earlier days (opts.history) leave them out too
  const deleted = new Set<string>()

  let channel: BroadcastChannel | null = null
  const sync = opts.sync
  if (sync) {
    try {
      const saved = localStorage.getItem(sync.storageKey)
      const parsed = saved ? (JSON.parse(saved) as { v: number; at?: number; state: FloorState }) : null
      // a sample evening left from yesterday would show 20-hour timers: start a fresh one instead
      if (parsed?.v === STORAGE_VERSION && Date.now() - (parsed.at ?? 0) < 12 * 3600_000) state = parsed.state
    } catch {
      /* private mode or bad data: start from the sample */
    }
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(sync.channel)
      channel.onmessage = e => {
        const msg = e.data as { v: number; state: FloorState }
        if (msg?.v !== STORAGE_VERSION) return
        state = msg.state
        changed()
      }
    }
  }

  const commit = (next: FloorState) => {
    state = next
    if (sync) {
      const msg = { v: STORAGE_VERSION, at: Date.now(), state: next }
      try {
        localStorage.setItem(sync.storageKey, JSON.stringify(msg))
      } catch {
        /* storage full or blocked: tabs still sync through the channel */
      }
      channel?.postMessage(msg)
    }
    queueMicrotask(changed)
  }

  const ctx = async (): Promise<E.Ctx> => ({ now: now(), actor: opts.actor(), menu: await opts.menu(), newId, approve: opts.approve })
  /** Run one transition on the latest state; errors leave the state untouched. */
  const run = async (f: (s: FloorState, c: E.Ctx) => FloorState) => {
    const c = await ctx()
    commit(f(state, c))
  }
  const runId = async (f: (s: FloorState, c: E.Ctx) => { state: FloorState; orderId: string }) => {
    const c = await ctx()
    const r = f(state, c)
    commit(r.state)
    return r.orderId
  }

  return {
    source: 'sample',
    async load() {
      return structuredClone(state)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    openTable: inp => runId((s, c) => E.openTable(s, inp, c)),
    addSharedOrder: inp => runId((s, c) => E.addSharedOrder(s, inp, c)),
    openTakeaway: inp => runId((s, c) => E.openTakeaway(s, inp, c)),
    updateOrder: (id, p) => run((s, c) => E.updateOrder(s, id, p, c)),
    closeEmptyOrder: id => run((s, c) => E.closeEmptyOrder(s, id, c)),
    sendLines: (orderId, lines, batch, o) => run((s, c) => E.sendLines(s, orderId, lines, batch, o, c).state),
    voidLine: (id, inp) => run((s, c) => E.voidLine(s, id, inp, c)),
    voidOrder: (id, inp) => run((s, c) => E.voidOrder(s, id, inp, c)),
    modifyLine: (id, line) => run((s, c) => E.modifyLine(s, id, line, c)),
    decideModify: (id, accept) => run((s, c) => E.decideModify(s, id, accept, c)),
    ackNotice: id => run((s, c) => E.ackNotice(s, id, c)),
    setLineStatus: (ids, to) => run((s, c) => E.setLineStatus(s, ids, to, c)),
    setPartStatus: (parts, to) => run((s, c) => E.setPartStatus(s, parts, to, c)),
    bumpTicket: key => run((s, c) => E.bumpTicket(s, key, c)),
    recallTicket: key => run((s, c) => E.recallTicket(s, key, c)),
    chaseOrder: id => run((s, c) => E.chaseOrder(s, id, c)),
    mergeOrders: (t, src) => run((s, c) => E.mergeOrders(s, t, src, c)),
    moveOrder: inp => run((s, c) => E.moveOrder(s, inp, c)),
    moveItems: (items, target) => run((s, c) => E.moveItems(s, items, target, c)),
    splitOrder: inp => runId((s, c) => E.splitOrder(s, inp, c)),
    releaseTable: (o, t) => run((s, c) => E.releaseTable(s, o, t, c)),
    splitTableFromGroup: inp => runId((s, c) => E.splitTableFromGroup(s, inp, c)),
    requestBill: id => run((s, c) => E.requestBill(s, id, c)),
    beginPayment: id => run((s, c) => E.beginPayment(s, id, c)),
    cancelPayment: id => run((s, c) => E.cancelPayment(s, id, c)),
    payOrder: async (id, inp) => {
      const c = await ctx()
      const r = E.payOrder(state, id, inp, c)
      commit(r.state)
      return r.billId
    },
    printBill: async id => {
      const c = await ctx()
      const r = E.printBill(state, id, c)
      commit(r.state)
      return r.count
    },
    openShift: async inp => {
      const c = await ctx()
      const r = E.openShift(state, inp, c)
      commit(r.state)
      return r.shiftId
    },
    closeShift: inp => run((s, c) => E.closeShift(s, inp, c)),
    async shiftHistory(from, to) {
      return structuredClone(state.shifts.filter(x => x.openedAt >= from && x.openedAt < to).sort((a, b) => a.openedAt.localeCompare(b.openedAt)))
    },
    async billHistory(from, to) {
      const old = opts.history?.() ?? { bills: [], lines: [] }
      const bills = [...old.bills.filter(b => !deleted.has(b.orderId)), ...state.bills].filter(b => b.paidAt >= from && b.paidAt < to).sort((a, b) => a.paidAt.localeCompare(b.paidAt))
      const ids = new Set(bills.map(b => b.orderId))
      const own = state.lines
        .filter(l => l.status !== 'void' && ids.has(l.orderId))
        .map(l => ({ orderId: l.orderId, name: l.name, variantName: l.variantName, qty: l.qty, amount: l.price * l.qty }))
      const online = (state.onlineOrders ?? []).filter(r => r.orderId && ids.has(r.orderId))
      const places: BillPlace[] = state.orders.filter(o => ids.has(o.id)).map(o => ({ orderId: o.id, kind: o.kind, tableId: o.tableId, openedBy: o.openedBy }))
      const oldPlaces = (old.places ?? []).filter(p => ids.has(p.orderId) && !places.some(x => x.orderId === p.orderId))
      places.push(...oldPlaces)
      return structuredClone({ bills, lines: [...old.lines.filter(l => ids.has(l.orderId)), ...own], online, places })
    },
    saveArea: a => run((s, c) => E.saveArea(s, a, c)),
    saveTable: t => run((s, c) => E.saveTable(s, t, c)),
    saveShop: p => run((s, c) => E.saveShop(s, p, c)),
    saveReceipt: p => run((s, c) => E.saveReceipt(s, p, c)),
    adminDelete: async (kind, id) => {
      // a sample bill of an earlier day has no order in today's state: only hide it
      if (kind === 'order' && !state.orders.some(o => o.id === id) && opts.history?.().bills.some(b => b.orderId === id)) {
        if (!roleCan(opts.actor().role, 'admin.delete')) throw new Error(`Chưa có quyền: ${PERM_LABEL['admin.delete']}`)
        deleted.add(id)
        commit(state)
        return
      }
      await run((s, c) => E.adminDelete(s, kind, id, c))
      if (kind === 'order') deleted.add(id)
    },
    acceptGuest: id => runId((s, c) => E.acceptGuestRequest(s, id, c)),
    rejectGuest: (id, reason) => run((s, c) => E.rejectGuestRequest(s, id, reason, c)),
    tableQrTokens: id => run((s, c) => E.tableQrTokens(s, id, c)),
    setGuestOrder: on => run((s, c) => E.setGuestOrder(s, on, c)),
    setGuestCallChips: p => run((s, c) => E.setGuestCallChips(s, p, c)),
    setQrSticker: p => run((s, c) => E.setQrSticker(s, p, c)),
    setGuestGeo: p => run((s, c) => E.setGuestGeo(s, p, c)),
    quoteOnline: (id, p) => run((s, c) => E.quoteOnlineOrder(s, id, p, c)),
    acceptOnline: id => runId((s, c) => E.acceptOnlineOrder(s, id, c)),
    rejectOnline: (id, reason) => run((s, c) => E.rejectOnlineOrder(s, id, reason, c)),
    setOnlineSettings: p => run((s, c) => E.setOnlineSettings(s, p, c)),
    placeOnline: inp => run((s, c) => E.placeOnlineOrder(s, inp, c.menu, c.now)),
    async bankFeedStatus() {
      const c = await ctx()
      if (c.actor.role !== 'owner') throw new Error('Chỉ chủ quán làm được việc này')
      return sampleFeed(state)
    },
    async setupBankFeed(on, token) {
      if (token !== undefined) {
        if (token.trim().length < 16 || /\s/.test(token.trim())) throw new Error('Token Pay2S không hợp lệ: chép lại đủ cả chuỗi')
        sampleToken = token.trim()
      }
      if (on && !sampleToken) throw new Error('Dán token webhook của Pay2S trước khi bật')
      await run((s, c) => E.setBankFeed(s, on, c))
      return sampleFeed(state)
    },
    simulateTransfer: inp => run((s, c) => E.receiveTransfer(s, inp, c)),
    agreeOnline: (id, fee) => run(s => E.agreeOnlineOrder(s, id, fee)),
    cancelOnline: id => run((s, c) => E.cancelOnlineOrder(s, id, c.now)),
    placeGuestOrder: (token, inp) => run((s, c) => E.placeGuestOrder(s, token, inp, c.menu, c.now)),
    placeGuestCall: async (token, inp) => {
      const r = E.placeGuestCall(state, token, inp, now())
      commit(r.state)
      return r.id
    },
    async reset() {
      commit(structuredClone(sync?.reset?.() ?? opts.initial ?? seedFloor()))
    },
  }
}
