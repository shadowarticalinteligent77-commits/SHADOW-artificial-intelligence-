import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  Radio,
  Play,
  Pause,
  Square,
  Send,
  AudioLines,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  BatteryCharging,
} from 'lucide-react';
import {
  type ConversationState,
  type MicStatusCode,
  type TtsPlaybackState,
  type VoiceLanguageMode,
  SILENCE_TIMEOUT_OPTIONS_MS,
} from '../core/voicePipeline';
import {
  ANDROID_VOICE_PERMISSIONS,
  VIVO_Y29_BATTERY_GUIDANCE,
  WAKE_WORD_ENGINE_COMPARISON,
} from '../core/wakeWordArchitecture';
import {
  type WakeWordServiceStatus,
  openVivoBatterySettings,
} from '../native/shadowVoicePlugin';

interface VoicePanelProps {
  // Part A — Voice Input
  isListening: boolean;
  micStatus: MicStatusCode;
  micMessage: string;
  interimTranscript: string;
  lastRecognizedText: string;
  micSpectrum: number[];
  speechRecognitionSupported: boolean;
  onToggleListening: () => void;
  onSendRecognizedText: (text: string) => Promise<void>;

  // Part B — AI Voice Output
  ttsState: TtsPlaybackState;
  ttsMessage: string;
  lastSpokenText: string;
  speechSynthesisSupported: boolean;
  englishVoicesCount: number;
  hindiVoicesCount: number;
  voiceLanguage: VoiceLanguageMode;
  onVoiceLanguageChange: (lang: VoiceLanguageMode) => void;
  autoSpeak: boolean;
  onAutoSpeakChange: (enabled: boolean) => void;
  voiceVolume: number;
  onVoiceVolumeChange: (val: number) => void;
  voiceSpeed: number;
  onVoiceSpeedChange: (val: number) => void;
  voicePitch: number;
  onVoicePitchChange: (val: number) => void;
  onSpeakText: (text: string) => void;
  onPauseSpeech: () => void;
  onResumeSpeech: () => void;
  onStopSpeech: () => void;

  // Part C — Continuous Conversation Mode
  conversationMode: boolean;
  conversationState: ConversationState;
  silenceTimeoutMs: number;
  onSilenceTimeoutChange: (ms: number) => void;
  onStartConversation: () => void;
  onStopConversation: () => void;

  // Part D & E — Wake Word, Privacy & Android Readiness
  micMutedByPrivacy: boolean;
  onMicMutedByPrivacyChange: (muted: boolean) => void;
  nativeWakeStatus: WakeWordServiceStatus;
  onToggleNativeWakeWord: () => void;
}

