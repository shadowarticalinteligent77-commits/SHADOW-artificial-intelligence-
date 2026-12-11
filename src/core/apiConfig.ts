const API_BASE_STORAGE_KEY = 'shadow_ai_backend_url_v1';

export function normalizeBackendBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?(\/.*)?$/i.test(trimmed)) {
    throw new Error('Backend URL must start with https:// or http://');
  }
  return trimmed;
}

export function getConfiguredBackendBaseUrl(): string {
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(API_BASE_STORAGE_KEY);
      if (saved && /^https?:\/\//i.test(saved)) {
        return saved.replace(/\/+$/, '');
      }
    } catch {
      // Ignore storage access errors
    }
  }

  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_SHADOW_API_BASE_URL as string | undefined)
      : undefined;
  if (envUrl && /^https?:\/\//i.test(envUrl.trim())) {
    return envUrl.trim().replace(/\/+$/, '');
  }

  return '';
}

export function saveConfiguredBackendBaseUrl(rawUrl: string): string {
  const normalized = normalizeBackendBaseUrl(rawUrl);
  if (typeof localStorage !== 'undefined') {
    if (normalized) {
      localStorage.setItem(API_BASE_STORAGE_KEY, normalized);
    } else {
      localStorage.removeItem(API_BASE_STORAGE_KEY);
    }
  }
  return normalized;
}

export function resolveApiUrl(apiPath: string): string {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const base = getConfiguredBackendBaseUrl();
  return base ? `${base}${cleanPath}` : cleanPath;
}
