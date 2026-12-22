// App Mai Wok TV: mở trang tivi trên GitHub toàn màn hình, tự kết nối lại khi mất mạng.
// Viết kiểu JavaScript cũ (ES5) để chạy được cả trên màn hình Samsung đời cũ.
(function () {
  var BASE = "https://dothanhdatdo.github.io/maiwokzo/tv/";
  var TV = window.TV_NUMBER || "1";
  var frame = document.getElementById("tv");
  var msg = document.getElementById("msg");
  var sub = document.getElementById("sub");
  var shown = false;       // trang tivi đã được mở chưa
  var failures = 0;        // số lần liên tiếp không vào được mạng
  var lastReload = 0;

  function show(text) { sub.textContent = text; msg.style.display = ""; }
  function hide() { msg.style.display = "none"; frame.style.visibility = "visible"; }

  // Kiểm tra mạng bằng 1 ảnh rất nhỏ trên GitHub (không cần quyền gì đặc biệt)
  function ping(cb) {
    var img = new Image();
    var done = false;
    var timer = setTimeout(function () { finish(false); }, 15000);
    function finish(ok) { if (done) return; done = true; clearTimeout(timer); cb(ok); }
    img.onload = function () { finish(true); };
    img.onerror = function () { finish(false); };
    img.src = BASE + "app/ping.png?t=" + new Date().getTime();
  }

  function openPage() {
    frame.src = BASE + "?tv=" + encodeURIComponent(TV) + "&app=1&t=" + new Date().getTime();
    lastReload = new Date().getTime();
    shown = true;
    hide();
  }

  function start() {
    ping(function (ok) {
      if (ok) { openPage(); return; }
      show("TV " + TV + " – chưa có mạng, đang thử lại…");
      setTimeout(start, 30000);
    });
  }

  // Mỗi phút kiểm tra mạng: mất mạng lâu rồi có lại → mở lại trang cho chắc
  setInterval(function () {
    if (!shown) return;
    ping(function (ok) {
      if (!ok) { failures++; return; }
      if (failures >= 3) openPage();
      failures = 0;
    });
  }, 60000);

  // Mỗi ngày lúc 5 giờ sáng mở lại trang cho sạch bộ nhớ
  setInterval(function () {
    var d = new Date();
    if (shown && d.getHours() === 5 && new Date().getTime() - lastReload > 3600000) openPage();
  }, 60000);

  // Phím Return/Back trên điều khiển không thoát app
  document.addEventListener("keydown", function (e) {
    if (e.keyCode === 10009) { e.preventDefault(); }
  });

  start();
})();
