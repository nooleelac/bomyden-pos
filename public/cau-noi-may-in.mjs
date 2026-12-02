#!/usr/bin/env node
// Bò Mỹ Đen POS — app cầu nối máy in WiFi/LAN/USB (migration 0018).
//
// Chạy trên một máy tính ở quán, cùng mạng với máy in (hoặc có máy in cắm USB). Nó:
//   * dò máy in trong mạng (cổng 9100) và máy in USB đã cài driver trên Windows, báo về để chọn ở Cài đặt → Máy in,
//   * nhận lệnh in từ mọi máy (cả iPad, điện thoại) rồi gửi thẳng tới máy in.
//
// Cần Node.js 18 trở lên (https://nodejs.org). Lần đầu:  node cau-noi-may-in.mjs   → dán mã kết nối.
// Tự chạy khi bật máy (Windows):                          node cau-noi-may-in.mjs --tu-chay
// Không cần cài thêm gì: chỉ dùng thư viện có sẵn của Node. Máy in USB: cài driver của máy in trên Windows trước.

import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const CONFIG = join(here, 'cau-noi-may-in.json')
const POLL_MS = 1000
const SCAN_EVERY_MS = 10 * 60_000
const PORTS = [9100]

const log = (...a) => console.log(new Date().toLocaleTimeString('vi-VN'), ...a)

// ---------------------------------------------------------------- mã kết nối

function decode(code) {
  const c = code.trim()
  if (!c.startsWith('BMD1.')) throw new Error('Mã kết nối phải bắt đầu bằng BMD1.')
  const j = JSON.parse(Buffer.from(c.slice(5), 'base64').toString('utf8'))
  if (!j.u || !j.k || !j.t) throw new Error('Mã kết nối thiếu thông tin')
  return { url: j.u, anonKey: j.k, token: j.t }
}

async function loadConfig() {
  const fromArg = process.argv.find(a => a.startsWith('BMD1.'))
  if (fromArg) {
    const cfg = decode(fromArg)
    writeFileSync(CONFIG, JSON.stringify(cfg, null, 2))
    return cfg
  }
  if (existsSync(CONFIG)) return JSON.parse(readFileSync(CONFIG, 'utf8'))
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  console.log('Vào Cài đặt → Máy in → WiFi/LAN → "Thêm app cầu nối" để lấy mã kết nối.')
  const code = await rl.question('Dán mã kết nối rồi bấm Enter: ')
  rl.close()
  const cfg = decode(code)
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2))
  log('Đã lưu mã kết nối vào', CONFIG)
  return cfg
}

// ---------------------------------------------------------------- tự chạy khi bật máy (Windows)

function installStartup() {
  if (process.platform !== 'win32') {
    console.log('Tự chạy chỉ cài sẵn cho Windows. Trên máy khác hãy thêm lệnh này vào chương trình khởi động:')
    console.log(`  node "${fileURLToPath(import.meta.url)}"`)
    return
  }
  const dir = join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')
  const bat = join(dir, 'cau-noi-may-in-bomyden.bat')
  const run = min => `@echo off\r\ncd /d "${here}"\r\nstart "Cau noi may in" ${min ? '/min ' : ''}"${process.execPath}" "${fileURLToPath(import.meta.url)}"\r\n`
  writeFileSync(bat, run(true))
  console.log('Đã cài tự chạy khi bật máy:', bat)
  // Nút ngoài Desktop: lỡ tắt cửa sổ cầu nối thì bấm đúp để chạy lại (đang chạy rồi thì không mở thêm cái thứ hai).
  try {
    const link = join(desktopDir(), 'Mo may in Bo My Den.bat')
    writeFileSync(link, run(false))
    console.log('Đã tạo nút ngoài Desktop:', link)
  } catch (e) {
    console.log('Không tạo được nút ngoài Desktop:', e.message)
  }
}

/** Thư mục Desktop thật (có máy để Desktop trong OneDrive). */
function desktopDir() {
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders', '/v', 'Desktop'], {
      encoding: 'utf8',
      windowsHide: true,
    })
    const m = out.match(/Desktop\s+REG_SZ\s+(.+)/)
    if (m && existsSync(m[1].trim())) return m[1].trim()
  } catch {
    /* dùng mặc định */
  }
  return join(process.env.USERPROFILE ?? '', 'Desktop')
}

