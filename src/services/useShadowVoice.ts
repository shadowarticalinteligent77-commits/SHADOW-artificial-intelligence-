import { useCallback, useEffect, useRef, useState } from 'react';
import type { FaceState } from '../core/faceState';
import type { ChatMessage } from '../core/memoryStore';
import {
  type ConversationState,
  type MicStatusCode,
  type TtsPlaybackState,
  type VoiceSettings,
  DEFAULT_VOICE_SETTINGS,
  SPEAKER_TO_MIC_COOLDOWN_MS,
  clampVoiceVolume,
  detectTextLanguage,
  mapSpeechRecognitionError,
  pickBestVoice,
  resolveRecognitionLocale,
  shouldAutoSpeakMessage,
  splitTextIntoSpeechChunks,
} from '../core/voicePipeline';
import { evaluateWakeWordTrigger } from '../core/wakeWordArchitecture';
import {
  type WakeWordServiceStatus,
  ShadowVoiceNative,
  getNativeWakeWordStatus,
  isAndroidNativeRuntime,
  startNativeWakeWordService,
  stopNativeWakeWordService,
} from '../native/shadowVoicePlugin';

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  item(index: number): BrowserSpeechRecognitionAlternative;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionResultList {
  readonly length: number;
  item(index: number): BrowserSpeechRecognitionResult;
  [index: number]: BrowserSpeechRecognitionResult;
}

