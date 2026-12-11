export type MemoryCategory = 'preference' | 'fact' | 'reminder' | 'routine';

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt?: string;
  syncedAt?: string | null;
}

export interface ChatMessage {
  id: string;
  conversationId?: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  modelUsed?: string;
  mode?: 'cloud' | 'local' | 'system';
  isError?: boolean;
  phaseNote?: string;
  syncedAt?: string | null;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt?: string;
  updatedAt: string;
  messages: ChatMessage[];
  syncedAt?: string | null;
}

export function createMemoryItem(
  content: string,
  category: MemoryCategory,
  tagsInput: string,
  now = new Date(),
): MemoryItem | null {
  const trimmed = content.trim();
  if (!trimmed) {
    return null;
  }

  const tags = tagsInput
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length > 0);

  return {
    id: `mem-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    category,
    content: trimmed,
    tags: Array.from(new Set(tags)),
    createdAt: now.toISOString(),
  };
}

export function filterMemories(
  items: MemoryItem[],
  query: string,
  category: MemoryCategory | 'all',
): MemoryItem[] {
  const q = query.trim().toLowerCase();

  return items.filter((item) => {
    if (category !== 'all' && item.category !== category) {
      return false;
    }
    if (!q) {
      return true;
    }
    const contentMatch = item.content.toLowerCase().includes(q);
    const tagMatch = item.tags.some((t) => t.includes(q));
    return contentMatch || tagMatch;
  });
}

export function deleteMemoryById(items: MemoryItem[], id: string): MemoryItem[] {
  return items.filter((item) => item.id !== id);
}

export function deriveThreadTitle(firstUserMessage: string): string {
  const clean = firstUserMessage.trim().replace(/\s+/g, ' ');
  if (!clean) return 'New Session';
  return clean.length > 38 ? `${clean.slice(0, 38)}...` : clean;
}
