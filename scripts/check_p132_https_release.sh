#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
overlay=android/app/src/release
[[ ! -e "$overlay" ]] || { echo "QA overlay would replace a Release source set"; exit 1; }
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
  rm -f "$overlay/AndroidManifest.xml" "$overlay/res/xml/qa_https.xml" "$overlay/res/raw/qa_ca.pem"
  rmdir "$overlay/res/xml" "$overlay/res/raw" "$overlay/res" "$overlay" 2>/dev/null || true
  rm -f "$workspace"/{ca.pem,ca-key.pem,ca.srl,server.pem,server.csr,server.ext,server-key.pem,qa.p12,qa.apk}
  rmdir "$workspace" 2>/dev/null || true
}
trap cleanup EXIT
umask 077

openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj '/CN=KraPiva Android CI QA CA' \
  -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
  -keyout "$workspace/ca-key.pem" -out "$workspace/ca.pem" 2> work/p132-https-pki.txt
openssl req -new -newkey rsa:2048 -nodes -subj '/CN=api.krapiva.test' \
  -keyout "$workspace/server-key.pem" -out "$workspace/server.csr" 2>> work/p132-https-pki.txt
cat > "$workspace/server.ext" <<'EOF'
subjectAltName=DNS:api.krapiva.test
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
EOF
openssl x509 -req -in "$workspace/server.csr" -CA "$workspace/ca.pem" -CAkey "$workspace/ca-key.pem" \
  -CAcreateserial -days 1 -extfile "$workspace/server.ext" -out "$workspace/server.pem" >> work/p132-https-pki.txt 2>&1

mkdir -p "$overlay/res/xml" "$overlay/res/raw"
cp "$workspace/ca.pem" "$overlay/res/raw/qa_ca.pem"
cat > "$overlay/AndroidManifest.xml" <<'EOF'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:networkSecurityConfig="@xml/qa_https" />
</manifest>
EOF
cat > "$overlay/res/xml/qa_https.xml" <<'EOF'
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
    <domain-config cleartextTrafficPermitted="false">
        <domain includeSubdomains="false">api.krapiva.test</domain>
        <trust-anchors><certificates src="@raw/qa_ca" /></trust-anchors>
    </domain-config>
</network-security-config>
EOF

export KRAPIVA_PROD_API_BASE_URL=https://api.krapiva.test:53443/
(cd android && ./gradlew --no-daemon -PkrapivaSplitApks=true assembleRelease)
apk=android/app/build/outputs/apk/release/app-x86_64-release-unsigned.apk
signer="$ANDROID_HOME/build-tools/35.0.0/apksigner"
keytool -genkeypair -storetype PKCS12 -keystore "$workspace/qa.p12" -storepass android -keypass android \
  -alias p132-https-qa -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=KraPiva isolated HTTPS QA only'
"$signer" sign --ks "$workspace/qa.p12" --ks-pass pass:android --key-pass pass:android --out "$workspace/qa.apk" "$apk"
"$signer" verify --verbose --print-certs "$workspace/qa.apk" | tee work/p132-https-release-result.txt
sha256sum "$workspace/qa.apk" | cut -d' ' -f1 >> work/p132-https-release-result.txt

node scripts/p132-https-stand.mjs "$workspace" --emulator-proxy &
proxy_pid=$!
curl --silent --show-error --fail --retry 5 --retry-connrefused --retry-delay 1 \
  --noproxy '*' --cacert "$workspace/ca.pem" --resolve api.krapiva.test:53443:127.0.0.1 \
  https://api.krapiva.test:53443/health/ready
adb shell settings put global http_proxy 10.0.2.2:53442
adb install --no-streaming "$workspace/qa.apk"
if ! python scripts/check_p132_https_release.py | tee -a work/p132-https-release-result.txt; then
  jq -Rc 'fromjson? | select(.msg=="request completed" and .route=="/v1/auth/login") | {route,statusCode}' \
    work/android-api.log | tee -a work/p132-https-release-result.txt
  exit 1
fi
