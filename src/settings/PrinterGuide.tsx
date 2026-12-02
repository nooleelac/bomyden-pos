// Cài đặt → Máy in → Hướng dẫn: step-by-step setup for each way of connecting a receipt printer (WiFi/LAN or USB through
// the bridge app, Bluetooth, the print dialog), assigning printers to areas, and the problems seen when setting up the
// shop (two printers on one IP, the bridge file in C:\, a printer on the other network).

import { Section } from '../menu/ui'

export function PrinterGuide() {
  return (
    <Section title="Hướng dẫn thêm máy in">
      <p className="muted small">
        Chọn kiểu theo cách máy in nối vào: <b>dây mạng LAN</b> hoặc <b>WiFi</b> → WiFi / LAN; chỉ có <b>cáp USB</b> cắm vào máy tính → USB qua cầu nối;
        máy in cầm tay <b>Bluetooth</b> → Bluetooth. Điện thoại, iPad in được ra máy in WiFi/LAN và USB (qua cầu nối), không cần chung mạng với máy in.
      </p>

      <details className="agent-add guide">
        <summary>🌐 Máy in WiFi / LAN (cắm dây mạng)</summary>
        <ol className="print-steps">
          <li>
            Cắm dây LAN từ máy in vào modem/switch của quán (hoặc nối WiFi cho máy in). Mỗi mạng (ví dụ FPT trong nhà, VNPT ngoài trời) cần một cầu nối
            riêng chạy trong mạng đó.
          </li>
          <li>
            <b>Xem IP máy in</b>: tắt máy in, giữ nút <b>FEED</b> rồi bật nguồn, thả tay khi giấy chạy. Tờ <i>Selftest</i> in ra có dòng <b>IP address</b>.
          </li>
          <li>
            IP phải <b>cùng dải</b> với mạng (máy tính là 192.168.1.x thì máy in cũng 192.168.1.x) và <b>không trùng</b> máy in khác. Hai máy in cùng loại
            hay xuất xưởng cùng một IP: cắm USB vào máy tính, dùng phần mềm của hãng (ví dụ XPrinter / POS Printer Test → Set Net Parameter) đổi sang số khác,
            ví dụ 192.168.1.235.
          </li>
          <li>
            Kiểm tra từ máy tính chạy cầu nối: mở PowerShell, chạy <code>Test-NetConnection 192.168.1.235 -Port 9100</code>, thấy <code>True</code> là nối
            được.
          </li>
          <li>
            Cài cầu nối (mục <b>➕ Thêm app cầu nối</b> ở tab WiFi / LAN) trên máy tính cùng mạng. Cầu nối tự dò máy in; không thấy thì bấm <b>Dò lại</b> hoặc
            nhập IP vào ô “Hoặc nhập IP máy in”.
          </li>
          <li>
            Bấm <b>Dùng máy in này</b> rồi <b>🖨 In thử</b>.
          </li>
        </ol>
      </details>

      <details className="agent-add guide">
        <summary>🔌 Máy in USB (cắm cáp vào máy tính)</summary>
        <p className="muted small">
          Có 2 cách. <b>Qua cầu nối</b>: mọi điện thoại, iPad đều in ra được máy in này. <b>Hộp thoại in</b>: chỉ máy tính đang cắm máy in in được.
        </p>
        <ol className="print-steps">
          <li>Cắm cáp USB máy in vào một máy tính Windows ở quán, máy luôn bật (laptop: cắm sạc, tắt chế độ ngủ và để gập màn hình không làm gì).</li>
          <li>
            Cài <b>driver</b> của máy in (đĩa hoặc trang web của hãng, ví dụ Xprinter). Xong vào Windows → <b>Printers &amp; scanners</b>, thấy máy in có cổng{' '}
            <b>USB001</b> (USB002…) và in thử 1 trang từ Windows được.
          </li>
          <li>
            Cài cầu nối trên chính máy tính đó (mục <b>➕ Thêm app cầu nối</b> ở tab WiFi / LAN). Cầu nối tự thấy máy in USB, hiện tên kiểu{' '}
            <b>“XP-80 (USB)”</b> với dòng “Cắm USB vào máy chạy cầu nối”.
          </li>
          <li>
            Bấm <b>Dùng máy in này</b> rồi <b>🖨 In thử</b>. Rút cáp hoặc tắt máy in thì điện thoại báo lỗi “máy in USB đang tắt hoặc chưa cắm”.
          </li>
          <li>
            Chỉ in từ chính máy tính đó, không cần cầu nối: chọn <b>Hộp thoại in</b> rồi chọn máy in nhiệt trong hộp thoại của trình duyệt.
          </li>
        </ol>
      </details>

      <details className="agent-add guide">
        <summary>📶 Máy in Bluetooth</summary>
        <ol className="print-steps">
          <li>
            Dùng <b>Chrome</b> hoặc <b>Edge</b> trên máy Android hoặc máy tính Windows. iPhone/iPad không in Bluetooth trên web được: dùng WiFi / LAN hoặc USB qua cầu
            nối.
          </li>
          <li>Bật máy in, bật Bluetooth trên máy, để máy in gần (dưới 5m).</li>
          <li>
            Chọn tab <b>Bluetooth</b> → <b>🔍 Tìm máy in Bluetooth</b>, chọn tên máy in (thường bắt đầu bằng Printer, XP-, MTP-, RPP-…) rồi <b>Ghép nối</b>.
          </li>
          <li>
            Bấm <b>🖨 In thử</b>. Mỗi máy (điện thoại) phải tự ghép nối một lần; máy in Bluetooth chỉ in được từ máy đã ghép nối với nó.
          </li>
          <li>Không thấy trong danh sách? Máy in Bluetooth đời cũ: ghép đôi trong Windows (Cài đặt → Bluetooth) rồi chọn Hộp thoại in.</li>
        </ol>
      </details>

      <details className="agent-add guide">
        <summary>🪑 Gán máy in cho từng khu</summary>
        <ol className="print-steps">
          <li>
            Vào <a href="#/ban/caidat">Cài đặt → Bàn</a> (chủ quán, quản lý). Mỗi khu có ô <b>Máy in của khu</b>: chọn máy in WiFi/LAN hoặc USB mà cầu nối
            đã tìm thấy.
          </li>
          <li>
            Phiếu tạm tính, phiếu chuyển khoản, hoá đơn của bàn trong khu tự in ra máy in đó, bấm từ máy nào cũng vậy. Chọn đúng dòng có tên cầu nối ở{' '}
            <b>cùng mạng</b> với máy in.
          </li>
          <li>
            Đơn mang về, đơn online và nút In thử in ra máy in chọn ở trang này, riêng từng máy: mỗi điện thoại nên chọn sẵn một máy in ở tab WiFi / LAN.
          </li>
        </ol>
      </details>

      <details className="agent-add guide">
        <summary>🛠 Không in được?</summary>
        <ul className="muted small hint-list">
          <li>
            <b>“App cầu nối chưa in sau 30 giây”</b>: máy tính chạy cầu nối đang tắt, ngủ hoặc mất mạng. Bật lại, xem cửa sổ “Cau noi may in” còn chạy.
          </li>
          <li>
            <b>Lỡ tắt cửa sổ cầu nối</b>: bấm đúp nút <b>Mo may in Bo My Den</b> ngoài Desktop (tạo khi chạy lệnh có <code>--tu-chay</code>). Bấm khi cầu nối
            đang chạy cũng không sao, nó không mở thêm cái thứ hai.
          </li>
          <li>
            <b>Báo đã gửi mà không ra giấy</b>: lệnh có thể đã sang máy in khác cùng IP. In tờ Selftest của từng máy để so IP, đổi một máy sang số khác.
          </li>
          <li>
            <b>Ra giấy trắng</b>: cuộn giấy lắp ngược mặt (giấy in nhiệt chỉ in một mặt) hoặc giấy quá cũ.
          </li>
          <li>
            <b>Lỗi EPERM khi dán mã kết nối</b>: đừng để file cầu nối ngay ổ <code>C:\</code>; tạo thư mục <code>C:\BoMyDen</code> rồi chạy trong đó.
          </li>
          <li>
            <b>Máy in USB không hiện</b>: chưa cài driver, hoặc cổng của máy in trong Windows không phải USB001… Cài lại driver, cắm lại cáp, rồi bấm Dò lại.
          </li>
          <li>
            <b>Đổi máy tính chạy cầu nối</b>: chép nguyên thư mục <code>C:\BoMyDen</code> (có file mã kết nối) sang máy mới thì không phải gán lại khu; tắt cầu
            nối ở máy cũ.
          </li>
        </ul>
      </details>
    </Section>
  )
}
