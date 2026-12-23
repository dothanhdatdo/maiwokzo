# Canva → Tivi: tự cập nhật

Anh sửa trong Canva, tivi tự đổi theo. Không cần xuất file hay tải lên.

| Tivi | Lấy từ Canva | Link mở trên tivi | Giờ chiếu (ngoài giờ: màn hình đen) |
|---|---|---|---|
| TV 1 | "zo- übersicht", trang 1 | https://dothanhdatdo.github.io/maiwokzo/tv/?tv=1 | T2–T7 11:00–21:30 |
| TV 2 | "zo- übersicht", trang 2 | https://dothanhdatdo.github.io/maiwokzo/tv/?tv=2 | T2–T7 11:00–21:30 |
| TV 3 | "zo- übersicht", trang 3 | https://dothanhdatdo.github.io/maiwokzo/tv/?tv=3 | T2–T6 11:00–17:00 |
| TV 4 | "box to go tv" | https://dothanhdatdo.github.io/maiwokzo/tv/?tv=4 | T2–T6 10:50–16:45 |
| TV 5 | "TV 5 – Wok Feuer" (video lắc chảo có lửa) | https://dothanhdatdo.github.io/maiwokzo/tv/?tv=5 | T2–T6 11:00–17:00 |

- Trang 1–3 được xuất thành **video MP4** để giữ phần video trong trang (ví dụ dải mì chuyển động).
- TV 4 được xuất thành **ảnh**. Nội dung đã xoay sẵn trong Canva vì tivi treo dọc.
- Muốn đổi giờ chiếu: sửa `tv/playlist.js`, hoặc nhắn Claude.
- Muốn đổi trang nào lên tivi nào: sửa `tv/canva.json`.

---

## Bật chế độ tự động (làm 1 lần, khoảng 15 phút, nên dùng máy tính)

Chưa bật thì vẫn dùng được: sửa Canva xong, nhắn Claude **"cập nhật TV"** là Claude đưa lên trong vài phút.

### Bước 1 – Tạo integration trong Canva

1. Vào **https://www.canva.com/developers** → **Your integrations** → **Create an integration**. Nếu tài khoản chưa bật xác thực 2 bước (MFA), Canva sẽ yêu cầu bật trước.
2. Chọn loại **Public**, đặt tên **Mai Wok TV**. Để ở trạng thái nháp, **không cần gửi Canva duyệt**: integration nháp vẫn dùng được cho chính tài khoản của anh.
3. Mục **Scopes**: chọn **design:meta:read** (Read) và **design:content:read** (Read).
4. Mục **Authentication** → thêm Redirect URL đúng như sau:
   `https://dothanhdatdo.github.io/maiwokzo/tv/canva-ket-noi.html`
5. Mục **Credentials**: chép **Client ID**, bấm **Generate secret** rồi chép **Client secret**. Secret chỉ hiện một lần.

### Bước 2 – Tạo token GitHub

Token này để hệ thống tự lưu token Canva mới. Token Canva tự đổi sau mỗi lần làm mới.

1. Mở **https://github.com/settings/personal-access-tokens/new**
2. **Token name:** Canva TV · **Expiration:** No expiration (hoặc 1 năm)
3. **Repository access:** Only select repositories → **maiwokzo**
4. **Permissions → Repository permissions → Secrets:** Read and write
5. Bấm **Generate token** và chép token.

### Bước 3 – Lưu 3 mã vào GitHub

Vào **https://github.com/dothanhdatdo/maiwokzo/settings/secrets/actions** → **New repository secret**, tạo 3 secret:

| Name | Secret |
|---|---|
| `CANVA_CLIENT_ID` | Client ID (bước 1) |
| `CANVA_CLIENT_SECRET` | Client secret (bước 1) |
| `GH_PAT` | Token GitHub (bước 2) |

### Bước 4 – Kết nối

1. Mở **https://dothanhdatdo.github.io/maiwokzo/tv/canva-ket-noi.html**, dán Client ID → **Kết nối Canva** → trên Canva bấm **Allow**.
2. Trang hiện **Mã kết nối** → bấm **Sao chép mã** → bấm **Mở GitHub**.
3. Bấm **Run workflow**, dán mã vào ô rồi bấm **Run workflow** màu xanh. Làm ngay vì mã chỉ dùng được trong vài phút.
4. Khoảng 1 phút sau thấy dấu tích xanh là xong. Nếu báo lỗi thì làm lại bước 4.

---

## Sau khi bật

- **Sửa trong Canva như bình thường.** GitHub kiểm tra Canva mỗi 15 phút (khoảng 6:00–23:00 giờ Đức). Trang nào thay đổi thì được xuất lại. Web cập nhật trong 1–2 phút, sau đó tivi tự tải bản mới trong vòng 10 phút. Tổng cộng khoảng **15–30 phút**.
- **Muốn lên ngay:** GitHub → **Actions** → **Canva → TV** → **Run workflow**.
- **Khi có lỗi:** GitHub gửi email cho anh 1 lần. Chi tiết lỗi nằm trong `tv/canva-state.json`, mục `"loi"`. Lỗi thường gặp nhất là mất kết nối Canva (ví dụ anh đổi mật khẩu Canva hoặc thu hồi quyền); khi đó làm lại bước 4.
- **Nếu token GitHub ở bước 2 hết hạn:** tạo token mới, thay secret `GH_PAT`, rồi làm lại bước 4.
- **Nếu 60 ngày liền không có gì thay đổi trong repo:** GitHub có thể tự tạm dừng lịch chạy và gửi email báo. Khi đó vào Actions → **Canva → TV** → **Enable workflow**.

## Cách hoạt động

- `.github/workflows/canva-tv.yml` chạy `tv/tools/canva_sync.py` mỗi 15 phút.
- Script hỏi Canva xem thiết kế sửa lần cuối lúc nào. Nếu có sửa, script xuất từng trang ra ảnh nhỏ để so với lần trước. Chỉ trang nào khác mới được xuất lại video/ảnh rồi thay vào `tv/media/`.
- Sau đó script đổi `TV_VERSION` trong `tv/playlist.js`, để tivi biết mà tải bản mới.
- Các token chỉ nằm trong GitHub Secrets và không bao giờ hiện trong log.
