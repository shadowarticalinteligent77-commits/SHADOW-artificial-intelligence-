import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquare, Mic, Database, Cpu, SlidersHorizontal, Plus } from 'lucide-react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { ShadowFaceCanvas } from './components/ShadowFaceCanvas';
import { ChatPanel } from './components/ChatPanel';
import { VoicePanel } from './components/VoicePanel';
import { MemoryPanel } from './components/MemoryPanel';
import { ModelsPanel } from './components/ModelsPanel';
import { SettingsPanel } from './components/SettingsPanel';
import type { FaceState, PerformanceProfile } from './core/faceState';
import {
  buildConversationPayload,
  extractSseEvents,
  sanitizeModelId,
} from './core/chatProtocol';
import { resolveApiUrl } from './core/apiConfig';
import {
  type ChatMessage,
  type ChatThread,
  type MemoryCategory,
  type MemoryItem,
  createMemoryItem,
  deriveThreadTitle,
} from './core/memoryStore';
import type { SqliteDiagnostics, UserPreferencesRecord } from './core/syncProtocol';
import { localSqlite } from './db/localSqlite';
import {
  loadSupabaseClient,
  signInWithSupabase,
  signOutFromSupabase,
  signUpWithSupabase,
} from './services/supabaseClient';
import { syncWithSupabase } from './services/cloudSync';
import { useShadowVoice } from './services/useShadowVoice';

type SectionId = 'chat' | 'voice' | 'memory' | 'models' | 'settings';

interface StoredSettings {
  performanceProfile: PerformanceProfile;
  glowIntensity: number;
  voiceSpeed: number;
  voicePitch: number;
  selectedCloudModelId: string;
}

const DEFAULT_SETTINGS: StoredSettings = {
  performanceProfile: 'balanced',
  glowIntensity: 1.1,
  voiceSpeed: 1.0,
  voicePitch: 0.9,
  selectedCloudModelId: 'gemini-4-hydrogen',
};

function makeInitialThread(): ChatThread {
  const now = new Date().toISOString();
  return {
    id: `thread-${Date.now()}`,
    title: 'Core Session',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

const NAV_ITEMS: Array<{ id: SectionId; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'Assistant', icon: MessageSquare },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'memory', label: 'Memory', icon: Database },
  { id: 'models', label: 'Models', icon: Cpu },
  { id: 'settings', label: 'Settings', icon: SlidersHorizontal },
];

const FACE_STATES: Array<{ value: FaceState; label: string }> = [
  { value: 'idle', label: 'Idle' },
  { value: 'listening', label: 'Listening' },
  { value: 'thinking', label: 'Thinking' },
  { value: 'speaking', label: 'Speaking' },
];