export function VoicePanel({
  isListening,
  micStatus,
  micMessage,
  interimTranscript,
  lastRecognizedText,
  micSpectrum,
  speechRecognitionSupported,
  onToggleListening,
  onSendRecognizedText,
  ttsState,
  ttsMessage,
  lastSpokenText,
  speechSynthesisSupported,
  englishVoicesCount,
  hindiVoicesCount,
  voiceLanguage,
  onVoiceLanguageChange,
  autoSpeak,
  onAutoSpeakChange,
  voiceVolume,
  onVoiceVolumeChange,
  voiceSpeed,
  onVoiceSpeedChange,
  voicePitch,
  onVoicePitchChange,
  onSpeakText,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  conversationMode,
  conversationState,
  silenceTimeoutMs,
  onSilenceTimeoutChange,
  onStartConversation,
  onStopConversation,
  micMutedByPrivacy,
  onMicMutedByPrivacyChange,
  nativeWakeStatus,
  onToggleNativeWakeWord,
}: VoicePanelProps) {
  const [ttsSampleText, setTtsSampleText] = useState(
    'SHADOW voice system online. Ready for English and Hindi commands.',
  );
  const [batteryActionMessage, setBatteryActionMessage] = useState<string>('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Draw crimson waveform spectrum from live micSpectrum array
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#07070b';
    ctx.fillRect(0, 0, w, h);

    if (!isListening && ttsState !== 'speaking') {
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
      return;
    }

    const barCount = micSpectrum.length || 24;
    const barWidth = w / barCount;

    for (let i = 0; i < barCount; i++) {
      const val =
        ttsState === 'speaking' && !isListening
          ? 0.25 + Math.abs(Math.sin(Date.now() * 0.012 + i * 0.6)) * 0.55
          : micSpectrum[i] ?? 0;
      const barHeight = Math.max(6, val * (h - 18));
      const x = i * barWidth + 3;
      const y = (h - barHeight) / 2;

      ctx.fillStyle = val > 0.45 ? '#ef4444' : '#991b1b';
      ctx.fillRect(x, y, Math.max(4, barWidth - 6), barHeight);
    }
  }, [isListening, micSpectrum, ttsState]);

  const handlePlaySample = () => {
    const text = ttsSampleText.trim() || lastSpokenText.trim();
    if (!text) return;
    onSpeakText(text);
  };

  return (
    <section aria-label="Voice Assistant" className="space-y-4">
      {/* Part A: Speech-to-Text Input & Visualizer */}
      <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-zinc-100">
              Voice Input & Speech Recognition
            </h2>
            <p
              className={`text-xs mt-1 ${
                micStatus === 'denied' || micStatus === 'error'
                  ? 'text-red-400'
                  : 'text-zinc-400'
              }`}
            >
              {micMessage}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <label htmlFor="voice-panel-lang" className="sr-only">
              Voice Language
            </label>
            <select
              id="voice-panel-lang"
              value={voiceLanguage}
              onChange={(e) => onVoiceLanguageChange(e.target.value as VoiceLanguageMode)}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-[#07070b] border border-white/15 text-xs text-zinc-100 focus:outline-none focus:border-red-500"
            >
              <option value="auto">Auto (English / Hindi)</option>
              <option value="en-IN">English (en-IN)</option>
              <option value="hi-IN">Hindi (hi-IN)</option>
            </select>

            <button
              type="button"
              onClick={onToggleListening}
              disabled={micMutedByPrivacy}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium transition-all whitespace-nowrap shrink-0 flex items-center gap-2 disabled:opacity-45 ${
                isListening
                  ? 'bg-red-600 text-white shadow-[0_0_18px_rgba(239,68,68,0.5)] hover:bg-red-500'
                  : 'bg-red-950/70 text-red-100 border border-red-700/60 hover:bg-red-900/70'
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="w-4 h-4" aria-hidden="true" />
                  <span>Stop Listening</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" aria-hidden="true" />
                  <span>Start Voice Input</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="rounded-xl overflow-hidden border border-white/10 bg-[#07070b]">
          <canvas
            ref={canvasRef}
            width={640}
            height={110}
            className="w-full h-[105px] block"
            aria-label="Live audio spectrum visualizer"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[#07070b] border border-white/10">
            <span className="text-zinc-400 block mb-1">Live Recognized Speech</span>
            <p className="text-zinc-100 min-h-[20px]">
              {interimTranscript ||
                lastRecognizedText ||
                (speechRecognitionSupported
                  ? 'Tap Start Voice Input and speak — recognized text sends automatically to SHADOW.'
                  : 'Browser Speech-to-Text API unavailable; Web Audio level monitor active.')}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-[#07070b] border border-white/10 flex items-center justify-between gap-3">
            <div>
              <span className="text-zinc-400 block mb-1">Speech-to-Text Engine</span>
              <span className="text-zinc-200 font-mono-tabular">
                {speechRecognitionSupported
                  ? 'Web SpeechRecognition · Ready'
                  : 'Mic Monitor Only (No STT)'}
              </span>
            </div>
            {lastRecognizedText && (
              <button
                type="button"
                onClick={() => onSendRecognizedText(lastRecognizedText)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-zinc-100 flex items-center gap-1.5 shrink-0"
              >
                <Send className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
                <span>Resend</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Part B: AI Voice Output Controls & Voice Settings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-zinc-100">
              <Volume2 className="w-4 h-4 text-red-500" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold">AI Voice Output (TTS)</h3>
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => onAutoSpeakChange(e.target.checked)}
                className="accent-red-600 w-4 h-4"
              />
              <span>Auto-speak replies</span>
            </label>
          </div>

          <p className="text-xs text-zinc-400">
            {ttsMessage} ·{' '}
            {speechSynthesisSupported
              ? `${englishVoicesCount} EN / ${hindiVoicesCount} HI voices`
              : 'TTS unavailable'}
          </p>

          <label htmlFor="tts-sample-input" className="sr-only">
            Voice test phrase
          </label>
          <input
            id="tts-sample-input"
            type="text"
            value={ttsSampleText}
            onChange={(e) => setTtsSampleText(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#07070b] border border-white/15 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
          />

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePlaySample}
              disabled={!speechSynthesisSupported}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Play</span>
            </button>

            <button
              type="button"
              onClick={onPauseSpeech}
              disabled={ttsState !== 'speaking'}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-white/15 text-zinc-100 text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Pause</span>
            </button>

            <button
              type="button"
              onClick={onResumeSpeech}
              disabled={ttsState !== 'paused'}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-white/15 text-zinc-100 text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
              <span>Resume</span>
            </button>

            <button
              type="button"
              onClick={onStopSpeech}
              disabled={ttsState === 'idle'}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-white/15 text-zinc-100 text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
              <span>Stop</span>
            </button>
          </div>

          {/* Voice Speed, Pitch, Volume Sliders */}
          <div className="space-y-3 pt-2 border-t border-white/10">
            <div>
              <div className="flex justify-between text-xs text-zinc-300 mb-1">
                <label htmlFor="voice-panel-volume">Voice Volume</label>
                <span className="font-mono-tabular">{Math.round(voiceVolume * 100)}%</span>
              </div>
              <input
                id="voice-panel-volume"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={voiceVolume}
                onChange={(e) => onVoiceVolumeChange(Number(e.target.value))}
                className="w-full accent-red-600 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex justify-between text-xs text-zinc-300 mb-1">
                  <label htmlFor="voice-panel-speed">Speed</label>
                  <span className="font-mono-tabular">{voiceSpeed.toFixed(1)}x</span>
                </div>
                <input
                  id="voice-panel-speed"
                  type="range"
                  min={0.7}
                  max={1.5}
                  step={0.1}
                  value={voiceSpeed}
                  onChange={(e) => onVoiceSpeedChange(Number(e.target.value))}
                  className="w-full accent-red-600 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-zinc-300 mb-1">
                  <label htmlFor="voice-panel-pitch">Pitch</label>
                  <span className="font-mono-tabular">{voicePitch.toFixed(1)}</span>
                </div>
                <input
                  id="voice-panel-pitch"
                  type="range"
                  min={0.6}
                  max={1.4}
                  step={0.1}
                  value={voicePitch}
                  onChange={(e) => onVoicePitchChange(Number(e.target.value))}
                  className="w-full accent-red-600 cursor-pointer"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Part C: Continuous Conversation Mode & Privacy Controls */}
        <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-zinc-100">
              <AudioLines className="w-4 h-4 text-red-500" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold">
                Continuous Conversation Mode
              </h3>
            </div>
            <span className="font-mono-tabular text-[11px] px-2.5 py-1 rounded-md bg-[#07070b] border border-white/10 text-zinc-300">
              State: {conversationState}
            </span>
          </div>

          <p className="text-xs text-zinc-400 leading-relaxed">
            Automatically re-opens the microphone after SHADOW finishes speaking, waits 380ms
            for speaker echo to clear, and stops automatically on silence timeout to protect Vivo
            Y29 5G battery.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onStartConversation}
              disabled={conversationMode || micMutedByPrivacy}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-45 text-white text-xs font-medium flex items-center gap-1.5"
            >
              <AudioLines className="w-4 h-4" aria-hidden="true" />
              <span>Start Conversation</span>
            </button>

            <button
              type="button"
              onClick={onStopConversation}
              disabled={!conversationMode && !isListening && ttsState === 'idle'}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-white/15 text-zinc-100 text-xs font-medium flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
              <span>Stop Conversation</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/10">
            <div>
              <label
                htmlFor="silence-timeout-select"
                className="block text-xs text-zinc-300 mb-1.5"
              >
                Silence Timeout (Auto-Pause)
              </label>
              <select
                id="silence-timeout-select"
                value={silenceTimeoutMs}
                onChange={(e) => onSilenceTimeoutChange(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#07070b] border border-white/15 text-xs text-zinc-100 focus:outline-none focus:border-red-500"
              >
                {SILENCE_TIMEOUT_OPTIONS_MS.map((ms) => (
                  <option key={ms} value={ms}>
                    {Math.round(ms / 1000)} seconds silence
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col justify-end">
              <button
                type="button"
                onClick={() => onMicMutedByPrivacyChange(!micMutedByPrivacy)}
                aria-pressed={micMutedByPrivacy}
                className={`w-full min-h-[42px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 transition-colors ${
                  micMutedByPrivacy
                    ? 'bg-red-900/70 border-red-500 text-white'
                    : 'bg-[#07070b] border-white/15 text-zinc-200 hover:border-red-500/60'
                }`}
              >
                {micMutedByPrivacy ? (
                  <>
                    <ShieldAlert className="w-4 h-4 text-red-200" aria-hidden="true" />
                    <span>Privacy Lock ON (All Mic Muted)</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4 text-red-400" aria-hidden="true" />
                    <span>Mute All Mic (Privacy Lock)</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Part D: Offline "Hey Shadow" Wake Word (Sherpa-ONNX vs Vosk) */}
      <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-zinc-100">
            <Radio className="w-4 h-4 text-red-500" aria-hidden="true" />
            <h3 className="font-display text-base font-semibold">
              Offline Wake Word: "Hey Shadow"
            </h3>
          </div>
          <span className="text-[11px] font-mono-tabular px-2.5 py-1 rounded-md bg-red-950/50 border border-red-800/50 text-red-200">
            {nativeWakeStatus.supported
              ? nativeWakeStatus.running
                ? 'Android Foreground Service Running'
                : 'Android Service Ready'
              : 'Unavailable on Web Preview (Android APK Only)'}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-[#07070b] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-zinc-300 leading-relaxed">{nativeWakeStatus.reason}</p>
          <button
            type="button"
            onClick={onToggleNativeWakeWord}
            disabled={micMutedByPrivacy}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-45 border border-white/15 text-xs font-medium text-zinc-100 whitespace-nowrap shrink-0"
          >
            {nativeWakeStatus.running
              ? 'Stop Android Wake Word'
              : 'Start Android Wake Word'}
          </button>
        </div>

        {/* Sherpa-ONNX vs Vosk Benchmark Comparison */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {WAKE_WORD_ENGINE_COMPARISON.map((engine) => (
            <div
              key={engine.id}
              className={`p-4 rounded-xl border space-y-2 ${
                engine.recommended
                  ? 'bg-red-950/25 border-red-700/60'
                  : 'bg-[#07070b] border-white/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-display text-sm font-semibold text-zinc-100">
                  {engine.name}
                </h4>
                {engine.recommended && (
                  <span className="text-[10px] font-mono-tabular uppercase px-2 py-0.5 rounded bg-red-700 text-white">
                    Recommended
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-tabular pt-1">
                <div>
                  <span className="text-zinc-400 block">Disk</span>
                  <span className="text-zinc-100">{engine.modelSizeMb}</span>
                </div>
                <div>
                  <span className="text-zinc-400 block">RAM</span>
                  <span className="text-zinc-100">{engine.runtimeRamMb}</span>
                </div>
                <div>
                  <span className="text-zinc-400 block">Battery</span>
                  <span className="text-zinc-100">{engine.batteryImpact}</span>
                </div>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">{engine.customPhraseSupport}</p>
              <p className="text-xs text-zinc-300 leading-relaxed">{engine.vivoY29Verdict}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Part E: Native Android Permissions, Persistent Notification & Vivo Y29 5G Battery */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-zinc-100">
            <Smartphone className="w-4 h-4 text-red-500" aria-hidden="true" />
            <h3 className="font-display text-base font-semibold">
              Android Foreground Service &amp; Minimal Permissions
            </h3>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Uses least-privilege permissions only (`ShadowWakeWordService.kt` + `ShadowVoicePlugin.kt`)
            and displays a mandatory ongoing notification with a 1-tap Stop button whenever
            listening in the background.
          </p>
          <ul className="space-y-2 text-xs">
            {ANDROID_VOICE_PERMISSIONS.map((perm) => (
              <li
                key={perm.permission}
                className="p-2.5 rounded-xl bg-[#07070b] border border-white/10"
              >
                <span className="font-mono-tabular text-red-300 block">{perm.permission}</span>
                <span className="text-zinc-400">{perm.purpose}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-zinc-100">
              <BatteryCharging className="w-4 h-4 text-red-500" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold">
                Vivo Y29 5G Battery &amp; Background Guide
              </h3>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await openVivoBatterySettings();
                setBatteryActionMessage(res.reason);
              }}
              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs text-zinc-100 shrink-0"
            >
              Open Battery Settings
            </button>
          </div>

          {batteryActionMessage && (
            <p className="text-xs text-red-300 bg-red-950/30 border border-red-800/40 rounded-lg px-3 py-2">
              {batteryActionMessage}
            </p>
          )}

          <ul className="space-y-2 text-xs">
            {VIVO_Y29_BATTERY_GUIDANCE.map((step) => (
              <li
                key={step.title}
                className="p-2.5 rounded-xl bg-[#07070b] border border-white/10"
              >
                <span className="font-medium text-zinc-100 block">{step.title}</span>
                <span className="text-zinc-400 leading-relaxed">{step.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
