export type WakeWordEngineId = 'sherpa-onnx' | 'vosk';

export interface WakeWordEngineProfile {
  id: WakeWordEngineId;
  name: string;
  license: string;
  modelFormat: string;
  modelSizeMb: string;
  runtimeRamMb: string;
  batteryImpact: 'Low' | 'Moderate-High';
  customPhraseSupport: string;
  vivoY29Verdict: string;
  recommended: boolean;
}

export const WAKE_WORD_ENGINE_COMPARISON: WakeWordEngineProfile[] = [
  {
    id: 'sherpa-onnx',
    name: 'Sherpa-ONNX (Open-Vocabulary KWS)',
    license: 'Apache-2.0 (100% Free & Open Source)',
    modelFormat: 'Quantized INT8 ONNX (Zipformer KWS ~3.3M params)',
    modelSizeMb: '10 – 30 MB',
    runtimeRamMb: '30 – 70 MB',
    batteryImpact: 'Low',
    customPhraseSupport:
      'Text-configured via keywords.txt ("Hey Shadow") with boosting score & threshold — no model retraining required.',
    vivoY29Verdict:
      'Recommended for Vivo Y29 5G (6GB RAM): leaves >5.5 GB RAM free and runs comfortably inside an Android Foreground Service.',
    recommended: true,
  },
  {
    id: 'vosk',
    name: 'Vosk (Android Small ASR Model)',
    license: 'Apache-2.0 (100% Free & Open Source)',
    modelFormat: 'Kaldi C++ Acoustic + Graph (vosk-model-small-en / hi)',
    modelSizeMb: '40 – 50 MB',
    runtimeRamMb: '~300 MB',
    batteryImpact: 'Moderate-High',
    customPhraseSupport:
      'Full ASR / grammar-constrained phrase decoding; heavier continuous CPU & memory use than dedicated KWS.',
    vivoY29Verdict:
      'Better kept for optional offline dictation commands rather than 24/7 background wake-word listening.',
    recommended: false,
  },
];

export interface VivoBatteryStep {
  title: string;
  detail: string;
}

export const VIVO_Y29_BATTERY_GUIDANCE: VivoBatteryStep[] = [
  {
    title: 'Allow Background Power Usage (FuntouchOS)',
    detail:
      'Settings > Battery > Background power consumption management > SHADOW AI > select "High background power usage" so Vivo OS does not kill the Foreground Service.',
  },
  {
    title: 'Enable Autostart Permission (Optional)',
    detail:
      'Settings > Apps > Special app access / Autostart > enable SHADOW AI only if you want quick launch readiness (Android 14+ still requires user-started foreground mic service).',
  },
  {
    title: 'Keep Persistent Notification Visible',
    detail:
      'Android 14+ requires an ongoing foreground notification while microphone wake-word listening is active. Never hide this notification—it lets you stop the mic in one tap.',
  },
  {
    title: 'Respect Android 14+ Mic Restrictions',
    detail:
      'Android blocks silently starting a microphone Foreground Service from a killed background state (BOOT_COMPLETED). Start background wake-word listening directly from inside SHADOW AI.',
  },
];

export interface AndroidPermissionSpec {
  permission: string;
  purpose: string;
  required: boolean;
}

export const ANDROID_VOICE_PERMISSIONS: AndroidPermissionSpec[] = [
  {
    permission: 'android.permission.RECORD_AUDIO',
    purpose: 'Captures voice commands and offline "Hey Shadow" wake-word audio frames only when enabled.',
    required: true,
  },
  {
    permission: 'android.permission.FOREGROUND_SERVICE',
    purpose: 'Allows active wake-word service to run reliably with a visible ongoing notification.',
    required: true,
  },
  {
    permission: 'android.permission.FOREGROUND_SERVICE_MICROPHONE',
    purpose: 'Mandatory Android 14+ (API 34+) service type declaration for microphone foreground services.',
    required: true,
  },
  {
    permission: 'android.permission.POST_NOTIFICATIONS',
    purpose: 'Displays the mandatory persistent privacy notification while background wake-word listening is active (Android 13+).',
    required: true,
  },
];

export interface WakeWordTriggerDecision {
  accepted: boolean;
  reason: string;
}

export function evaluateWakeWordTrigger(
  detectedPhrase: string,
  expectedPhrase: string,
  isMicMutedByPrivacy: boolean,
  isTtsSpeaking: boolean,
): WakeWordTriggerDecision {
  if (isMicMutedByPrivacy) {
    return { accepted: false, reason: 'Microphone privacy lock is enabled.' };
  }
  if (isTtsSpeaking) {
    return { accepted: false, reason: 'Ignored while SHADOW speaker output is active.' };
  }
  const normDetected = detectedPhrase.trim().toLowerCase().replace(/\s+/g, ' ');
  const normExpected = expectedPhrase.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normDetected || !normDetected.includes(normExpected)) {
    return { accepted: false, reason: 'Phrase did not match wake word.' };
  }
  return { accepted: true, reason: `Wake word "${expectedPhrase}" matched.` };
}
