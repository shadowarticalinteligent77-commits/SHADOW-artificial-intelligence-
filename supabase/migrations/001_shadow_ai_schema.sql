-- SHADOW AI (com.shadow.ai) — Phase 4 Supabase Schema & Row Level Security
-- Run this SQL inside your Supabase Dashboard -> SQL Editor.

-- 1. Profiles (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text not null default 'SHADOW Operator',
  target_device text not null default 'Vivo Y29 5G',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "profiles_delete_own"
  on public.profiles for delete
  using (auth.uid() = id);

-- 2. User Preferences
create table if not exists public.user_preferences (
  id text primary key,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  assistant_name text not null default 'SHADOW',
  wake_word text not null default 'Hey Shadow',
  ai_mode text not null default 'auto',
  cloud_model text not null default 'gemini-4-hydrogen',
  performance_profile text not null default 'balanced',
  glow_intensity real not null default 1.1,
  voice_speed real not null default 1.0,
  voice_pitch real not null default 0.9,
  updated_at timestamptz not null default now()
);

alter table public.user_preferences enable row level security;

create policy "preferences_select_own"
  on public.user_preferences for select
  using (auth.uid() = user_id);

create policy "preferences_insert_own"
  on public.user_preferences for insert
  with check (auth.uid() = user_id);

create policy "preferences_update_own"
  on public.user_preferences for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "preferences_delete_own"
  on public.user_preferences for delete
  using (auth.uid() = user_id);

-- 3. Conversations
create table if not exists public.conversations (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New Session',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  is_deleted boolean not null default false
);

create index if not exists idx_conversations_user_updated
  on public.conversations (user_id, updated_at desc);

alter table public.conversations enable row level security;

create policy "conversations_select_own"
  on public.conversations for select
  using (auth.uid() = user_id);

create policy "conversations_insert_own"
  on public.conversations for insert
  with check (auth.uid() = user_id);

create policy "conversations_update_own"
  on public.conversations for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "conversations_delete_own"
  on public.conversations for delete
  using (auth.uid() = user_id);

-- 4. Messages
create table if not exists public.messages (
  id text primary key,
  conversation_id text not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  model_used text,
  mode text not null default 'cloud',
  is_error boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation_created
  on public.messages (conversation_id, created_at asc);

create index if not exists idx_messages_user
  on public.messages (user_id);

alter table public.messages enable row level security;

create policy "messages_select_own"
  on public.messages for select
  using (auth.uid() = user_id);

create policy "messages_insert_own"
  on public.messages for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

create policy "messages_update_own"
  on public.messages for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "messages_delete_own"
  on public.messages for delete
  using (auth.uid() = user_id);

-- 5. Long-Term Memories
create table if not exists public.memories (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('preference', 'fact', 'reminder', 'routine')),
  content text not null,
  tags jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  is_deleted boolean not null default false
);

create index if not exists idx_memories_user_updated
  on public.memories (user_id, updated_at desc);

alter table public.memories enable row level security;

create policy "memories_select_own"
  on public.memories for select
  using (auth.uid() = user_id);

create policy "memories_insert_own"
  on public.memories for insert
  with check (auth.uid() = user_id);

create policy "memories_update_own"
  on public.memories for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "memories_delete_own"
  on public.memories for delete
  using (auth.uid() = user_id);

-- 6. Automatically initialize profile + preferences when a new user signs up
create or replace function public.handle_new_shadow_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'display_name', 'SHADOW Operator'))
  on conflict (id) do nothing;

  insert into public.user_preferences (id, user_id)
  values ('pref-' || new.id::text, new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_shadow_user();
