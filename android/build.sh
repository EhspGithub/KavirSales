set -euo pipefail
export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
mkdir -p dist/classes
javac -encoding UTF-8 -source 8 -target 8 -classpath "$sdk" -d dist/classes android/*.java
d8 --lib "$sdk" --min-api 28 --output dist dist/classes/ir/kavirsales/*.class
aapt package -f -M android/AndroidManifest.xml -I "$sdk" -A android/assets -F dist/raw.apk
cd dist
aapt add raw.apk classes.dex
zipalign -f 4 raw.apk aligned.apk
keytool -genkeypair -keystore test.p12 -alias test -storepass android -keypass android -keyalg RSA -validity 3650 -dname "CN=KavirSales Test"
apksigner sign --ks test.p12 --ks-pass pass:android --out KavirSales.apk aligned.apk
apksigner verify --verbose KavirSales.apk
