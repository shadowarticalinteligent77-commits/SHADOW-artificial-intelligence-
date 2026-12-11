import test from 'node:test';
import assert from 'node:assert/strict';
import { getFaceAnimationTargets, getRenderBudget } from './faceState';
import { evaluateModelRamFit, LOCAL_MODEL_CATALOG } from './ramBudget';
import {
  createMemoryItem,
  deleteMemoryById,
  deriveThreadTitle,
  filterMemories,
} from './memoryStore';

test('getFaceAnimationTargets adapts speed and jaw motion per AI state', () => {
  const idle = getFaceAnimationTargets('idle', 1);
  const thinking = getFaceAnimationTargets('thinking', 1);
  const speaking = getFaceAnimationTargets('speaking', 1);

  assert.ok(thinking.ringSpeed > idle.ringSpeed);
  assert.ok(speaking.jawAmplitude > idle.jawAmplitude);
  assert.equal(idle.jawAmplitude, 0);
});

test('getRenderBudget enforces software WebGL and Vivo battery caps', () => {
  const sw = getRenderBudget('balanced', true, 3);
  assert.equal(sw.pixelRatio, 1);
  assert.equal(sw.enableShadows, false);
  assert.equal(sw.minFrameIntervalMs, 80);

  const battery = getRenderBudget('battery', false, 3);
  assert.equal(battery.targetFps, 30);
  assert.equal(battery.pixelRatio, 1.25);

  const reduced = getRenderBudget('reduced', false, 2);
  assert.equal(reduced.animateContinuous, false);
});

test('evaluateModelRamFit protects 6GB Vivo Y29 5G from oversized models', () => {
  const small = evaluateModelRamFit(1200);
  const medium = evaluateModelRamFit(2350);
  const huge = evaluateModelRamFit(5600);

  assert.equal(small.fit, 'safe');
  assert.equal(medium.fit, 'tight');
  assert.equal(huge.fit, 'unsafe');
  assert.ok(LOCAL_MODEL_CATALOG.some((m) => m.id === 'llama-3.2-1b-q4'));
});

test('memoryStore supports creating, searching, filtering, and deleting memories', () => {
  const item1 = createMemoryItem('Prefer dark crimson UI', 'preference', 'ui, theme, Red');
  const item2 = createMemoryItem('Vivo Y29 5G has 6GB RAM', 'fact', 'device, hardware');

  assert.ok(item1 && item2);
  assert.deepEqual(item1.tags, ['ui', 'theme', 'red']);

  const all = [item1, item2];
  assert.equal(filterMemories(all, 'crimson', 'all').length, 1);
  assert.equal(filterMemories(all, 'hardware', 'fact').length, 1);
  assert.equal(filterMemories(all, 'hardware', 'preference').length, 0);

  const afterDelete = deleteMemoryById(all, item1.id);
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].id, item2.id);

  assert.equal(deriveThreadTitle('   '), 'New Session');
  assert.equal(deriveThreadTitle('Hello Shadow').length, 12);
});

import {
  buildConversationPayload,
  extractSseEvents,
  sanitizeModelId,
} from './chatProtocol';

