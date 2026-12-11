import type { ChatMessage, MemoryItem } from './memoryStore';

export const ALLOWED_CLOUD_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

export type AllowedCloudModel = (typeof ALLOWED_CLOUD_MODELS)[number];

export interface GeminiHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

export interface ChatRequestPayload {
  conversationId: string;
  message: string;
  model: AllowedCloudModel;
  history: GeminiHistoryTurn[];
  memoryContext: string[];
}

export type StreamEvent =
  | { type: 'meta'; model: string; conversationId: string }
  | { type: 'delta'; text: string }
  | { type: 'done'; model: string }
  | { type: 'error'; error: string; code?: string };

export function sanitizeModelId(modelId?: string): AllowedCloudModel {
  if (
    modelId &&
    (ALLOWED_CLOUD_MODELS as readonly string[]).includes(modelId)
  ) {
    return modelId as AllowedCloudModel;
  }
  return 'gemini-4-hydrogen';
}

export function buildConversationPayload(
  conversationId: string,
  existingMessages: ChatMessage[],
  newMessage: string,
  modelId?: string,
  memories: MemoryItem[] = [],
  maxHistoryTurns = 16,
): ChatRequestPayload {
  const history: GeminiHistoryTurn[] = existingMessages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.isError && m.content.trim().length > 0)
    .slice(-maxHistoryTurns)
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      text: m.content,
    }));

  const memoryContext = memories
    .slice(0, 8)
    .map((m) => `[${m.category}] ${m.content}`);

  return {
    conversationId,
    message: newMessage.trim(),
    model: sanitizeModelId(modelId),
    history,
    memoryContext,
  };
}

export function extractSseEvents(rawBuffer: string): {
  events: StreamEvent[];
  remainder: string;
} {
  const blocks = rawBuffer.split('\n\n');
  const remainder = blocks.pop() ?? '';
  const events: StreamEvent[] = [];

  for (const block of blocks) {
    const lines = block.split('\n');
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const jsonText = line.slice(5).trim();
      if (!jsonText) continue;
      try {
        const parsed = JSON.parse(jsonText) as StreamEvent;
        events.push(parsed);
      } catch {
        // Ignore malformed partial frame
      }
    }
  }

  return { events, remainder };
}
