import { useState, type FormEvent } from 'react';
import { Search, Plus, Trash2 } from 'lucide-react';
import {
  type MemoryCategory,
  type MemoryItem,
  filterMemories,
} from '../core/memoryStore';

interface MemoryPanelProps {
  memories: MemoryItem[];
  onAddMemory: (content: string, category: MemoryCategory, tags: string) => void;
  onDeleteMemory: (id: string) => void;
}

const CATEGORIES: Array<{ value: MemoryCategory | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'preference', label: 'Preferences' },
  { value: 'fact', label: 'Facts' },
  { value: 'reminder', label: 'Reminders' },
  { value: 'routine', label: 'Routines' },
];

export function MemoryPanel({
  memories,
  onAddMemory,
  onDeleteMemory,
}: MemoryPanelProps) {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<MemoryCategory | 'all'>('all');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('fact');
  const [newTags, setNewTags] = useState('');
  const [formError, setFormError] = useState('');

  const filtered = filterMemories(memories, query, selectedCategory);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) {
      setFormError('Enter a fact or preference to save.');
      return;
    }
    setFormError('');
    onAddMemory(newContent, newCategory, newTags);
    setNewContent('');
    setNewTags('');
  };

  return (
    <section aria-label="Memory Vault" className="space-y-4">
      <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-zinc-100">
            Long-Term Memory Vault
          </h2>
          <p className="text-xs text-zinc-400">
            <span className="font-mono-tabular">{memories.length}</span> stored in local SQLite ·
            Optional Supabase cloud sync in Settings
          </p>
        </div>

        {/* Add Memory Form */}
        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6">
            <label htmlFor="memory-content-input" className="sr-only">
              Memory fact or preference
            </label>
            <input
              id="memory-content-input"
              type="text"
              value={newContent}
              onChange={(e) => {
                setNewContent(e.target.value);
                if (formError) setFormError('');
              }}
              placeholder="Save a personal fact, preference, or reminder..."
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#07070b] border border-white/15 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="memory-category-select" className="sr-only">
              Memory category
            </label>
            <select
              id="memory-category-select"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#07070b] border border-white/15 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
            >
              <option value="fact">Fact</option>
              <option value="preference">Preference</option>
              <option value="reminder">Reminder</option>
              <option value="routine">Routine</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="memory-tags-input" className="sr-only">
              Tags comma separated
            </label>
            <input
              id="memory-tags-input"
              type="text"
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="Tags (optional)"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#07070b] border border-white/15 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-red-700 hover:bg-red-600 text-white text-sm font-medium transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Save Memory</span>
            </button>
          </div>
        </form>

        {formError && (
          <p role="alert" className="text-xs text-red-400">
            {formError}
          </p>
        )}

        {/* Search & Category Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/10">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
            {CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.value;
              return (
                <button
                  key={cat.value}
                  type="button"
                  onClick={() => setSelectedCategory(cat.value)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-red-950/80 text-red-100 border border-red-700/60'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          <div className="relative sm:w-64">
            <Search
              className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="memory-search-input" className="sr-only">
              Search memories
            </label>
            <input
              id="memory-search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search memories..."
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl bg-[#07070b] border border-white/15 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
            />
          </div>
        </div>
      </div>

      {/* Memory List */}
      <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl divide-y divide-white/10">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-400">
            No matching memories found.
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="p-4 flex items-start justify-between gap-4 hover:bg-white/[0.02] transition-colors"
            >
              <div className="min-w-0">
                <p className="text-sm text-zinc-100 leading-relaxed">{item.content}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-400">
                  <span className="capitalize text-red-400">{item.category}</span>
                  {item.tags.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{item.tags.join(', ')}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {new Date(item.createdAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDeleteMemory(item.id)}
                aria-label={`Delete memory ${item.content}`}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-950/40 transition-colors shrink-0"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
