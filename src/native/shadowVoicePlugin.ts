import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { WakeWordEngineId } from '../core/wakeWordArchitecture';

export interface WakeWordServiceConfig {
  wakePhrase: string;
  engine: WakeWordEngineId;
  notificationTitle: string;
  notificationText: string;
  boostingScore: number;
  triggerThreshold: number;
}

export interface WakeWordServiceStatus {
  supported: boolean;
  running: boolean;
  engine: WakeWordEngineId;
  wakePhrase: string;
  micPermission: 'granted' | 'denied' | 'prompt';
  notificationPermission: 'granted' | 'denied' | 'prompt';
  reason: string;
}

export interface ShadowVoiceNativePlugin {
  getPermissionStatus(): Promise<{
    microphone: 'granted' | 'denied' | 'prompt';
    notifications: 'granted' | 'denied' | 'prompt';
  }>;
  requestMicrophonePermission(): Promise<{
    microphone: 'granted' | 'denied' | 'prompt';
  }>;
  startWakeWordService(options: WakeWordServiceConfig): Promise<WakeWordServiceStatus>;
  stopWakeWordService(): Promise<WakeWordServiceStatus>;
  getWakeWordServiceStatus(): Promise<WakeWordServiceStatus>;
  openBatteryOptimizationSettings(): Promise<{ opened: boolean; reason: string }>;
  addListener(
    eventName: 'wakeWordDetected',
    listenerFunc: (data: { phrase: string; timestamp: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'serviceStateChanged',
    listenerFunc: (data: { running: boolean; reason?: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const ShadowVoiceNative = registerPlugin<ShadowVoiceNativePlugin>('ShadowVoice');

export function isAndroidNativeRuntime(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function getNativeWakeWordStatus(): Promise<WakeWordServiceStatus> {
  if (!isAndroidNativeRuntime()) {
    return {
      supported: false,
      running: false,
      engine: 'sherpa-onnx',
      wakePhrase: 'Hey Shadow',
      micPermission: 'prompt',
      notificationPermission: 'prompt',
      reason:
        'Background wake-word service is unavailable in browser preview. Requires native Android APK (Vivo Y29 5G) with Sherpa-ONNX Foreground Service.',
    };
  }

  try {
    return await ShadowVoiceNative.getWakeWordServiceStatus();
  } catch (err) {
    return {
      supported: false,
      running: false,
      engine: 'sherpa-onnx',
      wakePhrase: 'Hey Shadow',
      micPermission: 'prompt',
      notificationPermission: 'prompt',
      reason:
        err instanceof Error
          ? err.message
          : 'ShadowVoice native plugin is not yet synced into the Android build.',
    };
  }
}

export async function startNativeWakeWordService(
  config?: Partial<WakeWordServiceConfig>,
): Promise<WakeWordServiceStatus> {
  if (!isAndroidNativeRuntime()) {
    return {
      supported: false,
      running: false,
      engine: 'sherpa-onnx',
      wakePhrase: config?.wakePhrase || 'Hey Shadow',
      micPermission: 'prompt',
      notificationPermission: 'prompt',
      reason:
        'Blocked on web preview: browser tabs cannot run an Android Foreground Service. Build & run the Capacitor Android APK to start offline "Hey Shadow" background listening.',
    };
  }

  return ShadowVoiceNative.startWakeWordService({
    wakePhrase: config?.wakePhrase || 'Hey Shadow',
    engine: config?.engine || 'sherpa-onnx',
    notificationTitle: config?.notificationTitle || 'SHADOW AI · Wake Word Active',
    notificationText:
      config?.notificationText || 'Listening offline for "Hey Shadow" · Tap Stop to mute mic',
    boostingScore: config?.boostingScore ?? 1.5,
    triggerThreshold: config?.triggerThreshold ?? 0.35,
  });
}

export async function stopNativeWakeWordService(): Promise<WakeWordServiceStatus> {
  if (!isAndroidNativeRuntime()) {
    return {
      supported: false,
      running: false,
      engine: 'sherpa-onnx',
      wakePhrase: 'Hey Shadow',
      micPermission: 'prompt',
      notificationPermission: 'prompt',
      reason: 'Native wake-word service is not running in browser preview.',
    };
  }

  return ShadowVoiceNative.stopWakeWordService();
}

export async function openVivoBatterySettings(): Promise<{ opened: boolean; reason: string }> {
  if (!isAndroidNativeRuntime()) {
    return {
      opened: false,
      reason:
        'Follow the Vivo Y29 5G Battery steps manually or tap this inside the installed Android APK.',
    };
  }

  try {
    return await ShadowVoiceNative.openBatteryOptimizationSettings();
  } catch (err) {
    return {
      opened: false,
      reason: err instanceof Error ? err.message : 'Unable to open Android battery settings.',
    };
  }
}

export { ShadowVoiceNative };
