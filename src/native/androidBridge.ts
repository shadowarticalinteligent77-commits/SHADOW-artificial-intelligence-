import { Capacitor } from '@capacitor/core';

export interface BridgeResult {
  supported: boolean;
  platform: string;
  reason: string;
}

export interface ShadowAndroidCapabilities {
  platform: string;
  isNativeAndroid: boolean;
  packageId: string;
  targetDevice: string;
  wakeWordAvailable: boolean;
  phoneControlAvailable: boolean;
  sqlitePluginAvailable: boolean;
  ffmpegPluginAvailable: boolean;
  stagedVoiceFiles: string[];
}

export function getAndroidBridgeStatus(): ShadowAndroidCapabilities {
  const platform = Capacitor.getPlatform();
  const isNativeAndroid = Capacitor.isNativePlatform() && platform === 'android';

  return {
    platform,
    isNativeAndroid,
    packageId: 'com.shadow.ai',
    targetDevice: 'Vivo Y29 5G · 6GB RAM',
    wakeWordAvailable: isNativeAndroid,
    phoneControlAvailable: isNativeAndroid,
    sqlitePluginAvailable: isNativeAndroid,
    ffmpegPluginAvailable: isNativeAndroid,
    stagedVoiceFiles: [
      'android-native/AndroidManifest.shadow-voice.xml',
      'android-native/build.gradle.shadow-voice.gradle',
      'android-native/ANDROID_BUILD_GUIDE.md',
      'android-native/src/main/java/com/shadow/ai/MainActivity.kt',
      'android-native/src/main/java/com/shadow/ai/voice/ShadowVoicePlugin.kt',
      'android-native/src/main/java/com/shadow/ai/voice/ShadowWakeWordService.kt',
      'android-native/assets/sherpa-onnx/keywords.txt',
      'android-native/assets/sherpa-onnx/tokens.txt',
      'android-native/assets/sherpa-onnx/encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
      'android-native/assets/sherpa-onnx/decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
      'android-native/assets/sherpa-onnx/joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
    ],
  };
}

export async function requestNativeAction(actionName: string): Promise<BridgeResult> {
  const platform = Capacitor.getPlatform();
  if (!Capacitor.isNativePlatform()) {
    return {
      supported: false,
      platform,
      reason: `"${actionName}" requires the compiled Capacitor Android APK (Node >=24 + Android Studio sync using android-native/).`,
    };
  }

  return {
    supported: false,
    platform,
    reason: `Native Android handler for "${actionName}" is scheduled for Phase 6/7.`,
  };
}
