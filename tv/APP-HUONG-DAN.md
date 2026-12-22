# App Mai Wok TV cho màn hình Samsung (thay app Yodeck)

App riêng, cài bằng đúng cách đã cài Yodeck. Màn hình bật lên là vào thẳng trang tivi trên GitHub, toàn màn hình. Nội dung vẫn tự cập nhật từ Canva như trước.

| Tivi | Địa chỉ cài app (gõ đúng, **không** có dấu / ở cuối) |
|---|---|
| TV 1 | `https://dothanhdatdo.github.io/maiwokzo/tv/app/1` |
| TV 2 | `https://dothanhdatdo.github.io/maiwokzo/tv/app/2` |
| TV 3 | `https://dothanhdatdo.github.io/maiwokzo/tv/app/3` |
| TV 4 | `https://dothanhdatdo.github.io/maiwokzo/tv/app/4` |

## Cài trên mỗi màn hình (khoảng 3 phút)

1. **Settings → System → Play Via → Custom App** (giữ nguyên nếu đang để như vậy cho Yodeck).
2. **Home → App Management → Install Custom App**, gõ địa chỉ của tivi đó (bảng trên) → **Confirm**.
   - Gõ bằng điều khiển hơi lâu. Màn hình Samsung loại này nhận **bàn phím USB**, cắm vào sẽ gõ nhanh hơn.
   - App mới sẽ **thay app Yodeck** trên màn hình đó. Muốn quay lại Yodeck thì cài lại địa chỉ của Yodeck.
3. Chờ tải và cài xong, app tự mở trang của tivi.

## Khi app chạy

- Màn hình hiện chữ **"TV x – chưa có mạng, đang thử lại…"**: màn hình chưa vào được mạng. App tự thử lại 30 giây một lần, có mạng là tự mở trang.
- Mạng chập chờn rồi có lại: app tự mở lại trang.
- 5 giờ sáng mỗi ngày app tự mở lại trang một lần cho sạch bộ nhớ.
- Ngoài giờ chiếu của tivi thì màn hình đen, giống như trước.

## Nếu màn hình báo lỗi khi cài

- **"Unable to download the app"**: kiểm tra lại địa chỉ (đúng chữ, không có dấu / ở cuối), và kiểm tra **ngày giờ** của màn hình. Ngày giờ sai thì không cài được.
- **"Unable to install"** hoặc lỗi chứng chỉ (certificate): app hiện được ký bằng chứng chỉ loại "Tizen". Loại này thường được màn hình đời Tizen 4.0 đến 6.5 chấp nhận (khoảng 2019–2022). Màn hình đời 2023 trở đi (Tizen 7 trở lên) cần chứng chỉ cấp riêng từ Samsung. Khi đó gửi Claude **mã model** của màn hình (tem sau TV, hoặc Settings → Support → About) để làm tiếp.
- Chứng chỉ "Tizen" của bộ công cụ Samsung hiện có hạn ghi đến **1/1/2027**. Nên cài app trước ngày đó. App đã cài vẫn chạy bình thường sau ngày này; chỉ việc cài mới sau ngày này mới có thể bị từ chối. Khi đó nhắn Claude đóng gói lại.

## Kỹ thuật (cho người sửa sau này)

- Mã nguồn app: `tv/tizen-app/src/`. App là một khung toàn màn hình mở `https://dothanhdatdo.github.io/maiwokzo/tv/?tv=<số>`.
- GitHub Actions `.github/workflows/tizen-app.yml` chạy `tv/tizen-app/build.sh`: cài Tizen Studio CLI, tạo chứng chỉ, ký và đóng gói 4 bản vào `tv/app/<số>/` (`MaiWokTV.wgt` và `sssp_config.xml`). Nhật ký lần đóng gói gần nhất nằm ở `tv/app/build-log.txt`.
- Sửa app: sửa file trong `src/`, tăng `version` trong `config.xml` (dạng 1.0.1). GitHub tự đóng gói lại. Vì chứng chỉ được tạo mới mỗi lần đóng gói, màn hình đã cài bản cũ có thể không tự lên bản mới được. Khi đó gỡ app ở App Management rồi cài lại địa chỉ cũ.
