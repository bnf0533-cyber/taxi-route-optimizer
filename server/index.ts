import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  GeocodeBatchItemResult,
  OptimizeRouteRequest,
  ServerConfigResponse,
} from '../shared/types.js';
import {
  freeAutocomplete,
  freeGeocode,
  freeOptimizeRoute,
  freeReverseGeocode,
} from './freeProvider.js';
import {
  googleAutocomplete,
  googleGeocode,
  googleOptimizeRoute,
  googlePlaceDetails,
  googleReverseGeocode,
} from './googleProvider.js';
import {
  tomtomAutocomplete,
  tomtomGeocode,
  tomtomOptimizeRoute,
  tomtomReverseGeocode,
} from '../src/utils/tomtomProvider.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

function resolveTomTomApiKey(req: express.Request): string | undefined {
  const headerKey = req.header('x-tomtom-api-key')?.trim();
  if (headerKey) return headerKey;
  const envKey = process.env.TOMTOM_API_KEY?.trim();
  return envKey || undefined;
}

function resolveGoogleApiKey(req: express.Request): string | undefined {
  const headerKey = req.header('x-google-api-key')?.trim();
  if (headerKey) return headerKey;
  const envKey = process.env.GOOGLE_MAPS_API_KEY?.trim();
  return envKey || undefined;
}

app.get('/api/config', (_req, res) => {
  const payload: ServerConfigResponse = {
    hasServerGoogleKey: Boolean(process.env.GOOGLE_MAPS_API_KEY?.trim()),
    hasServerTomTomKey: Boolean(process.env.TOMTOM_API_KEY?.trim()),
  };
  res.json(payload);
});

app.get('/api/autocomplete', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) {
    res.json({ suggestions: [] });
    return;
  }

  const tomtomKey = resolveTomTomApiKey(req);
  if (tomtomKey) {
    try {
      const suggestions = await tomtomAutocomplete(q, tomtomKey);
      if (suggestions.length > 0) {
        res.json({ suggestions, provider: 'tomtom' });
        return;
      }
    } catch (err) {
      console.warn('TomTom autocomplete failed, falling back:', err);
    }
  }

  const googleKey = resolveGoogleApiKey(req);
  if (googleKey) {
    try {
      const suggestions = await googleAutocomplete(q, googleKey);
      res.json({ suggestions, provider: 'google' });
      return;
    } catch (err) {
      console.warn('Google autocomplete failed, falling back to free provider:', err);
    }
  }

  const suggestions = await freeAutocomplete(q);
  res.json({ suggestions, provider: 'free' });
});

app.get('/api/place-details', async (req, res) => {
  const placeId = String(req.query.placeId || '').trim();
  const googleKey = resolveGoogleApiKey(req);
  if (!placeId || !googleKey) {
    res.status(400).json({ error: 'Missing placeId or Google API key' });
    return;
  }

  try {
    const details = await googlePlaceDetails(placeId, googleKey);
    res.json(details);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Place details failed' });
  }
});

app.get('/api/reverse-geocode', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    res.status(400).json({ error: 'Invalid lat/lng coordinates' });
    return;
  }

  const tomtomKey = resolveTomTomApiKey(req);
  if (tomtomKey) {
    try {
      const address = await tomtomReverseGeocode(lat, lng, tomtomKey);
      res.json({ address, provider: 'tomtom' });
      return;
    } catch {
      // Fallback
    }
  }

  const googleKey = resolveGoogleApiKey(req);
  if (googleKey) {
    try {
      const address = await googleReverseGeocode(lat, lng, googleKey);
      res.json({ address, provider: 'google' });
      return;
    } catch {
      // Fallback to free provider
    }
  }

  const address = await freeReverseGeocode(lat, lng);
  res.json({ address, provider: 'free' });
});

app.post('/api/geocode-batch', async (req, res) => {
  const items = req.body?.items as Array<{
    rawLine: string;
    query: string;
    passengerName?: string;
    phone?: string;
    note?: string;
  }>;

  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'items array is required' });
    return;
  }

  const tomtomKey = resolveTomTomApiKey(req);
  const googleKey = resolveGoogleApiKey(req);
  const results: GeocodeBatchItemResult[] = [];

  for (let i = 0; i < Math.min(items.length, 25); i++) {
    const item = items[i];
    let resolved: { address: string; lat: number; lng: number } | null = null;

    if (tomtomKey) {
      try {
        resolved = await tomtomGeocode(item.query, tomtomKey);
      } catch {
        resolved = null;
      }
    }

    if (!resolved && googleKey) {
      try {
        resolved = await googleGeocode(item.query, googleKey);
      } catch {
        resolved = null;
      }
    }

    if (!resolved) {
      if (i > 0) {
        await new Promise((r) => setTimeout(r, 350));
      }
      resolved = await freeGeocode(item.query);
    }

    if (resolved) {
      results.push({
        ...item,
        success: true,
        resolvedAddress: resolved.address,
        lat: resolved.lat,
        lng: resolved.lng,
      });
    } else {
      results.push({
        ...item,
        success: false,
        error: 'לא נמצאה כתובת מתאימה בישראל',
      });
    }
  }

  res.json({ results });
});

app.post('/api/optimize', async (req, res) => {
  const body = req.body as OptimizeRouteRequest;
  if (!body?.start || !Array.isArray(body.stops) || body.stops.length === 0) {
    res.status(400).json({ error: 'יש להזין נקודת התחלה ולפחות תחנה אחת.' });
    return;
  }

  const tomtomKey = resolveTomTomApiKey(req);
  const googleKey = resolveGoogleApiKey(req);

  if (tomtomKey) {
    try {
      const result = await tomtomOptimizeRoute(body.start, body.stops, body.end, tomtomKey);
      res.json(result);
      return;
    } catch (err) {
      console.warn('TomTom optimize failed, falling back:', err);
      if (!googleKey) {
        const fallback = await freeOptimizeRoute(body.start, body.stops, body.end);
        fallback.warning =
          'לא ניתן היה להתחבר ל-TomTom API (בדוק את המפתח בהגדרות) — המסלול חושב במנוע החינמי.';
        res.json(fallback);
        return;
      }
    }
  }

  if (googleKey && body.preferGoogle !== false) {
    try {
      const result = await googleOptimizeRoute(body.start, body.stops, body.end, googleKey);
      res.json(result);
      return;
    } catch (err) {
      console.warn('Google optimize failed, falling back to free engine:', err);
      const fallback = await freeOptimizeRoute(body.start, body.stops, body.end);
      fallback.warning =
        'לא ניתן היה להתחבר ל-Google Maps API (בדוק את המפתח או ההרשאות) — המסלול חושב במנוע החינמי.';
      res.json(fallback);
      return;
    }
  }

  try {
    const result = await freeOptimizeRoute(body.start, body.stops, body.end);
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'שגיאה בחישוב המסלול',
    });
  }
});

// Serve production build if available
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
app.use(express.static(distDir));
app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    next();
    return;
  }
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) next();
  });
});

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Taxi Route Optimizer API listening on http://localhost:${PORT}`);
});
