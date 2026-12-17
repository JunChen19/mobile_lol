#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK directory}"
: "${JAVA_HOME:?Set JAVA_HOME to JDK 17}"
export PATH="$JAVA_HOME/bin:$PATH"
bt="${ANDROID_BUILD_TOOLS:-$ANDROID_HOME/build-tools/35.0.0}"
platform="$ANDROID_HOME/platforms/android-35/android.jar"
work="$PWD/android/build"
deps="$work/deps"
mkdir -p "$deps" android/release
maven=https://repo.maven.apache.org/maven2
dependency() {
    local file="$deps/$1" uri="$2" digest="$3"
    if [ ! -f "$file" ]; then
        curl --retry 2 -fsSL "$uri" -o "$file.part"
        mv "$file.part" "$file"
    fi
    echo "$digest  $file" | shasum -a 256 -c -
}
dependency nanohttpd.jar "$maven/org/nanohttpd/nanohttpd/2.3.1/nanohttpd-2.3.1.jar" de864c47818157141a24c9acb36df0c47d7bf15b7ff48c90610f3eb4e5df0e58
dependency nanohttpd-websocket.jar "$maven/org/nanohttpd/nanohttpd-websocket/2.3.1/nanohttpd-websocket-2.3.1.jar" 8f81a852052b62dee7bb85c232e367369c3ac25fbc59fb62151e56a31aa3bb8a
dependency zxing.jar "$maven/com/google/zxing/core/3.5.3/core-3.5.3.jar" 8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82
dependency annotation.jar https://dl.google.com/dl/android/maven2/androidx/annotation/annotation/1.1.0/annotation-1.1.0.jar d38d63edb30f1467818d50aaf05f8a692dea8b31392a049bfa991b159ad5b692
dependency quickjs.aar "$maven/app/cash/quickjs/quickjs-android/0.9.2/quickjs-android-0.9.2.aar" b20a0addc8dd091b22f16c730000204030734231678d2b88538be0ac579510e2
unzip -p "$deps/quickjs.aar" classes.jar > "$deps/quickjs.jar"

tmp="$(mktemp -d "$work"/apk.XXXXXX)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,assets,dex}
unzip -q "$deps/quickjs.aar" 'jni/*/*.so' -d "$tmp"
mv "$tmp/jni" "$tmp/dex/lib"
cp dist/index.html src/lobby.webp "$tmp/assets/"
cp -R android/notices "$tmp/assets/"
node_modules/.bin/esbuild src/android-host.ts --bundle --platform=neutral --target=es2019 --format=iife --minify --outfile="$tmp/assets/host.js"
"$bt/aapt2" compile --dir android/res -o "$tmp/res.zip"
"$bt/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml -A "$tmp/assets" -o "$tmp/app.apk" "$tmp/res.zip"
javac -source 8 -target 8 -bootclasspath "$platform:$bt/core-lambda-stubs.jar" -classpath "$deps/*" -encoding UTF-8 -d "$tmp/classes" android/src/com/starvale/host/*.java
jar cf "$tmp/host.jar" -C "$tmp/classes" .
"$bt/d8" --min-api 26 --release --lib "$platform" --output "$tmp/dex" "$tmp/host.jar" "$deps"/*.jar
(cd "$tmp/dex"; zip -qr "$tmp/app.apk" classes.dex lib)
"$bt/zipalign" -f -P 16 4 "$tmp/app.apk" "$tmp/ready.apk"

# Retain a unique release identity for this installation, outside the project.
keydir="${STARVALE_KEYS:-$HOME/.local/share/starvale/signing}"
(
    umask 077
    mkdir -p "$keydir"
    if [ ! -e "$keydir/host.p12" ] && [ ! -e "$keydir/password" ]; then
        openssl rand -hex 32 > "$keydir/password"
        keytool -genkeypair -storetype PKCS12 -keystore "$keydir/host.p12" -storepass:file "$keydir/password" \
          -alias starvale -dname "CN=Starvale LAN Host" -keyalg RSA -keysize 3072 -validity 12000
    fi
)
"$bt/apksigner" sign --ks "$keydir/host.p12" --ks-pass "file:$keydir/password" --v4-signing-enabled false --out "$tmp/host.apk" "$tmp/ready.apk"
"$bt/apksigner" verify --verbose --print-certs "$tmp/host.apk"
cp "$tmp/host.apk" android/release/starvale-server.apk
cp "$tmp/host.apk" dist/starvale-server.apk
shasum -a 256 dist/starvale-server.apk
