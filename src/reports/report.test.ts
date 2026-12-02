import { describe, expect, it } from 'vitest'
import { canOpen, manageFor } from '../auth/guards'
import { seedMenu } from '../menu/seed'
import { sampleBillHistory } from '../floor/seed'
import type { Bill } from '../floor/types'
import { addDays, businessDay, dayRange, filterBills, presetDays, revenue, revenueByArea, revenueByStaff } from './report'

const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).toISOString()
const bill = (id: string, paidAt: string, total: number, method: 'cash' | 'bank' | 'card' = 'cash'): Bill => ({
  id, orderId: 'o-' + id, billNo: 'HD' + id, tableLabel: 'Bàn 3', subtotal: total, discount: 0, discountReason: '', serviceCharge: 0, vatAdded: 0,
  vatTotal: 0, rounding: 0, total, vatLines: [], payments: [{ id: 'p' + id, method, amount: total, tendered: null, ref: '', receivedBy: 'Lan', receivedAt: paidAt }],
  cashier: 'Lan', paidAt, shiftId: null, printCount: 1, lastPrintAt: paidAt, lastPrintBy: 'Lan',
})

describe('business days', () => {
  it('a bill paid before the day start counts for the day before', () => {
    expect(businessDay(at(2026, 10, 18, 1, 30), '06:00')).toBe('2026-10-17')
    expect(businessDay(at(2026, 10, 18, 6, 0), '06:00')).toBe('2026-10-18')
  })
  it('ranges run from day start to the next day start', () => {
    const r = dayRange('2026-10-17', '2026-10-18', '06:00')
    expect(r.from).toBe(at(2026, 10, 17, 6))
    expect(r.to).toBe(at(2026, 10, 19, 6))
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01')
  })
  it('presets', () => {
    const now = new Date(2026, 9, 18, 12)
    expect(presetDays('week', now)).toEqual({ fromDay: '2026-10-12', toDay: '2026-10-18' })
    expect(presetDays('month', now)).toEqual({ fromDay: '2026-10-01', toDay: '2026-10-18' })
    expect(presetDays('lastMonth', now)).toEqual({ fromDay: '2026-09-01', toDay: '2026-09-30' })
  })
})

describe('revenue', () => {
  const bills = [bill('1', at(2026, 10, 17, 19), 500000, 'cash'), bill('2', at(2026, 10, 18, 1), 300000, 'bank'), bill('3', at(2026, 10, 18, 12), 200000, 'card')]
  const lines = [
    { orderId: 'o-1', name: 'Bia Tiger', variantName: '', qty: 6, amount: 120000 },
    { orderId: 'o-3', name: 'Bia Tiger', variantName: '', qty: 2, amount: 40000 },
    { orderId: 'o-2', name: 'Bò bít tết', variantName: '300g', qty: 1, amount: 300000 },
  ]
  it('sums by business day, method, hour and dish', () => {
    const r = revenue({ bills, lines }, '2026-10-17', '2026-10-18')
    expect(r.sales).toBe(1000000)
    expect(r.average).toBe(333333)
    expect(r.byDay).toEqual([
      { day: '2026-10-17', bills: 2, sales: 800000 },
      { day: '2026-10-18', bills: 1, sales: 200000 },
    ])
    expect(r.byMethod).toEqual({ cash: 500000, bank: 300000, card: 200000 })
    expect(r.byHour[19]).toBe(500000)
    expect(r.items[0]).toEqual({ name: 'Bò bít tết (300g)', qty: 1, amount: 300000 })
    expect(r.items[1]).toEqual({ name: 'Bia Tiger', qty: 8, amount: 160000 })
  })
  it('filters bills by text and method', () => {
    expect(filterBills(bills, { text: 'hd2', method: '' }).map(b => b.id)).toEqual(['2'])
    expect(filterBills(bills, { text: '', method: 'card' }).map(b => b.id)).toEqual(['3'])
  })
  it('sample history adds up', () => {
    const h = sampleBillHistory(seedMenu(), new Date(2026, 9, 18, 12), 10)
    expect(h.bills.length).toBeGreaterThan(50)
    for (const b of h.bills) expect(b.payments.reduce((t, p) => t + p.amount, 0)).toBe(b.total)
  })
})

