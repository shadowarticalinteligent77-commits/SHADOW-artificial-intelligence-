import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  type AllowedCloudModel,
  type GeminiHistoryTurn,
  sanitizeModelId,
} from './src/core/chatProtocol.ts';
import {
  buildGeminiContents,
  buildShadowSystemInstruction,
  createGeminiClient,
  formatGeminiError,
  getModelFallbackChain,
  getThinkingConfigForModel,
  isGeminiKeyConfigured,
  isTransientUnavailableError,
  sleepMs,
} from './server/geminiBrain.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function parseChatBody(body: unknown) {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const message = typeof b.message === 'string' ? b.message.trim() : '';
  const conversationId =
    typeof b.conversationId === 'string' && b.conversationId.trim()
      ? b.conversationId.trim()
      : 'thread-default';
  const model = sanitizeModelId(typeof b.model === 'string' ? b.model : undefined);

  const history: GeminiHistoryTurn[] = Array.isArray(b.history)
    ? b.history
        .filter(
          (item): item is GeminiHistoryTurn =>
            Boolean(item) &&
            typeof item === 'object' &&
            ((item as GeminiHistoryTurn).role === 'user' ||
              (item as GeminiHistoryTurn).role === 'model') &&
            typeof (item as GeminiHistoryTurn).text === 'string',
        )
        .slice(-16)
    : [];

  const memoryContext: string[] = Array.isArray(b.memoryContext)
    ? b.memoryContext.filter((m): m is string => typeof m === 'string').slice(0, 8)
    : [];

  return { message, conversationId, model, history, memoryContext };
}

async function runWithRetryAndFallback<T>(
  primaryModel: AllowedCloudModel,
  executor: (model: AllowedCloudModel) => Promise<T>,
): Promise<{ modelUsed: AllowedCloudModel; result: T }> {
  const candidates = getModelFallbackChain(primaryModel);
  let lastError: unknown;

  for (const candidate of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await executor(candidate);
        return { modelUsed: candidate, result };
      } catch (err) {
        lastError = err;
        if (!isTransientUnavailableError(err)) {
          throw err;
        }
        if (attempt === 0) {
          await sleepMs(650);
        }
      }
    }
  }

  throw lastError;
}

function getPublicSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const configured = Boolean(url && anonKey && url.startsWith('https://'));
  return {
    configured,
    url: configured ? url : null,
    anonKey: configured ? anonKey : null,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Allow Capacitor Android WebView (https://localhost / capacitor://localhost) to reach hosted Express Brain
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin &&
      (/^https?:\/\/localhost(:\d+)?$/i.test(origin) ||
        /^capacitor:\/\/localhost$/i.test(origin) ||
        (process.env.APP_URL && origin === process.env.APP_URL.replace(/\/+$/, '')))
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/config/supabase', (_req, res) => {
    res.json(getPublicSupabaseConfig());
  });

  app.get('/api/health', (_req, res) => {
    const geminiKeyPresent = isGeminiKeyConfigured();
    const supabase = getPublicSupabaseConfig();
    res.json({
      ok: true,
      service: 'shadow-ai-server',
      phase: 4,
      geminiKeyPresent,
      cloudBrainReady: geminiKeyPresent,
      supabaseConfigured: supabase.configured,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/system/capabilities', (_req, res) => {
    const geminiKeyPresent = isGeminiKeyConfigured();
    const supabase = getPublicSupabaseConfig();
    res.json({
      cloudAi: {
        ready: geminiKeyPresent,
        phaseRequired: 3,
        provider: 'Google Gemini API (server-side proxy)',
      },
      supabaseSync: {
        ready: supabase.configured,
        phaseRequired: 4,
      },
      localInference: {
        ready: false,
        phaseRequired: 5,
        targetDevice: 'Vivo Y29 5G (6GB RAM)',
      },
      voiceWakeWord: {
        ready: false,
        phaseRequired: 6,
        wakeWord: 'Hey Shadow',
      },
      phoneControl: {
        ready: false,
        phaseRequired: 7,
        packageId: 'com.shadow.ai',
      },
    });
  });

  // Streaming SSE endpoint for SHADOW AI Cloud Gemini Brain
  app.post('/api/chat/stream', async (req, res) => {
    const { message, conversationId, model, history, memoryContext } = parseChatBody(req.body);

    if (!message) {
      res.status(400).json({ ok: false, error: 'Message text is required.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (payload: unknown) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const ai = createGeminiClient();
      const contents = buildGeminiContents(history, message);
      const systemInstruction = buildShadowSystemInstruction(memoryContext);

      const { modelUsed, result: stream } = await runWithRetryAndFallback(
        model,
        async (candidateModel) => {
          const thinkingConfig = getThinkingConfigForModel(candidateModel);
          return ai.models.generateContentStream({
            model: candidateModel,
            contents,
            config: {
              systemInstruction,
              ...(thinkingConfig ? { thinkingConfig } : {}),
            },
          });
        },
      );

      sendEvent({ type: 'meta', model: modelUsed, conversationId });

      let emittedText = false;
      for await (const chunk of stream) {
        const text = chunk.text;
        if (text) {
          emittedText = true;
          sendEvent({ type: 'delta', text });
        }
      }

      if (!emittedText) {
        sendEvent({
          type: 'error',
          code: 'EMPTY_RESPONSE',
          error: 'Gemini returned an empty response. Try rephrasing your prompt.',
        });
      } else {
        sendEvent({ type: 'done', model: modelUsed });
      }
      res.end();
    } catch (err) {
      const mapped = formatGeminiError(err);
      console.error('Gemini stream error:', mapped.code);
      sendEvent({ type: 'error', code: mapped.code, error: mapped.message });
      res.end();
    }
  });

  // Standard non-streaming JSON endpoint
  app.post('/api/chat', async (req, res) => {
    const { message, conversationId, model, history, memoryContext } = parseChatBody(req.body);

    if (!message) {
      res.status(400).json({ ok: false, error: 'Message text is required.' });
      return;
    }

    try {
      const ai = createGeminiClient();
      const contents = buildGeminiContents(history, message);
      const systemInstruction = buildShadowSystemInstruction(memoryContext);

      const { modelUsed, result: response } = await runWithRetryAndFallback(
        model,
        async (candidateModel) => {
          const thinkingConfig = getThinkingConfigForModel(candidateModel);
          return ai.models.generateContent({
            model: candidateModel,
            contents,
            config: {
              systemInstruction,
              ...(thinkingConfig ? { thinkingConfig } : {}),
            },
          });
        },
      );

      const reply = response.text?.trim() || '';
      if (!reply) {
        res.status(502).json({
          ok: false,
          error: 'Gemini returned an empty response.',
        });
        return;
      }

      res.json({
        ok: true,
        implemented: true,
        conversationId,
        model: modelUsed,
        mode: 'cloud',
        reply,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      const mapped = formatGeminiError(err);
      console.error('Gemini chat error:', mapped.code);
      res.status(mapped.status).json({
        ok: false,
        code: mapped.code,
        error: mapped.message,
      });
    }
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SHADOW AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SHADOW AI server:', err);
  process.exit(1);
});
