/**
 * Centralized API endpoint helper for web and future Capacitor Android builds.
 *
 * When VITE_API_BASE_URL is empty or unset (default web deployment), all URLs
 * remain relative paths ("/api/chat", "/api/health"). When set for a packaged
 * mobile build (e.g. "https://your-backend.example.com"), requests target that
 * HTTPS backend origin. Never store API keys or secrets in VITE_* variables.
 */

export const API_ENDPOINTS = {
  chat: '/api/chat',
  health: '/api/health',
} as const;

function normalizeBaseUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      console.warn(
        '[MOANA API] Ignoring VITE_API_BASE_URL with unsupported protocol.'
      );
      return '';
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    console.warn('[MOANA API] Ignoring invalid VITE_API_BASE_URL value.');
    return '';
  }
}

export function getApiBaseUrl(): string {
  return normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL);
}

export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const baseUrl = getApiBaseUrl();
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

export interface ApiHealthResponse {
  ok: boolean;
  apiKeyConfigured: boolean;
  model: string;
  googleSearchGrounding: boolean;
  cooldownSecondsLeft: number;
}

export async function fetchApiHealth(
  signal?: AbortSignal
): Promise<ApiHealthResponse> {
  const response = await fetch(buildApiUrl(API_ENDPOINTS.health), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Health check failed with HTTP ${response.status}`);
  }
  return (await response.json()) as ApiHealthResponse;
}
