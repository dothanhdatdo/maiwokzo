#!/usr/bin/env python3
"""Canva → TV: đưa các trang Canva lên tivi tự động.

GitHub Actions chạy script này (xem .github/workflows/canva-tv.yml):
  python3 tv/tools/canva_sync.py sync      mỗi 15 phút: Canva có sửa → xuất trang → thay file trong tv/media
  python3 tv/tools/canva_sync.py connect   một lần: đổi "mã kết nối" (trang tv/canva-ket-noi.html) lấy token

Cấu hình trang nào → tivi nào: tv/canva.json
Trạng thái lần đồng bộ gần nhất:  tv/canva-state.json (script tự ghi)
Tải một lần từ link có sẵn:        tv/canva-export.json (Claude ghi link xuất; tải xong script tự xoá)

Chỉ dùng thư viện có sẵn của Python. Không bao giờ in token ra log.
"""
import base64
import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TV = os.path.join(ROOT, "tv")
CONFIG = os.path.join(TV, "canva.json")
STATE = os.path.join(TV, "canva-state.json")
ONE_SHOT = os.path.join(TV, "canva-export.json")
PLAYLIST = os.path.join(TV, "playlist.js")
API = os.environ.get("CANVA_API", "https://api.canva.com/rest/v1")
POLL_SECONDS = float(os.environ.get("CANVA_POLL_SECONDS", "5"))


def log(msg):
    print(msg, flush=True)


def mask(value):
    if value and os.environ.get("GITHUB_ACTIONS"):
        print("::add-mask::" + str(value), flush=True)


