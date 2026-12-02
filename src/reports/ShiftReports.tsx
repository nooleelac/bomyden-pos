// #/bao-cao-ca (☰ → Quản lý → Báo cáo chốt ca): every drawer's shifts of a date range — who opened and closed it,
// sales by payment method, cash expected vs counted and the difference — with totals; #/bao-cao-ca/<id> is one
// shift's report as printed at chốt ca (reprint here). The 🔒 Chốt ca notification opens it (0043).

import { useEffect, useMemo, useState } from 'react'
import { formatMoney, formatVnd } from '../lib/billing'
import { errText } from '../floor/hooks'
import { clock } from '../floor/logic'
import type { FloorRepo } from '../floor/repo'
import type { Bill, FloorState, Shift } from '../floor/types'
import { fmtDate, shiftReportBlocks } from '../cashier/receipt'
import { printBlocks } from '../cashier/print'
import { shiftSummary, type ShiftSummary } from '../cashier/shift'
import { ReceiptPreview } from '../cashier/screens/ui'
import { usePrintSettings } from '../cashier/paper'
import { dayRange } from './report'
import '../cashier/cashier.css'

interface Row {
  shift: Shift
  sum: ShiftSummary
  /** counted − expected; null while the shift is open. */
  diff: number | null
}

/** Shifts of the range with their bills (bills of a shift may run past the range: loaded up to its close). */
function useShifts(repo: FloorRepo, floor: FloorState, fromDay: string, toDay: string, dayStart: string, onError: (m: string) => void) {
  const [data, setData] = useState<{ key: string; shifts: Shift[]; bills: Bill[] } | null>(null)
  const { from, to } = dayRange(fromDay, toDay, dayStart)
  const key = `${from}|${to}`
  // reload when a shift opens or closes, or a bill is paid, on any device
  const pulse = floor.shifts.map(s => `${s.id}:${s.closedAt ?? ''}`).join(',') + '|' + floor.bills.length
  useEffect(() => {
    let live = true
    ;(async () => {
      const shifts = await repo.shiftHistory(from, to)
      const end = shifts.reduce((m, s) => (s.closedAt && s.closedAt > m ? s.closedAt : m), to)
      const until = shifts.some(s => !s.closedAt) ? new Date(Date.now() + 60_000).toISOString() : end
      const bills = shifts.length ? (await repo.billHistory(from, until > to ? until : to)).bills : []
      if (live) setData({ key, shifts, bills })
    })().catch(e => live && onError(errText(e)))
    return () => {
      live = false
    }
  }, [repo, from, to, key, pulse, onError])
  return data?.key === key ? data : null
}

const diffText = (d: number) => (d === 0 ? 'Khớp' : `${d > 0 ? '+' : ''}${formatMoney(d)}`)
const diffClass = (d: number | null) => 'diff ' + (d == null ? '' : d === 0 ? 'is-zero' : d > 0 ? 'is-over' : 'is-short')