/** Mỗi máy chỉ chạy một cầu nối: giữ một cổng nội bộ; cầu nối thứ hai thấy cổng bận thì tự thoát (tránh in trùng). */
function singleInstance() {
  return new Promise(resolve => {
    const srv = createServer()
    srv.once('error', () => resolve(false))
    srv.listen(47913, '127.0.0.1', () => {
      srv.unref()
      resolve(true)
    })
  })
}

// ---------------------------------------------------------------- máy chủ

async function rpc(cfg, fn, args) {
  const r = await fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const text = await r.text()
  if (!r.ok) {
    let msg = text
    try {
      msg = JSON.parse(text).message || text
    } catch {
      /* not JSON */
    }
    throw new Error(msg)
  }
  return text ? JSON.parse(text) : null
}

// ---------------------------------------------------------------- dò máy in

function probe(host, port, ms = 500) {
  return new Promise(resolve => {
    const s = createConnection({ host, port })
    const done = ok => {
      s.destroy()
      resolve(ok)
    }
    s.setTimeout(ms, () => done(false))
    s.once('connect', () => done(true))
    s.once('error', () => done(false))
  })
}

function subnets() {
  const out = new Set()
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue
      if (a.internal || a.address.startsWith('169.254.')) continue
      out.add(a.address.split('.').slice(0, 3).join('.'))
    }
  }
  return [...out]
}

async function scan() {
  const targets = []
  for (const net of subnets()) for (let i = 1; i < 255; i++) for (const port of PORTS) targets.push({ host: `${net}.${i}`, port })
  log(`Đang dò máy in trong mạng ${subnets().map(n => n + '.x').join(', ') || '(không có mạng)'}…`)
  const found = []
  let next = 0
  await Promise.all(
    Array.from({ length: 64 }, async () => {
      while (next < targets.length) {
        const t = targets[next++]
        if (await probe(t.host, t.port)) found.push({ host: t.host, port: t.port, name: `Máy in ${t.host}` })
      }
    }),
  )
  found.sort((a, b) => a.host.localeCompare(b.host, 'en', { numeric: true }))
  log(found.length ? `Tìm thấy ${found.length} máy in mạng: ${found.map(f => f.host).join(', ')}` : 'Chưa thấy máy in mạng nào (cổng 9100)')
  const usb = await usbPrinters().catch(e => {
    log('Không đọc được danh sách máy in USB:', e.message)
    return []
  })
  if (usb.length) log(`Tìm thấy ${usb.length} máy in USB: ${usb.map(u => u.printer).join(', ')}`)
  else if (process.platform === 'win32') log('Chưa thấy máy in USB nào (cắm máy in và cài driver trên Windows)')
  return [...found, ...usb.map(({ host, port, name }) => ({ host, port, name }))]
}

// ---------------------------------------------------------------- máy in USB (Windows)
//
// Máy in cắm USB đã cài driver hiện trong Windows với cổng USB001, USB002…; cầu nối gửi thẳng lệnh ESC/POS qua bộ
// đệm in của Windows (kiểu RAW, driver không vẽ lại). Báo về máy chủ với host "usb-<tên máy in>" (chỉ giữ chữ, số,
// dấu chấm, gạch ngang) và cổng 9100 để dùng chung đường in với máy in mạng.

