import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Send,
  Plus,
  Trash2,
  MessageSquare,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Square,
  AudioLines,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { ChatThread } from '../core/memoryStore';
import type { FaceState } from '../core/faceState';
import type {
  ConversationState,
  MicStatusCode,
  TtsPlaybackState,
  VoiceLanguageMode,
} from '../core/voicePipeline';

interface ChatPanelProps {
  threads: ChatThread[];
  activeThreadId: string;
  onSelectThread: (id: string) => void;
  onCreateThread: () => void;
  onDeleteThread: (id: string) => void;
  onSendMessage: (message: string) => Promise<void>;
  isSending: boolean;
  isOnline: boolean;
  cloudBrainReady: boolean | null;
  selectedCloudModelId: string;
  faceState: FaceState;
  // Phase 5 Part A — Voice Input
  isListening: boolean;
  micStatus: MicStatusCode;
  micMessage: string;
  interimTranscript: string;
  voiceLanguage: VoiceLanguageMode;
  onVoiceLanguageChange: (lang: VoiceLanguageMode) => void;
  onToggleListening: () => void;
  // Phase 5 Part B — AI Voice Output
  autoSpeak: boolean;
  onAutoSpeakChange: (enabled: boolean) => void;
  ttsState: TtsPlaybackState;
  speakingMessageId: string | null;
  onSpeakMessage: (text: string, messageId?: string) => void;
  onPauseSpeech: () => void;
  onResumeSpeech: () => void;
  onStopSpeech: () => void;
  // Phase 5 Part C & E — Continuous Conversation & Mic Privacy Lock
  conversationMode: boolean;
  conversationState: ConversationState;
  onToggleConversation: () => void;
  onStopConversation: () => void;
  micMutedByPrivacy: boolean;
  onMicMutedByPrivacyChange: (muted: boolean) => void;
}

