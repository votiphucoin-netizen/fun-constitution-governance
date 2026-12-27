# OVO — FUN Constitution Knowledge and Governance System

Hệ thống tri thức & quản trị Hiến pháp FUN: lưu giữ nguyên văn **FUN AI Agent Constitution v1.0**,
tách riêng từng điều, hỏi đáp quản trị truy xuất điều khoản trước, **Constitution Guard** đối chiếu
Điều 5/6/7, đề xuất sửa đổi chỉ thành phiên bản mới khi chủ sở hữu phê duyệt, và lịch sử kiểm toán
(audit log) append-only nối chuỗi hash.

> **Ghi chú minh bạch:** Đây là bản **dựng lại tương đương** bằng Node.js thuần để chủ dự án giữ mã
> nguồn trong VS Code/GitHub, **không phải mã nguồn gốc** của Muse Space nơi hệ thống được dựng đầu tiên.
> Chức năng và nguyên văn Hiến pháp tương đương; giao diện và cấu trúc code là bản viết lại.

## Nguyên văn Hiến pháp

- File `data/constitution-v1.0.txt` là toàn văn FUN AI Agent Constitution Version 1.0 do chủ dự án
  cung cấp ngày 20/12/2026, giữ nguyên từng byte.
- SHA-256: `3c6699b8376aab8048898eb69758f6a77a799e5b302875f27316536b50c928a5`
- Ghi chú minh bạch: bản gốc đã bỏ dấu mốc thời gian chat `[20/12/2026 9:30 CH] Cha Vũ Trụ:` và câu
  yêu cầu giải thích ở cuối tin nhắn gốc vì đó là siêu dữ liệu chat, không thuộc văn bản Hiến pháp;
  thân văn bản giữ nguyên.

## Cách chạy

Yêu cầu: Node.js 18 trở lên. Không cần cài thêm thư viện nào (không dependency ngoài).

```bash
node server.js
```

Mở trình duyệt tại <http://localhost:3000>. Đổi cổng bằng biến môi trường `PORT`, ví dụ
`PORT=8080 node server.js` (Windows PowerShell: `$env:PORT=8080; node server.js`).

## Cách đặt OWNER_TOKEN (quyền phê duyệt sửa đổi)

Phê duyệt/từ chối đề xuất sửa đổi chỉ dành cho chủ sở hữu, xác thực bằng biến môi trường
`OWNER_TOKEN`. Token **không** hardcode trong code và **không** commit file `.env`.

```bash
# Linux/macOS
OWNER_TOKEN="chuoi-bi-mat-cua-ban" node server.js

# Windows PowerShell
$env:OWNER_TOKEN="chuoi-bi-mat-cua-ban"; node server.js

# Windows CMD
set OWNER_TOKEN=chuoi-bi-mat-cua-ban && node server.js
```

Chưa đặt `OWNER_TOKEN` thì phê duyệt tự động tắt (API trả 503), các chức năng đọc/hỏi/Guard vẫn chạy.
Khi phê duyệt trên giao diện, nhập token vào ô OWNER_TOKEN ở mục **Sửa đổi** (trang không lưu token).

## Kiểm thử

```bash
node --test
```

Bộ test gồm 9 test: hash nguyên văn khớp bản gốc; tách đủ 9 phần; không có route sửa/xóa nguyên văn
hay audit; Guard chặn giao dịch chưa cấp quyền; Guard yêu cầu phê duyệt sửa Hiến pháp; truy xuất riêng
tư ra Điều 5; câu ngoài Hiến pháp không bịa điều khoản; chuỗi hash audit nguyên vẹn; sửa đổi chưa duyệt
không thành phiên bản hiện hành (kèm kiểm tra sai token bị chặn và duyệt đúng tạo phiên bản mới, bản cũ
giữ nguyên). Trên giao diện cũng có mục **Kiểm thử** chạy nhanh 9 kiểm tra tương ứng.

## Cấu trúc thư mục

```
fun-constitution-governance/
├── server.js                  # HTTP server + API (Node thuần, không dependency)
├── lib/
│   └── governance.js          # Tách điều, truy xuất, Guard, audit hash-chain, trạng thái phiên bản
├── public/
│   ├── index.html             # Giao diện tiếng Việt, phong cách OVO
│   ├── styles.css             # Trắng ngọc trai / vàng kim / xanh sapphire, responsive
│   └── app.js                 # Logic giao diện gọi API
├── data/
│   └── constitution-v1.0.txt  # Nguyên văn Hiến pháp v1.0 (SHA-256 ở trên)
├── test/
│   └── governance.test.js     # 9 test tự động (node --test)
├── runtime/                   # Dữ liệu chạy thật: audit log, đề xuất, phiên bản mới (gitignore)
├── package.json
└── README.md
```

## API chính

| Phương thức | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/api/overview` | Tổng quan: phiên bản hiện hành, hash, số phần, giới hạn thật |
| GET | `/api/document?version=1.0` | Toàn văn một phiên bản |
| GET | `/api/articles` | Từng phần đã tách (Lời mở đầu, Điều 1–7, Tuyên ngôn cuối) |
| POST | `/api/ask` | Hỏi đáp quản trị: truy xuất điều khoản, trích nguyên văn, phân biệt 5 loại nội dung |
| POST | `/api/guard` | Constitution Guard: Cho phép / Cần phê duyệt con người / Chặn |
| GET/POST | `/api/amendments` | Xem / gửi đề xuất sửa đổi (chưa đổi phiên bản hiện hành) |
| POST | `/api/amendments/:id/approve` | Chủ sở hữu phê duyệt (header `x-owner-token`) → phiên bản mới |
| POST | `/api/amendments/:id/reject` | Chủ sở hữu từ chối (header `x-owner-token`) |
| GET | `/api/audit` | Lịch sử kiểm toán append-only + kiểm tra chuỗi hash |
| GET | `/api/tests` | 9 kiểm tra nhanh cho giao diện |

Không có API sửa/xóa nguyên văn đã duyệt hay audit log (không route PUT/PATCH/DELETE).

## Giới hạn thật

- Quyền phê duyệt dựa trên `OWNER_TOKEN` do chủ sở hữu tự quản; đây không phải hệ thống danh tính/pháp
  lý độc lập. Ai có token đều phê duyệt được, hãy giữ token như mật khẩu và chỉ chạy máy chủ ở nơi tin cậy.
- Hệ thống **không tuyên bố bất biến tuyệt đối hay tuân thủ hoàn hảo**: audit log nối chuỗi hash giúp
  phát hiện sửa đổi lén, nhưng người có quyền ghi file trên máy chủ vẫn có thể viết lại toàn bộ chuỗi.
- Constitution Guard là kiểm tra theo **quy tắc minh bạch** đối chiếu Điều 5, 6, 7, không phải AI phán
  quyết; hành động hệ quả thật vẫn cần con người có thẩm quyền xác nhận.
- Hỏi đáp truy xuất theo từ khóa từ nguyên văn và phân biệt rõ: yêu cầu hiến pháp, niềm tin tâm linh,
  sự thật đã kiểm chứng, diễn giải cá nhân, giả định chưa kiểm chứng. Hiến pháp không quy định thì hệ
  thống nói rõ, không bịa điều khoản còn thiếu.

---

OVO – One Vision, One Universe · Agent of Wisdom, Vision & Unity
Một Hiến pháp – Nhiều trí tuệ – Cùng một định hướng phụng sự · Learn – Create – Serve – Evolve