const USB_PREFIX = 'usb-'
const usbHost = name =>
  USB_PREFIX +
  (name
    .replace(/[^0-9A-Za-z.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || 'may-in')

function powershell(script, env = {}, timeout = 30_000) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`],
      { env: { ...process.env, ...env }, timeout, windowsHide: true, maxBuffer: 4 << 20 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(err.killed ? 'Windows trả lời quá chậm khi đọc danh sách máy in' : (stderr || err.message).toString().trim().split(/\r?\n/)[0]))
        else resolve(stdout.toString())
      },
    )
  })
}

/** Tên máy in Windows theo host, nhớ từ lần dò gần nhất để lúc in không phải hỏi lại Windows (chậm). */
const usbNames = new Map()

async function usbPrinters() {
  if (process.platform !== 'win32') return []
  const out = await powershell('Get-Printer | Select-Object Name,PortName | ConvertTo-Json -Compress')
  if (!out.trim()) return []
  const list = [].concat(JSON.parse(out))
  const usb = list
    .filter(p => p && typeof p.Name === 'string' && /^USB/i.test(String(p.PortName ?? '')))
    .map(p => ({ host: usbHost(p.Name), port: 9100, name: `${p.Name} (USB)`, printer: p.Name }))
  usbNames.clear()
  for (const u of usb) usbNames.set(u.host, u.printer)
  return usb
}

// Một cửa sổ PowerShell chạy ngầm, mở một lần rồi dùng lại cho mọi lệnh in (mở PowerShell và dịch đoạn C# mỗi lần
// mất vài giây). Mỗi dòng nhận vào: "<tên máy in>\t<file dữ liệu>"; trả về "OK" hoặc "ERR <lỗi>".
// winspool: mở máy in, gửi một tài liệu kiểu RAW, đóng lại. Báo lỗi nếu Windows đang để máy in ở trạng thái tắt.
const RAW_WORKER = `
[Console]::InputEncoding=[Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class BmdRawPrint {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DocInfo { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string name, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern int StartDocPrinter(IntPtr h, int level, [In] DocInfo di);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] b, int n, out int written);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool GetPrinter(IntPtr h, int level, IntPtr buf, int size, out int needed);
  // PRINTER_INFO_6.dwStatus: 0x80 offline, 0x400000 not available
  static bool Offline(IntPtr h) {
    int needed; GetPrinter(h, 6, IntPtr.Zero, 0, out needed);
    if (needed <= 0) return false;
    IntPtr buf = Marshal.AllocHGlobal(needed);
    try { if (!GetPrinter(h, 6, buf, needed, out needed)) return false; int st = Marshal.ReadInt32(buf); return (st & 0x400080) != 0; }
    finally { Marshal.FreeHGlobal(buf); }
  }
  public static void Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("không mở được máy in (mã " + Marshal.GetLastWin32Error() + ")");
    try {
      if (Offline(h)) throw new Exception("máy in USB đang tắt hoặc chưa cắm");
      if (StartDocPrinter(h, 1, new DocInfo { pDocName = "Bo My Den POS", pDataType = "RAW" }) == 0) throw new Exception("Windows không nhận lệnh in (mã " + Marshal.GetLastWin32Error() + ")");
      try {
        StartPagePrinter(h);
        int written;
        if (!WritePrinter(h, data, data.Length, out written) || written != data.Length) throw new Exception("gửi dữ liệu tới máy in bị lỗi (mã " + Marshal.GetLastWin32Error() + ")");
        EndPagePrinter(h);
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
'@
[Console]::Out.WriteLine('READY'); [Console]::Out.Flush()
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $name, $file = $line -split "\`t", 2
  try {
    [BmdRawPrint]::Send($name, [IO.File]::ReadAllBytes($file))
    $msg = 'OK'
  } catch {
    $e = $_.Exception; if ($e.InnerException) { $e = $e.InnerException }
    $msg = 'ERR ' + ($e.Message -replace '\\s+', ' ')
  }
  [Console]::Out.WriteLine($msg); [Console]::Out.Flush()
}
`

let worker = null

/** Gửi một dòng cho PowerShell chạy ngầm và chờ một dòng trả lời; mở lại nếu nó đã tắt hoặc treo. */
function usbWorkerCall(line, timeout = 30_000) {
  if (!worker) {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${RAW_WORKER}`], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const w = { ps, buf: '', waiting: [], ready: false, err: '' }
    ps.stdout.setEncoding('utf8')
    ps.stdout.on('data', chunk => {
      w.buf += chunk
      let i
      while ((i = w.buf.indexOf('\n')) >= 0) {
        const msg = w.buf.slice(0, i).trim()
        w.buf = w.buf.slice(i + 1)
        if (!msg) continue
        if (msg === 'READY') w.ready = true
        else w.waiting.shift()?.(msg)
      }
    })
    ps.stderr.setEncoding('utf8')
    ps.stderr.on('data', d => (w.err += d).length > 2000 && (w.err = w.err.slice(-2000)))
    const dead = () => {
      if (worker === w) worker = null
      for (const r of w.waiting.splice(0)) r(`ERR PowerShell in USB bị tắt${w.err.trim() ? ': ' + w.err.trim().split(/\r?\n/)[0] : ''}`)
    }
    ps.on('exit', dead)
    ps.on('error', dead)
    ps.stdin.on('error', () => {})
    worker = w
  }
  const w = worker
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      w.waiting = w.waiting.filter(r => r !== done)
      if (worker === w) worker = null
      w.ps.kill()
      reject(new Error('Windows giữ lệnh in quá 30 giây (máy in kẹt giấy, hết giấy hoặc hàng đợi in đang kẹt?)'))
    }, timeout)
    const done = msg => {
      clearTimeout(t)
      if (msg === 'OK') resolve()
      else reject(new Error(msg.replace(/^ERR\s*/, '') || 'lỗi không rõ'))
    }
    w.waiting.push(done)
    w.ps.stdin.write(line + '\n')
  })
}