export function ShiftReportsPage(props: {
  repo: FloorRepo
  floor: FloorState
  fromDay: string
  toDay: string
  dayStart: string
  shiftId?: string
  onError: (m: string) => void
}) {
  const data = useShifts(props.repo, props.floor, props.fromDay, props.toDay, props.dayStart, props.onError)
  const rows = useMemo<Row[]>(
    () =>
      (data?.shifts ?? [])
        .map(shift => {
          // the closed shift keeps the expected cash it was counted against
          const sum = shiftSummary(shift, data!.bills)
          const expected = shift.expectedCash ?? sum.expectedCash
          return { shift, sum: { ...sum, expectedCash: expected }, diff: shift.closedAt ? (shift.countedCash ?? 0) - expected : null }
        })
        .reverse(),
    [data],
  )
  if (props.shiftId) return <ShiftDetail repo={props.repo} floor={props.floor} shiftId={props.shiftId} rows={rows} onError={props.onError} />
  if (!data) return <p className="muted">Đang tải…</p>

  const closed = rows.filter(r => r.diff != null)
  const short = closed.filter(r => r.diff! < 0)
  const total = (f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0)
  return (
    <>
      <section className="kpi-grid">
        <Kpi label="Số ca" value={`${rows.length}${rows.length > closed.length ? ` (${rows.length - closed.length} đang mở)` : ''}`} />
        <Kpi label="Doanh thu các ca" value={formatVnd(total(r => r.sum.sales))} />
        <Kpi label="Tiền mặt thu" value={formatVnd(total(r => r.sum.byMethod.cash))} />
        <Kpi label={`Két lệch (${closed.filter(r => r.diff !== 0).length} ca)`} value={closed.length ? diffText(closed.reduce((s, r) => s + r.diff!, 0)) : '—'} warn={short.length > 0} />
      </section>
      <section className="card">
        <div className="card-head">
          <h2>Các ca</h2>
          <span className="muted small">bấm để xem báo cáo</span>
        </div>
        {!rows.length && <p className="empty">Không có ca nào trong khoảng này.</p>}
        <ul className="pay-list">
          {rows.map(({ shift: s, sum, diff }) => (
            <li key={s.id}>
              <a className="pay-pick" href={`#/bao-cao-ca/${s.id}`}>
                <span>
                  <b>
                    Két {s.register} · {fmtDate(s.openedAt)} {clock(s.openedAt)}–{s.closedAt ? clock(s.closedAt) : 'đang mở'}
                  </b>
                  <span className="muted small block">
                    Mở: {s.openedBy} · tiền lẻ {formatMoney(s.openingFloat)}
                    {s.closedAt && ` · Chốt: ${s.closedBy ?? ''}`}
                  </span>
                  <span className="muted small block">
                    {sum.bills} HĐ · {formatVnd(sum.sales)} · TM {formatMoney(sum.byMethod.cash)} · CK {formatMoney(sum.byMethod.bank)}
                    {sum.byMethod.card ? ` · Thẻ ${formatMoney(sum.byMethod.card)}` : ''}
                  </span>
                  {s.closedAt && (
                    <span className="muted small block">
                      Đếm {formatVnd(s.countedCash ?? 0)} · dự kiến {formatVnd(sum.expectedCash)}
                      {s.note && ` · “${s.note}”`}
                    </span>
                  )}
                </span>
                <span className={diffClass(diff)}>{diff == null ? 'Đang mở' : diffText(diff)}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

function Kpi(props: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={'kpi' + (props.warn ? ' kpi-warn' : '')}>
      <span className="kpi-label">{props.label}</span>
      <b className="kpi-value">{props.value}</b>
    </div>
  )
}

/** One shift's report as printed (from the range, or from the floor's last 7 days when opened from a notification). */
function ShiftDetail(props: { repo: FloorRepo; floor: FloorState; shiftId: string; rows: Row[]; onError: (m: string) => void }) {
  usePrintSettings() // lay the report out again when the paper changes
  const known = props.rows.find(r => r.shift.id === props.shiftId)?.shift ?? props.floor.shifts.find(s => s.id === props.shiftId) ?? null
  const [bills, setBills] = useState<Bill[] | null>(null)
  useEffect(() => {
    if (!known) return
    let live = true
    const until = known.closedAt ? new Date(new Date(known.closedAt).getTime() + 60_000).toISOString() : new Date(Date.now() + 60_000).toISOString()
    props.repo.billHistory(known.openedAt, until).then(
      h => live && setBills(h.bills),
      e => live && props.onError(errText(e)),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per shift
  }, [known?.id, known?.closedAt])
  if (!known) return <p className="empty">Không tìm thấy ca này trong khoảng ngày đang chọn. <a href="#/bao-cao-ca">← Báo cáo chốt ca</a></p>
  if (!bills) return <p className="muted">Đang tải…</p>
  const sum = shiftSummary(known, bills)
  const summary = { ...sum, expectedCash: known.expectedCash ?? sum.expectedCash }
  const blocks = shiftReportBlocks({
    shop: props.floor.shop, register: known.register, openedBy: known.openedBy, openedAt: known.openedAt, closedBy: known.closedBy, closedAt: known.closedAt,
    summary, countedDetail: known.countedDetail, countedCash: known.countedCash, note: known.note, draft: !known.closedAt,
  })
  const diff = known.closedAt ? (known.countedCash ?? 0) - summary.expectedCash : null
  return (
    <div className="cashier-cols">
      <section className="card bill-detail">
        <a className="link" href="#/bao-cao-ca">
          ← Báo cáo chốt ca
        </a>
        <div className="card-head">
          <h1>Két {known.register}</h1>
          <span className={diffClass(diff)}>{diff == null ? 'Đang mở' : diffText(diff)}</span>
        </div>
        <dl className="bill-sums">
          <div>
            <dt>Mở ca</dt>
            <dd>
              {known.openedBy} · {clock(known.openedAt)} {fmtDate(known.openedAt)}
            </dd>
          </div>
          <div>
            <dt>Chốt ca</dt>
            <dd>{known.closedAt ? `${known.closedBy ?? ''} · ${clock(known.closedAt)} ${fmtDate(known.closedAt)}` : 'Chưa chốt'}</dd>
          </div>
          <div>
            <dt>Doanh thu ({summary.bills} HĐ)</dt>
            <dd>{formatVnd(summary.sales)}</dd>
          </div>
          <div>
            <dt>Tiền lẻ đầu ca + tiền mặt thu</dt>
            <dd>
              {formatMoney(summary.openingFloat)} + {formatMoney(summary.byMethod.cash)}
            </dd>
          </div>
          <div>
            <dt>Dự kiến trong két</dt>
            <dd>{formatVnd(summary.expectedCash)}</dd>
          </div>
          {known.closedAt && (
            <div className="bill-total">
              <dt>Đếm được</dt>
              <dd>{formatVnd(known.countedCash ?? 0)}</dd>
            </div>
          )}
        </dl>
        {known.note && <p className="muted">Ghi chú: {known.note}</p>}
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={() => printBlocks(blocks, 'Báo cáo chốt ca').catch(e => props.onError(errText(e)))}>
            🖨 In báo cáo ca
          </button>
        </div>
      </section>
      <section aria-label="Báo cáo ca">
        <ReceiptPreview blocks={blocks} title={`Báo cáo ca ${known.register}`} />
      </section>
    </div>
  )
}
