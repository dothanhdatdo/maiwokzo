// App Mai Wok TV (bản 1.1): tự chiếu nội dung của tivi và LƯU SẴN ảnh/video trên màn hình.
// - Mất mạng (kể cả tắt/bật lại màn hình): vẫn chiếu bản đã lưu.
// - Có mạng: 10 phút kiểm tra 1 lần; có nội dung mới thì tải hết về trước, xong mới đổi.
// Nội dung, giờ chiếu: tv/playlist.js trên GitHub (giống trang web tivi).
// Viết kiểu JavaScript cũ (ES5) để chạy được cả trên màn hình Samsung đời cũ.
(function () {
  var BASE = window.TV_BASE || "https://dothanhdatdo.github.io/maiwokzo/tv/";
  var TV = window.TV_NUMBER || "1";
  var SYNC_MS = window.TV_SYNC_MS || 10 * 60 * 1000;
  var RETRY_MS = window.TV_RETRY_MS || 60000;   // mất mạng: thử lại sau 1 phút
  var IMAGE_SECONDS = 15;
  var SAVE_KEY = "mwtv_playlist_" + TV;

  var stage = document.getElementById("stage");
  var msg = document.getElementById("msg");
  var sub = document.getElementById("sub");
  var dot = document.getElementById("dot");

  var db = null;          // kho lưu ảnh/video trên màn hình (IndexedDB)
  var playlist = [];      // các mục của tivi này: {type, src, seconds, when, key}
  var active = [];
  var index = -1;
  var timer = null;
  var current = null;
  var urls = {};          // key → địa chỉ blob: của file đã lưu
  var syncing = false;
  var failedSyncs = 0;
  var lastSync = 0;
  var bootTime = new Date().getTime();

  function now() { return new Date().getTime(); }
  function message(text) { sub.textContent = text; msg.style.display = ""; }
  function hideMessage() { msg.style.display = "none"; }
  function offline(on) {
    failedSyncs = on ? failedSyncs + 1 : 0;
    dot.style.display = failedSyncs >= 2 ? "block" : "none"; // chấm nhỏ ở góc = đang mất mạng
  }

  // ---------------------------------------------------------------- Kho lưu (IndexedDB)
  function openDb(cb) {
    var idb = window.indexedDB || window.webkitIndexedDB;
    if (!idb) { cb(null); return; }
    var req;
    try { req = idb.open("mwtv", 1); } catch (e) { cb(null); return; }
    req.onupgradeneeded = function () { req.result.createObjectStore("media"); };
    req.onsuccess = function () { cb(req.result); };
    req.onerror = function () { cb(null); };
  }

  function store(mode) { return db.transaction("media", mode).objectStore("media"); }

  function dbGet(key, cb) {
    if (!db) { cb(null); return; }
    try {
      var r = store("readonly").get(key);
      r.onsuccess = function () { cb(r.result || null); };
      r.onerror = function () { cb(null); };
    } catch (e) { cb(null); }
  }

  function dbPut(key, value, cb) {
    try {
      var tx = db.transaction("media", "readwrite");
      tx.objectStore("media").put(value, key);
      tx.oncomplete = function () { cb(true); };
      tx.onerror = tx.onabort = function () { cb(false); };
    } catch (e) { cb(false); }
  }

  // Xoá các file không còn dùng (giữ lại keep)
  function dbCleanup(keep) {
    if (!db) return;
    try {
      var req = store("readwrite").openCursor();
      req.onsuccess = function () {
        var c = req.result;
        if (!c) return;
        if (!keep[c.key]) c["delete"]();
        c["continue"]();
      };
    } catch (e) {}
  }

  function blobOf(record) {
    if (!record) return null;
    if (window.Blob && record instanceof Blob) return record;
    if (record.buf) return new Blob([record.buf], { type: record.type || "" });
    return null;
  }

  // Lưu file: thử lưu Blob; màn hình đời cũ không lưu được Blob thì lưu dạng ArrayBuffer
  function saveFile(key, blob, cb) {
    dbPut(key, blob, function (ok) {
      if (ok) { cb(true); return; }
      var fr = new FileReader();
      fr.onload = function () { dbPut(key, { buf: fr.result, type: blob.type }, cb); };
      fr.onerror = function () { cb(false); };
      fr.readAsArrayBuffer(blob);
    });
  }

  // ---------------------------------------------------------------- Mạng
  function get(url, type, cb) {
    var x = new XMLHttpRequest();
    var done = false;
    function finish(v) { if (!done) { done = true; cb(v); } }
    try {
      x.open("GET", url, true);
      x.responseType = type;
      x.timeout = type === "blob" ? 15 * 60 * 1000 : 20000;
      x.onload = function () { finish(x.status === 200 ? x.response : null); };
      x.onerror = x.ontimeout = x.onabort = function () { finish(null); };
      x.send();
    } catch (e) { finish(null); }
  }

  // Đọc playlist.js (cùng file với trang web tivi) mà không chạy nó lẫn vào app
  function readPlaylist(text, cb) {
    var box = {};
    try { (new Function("window", text))(box); cb(convert(box)); return; } catch (e) {}
    // Màn hình không cho chạy kiểu trên → nạp playlist.js như trang web vẫn làm
    var s = document.createElement("script");
    s.onload = function () { cb(convert(window)); };
    s.onerror = function () { cb(null); };
    s.src = BASE + "playlist.js?t=" + now();
    document.getElementsByTagName("head")[0].appendChild(s);
  }

  function convert(box) {
    var all = box.TV_PLAYLISTS || {};
    var version = String(box.TV_VERSION || "1");
    var items = all[TV] || [];
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      out.push({
        type: it.type, src: it.src, seconds: it.seconds || 0,
        when: it.when || [{ days: it.days, date: it.date, from: it.from, to: it.to }],
        key: it.src + "?v=" + version
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- Đồng bộ
  function sync() {
    if (syncing) return;
    syncing = true;
    lastSync = now();
    get(BASE + "playlist.js?t=" + now(), "text", function (text) {
      if (text === null) { offline(true); syncing = false; return; }
      offline(false);
      readPlaylist(text, function (items) {
        if (!items) { syncing = false; return; }
        download(items);
      });
    });
  }

  function download(items) {
    var i = 0, failed = false;
    (function step() {
      if (i >= items.length) { finish(); return; }
      var it = items[i++];
      if (!db) { step(); return; }
      dbGet(it.key, function (rec) {
        if (rec) { step(); return; }
        get(BASE + it.key, "blob", function (blob) {
          if (!blob || !blob.size) { failed = true; step(); return; }
          saveFile(it.key, blob, function (ok) { if (!ok) failed = true; step(); });
        });
      });
    })();
    function finish() {
      syncing = false;
      if (failed && playlist.length) return; // tải chưa đủ → giữ bản cũ, lần sau thử lại
      var changed = JSON.stringify(items) !== JSON.stringify(playlist);
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(items)); } catch (e) {}
      if (!failed) {
        var keep = {};
        for (var k = 0; k < items.length; k++) keep[items[k].key] = true;
        setTimeout(function () { dbCleanup(keep); }, 30000); // xoá file cũ sau khi đã chuyển sang nội dung mới
      }
      if (changed) apply(items);
    }
  }

  // ---------------------------------------------------------------- Chiếu
  function minutes(hhmm) {
    var p = String(hhmm).split(":");
    return parseInt(p[0], 10) * 60 + parseInt(p[1] || "0", 10);
  }
  function two(n) { return ("0" + n).slice(-2); }

  function matches(w, d) {
    if (w.days && w.days.indexOf(d.getDay()) < 0) return false;
    if (w.date) {
      var ymd = d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
      if (ymd !== w.date) return false;
    }
    var t = d.getHours() * 60 + d.getMinutes();
    var from = w.from ? minutes(w.from) : 0;
    var to = w.to ? minutes(w.to) : 24 * 60;
    return from <= to ? t >= from && t < to : t >= from || t < to;
  }

  function inWindow(item) {
    var d = new Date();
    for (var i = 0; i < item.when.length; i++) if (matches(item.when[i], d)) return true;
    return false;
  }

  function activeItems() {
    var out = [];
    for (var i = 0; i < playlist.length; i++) if (inWindow(playlist[i])) out.push(playlist[i]);
    return out;
  }

  function keyOf(list) {
    var k = [];
    for (var i = 0; i < list.length; i++) k.push(list[i].key);
    return k.join("|");
  }

  function apply(items) {
    // giải phóng file của nội dung cũ
    var keep = {};
    for (var i = 0; i < items.length; i++) keep[items[i].key] = true;
    for (var key in urls) {
      if (urls.hasOwnProperty(key) && !keep[key]) {
        try { URL.revokeObjectURL(urls[key]); } catch (e) {}
        delete urls[key];
      }
    }
    playlist = items;
    hideMessage();
    active = activeItems();
    index = -1;
    next();
  }

  // Địa chỉ để chiếu: file đã lưu trên màn hình; chưa lưu thì lấy thẳng trên mạng
  function urlFor(item, cb) {
    if (urls[item.key]) { cb(urls[item.key]); return; }
    dbGet(item.key, function (rec) {
      var blob = blobOf(rec);
      if (blob) {
        try { urls[item.key] = URL.createObjectURL(blob); cb(urls[item.key]); return; } catch (e) {}
      }
      cb(BASE + item.key);
    });
  }

  function next() {
    clearTimeout(timer);
    if (!active.length) { current = null; stage.innerHTML = ""; return; }
    index = (index + 1) % active.length;
    show(active[index], active.length === 1);
  }

  function show(item, single) {
    var token = {};
    show.token = token;
    urlFor(item, function (url) {
      if (show.token !== token) return; // đã chuyển sang mục khác trong lúc chờ
      var el;
      if (item.type === "video") {
        el = document.createElement("video");
        el.muted = true;
        el.autoplay = true;
        el.setAttribute("muted", "");
        el.setAttribute("playsinline", "");
        el.loop = single && !item.seconds;
        if (item.seconds) timer = setTimeout(next, item.seconds * 1000);
        else if (!single) el.onended = next;
      } else {
        el = document.createElement("img");
        el.alt = "";
        if (!single) timer = setTimeout(next, (item.seconds || IMAGE_SECONDS) * 1000);
      }
      el.onerror = function () { clearTimeout(timer); timer = setTimeout(next, 5000); };
      el.src = url;
      current = el;
      stage.innerHTML = "";
      stage.appendChild(el);
      if (el.play) { var p = el.play(); if (p && p.catch) p.catch(function () {}); }
    });
  }

  // ---------------------------------------------------------------- Khởi động
  function load() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY) || "null"); } catch (e) { return null; }
  }

  document.addEventListener("keydown", function (e) {
    if (e.keyCode === 10009) e.preventDefault(); // phím Return không thoát app
  });

  openDb(function (d) {
    db = d;
    var saved = load();
    if (saved && saved.length) apply(saved);
    else message("TV " + TV + " – đang tải nội dung lần đầu…");
    sync();
    setInterval(function () {
      // đổi khung giờ thì chuyển ngay
      var nowActive = activeItems();
      if (keyOf(nowActive) !== keyOf(active)) { active = nowActive; index = -1; next(); }
      // chưa có nội dung và chưa có mạng
      if (!playlist.length && failedSyncs) message("TV " + TV + " – chưa có mạng, đang thử lại…");
      // kiểm tra nội dung mới (mất mạng thì thử lại sau 1 phút)
      if (now() - lastSync >= (failedSyncs ? RETRY_MS : SYNC_MS)) sync();
      // 5 giờ sáng: khởi động lại app cho sạch bộ nhớ (nội dung đã lưu nên không cần mạng)
      var h = new Date().getHours();
      if (h === 5 && now() - bootTime > 2 * 3600000) location.reload();
    }, window.TV_TICK_MS || 60000);
  });
})();
