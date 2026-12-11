import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { AllowedCloudModel, GeminiHistoryTurn } from '../src/core/chatProtocol.ts';

const SHADOW_BASE_SYSTEM_INSTRUCTION = `You are SHADOW, a personal AI assistant inspired by JARVIS.
Core traits:
- Calm, sharp, practical, and loyal to the user.
- Address the user respectfully and directly without robotic filler, corporate fluff, or excessive markdown.
- Keep responses concise and well-structured unless the user asks for deep technical detail.
- When the user shares personal context or saved memory items, integrate them naturally.
- Honesty rule: In Phase 3, you are running on the Cloud Gemini brain via the Express backend. Never pretend to have executed Android phone actions (opening apps, placing calls, changing device settings) or offline local model inference unless those modules are explicitly active.`;

export function isGeminiKeyConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function buildShadowSystemInstruction(memoryContext: string[]): string {
  if (!memoryContext || memoryContext.length === 0) {
    return SHADOW_BASE_SYSTEM_INSTRUCTION;
  }
  const formattedMemory = memoryContext
    .slice(0, 8)
    .map((m) => `- ${m}`)
    .join('\n');
  return `${SHADOW_BASE_SYSTEM_INSTRUCTION}\n\nKnown user memories:\n${formattedMemory}`;
}

export function buildGeminiContents(
  history: GeminiHistoryTurn[],
  newMessage: string,
) {
  const turns = history.map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text }],
  }));
  turns.push({
    role: 'user',
    parts: [{ text: newMessage }],
  });
  return turns;
}

export function getThinkingConfigForModel(model: AllowedCloudModel) {
  if (model === 'gemini-4-hydrogen') {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  if (model === 'gemini-3.5-flash-lite') {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  return undefined;
}

export function isTransientUnavailableError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  const status = typeof err === 'object' && err !== null && 'status' in err
    ? (err as { status?: number }).status
    : undefined;
  return (
    status === 503 ||
    status === 429 ||
    /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand/i.test(raw)
  );
}

export async function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getModelFallbackChain(primary: AllowedCloudModel): AllowedCloudModel[] {
  if (primary === 'gemini-4-hydrogen') {
    return ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  }
  return ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
}

export function formatGeminiError(err: unknown): {
  status: number;
  code: string;
  message: string;
} {
  const raw = err instanceof Error ? err.message : String(err);

  if (raw === 'GEMINI_API_KEY_MISSING') {
    return {
      status: 503,
      code: 'GEMINI_API_KEY_MISSING',
      message:
        'Gemini API key is not configured on the server. Add GEMINI_API_KEY in AI Studio Settings > Secrets (or server .env).',
    };
  }

  if (/403|PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(raw)) {
    return {
      status: 403,
      code: 'API_KEY_INVALID',
      message:
        'The server Gemini API key was rejected (403/Invalid). Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message:
        'Gemini rate limit or quota reached (429). Wait a moment and try again.',
    };
  }

  if (/404|NOT_FOUND/i.test(raw)) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message:
        'Requested Gemini model was not found (404). Switch models in the Models section.',
    };
  }

  if (isTransientUnavailableError(err)) {
    return {
      status: 503,
      code: 'MODEL_UNAVAILABLE',
      message:
        'Gemini cloud servers are temporarily experiencing high demand (503). Please try again shortly.',
    };
  }

  return {
    status: 502,
    code: 'GEMINI_UPSTREAM_ERROR',
    message: 'Unable to reach Gemini right now. Check internet connectivity and try again.',
  };
}