describe('Quản lý in the menu', () => {
  it('owner and manager see both; cashier sees bills only; waiter and kitchen see none', () => {
    expect(manageFor('owner').map(i => i.href)).toEqual(['#/hoa-don', '#/doanh-thu', '#/bao-cao-ca', '#/kiem-soat'])
    expect(manageFor('manager').map(i => i.href)).toEqual(['#/hoa-don', '#/doanh-thu', '#/bao-cao-ca', '#/kiem-soat'])
    expect(manageFor('cashier').map(i => i.href)).toEqual([])
    expect(manageFor('waiter')).toEqual([])
    expect(manageFor('kitchen')).toEqual([])
    expect(canOpen('cashier', ['doanh-thu'])).toBe(false)
    expect(canOpen('cashier', ['kiem-soat'])).toBe(false)
  })
})

describe('transfers by account', () => {
  it('adds transfers up by bank and number, most money first, unknown account last', () => {
    const vp = { id: 'tk-1', bin: '970432', bankName: 'VPBank', account: '1234567902', holder: 'A' }
    const mb = { id: 'tk-2', bin: '970422', bankName: 'MB Bank', account: '9999888877', holder: 'B' }
    const to = (b: Bill, bankAccount: typeof vp | null) => ({ ...b, payments: b.payments.map(p => ({ ...p, bankAccount })) })
    const bills = [
      to(bill('1', at(2026, 10, 18, 12), 100000, 'bank'), vp),
      to(bill('2', at(2026, 10, 18, 13), 300000, 'bank'), mb),
      to(bill('3', at(2026, 10, 18, 14), 150000, 'bank'), { ...vp, id: 'renamed' }),
      bill('4', at(2026, 10, 18, 15), 900000, 'bank'),
      bill('5', at(2026, 10, 18, 16), 70000, 'cash'),
    ]
    const r = revenue({ bills, lines: [] }, '2026-10-18', '2026-10-18')
    expect(r.byBank.map(x => [x.bank?.bankName ?? null, x.amount, x.count])).toEqual([['MB Bank', 300000, 1], ['VPBank', 250000, 2], [null, 900000, 1]])
    expect(r.byBank.reduce((t, x) => t + x.amount, 0)).toBe(r.byMethod.bank)
  })
})

describe('revenue by area', () => {
  const plan = {
    areas: [
      { id: 'in', name: 'Trong nhà', sort: 1, active: true },
      { id: 'out', name: 'Sân vườn', sort: 2, active: true },
      { id: 'vip', name: 'VIP', sort: 3, active: true },
    ],
    tables: [
      { id: 't1', areaId: 'in', name: '1', seats: 4, sort: 1, active: true, temporary: false },
      { id: 't12', areaId: 'out', name: '12', seats: 4, sort: 1, active: true, temporary: false },
    ],
  }
  const b = (id: string, label: string, total: number) => ({ ...bill(id, at(2026, 10, 18, 19), total), tableLabel: label })
  it('places bills by order table, takeaway, delivery, and by label when there is no order link', () => {
    const h = {
      bills: [b('1', '1', 100000), b('2', '12-B', 200000), b('3', 'MV-03', 50000), b('4', 'MV-04', 70000), b('5', '99', 10000), b('6', 'x', 30000)],
      lines: [],
      places: [
        { orderId: 'o-1', kind: 'dine_in' as const, tableId: 't12' },
        { orderId: 'o-3', kind: 'takeaway' as const, tableId: null },
      ],
      online: [{ orderId: 'o-4' }] as never[],
    }
    const rows = revenueByArea(h, plan)
    const by = Object.fromEntries(rows.map(r => [r.key, [r.bills, r.sales]]))
    expect(by).toEqual({ out: [2, 300000], _takeaway: [1, 50000], _delivery: [1, 70000], _other: [2, 40000], in: [0, 0], vip: [0, 0] })
    expect(rows[0].name).toBe('Sân vườn')
  })
})

describe('revenue by staff', () => {
  it('credits the waiter who opened the order; unknown last', () => {
    const b = (id: string, total: number) => bill(id, at(2026, 10, 18, 19), total)
    const rows = revenueByStaff({
      bills: [b('1', 100000), b('2', 300000), b('3', 50000), b('4', 999000)],
      lines: [],
      places: [
        { orderId: 'o-1', kind: 'dine_in', tableId: null, openedBy: 'Mai' },
        { orderId: 'o-2', kind: 'dine_in', tableId: null, openedBy: 'Hùng' },
        { orderId: 'o-3', kind: 'dine_in', tableId: null, openedBy: 'Mai' },
      ],
    })
    expect(rows).toEqual([
      { name: 'Hùng', bills: 1, sales: 300000, average: 300000 },
      { name: 'Mai', bills: 2, sales: 150000, average: 75000 },
      { name: 'Không rõ', bills: 1, sales: 999000, average: 999000 },
    ])
  })
})
