import type {
  GeocodeBatchItemResult,
  OptimizeRouteRequest,
  OptimizeRouteResponse,
  PlaceSuggestion,
  ServerConfigResponse,
} from '../../shared/types';
import type { ParsedWhatsAppLine } from './whatsappParser';

const STORAGE_GOOGLE_KEY = 'monit_hachama_google_api_key';
const STORAGE_NAV_APP = 'monit_hachama_preferred_nav';

export type PreferredNavApp = 'waze' | 'google';

export function getStoredGoogleApiKey(): string {
  try {
    return localStorage.getItem(STORAGE_GOOGLE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredGoogleApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_GOOGLE_KEY, trimmed);
    } else {
      localStorage.removeItem(STORAGE_GOOGLE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getPreferredNavApp(): PreferredNavApp {
  try {
    const v = localStorage.getItem(STORAGE_NAV_APP);
    return v === 'google' ? 'google' : 'waze';
  } catch {
    return 'waze';
  }
}

export function setPreferredNavApp(app: PreferredNavApp): void {
  try {
    localStorage.setItem(STORAGE_NAV_APP, app);
  } catch {
    // Ignore
  }
}

function buildHeaders(extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extra,
  };
  const userKey = getStoredGoogleApiKey();
  if (userKey) {
    headers['X-Google-Api-Key'] = userKey;
  }
  return headers;
}

export async function fetchServerConfig(): Promise<ServerConfigResponse> {
  const res = await fetch('/api/config');
  if (!res.ok) return { hasServerGoogleKey: false };
  return (await res.json()) as ServerConfigResponse;
}

export async function fetchAutocomplete(query: string): Promise<PlaceSuggestion[]> {
  const res = await fetch(`/api/autocomplete?q=${encodeURIComponent(query)}`, {
    headers: buildHeaders(),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { suggestions?: PlaceSuggestion[] };
  return data.suggestions || [];
}

export async function fetchPlaceDetails(
  placeId: string
): Promise<{ address: string; lat: number; lng: number }> {
  const res = await fetch(`/api/place-details?placeId=${encodeURIComponent(placeId)}`, {
    headers: buildHeaders(),
  });
  if (!res.ok) {
    throw new Error('לא ניתן לטעון את פרטי הכתובת');
  }
  return (await res.json()) as { address: string; lat: number; lng: number };
}

export async function fetchReverseGeocode(lat: number, lng: number): Promise<string> {
  const res = await fetch(`/api/reverse-geocode?lat=${lat}&lng=${lng}`, {
    headers: buildHeaders(),
  });
  if (!res.ok) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  const data = (await res.json()) as { address?: string };
  return data.address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export async function fetchGeocodeBatch(
  items: ParsedWhatsAppLine[]
): Promise<GeocodeBatchItemResult[]> {
  const res = await fetch('/api/geocode-batch', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify({ items }),
  });
  if (!res.ok) {
    throw new Error('שגיאה בפענוח הכתובות');
  }
  const data = (await res.json()) as { results?: GeocodeBatchItemResult[] };
  return data.results || [];
}

export async function fetchOptimizeRoute(
  payload: OptimizeRouteRequest
): Promise<OptimizeRouteResponse> {
  const res = await fetch('/api/optimize', {
    method: 'POST',
    headers: buildHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'שגיאה בחישוב המסלול');
  }
  return data as OptimizeRouteResponse;
}
