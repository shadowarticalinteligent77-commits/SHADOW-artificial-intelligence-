import type { ChatMessage } from './memoryStore';

export type VoiceLanguageMode = 'auto' | 'en-IN' | 'hi-IN';

export type TtsPlaybackState = 'idle' | 'speaking' | 'paused';

export type ConversationState =
  | 'off'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'cooldown'
  | 'paused_silence';

export type MicStatusCode =
  | 'idle'
  | 'requesting'
  | 'listening'
  | 'processing'
  | 'unsupported'
  | 'denied'
  | 'error';

export const SILENCE_TIMEOUT_OPTIONS_MS = [5000, 8000, 12000] as const;
export const SPEAKER_TO_MIC_COOLDOWN_MS = 380;

export interface VoiceSettings {
  language: VoiceLanguageMode;
  autoSpeak: boolean;
  volume: number; // 0.0 - 1.0
  speed: number; // 0.7 - 1.5
  pitch: number; // 0.6 - 1.4
  silenceTimeoutMs: number; // 5000 - 12000
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  language: 'auto',
  autoSpeak: true,
  volume: 0.9,
  speed: 1.0,
  pitch: 0.95,
  silenceTimeoutMs: 8000,
};

export interface SpeechVoiceCandidate {
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
}

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;

export function detectTextLanguage(text: string): 'hi-IN' | 'en-IN' {
  return DEVANAGARI_REGEX.test(text) ? 'hi-IN' : 'en-IN';
}

export function resolveRecognitionLocale(mode: VoiceLanguageMode): string {
  if (mode === 'hi-IN') return 'hi-IN';
  if (mode === 'en-IN') return 'en-IN';
  return 'en-IN';
}

export function cleanTextForSpeech(rawText: string): string {
  return rawText
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits long AI responses into sentence-sized chunks so Chromium / Android WebView
 * SpeechSynthesis does not silently stall mid-utterance and Pause/Stop stays instant.
 */
export function splitTextIntoSpeechChunks(rawText: string, maxChunkLength = 220): string[] {
  const cleaned = cleanTextForSpeech(rawText);
  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (sentence.length > maxChunkLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      // Break overly long sentences cleanly on commas or word boundaries
      const words = sentence.split(/\s+/);
      let piece = '';
      for (const word of words) {
        if ((piece + ' ' + word).trim().length > maxChunkLength) {
          if (piece) chunks.push(piece.trim());
          piece = word;
        } else {
          piece = (piece + ' ' + word).trim();
        }
      }
      if (piece) chunks.push(piece.trim());
      continue;
    }

    if ((current + ' ' + sentence).trim().length <= maxChunkLength) {
      current = (current + ' ' + sentence).trim();
    } else {
      if (current) chunks.push(current);
      current = sentence;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

export function pickBestVoice<T extends SpeechVoiceCandidate>(
  voices: T[],
  languageMode: VoiceLanguageMode,
  text: string,
): T | null {
  if (!voices.length) return null;

  const targetLocale =
    languageMode === 'auto' ? detectTextLanguage(text) : languageMode;
  const targetPrefix = targetLocale.split('-')[0].toLowerCase();

  const scoreVoice = (v: T): number => {
    const lang = (v.lang || '').toLowerCase();
    let score = 0;
    if (lang === targetLocale.toLowerCase()) score += 100;
    else if (lang.startsWith(targetPrefix)) score += 60;
    else if (targetPrefix === 'en' && lang.startsWith('en')) score += 45;
    else return -1;

    if (v.localService) score += 15;
    if (/natural|google|neural|online/i.test(v.name)) score += 10;
    if (v.default) score += 5;
    return score;
  };

  let best: T | null = null;
  let bestScore = -1;
  for (const voice of voices) {
    const score = scoreVoice(voice);
    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }

  return best ?? voices[0];
}

export function shouldAutoSpeakMessage(
  message: Pick<ChatMessage, 'id' | 'role' | 'content' | 'isError'> | null | undefined,
  autoSpeakEnabled: boolean,
  spokenIds: ReadonlySet<string>,
): boolean {
  if (!autoSpeakEnabled || !message) return false;
  if (message.role !== 'assistant' || message.isError) return false;
  if (!message.content || !message.content.trim()) return false;
  if (spokenIds.has(message.id)) return false;
  return true;
}

export function mapSpeechRecognitionError(code: string): {
  status: MicStatusCode;
  message: string;
} {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        status: 'denied',
        message: 'Microphone permission was denied. Allow mic access in browser/Android settings.',
      };
    case 'audio-capture':
      return {
        status: 'error',
        message: 'No working microphone was detected or another app is using it.',
      };
    case 'no-speech':
      return {
        status: 'idle',
        message: 'No speech detected. Tap the microphone and speak clearly.',
      };
    case 'network':
      return {
        status: 'error',
        message:
          'Browser Speech-to-Text needs an active network connection. Offline native voice requires Android Capacitor integration.',
      };
    case 'aborted':
      return {
        status: 'idle',
        message: 'Voice listening stopped.',
      };
    default:
      return {
        status: 'error',
        message: `Voice recognition error (${code || 'unknown'}).`,
      };
  }
}

export function clampVoiceVolume(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_VOICE_SETTINGS.volume;
  return Math.max(0, Math.min(1, Math.round(val * 100) / 100));
}
