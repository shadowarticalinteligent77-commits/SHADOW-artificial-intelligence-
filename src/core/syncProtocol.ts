import type { PerformanceProfile } from './faceState';
import type { ChatMessage, ChatThread, MemoryItem } from './memoryStore';

export interface UserPreferencesRecord {
  id: string;
  assistantName: string;
  wakeWord: string;
  aiMode: 'auto' | 'cloud' | 'local';
  cloudModel: string;
  performanceProfile: PerformanceProfile;
  glowIntensity: number;
  voiceSpeed: number;
  voicePitch: number;
  updatedAt: string;
  syncedAt?: string | null;
}

export interface UserProfileRecord {
  id: string;
  email: string;
  displayName: string;
  targetDevice: string;
  updatedAt: string;
  syncedAt?: string | null;
}

export interface SyncableMemory extends MemoryItem {
  updatedAt: string;
  isDeleted?: boolean;
}

export interface SyncableThread extends ChatThread {
  createdAt: string;
  isDeleted?: boolean;
}

export interface SqliteDiagnostics {
  engine: string;
  ready: boolean;
  conversationsCount: number;
  messagesCount: number;
  memoriesCount: number;
  unsyncedCount: number;
}

export function mergeMemoryRecords(
  local: SyncableMemory[],
  remote: SyncableMemory[],
): SyncableMemory[] {
  const byId = new Map<string, SyncableMemory>();

  for (const item of local) {
    byId.set(item.id, item);
  }

  for (const rem of remote) {
    const existing = byId.get(rem.id);
    if (!existing) {
      byId.set(rem.id, rem);
      continue;
    }
    const existingTs = Date.parse(existing.updatedAt || existing.createdAt) || 0;
    const remTs = Date.parse(rem.updatedAt || rem.createdAt) || 0;
    if (remTs >= existingTs) {
      byId.set(rem.id, rem);
    }
  }

  return Array.from(byId.values())
    .filter((m) => !m.isDeleted)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function mergeMessagesChronologically(
  localMessages: ChatMessage[],
  remoteMessages: ChatMessage[],
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const msg of localMessages) {
    byId.set(msg.id, msg);
  }
  for (const msg of remoteMessages) {
    if (!byId.has(msg.id)) {
      byId.set(msg.id, msg);
    } else {
      const prev = byId.get(msg.id)!;
      byId.set(msg.id, { ...prev, ...msg, syncedAt: msg.syncedAt ?? prev.syncedAt });
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
}

export function mergeConversationRecords(
  local: SyncableThread[],
  remote: SyncableThread[],
): SyncableThread[] {
  const byId = new Map<string, SyncableThread>();

  for (const t of local) {
    byId.set(t.id, t);
  }

  for (const rem of remote) {
    const existing = byId.get(rem.id);
    if (!existing) {
      byId.set(rem.id, rem);
      continue;
    }
    const existingTs = Date.parse(existing.updatedAt) || 0;
    const remTs = Date.parse(rem.updatedAt) || 0;
    const newer = remTs >= existingTs ? rem : existing;
    byId.set(rem.id, {
      ...newer,
      messages: mergeMessagesChronologically(existing.messages, rem.messages),
    });
  }

  return Array.from(byId.values())
    .filter((t) => !t.isDeleted)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export function pickNewestPreferences(
  local: UserPreferencesRecord,
  remote: UserPreferencesRecord | null,
): UserPreferencesRecord {
  if (!remote) return local;
  const localTs = Date.parse(local.updatedAt) || 0;
  const remoteTs = Date.parse(remote.updatedAt) || 0;
  return remoteTs > localTs ? remote : local;
}
