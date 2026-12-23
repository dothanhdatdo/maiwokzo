#!/usr/bin/env bash
# Đóng gói + ký app Mai Wok TV cho màn hình Samsung (Tizen), mỗi tivi 1 gói:
#   tv/app/1 … tv/app/5  ← mỗi thư mục có MaiWokTV.wgt + sssp_config.xml
# Trên màn hình: Home → App Management → Install Custom App → https://dothanhdatdo.github.io/maiwokzo/tv/app/1
# Chạy trong GitHub Actions (.github/workflows/tizen-app.yml). Chứng chỉ ký: loại "Tizen" tạo mới mỗi lần đóng gói.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$ROOT/tv/tizen-app/src"
OUT="$ROOT/tv/app"
WORK="${RUNNER_TEMP:-/tmp}/mwtv"
TVS="${TVS:-1 2 3 4 5}"
STUDIO="$HOME/tizen-studio"
TIZEN="$STUDIO/tools/ide/bin/tizen"

echo "== 1. Cài Tizen Studio CLI =="
if [ ! -x "$TIZEN" ]; then
  sudo apt-get update -qq
  sudo apt-get install -y -qq gnome-keyring dbus-x11 libsecret-1-0 zip unzip >/dev/null
  mkdir -p "$WORK"
  found=""
  for v in ${TIZEN_VERSIONS:-6.1 6.0 5.6 5.5 5.1 5.0}; do
    url="https://download.tizen.org/sdk/Installer/tizen-studio_${v}/web-cli_Tizen_Studio_${v}_ubuntu-64.bin"
    if wget -q -O "$WORK/cli.bin" "$url"; then found="$v"; echo "Tải được Tizen Studio CLI $v"; break; fi
  done
  [ -n "$found" ] || { echo "Không tải được Tizen Studio CLI"; exit 1; }
  chmod +x "$WORK/cli.bin"
  "$WORK/cli.bin" --accept-license --no-java-check "$STUDIO"
fi
"$TIZEN" version || true
"$TIZEN" certificate --help 2>&1 | head -40 || true

VERSION="$(sed -n 's/.*<widget[^>]* version="\([0-9.]*\)".*/\1/p' "$SRC/config.xml" | head -1)"
[ -n "$VERSION" ] || VERSION="$(grep -o 'version="[0-9]*\.[0-9]*\.[0-9]*"' "$SRC/config.xml" | head -1 | cut -d'"' -f2)"
echo "Phiên bản app: $VERSION"

echo "== 2. Tạo chứng chỉ, ký và đóng gói =="
export TIZEN STUDIO WORK SRC OUT TVS VERSION
export PW="$(openssl rand -hex 12)"
dbus-run-session -- bash -euo pipefail <<'INNER'
# Một số bản Tizen CLI lưu mật khẩu chứng chỉ vào keyring → mở keyring trống cho phiên này
printf '%s' "$PW" | gnome-keyring-daemon --unlock --components=secrets >/dev/null 2>&1 || true

rm -rf "$HOME/tizen-studio-data/keystore/author/mwtv.p12"
"$TIZEN" certificate -a mwtv -p "$PW" -c DE -n "Mai Wok TV" -f mwtv
AUTHOR="$(find "$HOME" -name 'mwtv.p12' -path '*author*' | head -1)"
[ -n "$AUTHOR" ] || { echo "Không thấy file chứng chỉ mwtv.p12"; exit 1; }
echo "Chứng chỉ tác giả: $AUTHOR"

"$TIZEN" security-profiles add -n mwtv -a "$AUTHOR" -p "$PW" || true
PROFILES="$HOME/tizen-studio-data/profile/profiles.xml"
[ -f "$PROFILES" ] || PROFILES="$(find "$HOME/tizen-studio-data" -name profiles.xml | head -1)"
echo "profiles.xml: $PROFILES"
if [ -n "$PROFILES" ]; then
  "$TIZEN" cli-config "default.profiles.path=$PROFILES" || true
  "$TIZEN" cli-config "profiles.path=$PROFILES" || true
fi
"$TIZEN" security-profiles list || true

for n in $TVS; do
  b="$WORK/build/$n"
  rm -rf "$b"; mkdir -p "$b"
  cp -r "$SRC/." "$b/"
  printf '// Số tivi của gói app này (ghi tự động khi đóng gói).\nwindow.TV_NUMBER = "%s";\n' "$n" > "$b/tv.js"
  "$TIZEN" package -t wgt -s mwtv -- "$b"
  wgt="$(ls "$b"/*.wgt | head -1)"
  unzip -l "$wgt" | grep -q 'author-signature.xml' || { echo "Gói TV $n chưa được ký"; exit 1; }
  mkdir -p "$OUT/$n"
  cp "$wgt" "$OUT/$n/MaiWokTV.wgt"
  size="$(stat -c %s "$OUT/$n/MaiWokTV.wgt")"
  cat > "$OUT/$n/sssp_config.xml" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<widget>
  <ver>$VERSION</ver>
  <size>$size</size>
  <widgetname>MaiWokTV</widgetname>
  <webtype>tizen</webtype>
</widget>
XML
  cp "$OUT/$n/sssp_config.xml" "$OUT/$n/SSSP_CONFIG.xml"
  echo "TV $n: MaiWokTV.wgt $size bytes"
  if [ "$n" = "1" ]; then   # ghi hạn chứng chỉ vào nhật ký để kiểm tra
    for f in author-signature.xml signature1.xml; do
      unzip -p "$wgt" "$f" | python3 -c 'import sys,re,base64,subprocess
x=sys.stdin.read()
for c in re.findall(r"<X509Certificate>\s*(.*?)\s*</X509Certificate>", x, re.S):
    d=base64.b64decode("".join(c.split()))
    print("  CERT", subprocess.run(["openssl","x509","-inform","DER","-noout","-subject","-enddate"],input=d,capture_output=True).stdout.decode().strip().replace(chr(10)," | "))'
    done
  fi
  unzip -l "$OUT/$n/MaiWokTV.wgt"
done
INNER

echo "== Xong =="