export function ChatPanel({
  threads,
  activeThreadId,
  onSelectThread,
  onCreateThread,
  onDeleteThread,
  onSendMessage,
  isSending,
  isOnline,
  cloudBrainReady,
  selectedCloudModelId,
  faceState,
  isListening,
  micStatus,
  micMessage,
  interimTranscript,
  voiceLanguage,
  onVoiceLanguageChange,
  onToggleListening,
  autoSpeak,
  onAutoSpeakChange,
  ttsState,
  speakingMessageId,
  onSpeakMessage,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  conversationMode,
  conversationState,
  onToggleConversation,
  onStopConversation,
  micMutedByPrivacy,
  onMicMutedByPrivacyChange,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [validationError, setValidationError] = useState('');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];
  const lastMessage = activeThread?.messages[activeThread.messages.length - 1];
  const latestAssistantMsg = [...(activeThread?.messages ?? [])]
    .reverse()
    .find((m) => m.role === 'assistant' && !m.isError && m.content.trim().length > 0);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeThread?.messages.length, lastMessage?.content]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) {
      setValidationError('Enter a message or tap the microphone to speak.');
      return;
    }
    setValidationError('');
    setDraft('');
    await onSendMessage(text);
  };

  const cloudStatusLabel = !isOnline
    ? 'Cloud Gemini: Offline'
    : cloudBrainReady === null
      ? 'Cloud Gemini: Checking...'
      : cloudBrainReady
        ? `Cloud: ${selectedCloudModelId}`
        : 'Cloud Gemini: Key Not Set';

  const conversationLabel =
    conversationState === 'listening'
      ? 'Conversation: Listening'
      : conversationState === 'thinking'
        ? 'Conversation: Thinking'
        : conversationState === 'speaking'
          ? 'Conversation: Speaking'
          : conversationState === 'cooldown'
            ? 'Conversation: Mic Cooldown'
            : conversationState === 'paused_silence'
              ? 'Conversation: Paused (Silence)'
              : 'Conversation: Off';

  const showMicBanner =
    isListening ||
    conversationMode ||
    conversationState === 'paused_silence' ||
    micMutedByPrivacy ||
    micStatus === 'denied' ||
    micStatus === 'error' ||
    micStatus === 'requesting' ||
    Boolean(interimTranscript);

  return (
    <section
      aria-label="SHADOW AI Chat"
      className="flex flex-col h-full min-h-[420px] bg-[#0a0a0f] border border-white/10 rounded-2xl overflow-hidden"
    >
      {/* Thread selector strip */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-[#0d0d13]">
        <div className="flex items-center gap-2 overflow-x-auto min-w-0">
          {threads.map((thread) => {
            const isActive = thread.id === activeThread?.id;
            return (
              <div key={thread.id} className="flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectThread(thread.id)}
                  className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-red-950/70 text-red-100 border border-red-700/60'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="max-w-[130px] truncate">{thread.title}</span>
                </button>
                {threads.length > 1 && isActive && (
                  <button
                    type="button"
                    onClick={() => onDeleteThread(thread.id)}
                    aria-label={`Delete thread ${thread.title}`}
                    className="ml-1 min-h-[38px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-950/40 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onCreateThread}
          className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-200 bg-white/5 hover:bg-white/10 border border-white/10 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>New Thread</span>
        </button>
      </div>

      {/* Brain, Connection & Voice Controls Strip */}
      <div className="px-4 py-2 border-b border-white/5 bg-[#07070b] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span>{isOnline ? 'Online' : 'Offline'}</span>
          <span aria-hidden="true">·</span>
          <span>Core: {faceState}</span>
          <span aria-hidden="true">·</span>
          <span className={cloudBrainReady && isOnline ? 'text-zinc-200' : 'text-red-400'}>
            {cloudStatusLabel}
          </span>
        </div>

        {/* Voice Output & Continuous Conversation Controls Bar (Parts B, C, E) */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <label htmlFor="chat-voice-lang" className="sr-only">
            Voice Language
          </label>
          <select
            id="chat-voice-lang"
            value={voiceLanguage}
            onChange={(e) => onVoiceLanguageChange(e.target.value as VoiceLanguageMode)}
            className="min-h-[30px] px-2 py-0.5 rounded-md bg-[#0d0d13] border border-white/10 text-[11px] text-zinc-200 focus:outline-none focus:border-red-500"
          >
            <option value="auto">Auto (EN/HI)</option>
            <option value="en-IN">English</option>
            <option value="hi-IN">Hindi (हिन्दी)</option>
          </select>

          <button
            type="button"
            onClick={() => onMicMutedByPrivacyChange(!micMutedByPrivacy)}
            aria-pressed={micMutedByPrivacy}
            aria-label={micMutedByPrivacy ? 'Unlock microphone privacy lock' : 'Mute all microphones for privacy'}
            className={`min-h-[30px] px-2.5 py-0.5 rounded-md border text-[11px] font-medium transition-colors flex items-center gap-1 ${
              micMutedByPrivacy
                ? 'bg-red-900/70 border-red-500 text-red-100'
                : 'bg-[#0d0d13] border-white/10 text-zinc-300 hover:text-white'
            }`}
          >
            {micMutedByPrivacy ? (
              <ShieldAlert className="w-3 h-3 text-red-300" aria-hidden="true" />
            ) : (
              <ShieldCheck className="w-3 h-3 text-zinc-400" aria-hidden="true" />
            )}
            <span>{micMutedByPrivacy ? 'Mic Locked' : 'Mic Privacy Open'}</span>
          </button>

          {conversationMode ? (
            <button
              type="button"
              onClick={onStopConversation}
              className="min-h-[30px] px-2.5 py-0.5 rounded-md bg-red-600 hover:bg-red-500 text-white text-[11px] font-medium transition-colors flex items-center gap-1"
            >
              <Square className="w-3 h-3" aria-hidden="true" />
              <span>Stop Conversation</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleConversation}
              disabled={micMutedByPrivacy || isSending}
              className="min-h-[30px] px-2.5 py-0.5 rounded-md bg-red-950/70 hover:bg-red-900/70 disabled:opacity-45 border border-red-700/60 text-red-100 text-[11px] font-medium transition-colors flex items-center gap-1"
            >
              <AudioLines className="w-3 h-3 text-red-400" aria-hidden="true" />
              <span>Start Conversation</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onAutoSpeakChange(!autoSpeak)}
            aria-pressed={autoSpeak}
            className={`min-h-[30px] px-2.5 py-0.5 rounded-md border text-[11px] font-medium transition-colors flex items-center gap-1 ${
              autoSpeak
                ? 'bg-red-950/60 border-red-700/60 text-red-100'
                : 'bg-[#0d0d13] border-white/10 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {autoSpeak ? (
              <Volume2 className="w-3 h-3 text-red-400" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3 h-3" aria-hidden="true" />
            )}
            <span>{autoSpeak ? 'Auto-Speak On' : 'Auto-Speak Off'}</span>
          </button>

          {ttsState === 'speaking' && (
            <>
              <button
                type="button"
                onClick={onPauseSpeech}
                aria-label="Pause voice output"
                className="min-h-[30px] px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/15 text-zinc-100 text-[11px] flex items-center gap-1"
              >
                <Pause className="w-3 h-3" aria-hidden="true" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={onStopSpeech}
                aria-label="Stop voice output"
                className="min-h-[30px] px-2 py-0.5 rounded-md bg-red-900/70 hover:bg-red-800 text-white text-[11px] flex items-center gap-1"
              >
                <Square className="w-3 h-3" aria-hidden="true" />
                <span>Stop</span>
              </button>
            </>
          )}

          {ttsState === 'paused' && (
            <>
              <button
                type="button"
                onClick={onResumeSpeech}
                aria-label="Resume voice output"
                className="min-h-[30px] px-2 py-0.5 rounded-md bg-red-700 hover:bg-red-600 text-white text-[11px] flex items-center gap-1"
              >
                <Play className="w-3 h-3" aria-hidden="true" />
                <span>Resume</span>
              </button>
              <button
                type="button"
                onClick={onStopSpeech}
                aria-label="Stop voice output"
                className="min-h-[30px] px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/15 text-zinc-100 text-[11px] flex items-center gap-1"
              >
                <Square className="w-3 h-3" aria-hidden="true" />
                <span>Stop</span>
              </button>
            </>
          )}

          {ttsState === 'idle' && latestAssistantMsg && (
            <button
              type="button"
              onClick={() => onSpeakMessage(latestAssistantMsg.content, latestAssistantMsg.id)}
              aria-label="Play latest AI reply"
              className="min-h-[30px] px-2 py-0.5 rounded-md bg-[#0d0d13] hover:bg-white/10 border border-white/10 text-zinc-300 text-[11px] flex items-center gap-1"
            >
              <Play className="w-3 h-3 text-red-400" aria-hidden="true" />
              <span>Play Reply</span>
            </button>
          )}
        </div>
      </div>

      {/* Message List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[420px] lg:max-h-[470px]">
        {activeThread && activeThread.messages.length === 0 ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-4">
            <h2 className="font-display text-lg font-semibold text-zinc-100">
              SHADOW Neural Core Ready
            </h2>
            <p className="text-sm text-zinc-400 mt-2 max-w-md leading-relaxed">
              Type or tap the microphone to speak in English or Hindi. SHADOW replies stream from
              Gemini and speak aloud automatically.
            </p>
          </div>
        ) : (
          activeThread?.messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isThinkingPlaceholder =
              msg.role === 'assistant' && msg.content.length === 0 && isSending;
            const isCurrentlySpeaking =
              msg.role === 'assistant' &&
              speakingMessageId === msg.id &&
              ttsState !== 'idle';

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                    isUser
                      ? 'bg-red-950/60 border border-red-800/50 text-zinc-100'
                      : msg.isError
                        ? 'bg-red-950/30 border border-red-700/60 text-red-200'
                        : isCurrentlySpeaking
                          ? 'bg-[#15121a] border border-red-500/60 text-zinc-100'
                          : 'bg-[#12121a] border border-white/10 text-zinc-200'
                  }`}
                >
                  <div className="text-[11px] text-zinc-400 mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium text-zinc-300">
                        {isUser
                          ? 'You'
                          : msg.role === 'assistant'
                            ? 'SHADOW'
                            : 'SHADOW System'}
                      </span>
                      {msg.modelUsed && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular text-zinc-400">
                            {msg.modelUsed}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    {msg.role === 'assistant' && !msg.isError && msg.content.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          isCurrentlySpeaking
                            ? onStopSpeech()
                            : onSpeakMessage(msg.content, msg.id)
                        }
                        aria-label={
                          isCurrentlySpeaking ? 'Stop speaking message' : 'Speak message aloud'
                        }
                        className="text-[11px] text-zinc-400 hover:text-red-400 transition-colors flex items-center gap-1"
                      >
                        {isCurrentlySpeaking ? (
                          <>
                            <Square className="w-3 h-3 text-red-400" aria-hidden="true" />
                            <span className="text-red-300">Speaking</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3 h-3" aria-hidden="true" />
                            <span>Listen</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {isThinkingPlaceholder ? (
                    <div
                      aria-live="polite"
                      className="flex items-center gap-2.5 py-1 text-xs text-red-300"
                    >
                      <span className="inline-flex items-end gap-1 h-3.5" aria-hidden="true">
                        <span className="w-1 h-2 bg-red-500 animate-bounce [animation-delay:-0.2s]" />
                        <span className="w-1 h-3.5 bg-red-500 animate-bounce [animation-delay:-0.1s]" />
                        <span className="w-1 h-2.5 bg-red-500 animate-bounce" />
                      </span>
                      <span>SHADOW is thinking...</span>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                  )}

                  {msg.phaseNote && (
                    <p className="text-xs text-red-400/90 mt-2 pt-2 border-t border-white/5">
                      {msg.phaseNote}
                    </p>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Live Voice Transcript / Conversation Mode / Permission Status Banner */}
      {showMicBanner && (
        <div
          aria-live="polite"
          className={`px-4 py-2 border-t text-xs flex items-center justify-between gap-3 ${
            micMutedByPrivacy || micStatus === 'denied' || micStatus === 'error'
              ? 'bg-red-950/40 border-red-700/50 text-red-200'
              : 'bg-[#120b0e] border-red-800/40 text-zinc-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {(isListening || conversationMode) && (
              <span
                className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0"
                aria-hidden="true"
              />
            )}
            <span className="truncate">
              {interimTranscript
                ? `Heard: "${interimTranscript}"`
                : conversationMode || conversationState === 'paused_silence'
                  ? `${conversationLabel} · ${micMessage}`
                  : micMessage}
            </span>
          </div>
          {conversationMode ? (
            <button
              type="button"
              onClick={onStopConversation}
              className="text-[11px] font-medium text-red-300 hover:text-white shrink-0"
            >
              Stop Conversation
            </button>
          ) : (
            isListening && (
              <button
                type="button"
                onClick={onToggleListening}
                className="text-[11px] font-medium text-red-300 hover:text-white shrink-0"
              >
                Stop
              </button>
            )
          )}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-3 sm:p-4 border-t border-white/10 bg-[#0d0d13]"
      >
        {validationError && (
          <p role="alert" className="text-xs text-red-400 mb-2">
            {validationError}
          </p>
        )}
        <div className="flex items-center gap-2">
          <label htmlFor="shadow-chat-input" className="sr-only">
            Message SHADOW AI
          </label>
          <input
            id="shadow-chat-input"
            type="text"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (validationError) setValidationError('');
            }}
            placeholder={
              micMutedByPrivacy
                ? 'Microphone locked by privacy control — type or unlock...'
                : isListening
                  ? 'Listening to your voice...'
                  : 'Message SHADOW AI...'
            }
            className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#07070b] border border-white/15 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-red-500 transition-colors"
          />

          <button
            type="button"
            onClick={onToggleListening}
            disabled={isSending || micMutedByPrivacy}
            aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
            aria-pressed={isListening}
            className={`min-h-[44px] min-w-[44px] px-3 py-2.5 rounded-xl border text-sm font-medium transition-all shrink-0 flex items-center justify-center gap-1.5 ${
              isListening
                ? 'bg-red-600 border-red-400 text-white shadow-[0_0_16px_rgba(239,68,68,0.55)] animate-pulse'
                : 'bg-[#12121a] border-white/15 text-zinc-200 hover:border-red-500/70 hover:text-white disabled:opacity-50'
            }`}
          >
            {isListening ? (
              <MicOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Mic className="w-4 h-4 text-red-400" aria-hidden="true" />
            )}
          </button>

          <button
            type="submit"
            disabled={isSending}
            aria-label="Send message"
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">{isSending ? 'Thinking...' : 'Send'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