interface BrowserSpeechRecognitionEvent extends Event {
  readonly resultIndex: number;
  readonly results: BrowserSpeechRecognitionResultList;
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  readonly error: string;
  readonly message?: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((this: BrowserSpeechRecognition, ev: Event) => unknown) | null;
  onend: ((this: BrowserSpeechRecognition, ev: Event) => unknown) | null;
  onspeechstart: ((this: BrowserSpeechRecognition, ev: Event) => unknown) | null;
  onspeechend: ((this: BrowserSpeechRecognition, ev: Event) => unknown) | null;
  onresult: ((this: BrowserSpeechRecognition, ev: BrowserSpeechRecognitionEvent) => unknown) | null;
  onerror: ((this: BrowserSpeechRecognition, ev: BrowserSpeechRecognitionErrorEvent) => unknown) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

const VOICE_PREF_STORAGE_KEY = 'shadow_ai_voice_prefs_v1';

interface StoredVoiceExtras {
  language: VoiceSettings['language'];
  autoSpeak: boolean;
  volume: number;
  silenceTimeoutMs: number;
  micMutedByPrivacy: boolean;
}

function loadStoredVoiceExtras(): StoredVoiceExtras {
  if (typeof localStorage === 'undefined') {
    return {
      language: DEFAULT_VOICE_SETTINGS.language,
      autoSpeak: DEFAULT_VOICE_SETTINGS.autoSpeak,
      volume: DEFAULT_VOICE_SETTINGS.volume,
      silenceTimeoutMs: DEFAULT_VOICE_SETTINGS.silenceTimeoutMs,
      micMutedByPrivacy: false,
    };
  }
  try {
    const raw = localStorage.getItem(VOICE_PREF_STORAGE_KEY);
    if (!raw) throw new Error('empty');
    const parsed = JSON.parse(raw) as Partial<StoredVoiceExtras>;
    return {
      language:
        parsed.language === 'hi-IN' || parsed.language === 'en-IN' || parsed.language === 'auto'
          ? parsed.language
          : 'auto',
      autoSpeak: typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : true,
      volume:
        typeof parsed.volume === 'number'
          ? clampVoiceVolume(parsed.volume)
          : DEFAULT_VOICE_SETTINGS.volume,
      silenceTimeoutMs:
        parsed.silenceTimeoutMs === 5000 ||
        parsed.silenceTimeoutMs === 8000 ||
        parsed.silenceTimeoutMs === 12000
          ? parsed.silenceTimeoutMs
          : DEFAULT_VOICE_SETTINGS.silenceTimeoutMs,
      micMutedByPrivacy: Boolean(parsed.micMutedByPrivacy),
    };
  } catch {
    return {
      language: DEFAULT_VOICE_SETTINGS.language,
      autoSpeak: DEFAULT_VOICE_SETTINGS.autoSpeak,
      volume: DEFAULT_VOICE_SETTINGS.volume,
      silenceTimeoutMs: DEFAULT_VOICE_SETTINGS.silenceTimeoutMs,
      micMutedByPrivacy: false,
    };
  }
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface UseShadowVoiceOptions {
  voiceSpeed: number;
  voicePitch: number;
  onTranscriptFinalized: (transcript: string) => void | Promise<void>;
  onFaceStateChange: (state: FaceState) => void;
  onVoiceActivityChange: (level: number, active: boolean) => void;
}

export function useShadowVoice({
  voiceSpeed,
  voicePitch,
  onTranscriptFinalized,
  onFaceStateChange,
  onVoiceActivityChange,
}: UseShadowVoiceOptions) {
  const initialExtras = loadStoredVoiceExtras();

  const [language, setLanguageState] = useState<VoiceSettings['language']>(initialExtras.language);
  const [autoSpeak, setAutoSpeakState] = useState<boolean>(initialExtras.autoSpeak);
  const [volume, setVolumeState] = useState<number>(initialExtras.volume);
  const [silenceTimeoutMs, setSilenceTimeoutMs] = useState<number>(
    initialExtras.silenceTimeoutMs,
  );
  const [micMutedByPrivacy, setMicMutedByPrivacyState] = useState<boolean>(
    initialExtras.micMutedByPrivacy,
  );

  // Part A — Voice Input State
  const [isListening, setIsListening] = useState(false);
  const [micStatus, setMicStatus] = useState<MicStatusCode>(() =>
    getSpeechRecognitionCtor() ? 'idle' : 'unsupported',
  );
  const [micMessage, setMicMessage] = useState<string>(() =>
    initialExtras.micMutedByPrivacy
      ? 'Microphone privacy lock is ON. Unlock microphone to speak.'
      : getSpeechRecognitionCtor()
        ? 'Microphone ready (English & Hindi speech recognition)'
        : 'Speech-to-Text API is unavailable in this browser; microphone level check remains available.',
  );
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastRecognizedText, setLastRecognizedText] = useState('');
  const [micSpectrum, setMicSpectrum] = useState<number[]>(() => new Array(24).fill(0));

  // Part B — AI Voice Output State
  const [ttsState, setTtsState] = useState<TtsPlaybackState>('idle');
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [lastSpokenText, setLastSpokenText] = useState<string>('');
  const [ttsMessage, setTtsMessage] = useState<string>(() =>
    typeof window !== 'undefined' && 'speechSynthesis' in window
      ? 'AI Voice Output ready'
      : 'Browser Text-to-Speech unavailable',
  );
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  // Part C — Continuous Conversation Mode
  const [conversationMode, setConversationMode] = useState(false);
  const [conversationState, setConversationState] = useState<ConversationState>('off');

  // Part D & E — Native Android Wake-Word Service Status
  const [nativeWakeStatus, setNativeWakeStatus] = useState<WakeWordServiceStatus>({
    supported: false,
    running: false,
    engine: 'sherpa-onnx',
    wakePhrase: 'Hey Shadow',
    micPermission: 'prompt',
    notificationPermission: 'prompt',
    reason: 'Checking runtime environment...',
  });

  // Refs for cleanup, deduplication, silence watchdog, and feedback prevention
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number>(0);
  const speakModulationTimerRef = useRef<number | null>(null);
  const playbackTokenRef = useRef<number>(0);
  const spokenMessageIdsRef = useRef<Set<string>>(new Set());
  const finalTranscriptBufferRef = useRef<string>('');
  const submittedTranscriptRef = useRef<boolean>(false);

  const conversationModeRef = useRef<boolean>(false);
  const micMutedRef = useRef<boolean>(initialExtras.micMutedByPrivacy);
  const cooldownTimerRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const silenceTimedOutRef = useRef<boolean>(false);
  const speechDetectedInTurnRef = useRef<boolean>(false);

  const onTranscriptRef = useRef(onTranscriptFinalized);
  const onFaceStateRef = useRef(onFaceStateChange);
  const onVoiceLevelRef = useRef(onVoiceActivityChange);
  const startListeningRef = useRef<() => Promise<void>>(async () => {});

  const settingsRef = useRef<VoiceSettings>({
    language,
    autoSpeak,
    volume,
    speed: voiceSpeed,
    pitch: voicePitch,
    silenceTimeoutMs,
  });

  useEffect(() => {
    onTranscriptRef.current = onTranscriptFinalized;
  }, [onTranscriptFinalized]);

  useEffect(() => {
    onFaceStateRef.current = onFaceStateChange;
  }, [onFaceStateChange]);

  useEffect(() => {
    onVoiceLevelRef.current = onVoiceActivityChange;
  }, [onVoiceActivityChange]);

  useEffect(() => {
    micMutedRef.current = micMutedByPrivacy;
  }, [micMutedByPrivacy]);

  useEffect(() => {
    settingsRef.current = {
      language,
      autoSpeak,
      volume,
      speed: voiceSpeed,
      pitch: voicePitch,
      silenceTimeoutMs,
    };
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(
          VOICE_PREF_STORAGE_KEY,
          JSON.stringify({
            language,
            autoSpeak,
            volume,
            silenceTimeoutMs,
            micMutedByPrivacy,
          }),
        );
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [language, autoSpeak, volume, voiceSpeed, voicePitch, silenceTimeoutMs, micMutedByPrivacy]);

  // Query Capacitor Android Wake-Word status & attach native listeners on Android APK
  useEffect(() => {
    getNativeWakeWordStatus().then(setNativeWakeStatus).catch(() => undefined);

    if (!isAndroidNativeRuntime()) return;

    let cancelled = false;
    let wakeHandle: { remove: () => Promise<void> } | null = null;
    let stateHandle: { remove: () => Promise<void> } | null = null;

    ShadowVoiceNative.addListener('wakeWordDetected', ({ phrase }) => {
      const ttsBusy =
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        window.speechSynthesis.speaking;
      const decision = evaluateWakeWordTrigger(
        phrase,
        'Hey Shadow',
        micMutedRef.current,
        ttsBusy,
      );
      if (decision.accepted && !conversationModeRef.current && !recognitionRef.current) {
        conversationModeRef.current = true;
        setConversationMode(true);
        setConversationState('listening');
        void startListeningRef.current();
      }
    })
      .then((h) => {
        if (cancelled) void h.remove();
        else wakeHandle = h;
      })
      .catch(() => undefined);

    ShadowVoiceNative.addListener('serviceStateChanged', ({ running, reason }) => {
      setNativeWakeStatus((prev) => ({
        ...prev,
        running,
        reason: reason || prev.reason,
      }));
    })
      .then((h) => {
        if (cancelled) void h.remove();
        else stateHandle = h;
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      void wakeHandle?.remove();
      void stateHandle?.remove();
    };
  }, []);

  // Load device TTS voices cleanly
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const syncVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setAvailableVoices(list);
    };

    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  const clearConversationTimers = useCallback(() => {
    if (cooldownTimerRef.current !== null) {
      window.clearTimeout(cooldownTimerRef.current);
      cooldownTimerRef.current = null;
    }
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopAudioMeter = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    setMicSpectrum(new Array(24).fill(0));
    onVoiceLevelRef.current(0, false);
  }, []);

  const armSilenceWatchdog = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    const timeoutMs = settingsRef.current.silenceTimeoutMs;
    silenceTimerRef.current = window.setTimeout(() => {
      silenceTimerRef.current = null;
      if (!recognitionRef.current || speechDetectedInTurnRef.current) return;

      silenceTimedOutRef.current = true;
      try {
        recognitionRef.current.stop();
      } catch {
        recognitionRef.current = null;
      }
      stopAudioMeter();
      setIsListening(false);
      setInterimTranscript('');

      if (conversationModeRef.current) {
        conversationModeRef.current = false;
        setConversationMode(false);
        setConversationState('paused_silence');
        setMicStatus('idle');
        setMicMessage(
          `Silence timeout (${Math.round(timeoutMs / 1000)}s) — Conversation paused to save battery.`,
        );
      } else {
        setMicStatus('idle');
        setMicMessage('No speech detected within timeout. Microphone stopped.');
      }
      onFaceStateRef.current('idle');
    }, timeoutMs);
  }, [stopAudioMeter]);

