# SHADOW AI (`com.shadow.ai`) — Vivo Y29 5G Android APK Build Guide

## Included Native Files in `android-native/`
- `android-native/src/main/java/com/shadow/ai/MainActivity.kt` — Registers `ShadowVoicePlugin` with Capacitor.
- `android-native/src/main/java/com/shadow/ai/voice/ShadowVoicePlugin.kt` — Handles `RECORD_AUDIO` + `POST_NOTIFICATIONS` permissions, Foreground Service start/stop, wake-word events, and Vivo/Android battery settings.
- `android-native/src/main/java/com/shadow/ai/voice/ShadowWakeWordService.kt` — Offline `AudioRecord` + Sherpa-ONNX `KeywordSpotter` service with persistent ongoing notification and 1-tap `Stop Listening`.
- `android-native/AndroidManifest.shadow-voice.xml` — Least-privilege permissions (`RECORD_AUDIO`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, `POST_NOTIFICATIONS`).
- `android-native/assets/sherpa-onnx/` — Ready-to-use Apache-2.0 INT8 model (`encoder/decoder/joiner .int8.onnx`, `tokens.txt`, and verified `keywords.txt` = `▁HE Y ▁SHA D OW`).
- `android-native/build.gradle.shadow-voice.gradle` — `arm64-v8a`/`armeabi-v7a` ABI filter + `noCompress` + Sherpa-ONNX AAR setup.

## Step-by-Step Build Commands (On PC with Node.js >= 24, JDK 21, Android Studio)
1. Install Node.js dependencies and build the web bundle:
   ```bash
   npm install
   npm run build
   ```
2. Generate and sync the Capacitor Android project:
   ```bash
   npx cap add android
   npx cap sync android
   ```
3. Download the Apache-2.0 Sherpa-ONNX Android AAR (`v2.0.4`) into `android/app/libs/`:
   ```bash
   mkdir -p android/app/libs
   curl -L -o android/app/libs/sherpa-onnx-2.0.4.aar https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.4/sherpa-onnx-2.0.4.aar
   ```
4. Copy staged SHADOW native files and ONNX assets into `android/app/`:
   ```bash
   cp -r android-native/src/main/java/* android/app/src/main/java/
   mkdir -p android/app/src/main/assets
   cp -r android-native/assets/* android/app/src/main/assets/
   ```
5. Merge `android-native/AndroidManifest.shadow-voice.xml` into `android/app/src/main/AndroidManifest.xml`, and apply the `androidResources { noCompress ... }`, `ndk { abiFilters ... }`, and `implementation files("libs/sherpa-onnx-2.0.4.aar")` lines from `android-native/build.gradle.shadow-voice.gradle` into `android/app/build.gradle`.
6. Build Debug APK:
   ```bash
   cd android
   ./gradlew assembleDebug
   ```
   Output APK: `android/app/build/outputs/apk/debug/app-debug.apk`.