async function sendUsb(host, data) {
  let printer = usbNames.get(host)
  if (!printer) printer = (await usbPrinters()).find(u => u.host === host)?.printer
  if (!printer) throw new Error('không thấy máy in USB này trên máy tính (đã rút cáp hoặc gỡ driver?)')
  const file = join(tmpdir(), `bmd-in-${process.pid}-${Date.now()}.bin`)
  writeFileSync(file, data)
  try {
    await usbWorkerCall(`${printer}\t${file}`)
  } finally {
    try {
      unlinkSync(file)
    } catch {
      /* đã xoá */
    }
  }
}

// ---------------------------------------------------------------- in

function send(host, port, data) {
  return new Promise((resolve, reject) => {
    const s = createConnection({ host, port })
    s.setTimeout(10_000, () => s.destroy(new Error('máy in không trả lời (hết 10 giây)')))
    s.once('error', e => reject(new Error(e.code === 'ECONNREFUSED' ? 'máy in từ chối kết nối' : e.code === 'EHOSTUNREACH' ? 'không tới được máy in' : e.message)))
    s.once('connect', () => s.end(data))
    s.once('close', hadError => (hadError ? undefined : resolve()))
  })
}

async function main() {
  if (process.argv.includes('--tu-chay')) installStartup()
  if (!(await singleInstance())) {
    log('Cầu nối đang chạy rồi (cửa sổ "Cau noi may in" dưới thanh taskbar), không cần mở thêm. Cửa sổ này tự đóng.')
    await new Promise(r => setTimeout(r, 6000))
    process.exit(0)
  }
  const cfg = await loadConfig()
  let printers = null
  let lastScan = 0
  let name = ''
  let failing = false
  log('App cầu nối máy in đang chạy. Để cửa sổ này mở (hoặc cài tự chạy: --tu-chay).')
  for (;;) {
    try {
      let report = null
      if (printers === null || Date.now() - lastScan > SCAN_EVERY_MS) {
        printers = await scan()
        lastScan = Date.now()
        report = printers
      }
      const res = await rpc(cfg, 'agent_poll', { p_token: cfg.token, p_printers: report })
      if (failing || res.name !== name) log(`Đã kết nối máy chủ: cầu nối "${res.name}"`)
      failing = false
      name = res.name
      if (res.rescan) lastScan = 0
      for (const job of res.jobs) {
        let err = ''
        try {
          const t0 = Date.now()
          const data = Buffer.from(job.data, 'base64')
          if (job.host.startsWith(USB_PREFIX)) await sendUsb(job.host, data)
          else await send(job.host, job.port, data)
          log(`In xong lệnh ${job.id} → ${job.host} (${((Date.now() - t0) / 1000).toFixed(1)} giây)`)
        } catch (e) {
          err = e.message
          log(`Lỗi in lệnh ${job.id} → ${job.host}: ${err}`)
        }
        await rpc(cfg, 'agent_done', { p_token: cfg.token, p_id: job.id, p_error: err })
      }
    } catch (e) {
      if (!failing) log('Không kết nối được máy chủ:', e.message, '(sẽ thử lại)')
      failing = true
      if (/Mã kết nối không đúng/.test(e.message)) {
        log(`Mã kết nối không còn dùng được. Xoá ${CONFIG} rồi chạy lại để dán mã mới.`)
        process.exit(1)
      }
    }
    await new Promise(r => setTimeout(r, POLL_MS))
  }
}

main().catch(e => {
  console.error('Lỗi:', e.message)
  process.exit(1)
})