  const startAudioMeter = useCallback(
    async (attachMicError = false): Promise<boolean> => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (attachMicError) {
          setMicStatus('unsupported');
          setMicMessage('Microphone hardware access is unavailable in this context.');
        }
        return false;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const AudioContextCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioContextCtor();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);

        mediaStreamRef.current = stream;
        audioCtxRef.current = audioCtx;
        const buffer = new Uint8Array(analyser.frequencyBinCount);
        let lastUiEmit = 0;

        const tick = (ts: number) => {
          if (!mediaStreamRef.current) return;
          analyser.getByteFrequencyData(buffer);

          const bars: number[] = [];
          let sum = 0;
          const barCount = Math.min(24, buffer.length);
          for (let i = 0; i < barCount; i++) {
            const val = buffer[i] / 255;
            sum += val;
            bars.push(val);
          }

          const avg = barCount > 0 ? sum / barCount : 0;
          onVoiceLevelRef.current(avg, true);

          if (avg > 0.08 && recognitionRef.current && !speechDetectedInTurnRef.current) {
            speechDetectedInTurnRef.current = true;
            armSilenceWatchdog();
          }

          if (ts - lastUiEmit > 45) {
            lastUiEmit = ts;
            setMicSpectrum(bars);
          }

          rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
        return true;
      } catch (err) {
        if (attachMicError) {
          const name = err instanceof Error ? err.name : '';
          const msg = err instanceof Error ? err.message : 'Permission denied';
          setMicStatus(name === 'NotAllowedError' ? 'denied' : 'error');
          setMicMessage(`Microphone access blocked or unavailable (${msg}).`);
        }
        return false;
      }
    },
    [armSilenceWatchdog],
  );

  const stopSpeakingModulation = useCallback(() => {
    if (speakModulationTimerRef.current !== null) {
      window.clearInterval(speakModulationTimerRef.current);
      speakModulationTimerRef.current = null;
    }
    onVoiceLevelRef.current(0, false);
  }, []);

  const stopSpeaking = useCallback(() => {
    playbackTokenRef.current += 1;
    if (cooldownTimerRef.current !== null) {
      window.clearTimeout(cooldownTimerRef.current);
      cooldownTimerRef.current = null;
    }
    stopSpeakingModulation();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setTtsState('idle');
    setSpeakingMessageId(null);
    setTtsMessage('Voice output stopped');
    if (!recognitionRef.current && !mediaStreamRef.current) {
      onFaceStateRef.current('idle');
    }
  }, [stopSpeakingModulation]);

  const stopListening = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        recognitionRef.current = null;
      }
    }
    stopAudioMeter();
    setIsListening(false);
    setMicStatus('idle');
    setInterimTranscript('');
    setMicMessage(
      micMutedRef.current
        ? 'Microphone privacy lock is ON. Unlock microphone to speak.'
        : 'Microphone idle',
    );
    onFaceStateRef.current('idle');
  }, [stopAudioMeter]);

  const stopConversation = useCallback(() => {
    clearConversationTimers();
    conversationModeRef.current = false;
    setConversationMode(false);
    setConversationState('off');
    stopSpeaking();
    stopListening();
    setMicMessage('Conversation stopped.');
  }, [clearConversationTimers, stopListening, stopSpeaking]);

  const startListening = useCallback(async () => {
    if (micMutedRef.current) {
      setMicStatus('denied');
      setMicMessage('Microphone privacy lock is ON. Unlock microphone before listening.');
      if (conversationModeRef.current) {
        conversationModeRef.current = false;
        setConversationMode(false);
        setConversationState('off');
      }
      return;
    }

    // Prevent speaker-to-mic feedback before capturing user voice
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (window.speechSynthesis.speaking || window.speechSynthesis.paused) {
        stopSpeaking();
      }
    }

    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      if (conversationModeRef.current) {
        conversationModeRef.current = false;
        setConversationMode(false);
        setConversationState('off');
      }
      setMicStatus('requesting');
      const meterOk = await startAudioMeter(true);
      if (meterOk) {
        setIsListening(true);
        setMicStatus('listening');
        setMicMessage(
          'Live mic waveform active (browser Speech-to-Text API is unsupported here; use Chrome or Android WebView for dictation).',
        );
        onFaceStateRef.current('listening');
      }
      return;
    }

    if (recognitionRef.current) {
      stopListening();
      return;
    }

    finalTranscriptBufferRef.current = '';
    submittedTranscriptRef.current = false;
    silenceTimedOutRef.current = false;
    speechDetectedInTurnRef.current = false;
    setInterimTranscript('');
    setMicStatus('requesting');
    setMicMessage('Starting microphone...');

    const recognition = new RecognitionCtor();
    recognition.lang = resolveRecognitionLocale(settingsRef.current.language);
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    recognition.onstart = () => {
      setIsListening(true);
      setMicStatus('listening');
      if (conversationModeRef.current) {
        setConversationState('listening');
      }
      const langLabel =
        settingsRef.current.language === 'hi-IN'
          ? 'Hindi (hi-IN)'
          : settingsRef.current.language === 'en-IN'
            ? 'English (en-IN)'
            : 'Auto (EN / HI)';
      setMicMessage(`Listening · ${langLabel} — speak now`);
      onFaceStateRef.current('listening');
      armSilenceWatchdog();

      startAudioMeter(false).then((attached) => {
        if (!attached && recognitionRef.current === recognition) {
          onVoiceLevelRef.current(0.28, true);
        }
      });
    };

    recognition.onspeechstart = () => {
      speechDetectedInTurnRef.current = true;
      armSilenceWatchdog();
      onVoiceLevelRef.current(0.55, true);
    };

    recognition.onresult = (event) => {
      speechDetectedInTurnRef.current = true;
      armSilenceWatchdog();

      let interim = '';
      let finals = '';

      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = result[0]?.transcript ?? '';
        if (result.isFinal) {
          finals += `${piece} `;
        } else {
          interim += piece;
        }
      }

      if (finals.trim()) {
        finalTranscriptBufferRef.current = finals.trim();
      }
      setInterimTranscript((finals + interim).trim());

      if (!mediaStreamRef.current) {
        const pulse = Math.min(1, 0.3 + ((finals + interim).length % 7) * 0.08);
        onVoiceLevelRef.current(pulse, true);
        setMicSpectrum((prev) =>
          prev.map((_, idx) => Math.max(0.08, pulse * (0.45 + ((idx * 17) % 10) / 18))),
        );
      }
    };

    recognition.onerror = (event) => {
      if (silenceTimerRef.current !== null) {
        window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      const mapped = mapSpeechRecognitionError(event.error);
      setMicStatus(mapped.status);
      setMicMessage(mapped.message);
      setIsListening(false);
      setInterimTranscript('');
      recognitionRef.current = null;
      stopAudioMeter();
      onFaceStateRef.current('idle');

      if (conversationModeRef.current) {
        conversationModeRef.current = false;
        setConversationMode(false);
        setConversationState(event.error === 'no-speech' ? 'paused_silence' : 'off');
      }
    };

    recognition.onend = () => {
      if (silenceTimerRef.current !== null) {
        window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      const captured = finalTranscriptBufferRef.current.trim();
      const timedOut = silenceTimedOutRef.current;
      const shouldSubmit = Boolean(captured) && !submittedTranscriptRef.current && !timedOut;

      recognitionRef.current = null;
      stopAudioMeter();
      setIsListening(false);
      setInterimTranscript('');

      if (shouldSubmit) {
        submittedTranscriptRef.current = true;
        setLastRecognizedText(captured);
        setMicStatus('processing');
        setMicMessage(`Recognized: "${captured}"`);
        if (conversationModeRef.current) {
          setConversationState('thinking');
        }
        Promise.resolve(onTranscriptRef.current(captured)).finally(() => {
          setMicStatus((prev) => (prev === 'processing' ? 'idle' : prev));
        });
      } else {
        if (conversationModeRef.current && !timedOut) {
          conversationModeRef.current = false;
          setConversationMode(false);
          setConversationState('paused_silence');
          setMicMessage('No speech recognized — Conversation paused.');
        } else if (!timedOut) {
          setMicStatus((prev) => (prev === 'denied' || prev === 'error' ? prev : 'idle'));
        }
        onFaceStateRef.current('idle');
      }
    };

    try {
      recognition.start();
    } catch (err) {
      recognitionRef.current = null;
      stopAudioMeter();
      setIsListening(false);
      setMicStatus('error');
      setMicMessage(
        err instanceof Error ? err.message : 'Unable to start speech recognition.',
      );
      if (conversationModeRef.current) {
        conversationModeRef.current = false;
        setConversationMode(false);
        setConversationState('off');
      }
      onFaceStateRef.current('idle');
    }
  }, [armSilenceWatchdog, startAudioMeter, stopAudioMeter, stopListening, stopSpeaking]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      void startListening();
    }
  }, [isListening, startListening, stopListening]);

  const startConversation = useCallback(() => {
    if (micMutedRef.current) {
      setMicStatus('denied');
      setMicMessage('Microphone privacy lock is ON. Unlock microphone to start conversation.');
      return;
    }
    clearConversationTimers();
    conversationModeRef.current = true;
    setConversationMode(true);
    setConversationState('listening');
    void startListeningRef.current();
  }, [clearConversationTimers]);

  const toggleConversationMode = useCallback(() => {
    if (conversationModeRef.current) {
      stopConversation();
    } else {
      startConversation();
    }
  }, [startConversation, stopConversation]);

  const onConversationTurnFailed = useCallback(() => {
    if (conversationModeRef.current) {
      conversationModeRef.current = false;
      setConversationMode(false);
      setConversationState('off');
      setMicMessage('Conversation paused due to network or AI error.');
    }
  }, []);

  // Part B — Text-to-Speech Output (+ Part C feedback-safe auto-listen hook)
  const speakText = useCallback(
    (text: string, messageId?: string | null) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setTtsMessage('Browser Text-to-Speech is unavailable on this device.');
        if (conversationModeRef.current) {
          stopConversation();
        }
        return;
      }

      const chunks = splitTextIntoSpeechChunks(text);
      if (chunks.length === 0) return;

      // Ensure microphone is closed before speaking (feedback prevention)
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
        stopAudioMeter();
        setIsListening(false);
      }

      if (messageId) {
        spokenMessageIdsRef.current.add(messageId);
      }

      const token = ++playbackTokenRef.current;
      const wasActive =
        window.speechSynthesis.speaking ||
        window.speechSynthesis.paused ||
        window.speechSynthesis.pending;
      if (wasActive) {
        window.speechSynthesis.cancel();
      }
      stopSpeakingModulation();

      const voices = window.speechSynthesis.getVoices();
      const currentSettings = settingsRef.current;
      const chosenVoice = pickBestVoice(voices, currentSettings.language, text);
      const detectedLang = detectTextLanguage(text);

      setLastSpokenText(text);
      setSpeakingMessageId(messageId ?? null);
      setTtsState('speaking');
      if (conversationModeRef.current) {
        setConversationState('speaking');
      }
      setTtsMessage(
        chosenVoice
          ? `Speaking (${chosenVoice.name} · ${chosenVoice.lang})`
          : `Speaking (${detectedLang})`,
      );
      onFaceStateRef.current('speaking');

      speakModulationTimerRef.current = window.setInterval(() => {
        if (window.speechSynthesis.paused) {
          onVoiceLevelRef.current(0.05, false);
          return;
        }
        const level = 0.35 + Math.random() * 0.45;
        onVoiceLevelRef.current(level, true);
      }, 90);

      let index = 0;

      const speakNextChunk = () => {
        if (token !== playbackTokenRef.current) return;
        if (index >= chunks.length) {
          stopSpeakingModulation();
          setTtsState('idle');
          setSpeakingMessageId(null);

          if (conversationModeRef.current && !micMutedRef.current) {
            setConversationState('cooldown');
            setTtsMessage('Response finished — preparing microphone...');
            onFaceStateRef.current('idle');

            cooldownTimerRef.current = window.setTimeout(() => {
              cooldownTimerRef.current = null;
              if (conversationModeRef.current && !micMutedRef.current) {
                void startListeningRef.current();
              }
            }, SPEAKER_TO_MIC_COOLDOWN_MS);
          } else {
            setTtsMessage('Voice output complete');
            onFaceStateRef.current('idle');
          }
          return;
        }

        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        utterance.rate = settingsRef.current.speed;
        utterance.pitch = settingsRef.current.pitch;
        utterance.volume = clampVoiceVolume(settingsRef.current.volume);
        utterance.lang =
          chosenVoice?.lang ||
          (settingsRef.current.language === 'auto'
            ? detectedLang
            : settingsRef.current.language);
        if (chosenVoice) {
          try {
            utterance.voice = chosenVoice;
          } catch {
            // Rely on utterance.lang if WebView rejects object
          }
        }

        utterance.onend = () => {
          if (token !== playbackTokenRef.current) return;
          index += 1;
          speakNextChunk();
        };

        utterance.onerror = (ev) => {
          if (token !== playbackTokenRef.current) return;
          if (ev.error === 'interrupted' || ev.error === 'canceled') return;
          stopSpeakingModulation();
          setTtsState('idle');
          setSpeakingMessageId(null);
          setTtsMessage(`Voice output error (${ev.error || 'playback interrupted'})`);
          if (conversationModeRef.current) {
            conversationModeRef.current = false;
            setConversationMode(false);
            setConversationState('off');
          }
          onFaceStateRef.current('idle');
        };

        window.speechSynthesis.speak(utterance);
      };

      if (wasActive) {
        window.setTimeout(speakNextChunk, 25);
      } else {
        speakNextChunk();
      }
    },
    [stopAudioMeter, stopConversation, stopSpeakingModulation],
  );

  const pauseSpeaking = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      setTtsState('paused');
      setTtsMessage('Voice output paused');
      onFaceStateRef.current('idle');
      onVoiceLevelRef.current(0, false);
    }
  }, []);

  const resumeSpeaking = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      setTtsState('speaking');
      setTtsMessage('Resumed voice output');
      onFaceStateRef.current('speaking');
    }
  }, []);

  const markMessagesAlreadyKnown = useCallback((messages: ChatMessage[]) => {
    for (const m of messages) {
      if (m.id) spokenMessageIdsRef.current.add(m.id);
    }
  }, []);

  const maybeAutoSpeak = useCallback(
    (message: ChatMessage | null | undefined) => {
      const shouldSpeak = shouldAutoSpeakMessage(
        message,
        settingsRef.current.autoSpeak || conversationModeRef.current,
        spokenMessageIdsRef.current,
      );
      if (shouldSpeak && message) {
        spokenMessageIdsRef.current.add(message.id);
        speakText(message.content, message.id);
      } else if (conversationModeRef.current) {
        stopConversation();
      }
    },
    [speakText, stopConversation],
  );

  // Part E.6 — Microphone Privacy Lock & Native Wake-Word Controls
  const setMicMutedByPrivacy = useCallback(
    async (muted: boolean) => {
      micMutedRef.current = muted;
      setMicMutedByPrivacyState(muted);
      if (muted) {
        stopConversation();
        setMicStatus('denied');
        setMicMessage('Microphone privacy lock is ON. Unlock microphone to speak.');
        const res = await stopNativeWakeWordService();
        setNativeWakeStatus(res);
      } else {
        setMicStatus(getSpeechRecognitionCtor() ? 'idle' : 'unsupported');
        setMicMessage(
          getSpeechRecognitionCtor()
            ? 'Microphone unlocked and ready'
            : 'Microphone unlocked (Speech-to-Text unavailable in this browser)',
        );
      }
    },
    [stopConversation],
  );

  const handleToggleNativeWakeWord = useCallback(async () => {
    if (micMutedRef.current) {
      const current = await getNativeWakeWordStatus();
      setNativeWakeStatus({
        ...current,
        running: false,
        reason: 'Microphone privacy lock is ON. Unlock microphone before starting wake word.',
      });
      return;
    }
    if (nativeWakeStatus.running) {
      const res = await stopNativeWakeWordService();
      setNativeWakeStatus(res);
    } else {
      const res = await startNativeWakeWordService({
        wakePhrase: 'Hey Shadow',
        engine: 'sherpa-onnx',
      });
      setNativeWakeStatus(res);
    }
  }, [nativeWakeStatus.running]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearConversationTimers();
      playbackTokenRef.current += 1;
      stopSpeakingModulation();
      recognitionRef.current?.abort();
      stopAudioMeter();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [clearConversationTimers, stopAudioMeter, stopSpeakingModulation]);

  const englishVoicesCount = availableVoices.filter((v) =>
    v.lang.toLowerCase().startsWith('en'),
  ).length;
  const hindiVoicesCount = availableVoices.filter((v) =>
    v.lang.toLowerCase().startsWith('hi'),
  ).length;

  return {
    // Settings & Privacy
    language,
    setLanguage: setLanguageState,
    autoSpeak,
    setAutoSpeak: setAutoSpeakState,
    volume,
    setVolume: (val: number) => setVolumeState(clampVoiceVolume(val)),
    silenceTimeoutMs,
    setSilenceTimeoutMs,
    micMutedByPrivacy,
    setMicMutedByPrivacy,
    speechRecognitionSupported: Boolean(getSpeechRecognitionCtor()),
    speechSynthesisSupported:
      typeof window !== 'undefined' && 'speechSynthesis' in window,
    englishVoicesCount,
    hindiVoicesCount,

    // Part A — Voice Input
    isListening,
    micStatus,
    micMessage,
    interimTranscript,
    lastRecognizedText,
    micSpectrum,
    startListening,
    stopListening,
    toggleListening,

    // Part B — AI Voice Output
    ttsState,
    speakingMessageId,
    lastSpokenText,
    ttsMessage,
    speakText,
    pauseSpeaking,
    resumeSpeaking,
    stopSpeaking,
    markMessagesAlreadyKnown,
    maybeAutoSpeak,

    // Part C — Continuous Conversation Mode
    conversationMode,
    conversationState,
    startConversation,
    stopConversation,
    toggleConversationMode,
    onConversationTurnFailed,

    // Part D & E — Wake Word & Android Readiness
    nativeWakeStatus,
    onToggleNativeWakeWord: handleToggleNativeWakeWord,
  };
}
