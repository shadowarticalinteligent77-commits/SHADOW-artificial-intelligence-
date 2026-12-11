import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type { PerformanceProfile } from '../core/faceState';
import type {
  ChatMessage,
  ChatThread,
  MemoryCategory,
  MemoryItem,
} from '../core/memoryStore';
import {
  type SqliteDiagnostics,
  type SyncableMemory,
  type SyncableThread,
  type UserPreferencesRecord,
  type UserProfileRecord,
} from '../core/syncProtocol';

const IDB_DB_NAME = 'shadow_ai_sqlite_store';
const IDB_STORE_NAME = 'sqlite_binary';
const IDB_KEY = 'shadow_ai_v1';

const LEGACY_THREADS_KEY = 'shadow_ai_threads_v1';
const LEGACY_MEMORIES_KEY = 'shadow_ai_memories_v1';
const LEGACY_SETTINGS_KEY = 'shadow_ai_settings_v1';

export const SQLITE_SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  email TEXT,
  display_name TEXT NOT NULL DEFAULT 'SHADOW Operator',
  target_device TEXT NOT NULL DEFAULT 'Vivo Y29 5G',
  updated_at TEXT NOT NULL,
  synced_at TEXT
);

CREATE TABLE IF NOT EXISTS user_preferences (
  id TEXT PRIMARY KEY,
  assistant_name TEXT NOT NULL DEFAULT 'SHADOW',
  wake_word TEXT NOT NULL DEFAULT 'Hey Shadow',
  ai_mode TEXT NOT NULL DEFAULT 'auto',
  cloud_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  performance_profile TEXT NOT NULL DEFAULT 'balanced',
  glow_intensity REAL NOT NULL DEFAULT 1.1,
  voice_speed REAL NOT NULL DEFAULT 1.0,
  voice_pitch REAL NOT NULL DEFAULT 0.9,
  updated_at TEXT NOT NULL,
  synced_at TEXT
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  model_used TEXT,
  mode TEXT NOT NULL DEFAULT 'cloud',
  is_error INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  synced_at TEXT,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  content TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT
);
`;

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(IDB_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.createObjectStore(IDB_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function loadBinaryFromIdb(): Promise<Uint8Array | null> {
  const idb = await openIdb();
  if (!idb) return null;
  return new Promise((resolve) => {
    const tx = idb.transaction(IDB_STORE_NAME, 'readonly');
    const store = tx.objectStore(IDB_STORE_NAME);
    const req = store.get(IDB_KEY);
    req.onsuccess = () => {
      resolve(req.result instanceof Uint8Array ? req.result : null);
    };
    req.onerror = () => resolve(null);
  });
}

async function saveBinaryToIdb(bytes: Uint8Array): Promise<void> {
  const idb = await openIdb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    const tx = idb.transaction(IDB_STORE_NAME, 'readwrite');
    const store = tx.objectStore(IDB_STORE_NAME);
    store.put(bytes, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

class LocalSqliteStore {
  private sqlModule: SqlJsStatic | null = null;
  private db: Database | null = null;
  private initPromise: Promise<void> | null = null;
  private persistQueue: Promise<void> = Promise.resolve();

  async init(wasmLocatePath = '/sql-wasm.wasm'): Promise<void> {
    if (this.db) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      this.sqlModule = await initSqlJs({
        locateFile: () => wasmLocatePath,
      });

      const savedBytes = await loadBinaryFromIdb();
      this.db = savedBytes
        ? new this.sqlModule.Database(savedBytes)
        : new this.sqlModule.Database();

      this.db.run(SQLITE_SCHEMA_SQL);

      if (!savedBytes) {
        this.migrateLegacyLocalStorage();
      }
      await this.persistNow();
    })();

    return this.initPromise;
  }

  isReady(): boolean {
    return Boolean(this.db);
  }

  private getDb(): Database {
    if (!this.db) {
      throw new Error('Local SQLite database has not been initialized yet.');
    }
    return this.db;
  }

  private schedulePersist(): void {
    if (typeof window === 'undefined') return;
    this.persistQueue = this.persistQueue
      .then(() => this.persistNow())
      .catch(() => undefined);
  }

  async persistNow(): Promise<void> {
    if (!this.db) return;
    const bytes = this.db.export();
    await saveBinaryToIdb(bytes);
  }

  private migrateLegacyLocalStorage(): void {
    if (typeof localStorage === 'undefined' || !this.db) return;
    const now = new Date().toISOString();

    try {
      const rawSettings = localStorage.getItem(LEGACY_SETTINGS_KEY);
      if (rawSettings) {
        const s = JSON.parse(rawSettings) as Partial<{
          performanceProfile: PerformanceProfile;
          glowIntensity: number;
          voiceSpeed: number;
          voicePitch: number;
          selectedCloudModelId: string;
        }>;
        this.savePreferences({
          id: 'local-pref',
          assistantName: 'SHADOW',
          wakeWord: 'Hey Shadow',
          aiMode: 'auto',
          cloudModel: s.selectedCloudModelId || 'gemini-4-hydrogen',
          performanceProfile: s.performanceProfile || 'balanced',
          glowIntensity: s.glowIntensity ?? 1.1,
          voiceSpeed: s.voiceSpeed ?? 1.0,
          voicePitch: s.voicePitch ?? 0.9,
          updatedAt: now,
          syncedAt: null,
        });
      }
    } catch {
      // Ignore malformed legacy settings
    }

    try {
      const rawThreads = localStorage.getItem(LEGACY_THREADS_KEY);
      if (rawThreads) {
        const threads = JSON.parse(rawThreads) as ChatThread[];
        for (const t of threads) {
          this.upsertThread({
            id: t.id,
            title: t.title || 'Core Session',
            createdAt: t.createdAt || t.updatedAt || now,
            updatedAt: t.updatedAt || now,
            messages: t.messages || [],
            syncedAt: null,
          });
        }
      }
    } catch {
      // Ignore malformed legacy threads
    }

    try {
      const rawMemories = localStorage.getItem(LEGACY_MEMORIES_KEY);
      if (rawMemories) {
        const mems = JSON.parse(rawMemories) as MemoryItem[];
        for (const m of mems) {
          this.upsertMemory({
            ...m,
            updatedAt: m.updatedAt || m.createdAt || now,
            syncedAt: null,
          });
        }
      }
    } catch {
      // Ignore malformed legacy memories
    }
  }

  getThreads(includeDeleted = false): SyncableThread[] {
    const db = this.getDb();
    const convStmt = db.prepare(
      includeDeleted
        ? 'SELECT id, title, created_at, updated_at, is_deleted, synced_at FROM conversations ORDER BY updated_at DESC'
        : 'SELECT id, title, created_at, updated_at, is_deleted, synced_at FROM conversations WHERE is_deleted = 0 ORDER BY updated_at DESC',
    );

    const threads: SyncableThread[] = [];
    while (convStmt.step()) {
      const row = convStmt.getAsObject() as Record<string, unknown>;
      const convId = String(row.id);

      const msgStmt = db.prepare(
        'SELECT id, conversation_id, role, content, model_used, mode, is_error, created_at, synced_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC',
      );
      msgStmt.bind([convId]);

      const messages: ChatMessage[] = [];
      while (msgStmt.step()) {
        const m = msgStmt.getAsObject() as Record<string, unknown>;
        messages.push({
          id: String(m.id),
          conversationId: String(m.conversation_id),
          role: m.role as ChatMessage['role'],
          content: String(m.content),
          modelUsed: m.model_used ? String(m.model_used) : undefined,
          mode: (m.mode as ChatMessage['mode']) || 'cloud',
          isError: Boolean(m.is_error),
          createdAt: String(m.created_at),
          syncedAt: m.synced_at ? String(m.synced_at) : null,
        });
      }
      msgStmt.free();

      threads.push({
        id: convId,
        title: String(row.title),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        isDeleted: Boolean(row.is_deleted),
        syncedAt: row.synced_at ? String(row.synced_at) : null,
        messages,
      });
    }
    convStmt.free();
    return threads;
  }

  upsertThread(thread: SyncableThread): void {
    const db = this.getDb();
    db.run(
      `INSERT INTO conversations (id, title, created_at, updated_at, is_deleted, synced_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         updated_at = excluded.updated_at,
         is_deleted = excluded.is_deleted,
         synced_at = excluded.synced_at`,
      [
        thread.id,
        thread.title,
        thread.createdAt || thread.updatedAt,
        thread.updatedAt,
        thread.isDeleted ? 1 : 0,
        thread.syncedAt ?? null,
      ],
    );

    for (const msg of thread.messages) {
      this.upsertMessage(thread.id, msg, false);
    }
    this.schedulePersist();
  }

  upsertMessage(conversationId: string, msg: ChatMessage, persist = true): void {
    const db = this.getDb();
    db.run(
      `INSERT INTO messages (id, conversation_id, role, content, model_used, mode, is_error, created_at, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         content = excluded.content,
         role = excluded.role,
         model_used = excluded.model_used,
         mode = excluded.mode,
         is_error = excluded.is_error,
         synced_at = excluded.synced_at`,
      [
        msg.id,
        conversationId,
        msg.role,
        msg.content,
        msg.modelUsed ?? null,
        msg.mode ?? 'cloud',
        msg.isError ? 1 : 0,
        msg.createdAt,
        msg.syncedAt ?? null,
      ],
    );
    if (persist) this.schedulePersist();
  }

  softDeleteThread(threadId: string): void {
    const db = this.getDb();
    const now = new Date().toISOString();
    db.run(
      'UPDATE conversations SET is_deleted = 1, updated_at = ?, synced_at = NULL WHERE id = ?',
      [now, threadId],
    );
    this.schedulePersist();
  }

  getMemories(includeDeleted = false): SyncableMemory[] {
    const db = this.getDb();
    const stmt = db.prepare(
      includeDeleted
        ? 'SELECT id, category, content, tags_json, created_at, updated_at, is_deleted, synced_at FROM memories ORDER BY created_at DESC'
        : 'SELECT id, category, content, tags_json, created_at, updated_at, is_deleted, synced_at FROM memories WHERE is_deleted = 0 ORDER BY created_at DESC',
    );
    const results: SyncableMemory[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject() as Record<string, unknown>;
      let tags: string[] = [];
      try {
        tags = JSON.parse(String(row.tags_json || '[]')) as string[];
      } catch {
        tags = [];
      }
      results.push({
        id: String(row.id),
        category: row.category as MemoryCategory,
        content: String(row.content),
        tags,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        isDeleted: Boolean(row.is_deleted),
        syncedAt: row.synced_at ? String(row.synced_at) : null,
      });
    }
    stmt.free();
    return results;
  }

  upsertMemory(item: SyncableMemory): void {
    const db = this.getDb();
    db.run(
      `INSERT INTO memories (id, category, content, tags_json, created_at, updated_at, is_deleted, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         category = excluded.category,
         content = excluded.content,
         tags_json = excluded.tags_json,
         updated_at = excluded.updated_at,
         is_deleted = excluded.is_deleted,
         synced_at = excluded.synced_at`,
      [
        item.id,
        item.category,
        item.content,
        JSON.stringify(item.tags || []),
        item.createdAt,
        item.updatedAt || item.createdAt,
        item.isDeleted ? 1 : 0,
        item.syncedAt ?? null,
      ],
    );
    this.schedulePersist();
  }

  softDeleteMemory(id: string): void {
    const db = this.getDb();
    const now = new Date().toISOString();
    db.run(
      'UPDATE memories SET is_deleted = 1, updated_at = ?, synced_at = NULL WHERE id = ?',
      [now, id],
    );
    this.schedulePersist();
  }

  getPreferences(): UserPreferencesRecord | null {
    const db = this.getDb();
    const stmt = db.prepare(
      'SELECT id, assistant_name, wake_word, ai_mode, cloud_model, performance_profile, glow_intensity, voice_speed, voice_pitch, updated_at, synced_at FROM user_preferences LIMIT 1',
    );
    let pref: UserPreferencesRecord | null = null;
    if (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      pref = {
        id: String(r.id),
        assistantName: String(r.assistant_name),
        wakeWord: String(r.wake_word),
        aiMode: (r.ai_mode as UserPreferencesRecord['aiMode']) || 'auto',
        cloudModel: String(r.cloud_model),
        performanceProfile: (r.performance_profile as PerformanceProfile) || 'balanced',
        glowIntensity: Number(r.glow_intensity),
        voiceSpeed: Number(r.voice_speed),
        voicePitch: Number(r.voice_pitch),
        updatedAt: String(r.updated_at),
        syncedAt: r.synced_at ? String(r.synced_at) : null,
      };
    }
    stmt.free();
    return pref;
  }

  savePreferences(pref: UserPreferencesRecord): void {
    const db = this.getDb();
    db.run(
      `INSERT INTO user_preferences (id, assistant_name, wake_word, ai_mode, cloud_model, performance_profile, glow_intensity, voice_speed, voice_pitch, updated_at, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         assistant_name = excluded.assistant_name,
         wake_word = excluded.wake_word,
         ai_mode = excluded.ai_mode,
         cloud_model = excluded.cloud_model,
         performance_profile = excluded.performance_profile,
         glow_intensity = excluded.glow_intensity,
         voice_speed = excluded.voice_speed,
         voice_pitch = excluded.voice_pitch,
         updated_at = excluded.updated_at,
         synced_at = excluded.synced_at`,
      [
        pref.id,
        pref.assistantName,
        pref.wakeWord,
        pref.aiMode,
        pref.cloudModel,
        pref.performanceProfile,
        pref.glowIntensity,
        pref.voiceSpeed,
        pref.voicePitch,
        pref.updatedAt,
        pref.syncedAt ?? null,
      ],
    );
    this.schedulePersist();
  }

  getProfile(): UserProfileRecord | null {
    const db = this.getDb();
    const stmt = db.prepare(
      'SELECT id, email, display_name, target_device, updated_at, synced_at FROM profiles LIMIT 1',
    );
    let profile: UserProfileRecord | null = null;
    if (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      profile = {
        id: String(r.id),
        email: String(r.email || ''),
        displayName: String(r.display_name || 'SHADOW Operator'),
        targetDevice: String(r.target_device || 'Vivo Y29 5G'),
        updatedAt: String(r.updated_at),
        syncedAt: r.synced_at ? String(r.synced_at) : null,
      };
    }
    stmt.free();
    return profile;
  }

  upsertProfile(profile: UserProfileRecord): void {
    const db = this.getDb();
    db.run(
      `INSERT INTO profiles (id, email, display_name, target_device, updated_at, synced_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         email = excluded.email,
         display_name = excluded.display_name,
         target_device = excluded.target_device,
         updated_at = excluded.updated_at,
         synced_at = excluded.synced_at`,
      [
        profile.id,
        profile.email,
        profile.displayName,
        profile.targetDevice,
        profile.updatedAt,
        profile.syncedAt ?? null,
      ],
    );
    this.schedulePersist();
  }

  markSynced(syncedAt: string): void {
    const db = this.getDb();
    db.run('UPDATE profiles SET synced_at = ? WHERE synced_at IS NULL', [syncedAt]);
    db.run('UPDATE user_preferences SET synced_at = ? WHERE synced_at IS NULL', [syncedAt]);
    db.run('UPDATE conversations SET synced_at = ? WHERE synced_at IS NULL', [syncedAt]);
    db.run('UPDATE messages SET synced_at = ? WHERE synced_at IS NULL', [syncedAt]);
    db.run('UPDATE memories SET synced_at = ? WHERE synced_at IS NULL', [syncedAt]);
    this.schedulePersist();
  }

  getDiagnostics(): SqliteDiagnostics {
    if (!this.db) {
      return {
        engine: 'SQLite 3 (initializing...)',
        ready: false,
        conversationsCount: 0,
        messagesCount: 0,
        memoriesCount: 0,
        unsyncedCount: 0,
      };
    }

    const countQuery = (sql: string) => {
      const stmt = this.db!.prepare(sql);
      let count = 0;
      if (stmt.step()) {
        count = Number(stmt.get()[0] || 0);
      }
      stmt.free();
      return count;
    };

    const conversationsCount = countQuery('SELECT COUNT(*) FROM conversations WHERE is_deleted = 0');
    const messagesCount = countQuery('SELECT COUNT(*) FROM messages');
    const memoriesCount = countQuery('SELECT COUNT(*) FROM memories WHERE is_deleted = 0');
    const unsyncedCount =
      countQuery('SELECT COUNT(*) FROM conversations WHERE synced_at IS NULL') +
      countQuery('SELECT COUNT(*) FROM messages WHERE synced_at IS NULL') +
      countQuery('SELECT COUNT(*) FROM memories WHERE synced_at IS NULL') +
      countQuery('SELECT COUNT(*) FROM user_preferences WHERE synced_at IS NULL');

    return {
      engine: 'SQLite 3 (sql.js + IndexedDB)',
      ready: true,
      conversationsCount,
      messagesCount,
      memoriesCount,
      unsyncedCount,
    };
  }
}

export const localSqlite = new LocalSqliteStore();
