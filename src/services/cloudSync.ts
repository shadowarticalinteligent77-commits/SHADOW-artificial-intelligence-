import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { ChatMessage, MemoryCategory } from '../core/memoryStore';
import {
  type SyncableMemory,
  type SyncableThread,
  type UserPreferencesRecord,
  mergeConversationRecords,
  mergeMemoryRecords,
  pickNewestPreferences,
} from '../core/syncProtocol';
import { localSqlite } from '../db/localSqlite';

export interface SyncReport {
  syncedAt: string;
  conversationsCount: number;
  messagesCount: number;
  memoriesCount: number;
}

export async function syncWithSupabase(
  client: SupabaseClient,
  user: User,
): Promise<SyncReport> {
  const now = new Date().toISOString();

  // 1. Push local profile / ensure profile row exists
  const localProfile = localSqlite.getProfile();
  const displayName =
    localProfile?.displayName ||
    (typeof user.user_metadata?.display_name === 'string'
      ? user.user_metadata.display_name
      : 'SHADOW Operator');

  const { error: profileErr } = await client.from('profiles').upsert(
    {
      id: user.id,
      email: user.email || localProfile?.email || '',
      display_name: displayName,
      target_device: localProfile?.targetDevice || 'Vivo Y29 5G',
      updated_at: localProfile?.updatedAt || now,
    },
    { onConflict: 'id' },
  );
  if (profileErr) throw profileErr;

  localSqlite.upsertProfile({
    id: user.id,
    email: user.email || '',
    displayName,
    targetDevice: localProfile?.targetDevice || 'Vivo Y29 5G',
    updatedAt: localProfile?.updatedAt || now,
    syncedAt: now,
  });

  // 2. Sync user_preferences
  const localPref = localSqlite.getPreferences();
  const { data: remotePrefRow, error: prefFetchErr } = await client
    .from('user_preferences')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle();

  if (prefFetchErr) throw prefFetchErr;

  const remotePref: UserPreferencesRecord | null = remotePrefRow
    ? {
        id: String(remotePrefRow.id),
        assistantName: String(remotePrefRow.assistant_name || 'SHADOW'),
        wakeWord: String(remotePrefRow.wake_word || 'Hey Shadow'),
        aiMode: (remotePrefRow.ai_mode as UserPreferencesRecord['aiMode']) || 'auto',
        cloudModel: String(remotePrefRow.cloud_model || 'gemini-4-hydrogen'),
        performanceProfile:
          (remotePrefRow.performance_profile as UserPreferencesRecord['performanceProfile']) ||
          'balanced',
        glowIntensity: Number(remotePrefRow.glow_intensity ?? 1.1),
        voiceSpeed: Number(remotePrefRow.voice_speed ?? 1.0),
        voicePitch: Number(remotePrefRow.voice_pitch ?? 0.9),
        updatedAt: String(remotePrefRow.updated_at || now),
        syncedAt: now,
      }
    : null;

  if (localPref) {
    const winningPref = pickNewestPreferences(localPref, remotePref);
    const { error: prefPushErr } = await client.from('user_preferences').upsert(
      {
        id: `pref-${user.id}`,
        user_id: user.id,
        assistant_name: winningPref.assistantName,
        wake_word: winningPref.wakeWord,
        ai_mode: winningPref.aiMode,
        cloud_model: winningPref.cloudModel,
        performance_profile: winningPref.performanceProfile,
        glow_intensity: winningPref.glowIntensity,
        voice_speed: winningPref.voiceSpeed,
        voice_pitch: winningPref.voicePitch,
        updated_at: winningPref.updatedAt,
      },
      { onConflict: 'user_id' },
    );
    if (prefPushErr) throw prefPushErr;
    localSqlite.savePreferences({ ...winningPref, syncedAt: now });
  } else if (remotePref) {
    localSqlite.savePreferences(remotePref);
  }

  // 3. Push local conversations & messages
  const localThreads = localSqlite.getThreads(true);
  if (localThreads.length > 0) {
    const convRows = localThreads.map((t) => ({
      id: t.id,
      user_id: user.id,
      title: t.title,
      created_at: t.createdAt,
      updated_at: t.updatedAt,
      is_deleted: Boolean(t.isDeleted),
    }));
    const { error: convPushErr } = await client
      .from('conversations')
      .upsert(convRows, { onConflict: 'id' });
    if (convPushErr) throw convPushErr;

    const msgRows = localThreads.flatMap((t) =>
      t.messages.map((m) => ({
        id: m.id,
        conversation_id: t.id,
        user_id: user.id,
        role: m.role,
        content: m.content,
        model_used: m.modelUsed ?? null,
        mode: m.mode ?? 'cloud',
        is_error: Boolean(m.isError),
        created_at: m.createdAt,
      })),
    );

    if (msgRows.length > 0) {
      const { error: msgPushErr } = await client
        .from('messages')
        .upsert(msgRows, { onConflict: 'id' });
      if (msgPushErr) throw msgPushErr;
    }
  }

  // 4. Pull remote conversations & messages and merge
  const { data: remoteConvRows, error: convPullErr } = await client
    .from('conversations')
    .select('*')
    .eq('user_id', user.id);
  if (convPullErr) throw convPullErr;

  const { data: remoteMsgRows, error: msgPullErr } = await client
    .from('messages')
    .select('*')
    .eq('user_id', user.id);
  if (msgPullErr) throw msgPullErr;

  const msgByConv = new Map<string, ChatMessage[]>();
  for (const r of remoteMsgRows || []) {
    const convId = String(r.conversation_id);
    const list = msgByConv.get(convId) || [];
    list.push({
      id: String(r.id),
      conversationId: convId,
      role: r.role as ChatMessage['role'],
      content: String(r.content),
      modelUsed: r.model_used ? String(r.model_used) : undefined,
      mode: (r.mode as ChatMessage['mode']) || 'cloud',
      isError: Boolean(r.is_error),
      createdAt: String(r.created_at),
      syncedAt: now,
    });
    msgByConv.set(convId, list);
  }

  const remoteThreads: SyncableThread[] = (remoteConvRows || []).map((c) => ({
    id: String(c.id),
    title: String(c.title),
    createdAt: String(c.created_at),
    updatedAt: String(c.updated_at),
    isDeleted: Boolean(c.is_deleted),
    syncedAt: now,
    messages: msgByConv.get(String(c.id)) || [],
  }));

  const mergedThreads = mergeConversationRecords(localThreads, remoteThreads);
  const activeThreadIds = new Set(mergedThreads.map((t) => t.id));
  for (const rt of remoteThreads) {
    if (rt.isDeleted && !activeThreadIds.has(rt.id)) {
      localSqlite.softDeleteThread(rt.id);
    }
  }
  for (const t of mergedThreads) {
    localSqlite.upsertThread({ ...t, syncedAt: now });
  }

  // 5. Push & pull memories
  const localMemories = localSqlite.getMemories(true);
  if (localMemories.length > 0) {
    const memRows = localMemories.map((m) => ({
      id: m.id,
      user_id: user.id,
      category: m.category,
      content: m.content,
      tags: m.tags,
      created_at: m.createdAt,
      updated_at: m.updatedAt,
      is_deleted: Boolean(m.isDeleted),
    }));
    const { error: memPushErr } = await client
      .from('memories')
      .upsert(memRows, { onConflict: 'id' });
    if (memPushErr) throw memPushErr;
  }

  const { data: remoteMemRows, error: memPullErr } = await client
    .from('memories')
    .select('*')
    .eq('user_id', user.id);
  if (memPullErr) throw memPullErr;

  const remoteMemories: SyncableMemory[] = (remoteMemRows || []).map((m) => ({
    id: String(m.id),
    category: m.category as MemoryCategory,
    content: String(m.content),
    tags: Array.isArray(m.tags) ? m.tags.map(String) : [],
    createdAt: String(m.created_at),
    updatedAt: String(m.updated_at),
    isDeleted: Boolean(m.is_deleted),
    syncedAt: now,
  }));

  const mergedMemories = mergeMemoryRecords(localMemories, remoteMemories);
  const activeMemoryIds = new Set(mergedMemories.map((m) => m.id));
  for (const rm of remoteMemories) {
    if (rm.isDeleted && !activeMemoryIds.has(rm.id)) {
      localSqlite.softDeleteMemory(rm.id);
    }
  }
  for (const mem of mergedMemories) {
    localSqlite.upsertMemory({ ...mem, syncedAt: now });
  }

  localSqlite.markSynced(now);
  await localSqlite.persistNow();

  return {
    syncedAt: now,
    conversationsCount: mergedThreads.length,
    messagesCount: mergedThreads.reduce((acc, t) => acc + t.messages.length, 0),
    memoriesCount: mergedMemories.length,
  };
}