def now_text():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def write_json(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------- HTTP

def http(method, url, headers=None, form=None, body=None, timeout=60):
    """Gọi API, trả về JSON. Tự chờ và thử lại khi Canva báo bận (429) hoặc lỗi máy chủ (5xx)."""
    data = None
    h = dict(headers or {})
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        h["Content-Type"] = "application/x-www-form-urlencoded"
    elif body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    short = url.split("?")[0]
    for attempt in range(7):
        req = urllib.request.Request(url, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            text = e.read().decode("utf-8", "replace")[:400]
            if e.code == 429 or e.code >= 500:
                wait = int(e.headers.get("Retry-After") or 0) or min(20 * (attempt + 1), 90)
                log(f"  Canva bận (HTTP {e.code}), chờ {wait} giây rồi thử lại…")
                time.sleep(wait)
                continue
            raise RuntimeError(f"{method} {short} → HTTP {e.code}: {text}")
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            log(f"  Lỗi mạng ({e}), thử lại…")
            time.sleep(10)
    raise RuntimeError(f"{method} {short}: thử lại nhiều lần vẫn lỗi")


def download(url, dest):
    """Tải file về chỗ tạm, kiểm tra đúng loại file. Trả về đường dẫn file tạm."""
    tmp = dest + ".moi"
    req = urllib.request.Request(url, headers={"User-Agent": "maiwok-tv"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=300) as r, open(tmp, "wb") as f:
                shutil.copyfileobj(r, f)
            break
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if attempt == 3:
                raise RuntimeError(f"Không tải được {os.path.basename(dest)}: {e}")
            time.sleep(10)
    with open(tmp, "rb") as f:
        head = f.read(16)
    ext = os.path.splitext(dest)[1].lower()
    ok = {
        ".mp4": head[4:8] == b"ftyp",
        ".png": head.startswith(b"\x89PNG"),
        ".jpg": head.startswith(b"\xff\xd8"),
    }.get(ext, True)
    if not ok or os.path.getsize(tmp) < 200:
        os.remove(tmp)
        raise RuntimeError(f"File tải về cho {os.path.basename(dest)} không đúng định dạng {ext}")
    if ext == ".mp4":
        faststart(tmp)
    return tmp


def faststart(path):
    """Đưa phần mục lục video lên đầu file để tivi phát ngay khi bắt đầu tải."""
    if not shutil.which("ffmpeg"):
        return
    out = path + ".fs.mp4"
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-c", "copy", "-movflags", "+faststart", out],
                       capture_output=True)
    if r.returncode == 0 and os.path.getsize(out) > 1000:
        os.replace(out, path)
    elif os.path.exists(out):
        os.remove(out)


def install(tmp, dest):
    """Thay file cũ nếu nội dung khác. Trả về True nếu có thay đổi."""
    if os.path.exists(dest) and sha256(dest) == sha256(tmp):
        os.remove(tmp)
        return False
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    os.replace(tmp, dest)
    return True


def bump_version():
    """Đổi TV_VERSION trong playlist.js để tivi tải bản mới (tivi tự tải lại trang mỗi 10 phút)."""
    stamp = "canva-" + datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S")
    with open(PLAYLIST, encoding="utf-8") as f:
        text = f.read()
    new, n = re.subn(r'window\.TV_VERSION\s*=\s*"[^"]*"', f'window.TV_VERSION = "{stamp}"', text, count=1)
    if n != 1:
        raise RuntimeError("Không tìm thấy dòng window.TV_VERSION trong tv/playlist.js")
    with open(PLAYLIST, "w", encoding="utf-8") as f:
        f.write(new)
    log(f"Đã đổi TV_VERSION → {stamp}")


# ---------------------------------------------------------------- Token

def basic_auth():
    cid = os.environ.get("CANVA_CLIENT_ID", "").strip()
    secret = os.environ.get("CANVA_CLIENT_SECRET", "").strip()
    if not cid or not secret:
        raise RuntimeError("Thiếu secret CANVA_CLIENT_ID hoặc CANVA_CLIENT_SECRET trong GitHub")
    mask(secret)
    return "Basic " + base64.b64encode(f"{cid}:{secret}".encode()).decode()


def token_request(form):
    res = http("POST", API + "/oauth/token", headers={"Authorization": basic_auth()}, form=form)
    for key in ("access_token", "refresh_token"):
        mask(res.get(key))
    if not res.get("access_token") or not res.get("refresh_token"):
        raise RuntimeError("Canva không trả về token")
    return res


def set_secret(name, value):
    token = os.environ.get("GH_SECRETS_TOKEN", "").strip()
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    if not token:
        raise RuntimeError("Thiếu secret GH_PAT (token GitHub có quyền Secrets) – không lưu được token Canva mới")
    env = dict(os.environ, GH_TOKEN=token)
    r = subprocess.run(["gh", "secret", "set", name, "--repo", repo], input=value.encode(),
                       env=env, capture_output=True)
    if r.returncode != 0:
        raise RuntimeError(f"Không lưu được secret {name}: {r.stderr.decode('utf-8', 'replace')[:300]}")


def save_tokens(res):
    # Token làm mới (refresh token) chỉ dùng được 1 lần → phải lưu cái mới TRƯỚC TIÊN.
    set_secret("CANVA_REFRESH_TOKEN", res["refresh_token"])
    set_secret("CANVA_ACCESS_TOKEN", res["access_token"])
    expires = int(time.time()) + int(res.get("expires_in") or 3600) - 300
    set_secret("CANVA_ACCESS_EXPIRES", str(expires))


def access_token():
    at = os.environ.get("CANVA_ACCESS_TOKEN", "").strip()
    try:
        expires = int(os.environ.get("CANVA_ACCESS_EXPIRES", "0").strip() or 0)
    except ValueError:
        expires = 0
    mask(at)
    if at and time.time() < expires:
        return at
    rt = os.environ.get("CANVA_REFRESH_TOKEN", "").strip()
    if not rt:
        return None
    mask(rt)
    log("Làm mới token Canva…")
    res = token_request({"grant_type": "refresh_token", "refresh_token": rt})
    save_tokens(res)
    return res["access_token"]


# ---------------------------------------------------------------- Canva

def get_design(at, design_id):
    res = http("GET", f"{API}/designs/{design_id}", headers={"Authorization": "Bearer " + at})
    d = res.get("design") or {}
    return int(d.get("updated_at") or 0), d.get("title") or design_id


def export(at, design_id, page, fmt):
    auth = {"Authorization": "Bearer " + at}
    job = http("POST", f"{API}/exports", headers=auth, body={"design_id": design_id, "format": fmt})["job"]
    started = time.time()
    while job.get("status") == "in_progress":
        if time.time() - started > 900:
            raise RuntimeError(f"Xuất trang {page} quá 15 phút")
        time.sleep(POLL_SECONDS)
        job = http("GET", f"{API}/exports/{job['id']}", headers=auth)["job"]
    if job.get("status") != "success" or not job.get("urls"):
        err = job.get("error") or {}
        raise RuntimeError(f"Xuất trang {page} lỗi: {err.get('code')} {err.get('message')}")
    return job["urls"][0]


def page_format(p):
    """Định dạng xuất cho một trang theo đuôi file đích (và "width" nếu có trong canva.json)."""
    ext = os.path.splitext(p["file"])[1].lower()
    if ext == ".mp4":
        fmt = {"type": "mp4", "quality": "horizontal_1080p"}
    elif ext == ".jpg":
        fmt = {"type": "jpg", "quality": int(p.get("quality") or 92)}
    else:
        fmt = {"type": "png"}
    if ext != ".mp4" and p.get("width"):
        fmt["width"] = int(p["width"])
    fmt["pages"] = [int(p["page"])]
    return fmt


def sync_design(at, item, state, force):
    design_id = item["design_id"]
    st = state.setdefault("designs", {}).setdefault(design_id, {})
    updated_at, title = get_design(at, design_id)
    log(f"Canva: «{title}» sửa lần cuối {datetime.datetime.fromtimestamp(updated_at, datetime.timezone.utc):%Y-%m-%d %H:%M} UTC")
    pages = item.get("pages") or []
    pstate = st.setdefault("pages", {})
    missing_fp = [p for p in pages if not pstate.get(str(p["page"]), {}).get("fingerprint")]
    missing_file = [p for p in pages if not os.path.exists(os.path.join(ROOT, p["file"]))]
    design_changed = force or updated_at > int(st.get("updated_at") or 0)
    if not design_changed and not missing_fp and not missing_file:
        log("  Không có thay đổi.")
        return False

    changed = False
    for p in pages:
        page, dest_rel = int(p["page"]), p["file"]
        dest = os.path.join(ROOT, dest_rel)
        ps = pstate.setdefault(str(page), {})
        # Dấu vân tay: ảnh PNG nhỏ của trang. Trang nào không đổi thì không xuất lại video (đỡ nặng kho GitHub).
        fp_url = export(at, design_id, page, {"type": "png", "width": 640, "pages": [page]})
        fp_tmp = os.path.join(TV, f".fp-{design_id}-{page}.png")
        tmp = download(fp_url, fp_tmp)
        fingerprint = sha256(tmp)
        os.remove(tmp)
        same = fingerprint == ps.get("fingerprint") and os.path.exists(dest)
        # Chưa có dấu cũ để so: chỉ coi là "không đổi" khi Canva chưa sửa gì từ lần tải trước
        first = not ps.get("fingerprint") and os.path.exists(dest) and not design_changed
        if (same or first) and not force:
            ps["fingerprint"] = fingerprint
            log(f"  Trang {page}: không đổi" + (" (ghi dấu lần đầu)" if first else ""))
            continue
        log(f"  Trang {page}: xuất → {dest_rel}")
        url = export(at, design_id, page, page_format(p))
        tmp = download(url, dest)
        if install(tmp, dest):
            changed = True
            log(f"    đã thay {dest_rel} ({os.path.getsize(dest) // 1024} KB)")
        else:
            log("    giống hệt file cũ")
        ps["fingerprint"] = fingerprint
        ps["synced"] = now_text()
    st["updated_at"] = updated_at
    st["title"] = title
    return changed


def run_one_shot(state):
    """Tải các link xuất sẵn trong tv/canva-export.json (do Claude ghi), rồi xoá file đó."""
    job = read_json(ONE_SHOT, None)
    if not job:
        return False
    changed = False
    log("Tải file từ tv/canva-export.json…")
    for f in job.get("files", []):
        dest = os.path.join(ROOT, f["file"])
        try:
            tmp = download(f["url"], dest)
        except RuntimeError as e:
            log(f"  {f['file']}: {e}")
            continue
        if install(tmp, dest):
            changed = True
            log(f"  đã thay {f['file']} ({os.path.getsize(dest) // 1024} KB)")
        else:
            log(f"  {f['file']}: giống hệt file cũ")
        if f.get("design_id") and f.get("updated_at"):
            st = state.setdefault("designs", {}).setdefault(f["design_id"], {})
            st["updated_at"] = max(int(st.get("updated_at") or 0), int(f["updated_at"]))
    os.remove(ONE_SHOT)
    return changed


# ---------------------------------------------------------------- Lệnh

def cmd_sync():
    force = os.environ.get("FORCE", "").lower() == "true"
    config = read_json(CONFIG, {"designs": []})
    state = read_json(STATE, {})
    before = json.dumps(state, sort_keys=True)
    previous_error = state.get("loi")
    changed = False
    failed = False
    try:
        changed = run_one_shot(state) or changed
        at = access_token()
        if at is None:
            log("Chưa kết nối Canva (chưa có token) – bỏ qua phần tự kiểm tra Canva. Xem tv/CANVA-HUONG-DAN.md")
        else:
            for item in config.get("designs", []):
                changed = sync_design(at, item, state, force) or changed
        state.pop("loi", None)
    except Exception as e:  # ghi lỗi lại; chỉ báo lỗi (GitHub gửi email) ở lần đầu gặp lỗi đó
        log(f"LỖI: {e}")
        state["loi"] = {"luc": now_text(), "noi_dung": str(e)[:500]}
        failed = not previous_error or previous_error.get("noi_dung") != state["loi"]["noi_dung"]
        if not failed:
            state["loi"] = previous_error  # cùng lỗi cũ: giữ nguyên, không ghi file mới
    if changed:
        bump_version()
        state["lan_cap_nhat_tivi"] = now_text()
    # Chỉ ghi file khi trạng thái thật sự đổi (để không tạo commit mỗi 15 phút)
    if json.dumps(state, sort_keys=True) != before:
        write_json(STATE, state)
    return 1 if failed else 0


def cmd_connect():
    ma = os.environ.get("MA", "").strip()
    if "|" not in ma:
        raise SystemExit("Mã kết nối không đúng. Hãy lấy lại mã ở trang tv/canva-ket-noi.html")
    code, verifier = ma.split("|", 1)
    redirect = os.environ.get("CANVA_REDIRECT_URI") or read_json(CONFIG, {}).get("redirect_uri")
    mask(code)
    mask(verifier)
    form = {"grant_type": "authorization_code", "code": code.strip(), "code_verifier": verifier.strip()}
    if redirect:
        form["redirect_uri"] = redirect
    res = token_request(form)
    save_tokens(res)
    log("Kết nối Canva thành công. Từ giờ hệ thống tự kiểm tra Canva mỗi 15 phút.")
    return 0


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "sync"
    sys.exit(cmd_connect() if mode == "connect" else cmd_sync())
