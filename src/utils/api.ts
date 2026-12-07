import type {
  GeocodeBatchItemResult,
  OptimizeRouteRequest,
  OptimizeRouteResponse,
  PlaceSuggestion,
  ServerConfigResponse,
} from '../../shared/types';
import {
  browserAutocomplete,
  browserGeocodeBatch,
  browserOptimizeRoute,
  browserPlaceDetails,
  browserReverseGeocode,
} from './browserProviders';
import type { ParsedWhatsAppLine } from './whatsappParser';

const STORAGE_TOMTOM_KEY = 'monit_hachama_tomtom_api_key';
const STORAGE_GOOGLE_KEY = 'monit_hachama_google_api_key';
const STORAGE_NAV_APP = 'monit_hachama_preferred_nav';

export type PreferredNavApp = 'waze' | 'google';

let backendAvailable: boolean | null = null;

export function getStoredTomTomApiKey(): string {
  try {
    return localStorage.getItem(STORAGE_TOMTOM_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredTomTomApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_TOMTOM_KEY, trimmed);
    } else {
      localStorage.removeItem(STORAGE_TOMTOM_KEY);
    }
  } catch {
    // Ignore
  }
}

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
  const tomtomKey = getStoredTomTomApiKey();
  if (tomtomKey) {
    headers['X-TomTom-Api-Key'] = tomtomKey;
  }
  const googleKey = getStoredGoogleApiKey();
  if (googleKey) {
    headers['X-Google-Api-Key'] = googleKey;
  }
  return headers;
}

export async function fetchServerConfig(): Promise<ServerConfigResponse> {
  try {
    const res = await fetch('/api/config');
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      backendAvailable = false;
      return { hasServerGoogleKey: false, hasServerTomTomKey: false };
    }
    backendAvailable = true;
    return (await res.json()) as ServerConfigResponse;
  } catch {
    backendAvailable = false;
    return { hasServerGoogleKey: false, hasServerTomTomKey: false };
  }
}

async function shouldUseBackend(): Promise<boolean> {
  if (backendAvailable === null) {
    await fetchServerConfig();
  }
  return backendAvailable === true;
}

export async function fetchAutocomplete(query: string): Promise<PlaceSuggestion[]> {
  if (await shouldUseBackend()) {
    try {
      const res = await fetch(`/api/autocomplete?q=${encodeURIComponent(query)}`, {
        headers: buildHeaders(),
      });
      if (res.ok) {
        const data = (await res.json()) as { suggestions?: PlaceSuggestion[] };
        return data.suggestions || [];
      }
    } catch {
      // Fall through to browser provider
    }
  }
  return browserAutocomplete(
    query,
    getStoredGoogleApiKey() || undefined,
    getStoredTomTomApiKey() || undefined
  );
}

export async function fetchPlaceDetails(
  placeId: string
): Promise<{ address: string; lat: number; lng: number }> {
  if (await shouldUseBackend()) {
    const res = await fetch(`/api/place-details?placeId=${encodeURIComponent(placeId)}`, {
      headers: buildHeaders(),
    });
    if (res.ok) return (await res.json()) as { address: string; lat: number; lng: number };
  }
  return browserPlaceDetails(placeId, getStoredGoogleApiKey());
}

export async function fetchReverseGeocode(lat: number, lng: number): Promise<string> {
  if (await shouldUseBackend()) {
    try {
      const res = await fetch(`/api/reverse-geocode?lat=${lat}&lng=${lng}`, {
        headers: buildHeaders(),
      });
      if (res.ok) {
        const data = (await res.json()) as { address?: string };
        if (data.address) return data.address;
      }
    } catch {
      // Fall through
    }
  }
  return browserReverseGeocode(lat, lng, getStoredTomTomApiKey() || undefined);
}

export async function fetchGeocodeBatch(
  items: ParsedWhatsAppLine[]
): Promise<GeocodeBatchItemResult[]> {
  if (await shouldUseBackend()) {
    try {
      const res = await fetch('/api/geocode-batch', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({ items }),
      });
      if (res.ok) {
        const data = (await res.json()) as { results?: GeocodeBatchItemResult[] };
        return data.results || [];
      }
    } catch {
      // Fall through
    }
  }
  return browserGeocodeBatch(
    items,
    getStoredGoogleApiKey() || undefined,
    getStoredTomTomApiKey() || undefined
  );
}

export async function fetchOptimizeRoute(
  payload: OptimizeRouteRequest
): Promise<OptimizeRouteResponse> {
  if (await shouldUseBackend()) {
    try {
      const res = await fetch('/api/optimize', {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) return data as OptimizeRouteResponse;
      throw new Error(data?.error || 'שגיאה בחישוב המסלול');
    } catch (err) {
      if (backendAvailable) throw err;
    }
  }
  return browserOptimizeRoute(
    payload,
    getStoredGoogleApiKey() || undefined,
    getStoredTomTomApiKey() || undefined
  );
}
