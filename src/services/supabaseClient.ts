import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';
import { resolveApiUrl } from '../core/apiConfig';

export interface SupabasePublicConfig {
  configured: boolean;
  url: string | null;
  anonKey: string | null;
}

let cachedClient: SupabaseClient | null = null;
let cachedConfig: SupabasePublicConfig | null = null;

export async function loadSupabaseClient(): Promise<{
  client: SupabaseClient | null;
  config: SupabasePublicConfig;
}> {
  if (cachedConfig && (cachedClient || !cachedConfig.configured)) {
    return { client: cachedClient, config: cachedConfig };
  }

  let config: SupabasePublicConfig = {
    configured: false,
    url: null,
    anonKey: null,
  };

  try {
    const res = await fetch(resolveApiUrl('/api/config/supabase'));
    if (res.ok) {
      const data = (await res.json()) as SupabasePublicConfig;
      config = {
        configured: Boolean(data.configured && data.url && data.anonKey),
        url: data.url || null,
        anonKey: data.anonKey || null,
      };
    }
  } catch {
    // Fallback to Vite build-time public env vars (for Capacitor APK offline boot)
    const viteUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const viteAnon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
    if (viteUrl && viteAnon && viteUrl.startsWith('https://')) {
      config = { configured: true, url: viteUrl, anonKey: viteAnon };
    }
  }

  cachedConfig = config;
  if (config.configured && config.url && config.anonKey) {
    cachedClient = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }

  return { client: cachedClient, config };
}

export async function signUpWithSupabase(
  client: SupabaseClient,
  email: string,
  password: string,
  displayName: string,
): Promise<{ user: User | null; session: Session | null; needsConfirmation: boolean }> {
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: {
        display_name: displayName.trim() || 'SHADOW Operator',
      },
    },
  });

  if (error) throw error;
  return {
    user: data.user,
    session: data.session,
    needsConfirmation: Boolean(data.user && !data.session),
  };
}

export async function signInWithSupabase(
  client: SupabaseClient,
  email: string,
  password: string,
): Promise<{ user: User | null; session: Session | null }> {
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) throw error;
  return { user: data.user, session: data.session };
}

export async function signOutFromSupabase(client: SupabaseClient): Promise<void> {
  const { error } = await client.auth.signOut();
  if (error) throw error;
}
