#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
mode="${1:-release}"
qa_host=api.krapiva.test
qa_san=DNS:api.krapiva.test
if [[ "$mode" == --search-timing-direct ]]; then
  qa_host=10.0.2.2
  qa_san=IP:10.0.2.2
fi
case "$mode" in
  release)
    overlay=android/app/src/release
    [[ ! -e "$overlay" ]] || { echo "QA overlay would replace a Release source set"; exit 1; }
    security_config="$overlay/res/xml/qa_https.xml"
    ;;
  --search-timing|--search-timing-direct)
    overlay=android/app/src/debug
    [[ ! -e "$overlay/res/raw/qa_ca.pem" ]] || { echo "QA CA would overwrite an existing resource"; exit 1; }
    security_config="$overlay/res/xml/network_security_config.xml"
    ;;
  *) echo "Unknown QA mode: $mode"; exit 2 ;;
esac
workspace="$(mktemp -d "${RUNNER_TEMP:-/tmp}/krapiva-https.XXXXXX")"
proxy_pid=
previous_proxy="$(adb shell settings get global http_proxy | tr -d '\r')"
cleanup() {
  if [[ "$previous_proxy" == "null" ]]; then
    adb shell settings put global http_proxy :0 || true
    adb shell settings delete global http_proxy || true
  else
    adb shell settings put global http_proxy "$previous_proxy" || true
  fi
  if [[ -n "$proxy_pid" ]]; then kill "$proxy_pid" 2>/dev/null || true; fi
  rm -f "$overlay/res/raw/qa_ca.pem"
  if [[ "$mode" == release ]]; then
    rm -f "$overlay/AndroidManifest.xml" "$security_config"
    rmdir "$overlay/res/xml" "$overlay/res/raw" "$overlay/res" "$overlay" 2>/dev/null || true
  else
    if [[ -f "$workspace/network_security_config.xml" ]]; then
      mv "$workspace/network_security_config.xml" "$security_config"
    fi
    rmdir "$overlay/res/raw" 2>/dev/null || true
  fi
  rm -f "$workspace"/{ca.pem,ca-key.pem,ca.srl,server.pem,server.csr,server.ext,server-key.pem,qa.p12,qa.apk}
  rmdir "$workspace" 2>/dev/null || true
}
trap cleanup EXIT
umask 077

openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj '/CN=KraPiva Android CI QA CA' \
  -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
  -keyout "$workspace/ca-key.pem" -out "$workspace/ca.pem" 2> work/p132-https-pki.txt
openssl req -new -newkey rsa:2048 -nodes -subj "/CN=$qa_host" \
  -keyout "$workspace/server-key.pem" -out "$workspace/server.csr" 2>> work/p132-https-pki.txt
cat > "$workspace/server.ext" <<EOF
subjectAltName=$qa_san
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
EOF
openssl x509 -req -in "$workspace/server.csr" -CA "$workspace/ca.pem" -CAkey "$workspace/ca-key.pem" \
  -CAcreateserial -days 1 -extfile "$workspace/server.ext" -out "$workspace/server.pem" >> work/p132-https-pki.txt 2>&1

mkdir -p "$overlay/res/xml" "$overlay/res/raw"
cp "$workspace/ca.pem" "$overlay/res/raw/qa_ca.pem"
if [[ "$mode" == release ]]; then
  cat > "$overlay/AndroidManifest.xml" <<'EOF'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:networkSecurityConfig="@xml/qa_https" />
</manifest>
EOF
else
  cp -p "$security_config" "$workspace/network_security_config.xml"
fi
cat > "$security_config" <<EOF
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="false">
        <domain includeSubdomains="false">$qa_host</domain>
        <trust-anchors><certificates src="@raw/qa_ca" /></trust-anchors>
    </domain-config>
</network-security-config>
EOF

if [[ "$mode" == release ]]; then
  export KRAPIVA_PROD_API_BASE_URL=https://api.krapiva.test:53443/
  (cd android && ./gradlew --no-daemon -PkrapivaSplitApks=true assembleRelease)
  apk=android/app/build/outputs/apk/release/app-x86_64-release-unsigned.apk
  signer="$ANDROID_HOME/build-tools/35.0.0/apksigner"
  keytool -genkeypair -storetype PKCS12 -keystore "$workspace/qa.p12" -storepass android -keypass android \
    -alias p132-https-qa -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=KraPiva isolated HTTPS QA only'
  "$signer" sign --ks "$workspace/qa.p12" --ks-pass pass:android --key-pass pass:android --out "$workspace/qa.apk" "$apk"
  "$signer" verify --verbose --print-certs "$workspace/qa.apk" | tee work/p132-https-release-result.txt
  sha256sum "$workspace/qa.apk" | cut -d' ' -f1 >> work/p132-https-release-result.txt
else
  export KRAPIVA_DEV_API_BASE_URL="https://$qa_host:53443/"
  (cd android && ./gradlew --no-daemon assembleDebug assembleDebugAndroidTest)
fi

stand_arguments=()
if [[ "$mode" == --search-timing-direct ]]; then
  adb shell settings put global http_proxy :0
else
  stand_arguments=(--emulator-proxy)
  adb shell settings put global http_proxy 10.0.2.2:53442
fi
node scripts/p132-https-stand.mjs "$workspace" "${stand_arguments[@]}" &
proxy_pid=$!
curl --silent --show-error --fail --retry 5 --retry-connrefused --retry-delay 1 \
  --noproxy '*' --cacert "$workspace/ca.pem" --connect-to "$qa_host:53443:127.0.0.1:53443" \
  "https://$qa_host:53443/health/ready"
if [[ "$mode" != release ]]; then
  bash scripts/check_p132_search_timing.sh
  exit
fi
adb install --no-streaming "$workspace/qa.apk"
if ! python scripts/check_p132_https_release.py | tee -a work/p132-https-release-result.txt; then
  jq -Rc 'fromjson? | select(.msg=="request completed" and .route=="/v1/auth/login") | {route,statusCode}' \
    work/android-api.log | tee -a work/p132-https-release-result.txt
  exit 1
fi