test('chatProtocol sanitizes models, builds multi-turn history, and parses SSE frames', () => {
  assert.equal(sanitizeModelId('gemini-4-hydrogen'), 'gemini-4-hydrogen');
  assert.equal(sanitizeModelId('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(sanitizeModelId('deprecated-model'), 'gemini-4-hydrogen');

  const payload = buildConversationPayload(
    'thread-1',
    [
      { id: '1', role: 'user', content: 'Hi Shadow', createdAt: '2026-01-01T00:00:00Z' },
      { id: '2', role: 'assistant', content: 'Online and ready.', createdAt: '2026-01-01T00:00:01Z' },
      { id: '3', role: 'system', content: 'Error notice', isError: true, createdAt: '2026-01-01T00:00:02Z' },
    ],
    'What is my target phone?',
    'gemini-3.5-flash-lite',
    [{ id: 'm1', category: 'fact', content: 'Vivo Y29 5G', tags: [], createdAt: '2026-01-01T00:00:00Z' }],
  );

  assert.equal(payload.model, 'gemini-3.5-flash-lite');
  assert.equal(payload.history.length, 2);
  assert.equal(payload.history[1].role, 'model');
  assert.deepEqual(payload.memoryContext, ['[fact] Vivo Y29 5G']);

  const parsed = extractSseEvents(
    'data: {"type":"delta","text":"Hello"}\n\ndata: {"type":"done","model":"gemini-4-hydrogen"}\n\ndata: {"type":"delta"',
  );
  assert.equal(parsed.events.length, 2);
  assert.equal(parsed.events[0].type, 'delta');
  assert.ok(parsed.remainder.includes('delta'));
});

import initSqlJs from 'sql.js';
import {
  mergeConversationRecords,
  mergeMemoryRecords,
  pickNewestPreferences,
} from './syncProtocol';
import { SQLITE_SCHEMA_SQL } from '../db/localSqlite';

test('syncProtocol merges local offline and remote Supabase records without losing edits', () => {
  const mergedMem = mergeMemoryRecords(
    [
      {
        id: 'm1',
        category: 'fact',
        content: 'Old local value',
        tags: ['phone'],
        createdAt: '2026-12-10T08:00:00Z',
        updatedAt: '2026-12-10T08:00:00Z',
      },
      {
        id: 'm2',
        category: 'preference',
        content: 'Offline added fact',
        tags: [],
        createdAt: '2026-12-10T09:00:00Z',
        updatedAt: '2026-12-10T09:00:00Z',
      },
    ],
    [
      {
        id: 'm1',
        category: 'fact',
        content: 'Updated cloud value',
        tags: ['phone'],
        createdAt: '2026-12-10T08:00:00Z',
        updatedAt: '2026-12-10T10:00:00Z',
      },
    ],
  );

  assert.equal(mergedMem.length, 2);
  assert.equal(mergedMem.find((m) => m.id === 'm1')?.content, 'Updated cloud value');

  const mergedThreads = mergeConversationRecords(
    [
      {
        id: 'c1',
        title: 'Session 1',
        createdAt: '2026-12-10T08:00:00Z',
        updatedAt: '2026-12-10T09:00:00Z',
        messages: [
          { id: 'msg1', role: 'user', content: 'Hi', createdAt: '2026-12-10T08:00:00Z' },
        ],
      },
    ],
    [
      {
        id: 'c1',
        title: 'Session 1',
        createdAt: '2026-12-10T08:00:00Z',
        updatedAt: '2026-12-10T09:05:00Z',
        messages: [
          { id: 'msg2', role: 'assistant', content: 'Hello', createdAt: '2026-12-10T08:00:05Z' },
        ],
      },
    ],
  );

  assert.equal(mergedThreads[0].messages.length, 2);
  assert.equal(mergedThreads[0].messages[1].id, 'msg2');

  const pref = pickNewestPreferences(
    {
      id: 'p1',
      assistantName: 'SHADOW',
      wakeWord: 'Hey Shadow',
      aiMode: 'auto',
      cloudModel: 'gemini-4-hydrogen',
      performanceProfile: 'balanced',
      glowIntensity: 1.1,
      voiceSpeed: 1.0,
      voicePitch: 0.9,
      updatedAt: '2026-12-10T08:00:00Z',
    },
    null,
  );
  assert.equal(pref.cloudModel, 'gemini-4-hydrogen');
});

test('SQLite schema executes cleanly and enforces foreign-key message cascades', async () => {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run(SQLITE_SCHEMA_SQL);

  db.run(
    'INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)',
    ['conv-1', 'Test Thread', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'],
  );
  db.run(
    'INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)',
    ['msg-1', 'conv-1', 'user', 'Persist me', '2026-12-10T00:00:01Z'],
  );

  const countBefore = db.exec('SELECT COUNT(*) FROM messages')[0].values[0][0];
  assert.equal(countBefore, 1);

  db.run('DELETE FROM conversations WHERE id = ?', ['conv-1']);
  const countAfter = db.exec('SELECT COUNT(*) FROM messages')[0].values[0][0];
  assert.equal(countAfter, 0);
  db.close();
});

import {
  cleanTextForSpeech,
  detectTextLanguage,
  mapSpeechRecognitionError,
  pickBestVoice,
  shouldAutoSpeakMessage,
  splitTextIntoSpeechChunks,
} from './voicePipeline';

test('voicePipeline detects Hindi vs English and selects matching speech synthesis voices', () => {
  assert.equal(detectTextLanguage('Hello SHADOW, system status?'), 'en-IN');
  assert.equal(detectTextLanguage('नमस्ते शैडो, मौसम कैसा है?'), 'hi-IN');

  const voices = [
    { name: 'English US', lang: 'en-US', localService: true },
    { name: 'Google हिन्दी', lang: 'hi-IN', localService: false },
    { name: 'English India', lang: 'en-IN', localService: true },
  ];

  assert.equal(pickBestVoice(voices, 'auto', 'नमस्ते दोस्त')?.lang, 'hi-IN');
  assert.equal(pickBestVoice(voices, 'auto', 'Systems nominal')?.lang, 'en-IN');
  assert.equal(pickBestVoice(voices, 'hi-IN', 'Hello')?.lang, 'hi-IN');
});

test('voicePipeline cleans markdown, splits chunks safely, and prevents duplicate auto-speech', () => {
  assert.equal(cleanTextForSpeech('**Confirmed**, check `server.ts` # Status'), 'Confirmed, check server.ts # Status');

  const longText =
    'First sentence explains the status clearly. Second sentence gives Vivo Y29 optimization telemetry. Third sentence wraps up cleanly.';
  const chunks = splitTextIntoSpeechChunks(longText, 90);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length <= 95));

  const spoken = new Set<string>(['msg-old']);
  assert.equal(
    shouldAutoSpeakMessage(
      { id: 'msg-old', role: 'assistant', content: 'Already spoken', isError: false },
      true,
      spoken,
    ),
    false,
  );
  assert.equal(
    shouldAutoSpeakMessage(
      { id: 'msg-new', role: 'assistant', content: 'Fresh response', isError: false },
      true,
      spoken,
    ),
    true,
  );
  assert.equal(
    shouldAutoSpeakMessage(
      { id: 'msg-err', role: 'assistant', content: 'Error happened', isError: true },
      true,
      spoken,
    ),
    false,
  );
  assert.equal(
    shouldAutoSpeakMessage(
      { id: 'msg-user', role: 'user', content: 'Hi', isError: false },
      true,
      spoken,
    ),
    false,
  );

  const denied = mapSpeechRecognitionError('not-allowed');
  assert.equal(denied.status, 'denied');
});

import {
  SILENCE_TIMEOUT_OPTIONS_MS,
  SPEAKER_TO_MIC_COOLDOWN_MS,
} from './voicePipeline';
import {
  ANDROID_VOICE_PERMISSIONS,
  VIVO_Y29_BATTERY_GUIDANCE,
  WAKE_WORD_ENGINE_COMPARISON,
  evaluateWakeWordTrigger,
} from './wakeWordArchitecture';

test('Part C conversation safety constants enforce speaker cooldown and valid silence timeouts', () => {
  assert.ok(SPEAKER_TO_MIC_COOLDOWN_MS >= 300);
  assert.deepEqual([...SILENCE_TIMEOUT_OPTIONS_MS], [5000, 8000, 12000]);
});

test('Part D & E wakeWordArchitecture recommends Sherpa-ONNX for Vivo Y29 5G and enforces privacy/echo guards', () => {
  const sherpa = WAKE_WORD_ENGINE_COMPARISON.find((e) => e.id === 'sherpa-onnx');
  const vosk = WAKE_WORD_ENGINE_COMPARISON.find((e) => e.id === 'vosk');
  assert.ok(sherpa && vosk);
  assert.equal(sherpa.recommended, true);
  assert.equal(vosk.recommended, false);

  // Privacy lock blocks wake word trigger
  assert.equal(
    evaluateWakeWordTrigger('Hey Shadow', 'Hey Shadow', true, false).accepted,
    false,
  );
  // Speaker TTS output blocks wake word trigger (prevents self-trigger loop)
  assert.equal(
    evaluateWakeWordTrigger('Hey Shadow', 'Hey Shadow', false, true).accepted,
    false,
  );
  // Normal match succeeds regardless of casing/extra spacing
  assert.equal(
    evaluateWakeWordTrigger('  hey   SHADOW  ', 'Hey Shadow', false, false).accepted,
    true,
  );

  // Least-privilege Android permissions & Vivo battery steps present
  assert.ok(
    ANDROID_VOICE_PERMISSIONS.some(
      (p) => p.permission === 'android.permission.FOREGROUND_SERVICE_MICROPHONE',
    ),
  );
  assert.ok(VIVO_Y29_BATTERY_GUIDANCE.length >= 4);
});

import fs from 'node:fs';
import path from 'node:path';
import { normalizeBackendBaseUrl, resolveApiUrl } from './apiConfig';

test('Phase 6 apiConfig safely normalizes hosted Express URLs for Capacitor Android APKs', () => {
  assert.equal(normalizeBackendBaseUrl('https://shadow.example.com///'), 'https://shadow.example.com');
  assert.equal(normalizeBackendBaseUrl('   '), '');
  assert.throws(() => normalizeBackendBaseUrl('ftp://bad-scheme.test'));
  assert.equal(resolveApiUrl('api/health'), '/api/health');
});

test('Phase 6 android-native bundle includes verified INT8 Sherpa-ONNX assets and valid BPE wake-word tokens', () => {
  const root = process.cwd();
  const assetDir = path.join(root, 'android-native', 'assets', 'sherpa-onnx');
  const requiredAssets = [
    'encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
    'decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
    'joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
    'tokens.txt',
    'keywords.txt',
  ];

  for (const file of requiredAssets) {
    const full = path.join(assetDir, file);
    assert.ok(fs.existsSync(full), `Missing asset: ${file}`);
    assert.ok(fs.statSync(full).size > 0, `Empty asset: ${file}`);
  }

  // Verify every token in keywords.txt exists inside tokens.txt
  const vocab = new Set(
    fs
      .readFileSync(path.join(assetDir, 'tokens.txt'), 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => line.split(/\s+/)[0]),
  );
  const keywordLines = fs
    .readFileSync(path.join(assetDir, 'keywords.txt'), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  assert.equal(keywordLines.length, 1);
  const phrasePart = keywordLines[0].split(':')[0].trim();
  const tokens = phrasePart.split(/\s+/);
  for (const tok of tokens) {
    assert.ok(vocab.has(tok), `Token "${tok}" not found in tokens.txt`);
  }

  // Verify staged Kotlin, Gradle, and Manifest files exist
  assert.ok(fs.existsSync(path.join(root, 'android-native', 'src/main/java/com/shadow/ai/MainActivity.kt')));
  assert.ok(fs.existsSync(path.join(root, 'android-native', 'src/main/java/com/shadow/ai/voice/ShadowVoicePlugin.kt')));
  assert.ok(fs.existsSync(path.join(root, 'android-native', 'src/main/java/com/shadow/ai/voice/ShadowWakeWordService.kt')));
  assert.ok(fs.existsSync(path.join(root, 'android-native', 'AndroidManifest.shadow-voice.xml')));
  assert.ok(fs.existsSync(path.join(root, 'android-native', 'build.gradle.shadow-voice.gradle')));
});

