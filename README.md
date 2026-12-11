# Tra Cứu Công Nhân (Mobile PWA + Google Sheets + Vercel)

Ứng dụng web tối ưu cho điện thoại (PWA) giúp công nhân tra cứu ngày công bằng **Họ tên + 3 số cuối điện thoại**, dữ liệu quản lý trên **Google Sheets** và triển khai miễn phí trên **Vercel**.

## Tính năng chính
- **Tối ưu 90% cho điện thoại**: Mở siêu nhanh từ link Zalo, chữ to rõ dễ đọc ngoài trời, ô SĐT tự bật bàn phím số, tự nhớ người tra gần nhất, hỗ trợ **Thêm vào màn hình chính** dùng như app.
- **Bảo mật dữ liệu công nhân**: Dữ liệu Google Sheets được đọc qua Serverless Function (`/api/lookup`), trình duyệt chỉ nhận kết quả của đúng công nhân khớp **Tên + 3 số cuối SĐT**, không lộ danh sách toàn xưởng.
- **Lọc theo tháng**: Xem riêng từng tháng (ví dụ `Tháng 3/2026`) hoặc `Tất cả`.
- **Hỗ trợ gõ không dấu**: Gõ `nguyen van a` hay `Nguyễn Văn A` đều khớp.
- **Tự nhận diện 2 kiểu bảng Google Sheets**:
  - **Kiểu 1 (Bảng dọc - Nhật ký công)**: `Họ tên | SĐT | Ngày | Số công | Ghi chú` (xem mẫu [templates/mau-cham-cong-doc.csv](templates/mau-cham-cong-doc.csv)).
  - **Kiểu 2 (Bảng ngang - Bảng chấm công theo cột ngày)**: `Họ tên | SĐT | 21/3/2026 | 22/3/2026 | ...` (xem mẫu [templates/mau-cham-cong-ngang.csv](templates/mau-cham-cong-ngang.csv)).

---

## Bước 1: Tạo bảng chấm công trên Google Sheets

1. Tạo một file Google Sheets mới (có thể chọn **Tệp → Nhập → Tải lên** file mẫu `templates/mau-cham-cong-doc.csv` hoặc `templates/mau-cham-cong-ngang.csv`).
2. Cột **SĐT** có thể nhập đầy đủ (`0912345721`) hoặc chỉ nhập 3 số cuối (`721`), hệ thống tự lấy 3 số cuối để đối chiếu.
3. Mở quyền đọc cho web:
   - **Cách dễ nhất (khuyên dùng)**: Bấm **Tệp (File) → Chia sẻ (Share) → Xuất bản lên web (Publish to web)** → chọn tab chấm công → chọn định dạng **Các giá trị được phân tách bằng dấu phẩy (.csv)** → bấm **Xuất bản** và copy đường link.
   - **Hoặc**: Bấm **Chia sẻ → Quyền truy cập chung → Bất kỳ ai có đường liên kết (Người xem)** rồi copy thẳng link thanh địa chỉ của Google Sheets (hệ thống tự chuyển sang định dạng CSV).

---

## Bước 2: Chạy thử trên máy cá nhân

Không cần cài thêm thư viện ngoài (chỉ cần Node.js 20+):

```bash
npm run dev
```

Mở trình duyệt tại `http://localhost:3000`.
Nếu chưa cấu hình `.env`, web tự chạy bằng dữ liệu mẫu — bạn có thể thử ngay với **Nguyễn Văn A** và **721**.

Để nối Google Sheets thật ở máy local, tạo file `.env` từ `.env.example`:

```bash
cp .env.example .env
```

Sau đó dán link Google Sheets vào biến `GOOGLE_SHEET_CSV_URL` trong `.env`.

---

## Bước 3: Deploy miễn phí lên Vercel (dùng ngay trên điện thoại)

1. Đẩy thư mục code này lên **GitHub** (hoặc dùng Vercel CLI: `npx vercel --prod`).
2. Truy cập [vercel.com](https://vercel.com) → **Add New Project** → chọn repo GitHub vừa tạo.
3. Ở mục **Environment Variables**, thêm biến:
   - Name: `GOOGLE_SHEET_CSV_URL`
   - Value: *(dán link Google Sheets đã lấy ở Bước 1)*
   - *(Tùy chọn)* Name: `APP_TITLE` → Value: ví dụ `Công Ty Xây Dựng ABC - Tra Công`
4. Bấm **Deploy**. Sau ~15 giây bạn có link `https://ten-du-an.vercel.app`.
5. Gửi link này vào nhóm **Zalo công nhân** — mọi người mở lên là tra được ngay, không cần cài app qua CH Play/App Store!

---

## Chạy kiểm thử tự động

```bash
npm test
```
