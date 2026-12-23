# App Mai Wok TV cho màn hình Samsung (thay app Yodeck)

App riêng, cài bằng đúng cách đã cài Yodeck. Màn hình bật lên là chiếu thẳng nội dung của tivi đó, toàn màn hình, và vẫn chiếu được khi mất mạng. Nội dung vẫn tự cập nhật từ Canva như trước.

> ⚠️ **Tình trạng (23.12.2026):** màn hình của quán là **Samsung QMC (Tizen 7)**. Thử cài thì màn hình báo *"Unable to start the app"*. Dòng màn hình này chỉ chạy app ký bằng **chứng chỉ Samsung** gắn với mã DUID của từng màn hình. App hiện đang ký bằng chứng chỉ Tizen miễn phí nên chưa chạy được trên QMC.
> **Tạm thời:** dùng trình duyệt có sẵn (Settings → Features → Web Browser → Settings → HomePage: Custom = link `…/tv/?tv=<số>`, Refresh Interval: 30 phút).
> **Muốn dùng app (có lưu sẵn khi mất mạng):** cần tạo chứng chỉ Samsung trong Tizen Studio bằng tài khoản Samsung, kèm DUID của 5 màn hình, rồi cho GitHub ký app bằng chứng chỉ đó.

| Tivi | Địa chỉ cài app (gõ đúng, **không** có dấu / ở cuối) |
|---|---|
| TV 1 | `https://dothanhdatdo.github.io/maiwokzo/tv/app/1` |
| TV 2 | `https://dothanhdatdo.github.io/maiwokzo/tv/app/2` |
| TV 3 | `https://dothanhdatdo.github.io/maiwokzo/tv/app/3` |
| TV 4 | `https://dothanhdatdo.github.io/maiwokzo/tv/app/4` |
| TV 5 | `https://dothanhdatdo.github.io/maiwokzo/tv/app/5` |

## Cài trên mỗi màn hình (khoảng 3 phút)

1. **Settings → System → Play Via → Custom App** (giữ nguyên nếu đang để như vậy cho Yodeck).
2. **Home → App Management → Install Custom App**, gõ địa chỉ của tivi đó (bảng trên) → **Confirm**.
   - Gõ bằng điều khiển hơi lâu. Màn hình Samsung loại này nhận **bàn phím USB**, cắm vào sẽ gõ nhanh hơn.
   - App mới sẽ **thay app Yodeck** trên màn hình đó. Muốn quay lại Yodeck thì cài lại địa chỉ của Yodeck.
3. Chờ tải và cài xong, app tự mở trang của tivi.

## Khi app chạy

- **App lưu sẵn video/ảnh ngay trên màn hình.** Mất mạng thì vẫn chiếu bản đã lưu, kể cả khi tắt rồi bật lại màn hình.
- Có mạng: cứ 10 phút app kiểm tra nội dung mới một lần. Có nội dung mới thì app tải hết về trước rồi mới đổi, nên màn hình không bị đen giữa chừng.
- **Chấm đỏ nhỏ ở góc dưới bên phải** nghĩa là màn hình đang mất mạng và chiếu bản đã lưu. Khi có mạng lại, chấm tự mất. Lúc mất mạng, app thử lại mỗi phút.
- Lần cài đầu tiên cần có mạng để tải nội dung về. Video của TV 2 nặng khoảng 19 MB, nên lần đầu có thể mất vài chục giây.
- 5 giờ sáng mỗi ngày app tự khởi động lại cho sạch bộ nhớ. Việc này không cần mạng.
- Ngoài giờ chiếu của tivi thì màn hình đen, giống như trước.
- **Màn hình đã cài bản 1.0.0:** gỡ app ở App Management rồi cài lại đúng địa chỉ cũ để lên bản 1.1.0 (bản có lưu sẵn).

## Nếu màn hình báo lỗi khi cài

- **"Unable to download the app"**: kiểm tra lại địa chỉ (đúng chữ, không có dấu / ở cuối), và kiểm tra **ngày giờ** của màn hình. Ngày giờ sai thì không cài được.
- **"Unable to install"** hoặc lỗi chứng chỉ (certificate): app hiện được ký bằng chứng chỉ loại "Tizen". Loại này thường được màn hình đời Tizen 4.0 đến 6.5 chấp nhận (khoảng 2019–2022). Màn hình đời 2023 trở đi (Tizen 7 trở lên) cần chứng chỉ cấp riêng từ Samsung. Khi đó gửi Claude **mã model** của màn hình (tem sau TV, hoặc Settings → Support → About) để làm tiếp.
- Chứng chỉ "Tizen" của bộ công cụ Samsung hiện có hạn ghi đến **1/1/2027**. Nên cài app trước ngày đó. App đã cài thường vẫn chạy tiếp sau ngày này; điều có thể bị ảnh hưởng là việc cài mới. Khi đó nhắn Claude đóng gói lại.

## Kỹ thuật (cho người sửa sau này)

- Mã nguồn app: `tv/tizen-app/src/` (`player.js`). App đọc `tv/playlist.js` (cùng file với trang web tivi), tải ảnh/video vào bộ nhớ của màn hình (IndexedDB), rồi chiếu từ bản đã lưu.
- GitHub Actions `.github/workflows/tizen-app.yml` chạy `tv/tizen-app/build.sh`: cài Tizen Studio CLI, tạo chứng chỉ, ký và đóng gói 5 bản vào `tv/app/<số>/` (`MaiWokTV.wgt` và `sssp_config.xml`). Nhật ký lần đóng gói gần nhất nằm ở `tv/app/build-log.txt`.
- Sửa app: sửa file trong `src/`, tăng `version` trong `config.xml` (dạng 1.0.1). GitHub tự đóng gói lại. Vì chứng chỉ được tạo mới mỗi lần đóng gói, màn hình đã cài bản cũ có thể không tự lên bản mới được. Khi đó gỡ app ở App Management rồi cài lại địa chỉ cũ.