export default function App() {
  const [activeSection, setActiveSection] = useState<SectionId>('chat');
  const [faceState, setFaceState] = useState<FaceState>('idle');
  const [voiceLevel, setVoiceLevel] = useState<number>(0);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [cloudBrainReady, setCloudBrainReady] = useState<boolean | null>(null);
  const [serverHealthLabel, setServerHealthLabel] = useState<string>('Checking server...');

  const [settings, setSettings] = useState<StoredSettings>(DEFAULT_SETTINGS);
  const [threads, setThreads] = useState<ChatThread[]>(() => [makeInitialThread()]);
  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0].id);
  const [isSending, setIsSending] = useState(false);
  const [memories, setMemories] = useState<MemoryItem[]>([]);

  const [dbReady, setDbReady] = useState(false);
  const [sqliteDiagnostics, setSqliteDiagnostics] = useState<SqliteDiagnostics>(() =>
    localSqlite.getDiagnostics(),
  );

  // Ref for submitting recognized speech to the latest handleSendMessage closure
  const sendMessageRef = useRef<(text: string) => Promise<void>>(async () => {});

  const voice = useShadowVoice({
    voiceSpeed: settings.voiceSpeed,
    voicePitch: settings.voicePitch,
    onTranscriptFinalized: (transcript) => sendMessageRef.current(transcript),
    onFaceStateChange: setFaceState,
    onVoiceActivityChange: (level) => setVoiceLevel(level),
  });

  // Supabase Auth & Sync state
  const supabaseRef = useRef<SupabaseClient | null>(null);
  const authUserRef = useRef<User | null>(null);
  const [supabaseConfigured, setSupabaseConfigured] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  const reloadFromSqlite = useCallback(() => {
    const loadedThreads = localSqlite.getThreads();
    if (loadedThreads.length > 0) {
      // Prevent historical or cloud-synced messages from being auto-spoken on load
      voice.markMessagesAlreadyKnown(loadedThreads.flatMap((t) => t.messages));
      setThreads(loadedThreads);
      setActiveThreadId((prevId) =>
        loadedThreads.some((t) => t.id === prevId) ? prevId : loadedThreads[0].id,
      );
    } else {
      const initial = makeInitialThread();
      localSqlite.upsertThread({
        ...initial,
        createdAt: initial.createdAt || initial.updatedAt,
      });
      setThreads([initial]);
      setActiveThreadId(initial.id);
    }

    const loadedMemories = localSqlite.getMemories();
    setMemories(loadedMemories);

    const pref = localSqlite.getPreferences();
    if (pref) {
      setSettings({
        performanceProfile: pref.performanceProfile,
        glowIntensity: pref.glowIntensity,
        voiceSpeed: pref.voiceSpeed,
        voicePitch: pref.voicePitch,
        selectedCloudModelId: sanitizeModelId(pref.cloudModel),
      });
    }

    setSqliteDiagnostics(localSqlite.getDiagnostics());
  }, [voice.markMessagesAlreadyKnown]);

  const runCloudSync = useCallback(
    async (clientOverride?: SupabaseClient | null, userOverride?: User | null) => {
      const client = clientOverride ?? supabaseRef.current;
      const user = userOverride ?? authUserRef.current;
      if (!client || !user || !navigator.onLine || !localSqlite.isReady()) return;

      setIsSyncing(true);
      setSyncError(null);
      try {
        const report = await syncWithSupabase(client, user);
        setLastSyncedAt(report.syncedAt);
        reloadFromSqlite();
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Cloud sync failed.');
      } finally {
        setIsSyncing(false);
      }
    },
    [reloadFromSqlite],
  );

  const refreshHealth = useCallback(async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/health'));
      if (!res.ok) {
        setCloudBrainReady(false);
        setServerHealthLabel(`Express HTTP ${res.status}`);
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        phase?: number;
        geminiKeyPresent?: boolean;
        supabaseConfigured?: boolean;
      };
      const keyOk = Boolean(data.geminiKeyPresent);
      setCloudBrainReady(keyOk);
      setServerHealthLabel(
        `Express online (Phase ${data.phase ?? 4}) · Gemini key ${
          keyOk ? 'configured' : 'not set'
        } · Supabase ${data.supabaseConfigured ? 'configured' : 'not configured'}`,
      );
    } catch {
      setCloudBrainReady(false);
      setServerHealthLabel('Express server unreachable (offline)');
    }
  }, []);

  // Boot Local SQLite + Supabase Session + Health Check
  useEffect(() => {
    let active = true;
    let authUnsubscribe: (() => void) | null = null;

    (async () => {
      try {
        await localSqlite.init('/sql-wasm.wasm');
        if (!active) return;
        setDbReady(true);
        reloadFromSqlite();
      } catch (err) {
        console.error('SQLite init failed:', err);
      }

      const { client, config } = await loadSupabaseClient();
      if (!active) return;
      supabaseRef.current = client;
      setSupabaseConfigured(config.configured);

      if (client) {
        const { data } = await client.auth.getSession();
        if (!active) return;
        const currentUser = data.session?.user ?? null;
        authUserRef.current = currentUser;
        setAuthUser(currentUser);

        if (currentUser && navigator.onLine) {
          runCloudSync(client, currentUser);
        }

        const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
          const nextUser = session?.user ?? null;
          authUserRef.current = nextUser;
          setAuthUser(nextUser);
          if (nextUser && navigator.onLine) {
            runCloudSync(client, nextUser);
          }
        });
        authUnsubscribe = () => sub.subscription.unsubscribe();
      }
    })();

    refreshHealth();

    const onOnline = () => {
      setIsOnline(true);
      refreshHealth();
      runCloudSync();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      active = false;
      authUnsubscribe?.();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshHealth, reloadFromSqlite, runCloudSync]);

  const updateSettingsAndPersist = useCallback(
    (updater: (prev: StoredSettings) => StoredSettings) => {
      setSettings((prev) => {
        const next = updater(prev);
        if (dbReady) {
          const prefRecord: UserPreferencesRecord = {
            id: authUser ? `pref-${authUser.id}` : 'local-pref',
            assistantName: 'SHADOW',
            wakeWord: 'Hey Shadow',
            aiMode: 'auto',
            cloudModel: next.selectedCloudModelId,
            performanceProfile: next.performanceProfile,
            glowIntensity: next.glowIntensity,
            voiceSpeed: next.voiceSpeed,
            voicePitch: next.voicePitch,
            updatedAt: new Date().toISOString(),
            syncedAt: null,
          };
          localSqlite.savePreferences(prefRecord);
          setSqliteDiagnostics(localSqlite.getDiagnostics());
        }
        return next;
      });
    },
    [authUser, dbReady],
  );

  const handleCreateThread = () => {
    const now = new Date().toISOString();
    const newThread: ChatThread = {
      id: `thread-${Date.now()}`,
      title: 'New Session',
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    if (dbReady) {
      localSqlite.upsertThread({
        ...newThread,
        createdAt: now,
        syncedAt: null,
      });
      setSqliteDiagnostics(localSqlite.getDiagnostics());
    }
    setThreads((prev) => [newThread, ...prev]);
    setActiveThreadId(newThread.id);
    setActiveSection('chat');
  };

  const handleDeleteThread = (id: string) => {
    if (dbReady) {
      localSqlite.softDeleteThread(id);
    }
    setThreads((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (next.length === 0) {
        const fresh = makeInitialThread();
        if (dbReady) {
          localSqlite.upsertThread({
            ...fresh,
            createdAt: fresh.createdAt || fresh.updatedAt,
            syncedAt: null,
          });
        }
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (id === activeThreadId) {
        setActiveThreadId(next[0].id);
      }
      return next;
    });
    if (dbReady) {
      setSqliteDiagnostics(localSqlite.getDiagnostics());
    }
  };

  const handleSendMessage = async (text: string) => {
    const targetThreadId = activeThreadId;
    const currentThread = threads.find((t) => t.id === targetThreadId) ?? threads[0];
    const priorMessages = currentThread?.messages ?? [];

    const payload = buildConversationPayload(
      targetThreadId,
      priorMessages,
      text,
      settings.selectedCloudModelId,
      memories,
    );

    const nowIso = new Date().toISOString();
    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now()}`,
      conversationId: targetThreadId,
      role: 'user',
      content: text,
      createdAt: nowIso,
      mode: 'cloud',
    };

    const assistantMsgId = `msg-a-${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantMsgId,
      conversationId: targetThreadId,
      role: 'assistant',
      content: '',
      modelUsed: payload.model,
      mode: 'cloud',
      createdAt: nowIso,
    };

    const nextTitle =
      priorMessages.length === 0 ? deriveThreadTitle(text) : currentThread.title;

    if (dbReady) {
      localSqlite.upsertThread({
        id: targetThreadId,
        title: nextTitle,
        createdAt: currentThread.createdAt || nowIso,
        updatedAt: nowIso,
        messages: [userMsg],
        syncedAt: null,
      });
      setSqliteDiagnostics(localSqlite.getDiagnostics());
    }

    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== targetThreadId) return t;
        return {
          ...t,
          title: nextTitle,
          updatedAt: nowIso,
          messages: [...t.messages, userMsg, assistantPlaceholder],
        };
      }),
    );

    if (!isOnline) {
      const offlineErrMsg: ChatMessage = {
        ...assistantPlaceholder,
        role: 'system',
        mode: 'system',
        isError: true,
        modelUsed: undefined,
        content:
          'Device is offline and no local AI model is installed yet (local offline models arrive in Phase 5). Your message is saved in local SQLite.',
      };
      if (dbReady) {
        localSqlite.upsertMessage(targetThreadId, offlineErrMsg);
        await localSqlite.persistNow();
        setSqliteDiagnostics(localSqlite.getDiagnostics());
      }
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === assistantMsgId ? offlineErrMsg : m,
                ),
              }
            : t,
        ),
      );
      voice.onConversationTurnFailed();
      return;
    }

    setIsSending(true);
    setFaceState('thinking');

    let streamedText = '';
    let activeModel: string = payload.model;
    let streamError: string | null = null;

    try {
      const response = await fetch(resolveApiUrl('/api/chat/stream'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok || !response.body) {
        const errData = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Server error (HTTP ${response.status}).`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        sseBuffer += decoder.decode(value, { stream: true });
        const { events, remainder } = extractSseEvents(sseBuffer);
        sseBuffer = remainder;

        for (const ev of events) {
          if (ev.type === 'meta') {
            activeModel = ev.model;
          } else if (ev.type === 'delta') {
            if (!streamedText) {
              setFaceState('speaking');
            }
            streamedText += ev.text;
            const snapshot = streamedText;
            setThreads((prev) =>
              prev.map((t) =>
                t.id === targetThreadId
                  ? {
                      ...t,
                      updatedAt: new Date().toISOString(),
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId
                          ? { ...m, content: snapshot, modelUsed: activeModel }
                          : m,
                      ),
                    }
                  : t,
              ),
            );
          } else if (ev.type === 'error') {
            streamError = ev.error;
          }
        }
      }
    } catch (err) {
      streamError =
        err instanceof Error
          ? err.message
          : 'Failed to connect to SHADOW Express backend.';
    }

    const finalTimestamp = new Date().toISOString();
    let completedAssistantMsg: ChatMessage | null = null;
    if (streamError && !streamedText) {
      const errRecord: ChatMessage = {
        ...assistantPlaceholder,
        role: 'system',
        mode: 'system',
        isError: true,
        modelUsed: undefined,
        content: streamError || 'Unable to generate response.',
      };
      if (dbReady) {
        localSqlite.upsertMessage(targetThreadId, errRecord);
      }
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === assistantMsgId ? errRecord : m,
                ),
              }
            : t,
        ),
      );
    } else {
      const finalAssistantMsg: ChatMessage = {
        ...assistantPlaceholder,
        content: streamedText,
        modelUsed: activeModel,
        phaseNote: streamError ? `Stream interrupted: ${streamError}` : undefined,
      };
      completedAssistantMsg = !streamError ? finalAssistantMsg : null;
      if (dbReady) {
        localSqlite.upsertThread({
          id: targetThreadId,
          title: nextTitle,
          createdAt: currentThread.createdAt || nowIso,
          updatedAt: finalTimestamp,
          messages: [finalAssistantMsg],
          syncedAt: null,
        });
        await localSqlite.persistNow();
      }
      if (streamError && streamedText) {
        setThreads((prev) =>
          prev.map((t) =>
            t.id === targetThreadId
              ? {
                  ...t,
                  messages: t.messages.map((m) =>
                    m.id === assistantMsgId ? finalAssistantMsg : m,
                  ),
                }
              : t,
          ),
        );
      }
    }

    if (dbReady) {
      setSqliteDiagnostics(localSqlite.getDiagnostics());
      if (authUser && isOnline) {
        runCloudSync();
      }
    }

    setIsSending(false);
    setFaceState('idle');

    // Speak the completed AI response aloud once if Auto-Speak or Conversation Mode is active
    if (completedAssistantMsg) {
      voice.maybeAutoSpeak(completedAssistantMsg);
    } else {
      voice.onConversationTurnFailed();
    }
  };

  sendMessageRef.current = handleSendMessage;

  const handleAddMemory = (
    content: string,
    category: MemoryCategory,
    tags: string,
  ) => {
    const item = createMemoryItem(content, category, tags);
    if (!item) return;
    const withUpdated: MemoryItem = {
      ...item,
      updatedAt: item.createdAt,
      syncedAt: null,
    };
    if (dbReady) {
      localSqlite.upsertMemory({
        ...withUpdated,
        updatedAt: item.createdAt,
      });
      setSqliteDiagnostics(localSqlite.getDiagnostics());
    }
    setMemories((prev) => [withUpdated, ...prev]);
    if (authUser && isOnline) {
      runCloudSync();
    }
  };

  const handleDeleteMemory = (id: string) => {
    if (dbReady) {
      localSqlite.softDeleteMemory(id);
      setSqliteDiagnostics(localSqlite.getDiagnostics());
    }
    setMemories((prev) => prev.filter((item) => item.id !== id));
    if (authUser && isOnline) {
      runCloudSync();
    }
  };

  const handleSignIn = async (email: string, password: string) => {
    const client = supabaseRef.current;
    if (!client) throw new Error('Supabase is not configured.');
    const { user, session } = await signInWithSupabase(client, email, password);
    const activeUser = session?.user ?? user;
    authUserRef.current = activeUser;
    setAuthUser(activeUser);
    if (activeUser && navigator.onLine) {
      await runCloudSync(client, activeUser);
    }
  };

  const handleSignUp = async (
    email: string,
    password: string,
    displayName: string,
  ): Promise<string | null> => {
    const client = supabaseRef.current;
    if (!client) throw new Error('Supabase is not configured.');
    const res = await signUpWithSupabase(client, email, password, displayName);
    if (res.needsConfirmation || !res.session) {
      authUserRef.current = null;
      setAuthUser(null);
      return 'Account created. Check your email inbox to confirm your address, then sign in.';
    }
    const activeUser = res.session.user ?? res.user;
    authUserRef.current = activeUser;
    setAuthUser(activeUser);
    if (activeUser && navigator.onLine) {
      await runCloudSync(client, activeUser);
    }
    return null;
  };

  const handleSignOut = async () => {
    const client = supabaseRef.current;
    if (!client) return;
    await signOutFromSupabase(client);
    authUserRef.current = null;
    setAuthUser(null);
    setLastSyncedAt(null);
    setSyncError(null);
  };

  return (
    <div
      data-performance-mode={settings.performanceProfile}
      className="min-h-screen flex flex-col bg-[#050507] text-zinc-100"
    >
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 h-[52px] md:h-16 bg-[#07070b] border-b border-white/10 px-4 md:px-6 flex items-center justify-between gap-4 md:gap-8">
        <span className="font-display text-base md:text-lg font-bold tracking-wider text-zinc-100 whitespace-nowrap shrink-0">
          SHADOW <span className="text-red-500">AI</span>
        </span>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-6"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  active
                    ? 'text-zinc-100 border-red-500'
                    : 'text-zinc-400 border-transparent hover:text-zinc-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <span className="md:hidden text-xs text-zinc-400 whitespace-nowrap">
            {isOnline ? 'Online' : 'Offline'}
          </span>
          <button
            type="button"
            onClick={handleCreateThread}
            className="hidden md:inline-flex min-h-[38px] px-4 py-1.5 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Chat</span>
          </button>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 md:px-6 pt-4 pb-24 md:py-6">
        {activeSection === 'chat' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* 3D AI Face Stage */}
            <div className="lg:col-span-5 flex flex-col bg-[#0a0a0f] border border-white/10 rounded-2xl p-4">
              <div className="flex items-baseline justify-between gap-2 mb-3">
                <h1 className="font-display text-base font-semibold text-zinc-100">
                  SHADOW Core
                </h1>
                <span className="text-xs text-zinc-400 font-mono-tabular">
                  {dbReady ? 'SQLite' : 'Booting'} · {authUser ? 'Synced' : 'Local Only'} ·{' '}
                  {isOnline ? 'Online' : 'Offline'}
                </span>
              </div>

              <div className="h-[205px] sm:h-[280px] lg:h-[360px] w-full">
                <ShadowFaceCanvas
                  faceState={faceState}
                  glowIntensity={settings.glowIntensity}
                  performanceProfile={settings.performanceProfile}
                  voiceLevel={voiceLevel}
                />
              </div>

              {/* Face Animation State Controls */}
              <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-zinc-400">Core State</span>
                <div className="flex items-center gap-1 bg-[#07070b] p-1 rounded-lg border border-white/10">
                  {FACE_STATES.map((st) => {
                    const active = faceState === st.value;
                    return (
                      <button
                        key={st.value}
                        type="button"
                        onClick={() => setFaceState(st.value)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-red-700 text-white'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Chat Panel */}
            <div className="lg:col-span-7 flex flex-col">
              <ChatPanel
                threads={threads}
                activeThreadId={activeThreadId}
                onSelectThread={setActiveThreadId}
                onCreateThread={handleCreateThread}
                onDeleteThread={handleDeleteThread}
                onSendMessage={handleSendMessage}
                isSending={isSending}
                isOnline={isOnline}
                cloudBrainReady={cloudBrainReady}
                selectedCloudModelId={settings.selectedCloudModelId}
                faceState={faceState}
                isListening={voice.isListening}
                micStatus={voice.micStatus}
                micMessage={voice.micMessage}
                interimTranscript={voice.interimTranscript}
                voiceLanguage={voice.language}
                onVoiceLanguageChange={voice.setLanguage}
                onToggleListening={voice.toggleListening}
                autoSpeak={voice.autoSpeak}
                onAutoSpeakChange={voice.setAutoSpeak}
                ttsState={voice.ttsState}
                speakingMessageId={voice.speakingMessageId}
                onSpeakMessage={(text, messageId) => voice.speakText(text, messageId)}
                onPauseSpeech={voice.pauseSpeaking}
                onResumeSpeech={voice.resumeSpeaking}
                onStopSpeech={voice.stopSpeaking}
                conversationMode={voice.conversationMode}
                conversationState={voice.conversationState}
                onToggleConversation={voice.toggleConversationMode}
                onStopConversation={voice.stopConversation}
                micMutedByPrivacy={voice.micMutedByPrivacy}
                onMicMutedByPrivacyChange={voice.setMicMutedByPrivacy}
              />
            </div>
          </div>
        ) : (
          <div className="max-w-5xl mx-auto">
            {activeSection === 'voice' && (
              <VoicePanel
                isListening={voice.isListening}
                micStatus={voice.micStatus}
                micMessage={voice.micMessage}
                interimTranscript={voice.interimTranscript}
                lastRecognizedText={voice.lastRecognizedText}
                micSpectrum={voice.micSpectrum}
                speechRecognitionSupported={voice.speechRecognitionSupported}
                onToggleListening={voice.toggleListening}
                onSendRecognizedText={handleSendMessage}
                ttsState={voice.ttsState}
                ttsMessage={voice.ttsMessage}
                lastSpokenText={voice.lastSpokenText}
                speechSynthesisSupported={voice.speechSynthesisSupported}
                englishVoicesCount={voice.englishVoicesCount}
                hindiVoicesCount={voice.hindiVoicesCount}
                voiceLanguage={voice.language}
                onVoiceLanguageChange={voice.setLanguage}
                autoSpeak={voice.autoSpeak}
                onAutoSpeakChange={voice.setAutoSpeak}
                voiceVolume={voice.volume}
                onVoiceVolumeChange={voice.setVolume}
                voiceSpeed={settings.voiceSpeed}
                onVoiceSpeedChange={(val) =>
                  updateSettingsAndPersist((prev) => ({ ...prev, voiceSpeed: val }))
                }
                voicePitch={settings.voicePitch}
                onVoicePitchChange={(val) =>
                  updateSettingsAndPersist((prev) => ({ ...prev, voicePitch: val }))
                }
                onSpeakText={(text) => voice.speakText(text, null)}
                onPauseSpeech={voice.pauseSpeaking}
                onResumeSpeech={voice.resumeSpeaking}
                onStopSpeech={voice.stopSpeaking}
                conversationMode={voice.conversationMode}
                conversationState={voice.conversationState}
                silenceTimeoutMs={voice.silenceTimeoutMs}
                onSilenceTimeoutChange={voice.setSilenceTimeoutMs}
                onStartConversation={voice.startConversation}
                onStopConversation={voice.stopConversation}
                micMutedByPrivacy={voice.micMutedByPrivacy}
                onMicMutedByPrivacyChange={voice.setMicMutedByPrivacy}
                nativeWakeStatus={voice.nativeWakeStatus}
                onToggleNativeWakeWord={voice.onToggleNativeWakeWord}
              />
            )}
            {activeSection === 'memory' && (
              <MemoryPanel
                memories={memories}
                onAddMemory={handleAddMemory}
                onDeleteMemory={handleDeleteMemory}
              />
            )}
            {activeSection === 'models' && (
              <ModelsPanel
                selectedCloudModelId={settings.selectedCloudModelId}
                onSelectCloudModel={(id) =>
                  updateSettingsAndPersist((prev) => ({
                    ...prev,
                    selectedCloudModelId: sanitizeModelId(id),
                  }))
                }
              />
            )}
            {activeSection === 'settings' && (
              <SettingsPanel
                performanceProfile={settings.performanceProfile}
                onPerformanceProfileChange={(profile) =>
                  updateSettingsAndPersist((prev) => ({
                    ...prev,
                    performanceProfile: profile,
                  }))
                }
                glowIntensity={settings.glowIntensity}
                onGlowIntensityChange={(val) =>
                  updateSettingsAndPersist((prev) => ({ ...prev, glowIntensity: val }))
                }
                voiceSpeed={settings.voiceSpeed}
                onVoiceSpeedChange={(val) =>
                  updateSettingsAndPersist((prev) => ({ ...prev, voiceSpeed: val }))
                }
                voicePitch={settings.voicePitch}
                onVoicePitchChange={(val) =>
                  updateSettingsAndPersist((prev) => ({ ...prev, voicePitch: val }))
                }
                voiceVolume={voice.volume}
                onVoiceVolumeChange={voice.setVolume}
                serverHealthLabel={serverHealthLabel}
                onRefreshHealth={refreshHealth}
                sqliteDiagnostics={sqliteDiagnostics}
                supabaseConfigured={supabaseConfigured}
                user={authUser}
                isOnline={isOnline}
                isSyncing={isSyncing}
                lastSyncedAt={lastSyncedAt}
                syncError={syncError}
                onSignIn={handleSignIn}
                onSignUp={handleSignUp}
                onSignOut={handleSignOut}
                onSyncNow={() => runCloudSync()}
              />
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Thumb Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[60px] pb-safe bg-[#07070b] border-t border-white/15 grid grid-cols-5 items-center"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveSection(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-red-500' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span className="text-[10px] font-medium whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
