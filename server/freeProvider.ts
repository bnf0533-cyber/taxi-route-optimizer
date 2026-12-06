import type {
  OptimizeRouteResponse,
  OptimizedStop,
  PlaceSuggestion,
  RouteLeg,
  StopInput,
} from '../shared/types.js';
import { calculatePathCost, solveTspPath } from './tspSolver.js';

const USER_AGENT = 'MonitHachamaTaxiOptimizer/1.0 (hebrew-taxi-route-app)';
const ISRAEL_BBOX = '34.2,29.4,35.9,33.4'; // minLon,minLat,maxLon,maxLat

interface NominatimItem {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    road?: string;
    house_number?: string;
    city?: string;
    town?: string;
    village?: string;
    suburb?: string;
    neighbourhood?: string;
    state?: string;
  };
}

interface PhotonFeature {
  properties: {
    osm_id?: number;
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    district?: string;
    locality?: string;
    countrycode?: string;
  };
  geometry: {
    coordinates: [number, number]; // [lng, lat]
  };
}

function formatNominatimLabel(item: NominatimItem): { label: string; secondary?: string } {
  const a = item.address;
  if (!a) {
    return { label: item.display_name };
  }
  const streetPart = [a.road, a.house_number].filter(Boolean).join(' ');
  const cityPart = a.city || a.town || a.village || a.suburb || a.neighbourhood || '';

  if (streetPart && cityPart) {
    return { label: `${streetPart}, ${cityPart}`, secondary: a.suburb && a.suburb !== cityPart ? a.suburb : undefined };
  }
  if (streetPart) {
    return { label: streetPart, secondary: cityPart || undefined };
  }
  if (cityPart) {
    return { label: cityPart, secondary: item.display_name };
  }
  return { label: item.display_name };
}

function formatPhotonLabel(p: PhotonFeature['properties']): { label: string; secondary?: string } {
  const streetPart = [p.street, p.housenumber].filter(Boolean).join(' ');
  const cityPart = p.city || p.locality || p.district || '';
  if (p.name && streetPart && p.name !== p.street) {
    return {
      label: `${p.name} (${streetPart})`,
      secondary: cityPart || undefined,
    };
  }
  const primary = streetPart || p.name || cityPart || 'כתובת';
  if (cityPart && primary !== cityPart) {
    return { label: `${primary}, ${cityPart}`, secondary: p.district && p.district !== cityPart ? p.district : undefined };
  }
  return { label: primary, secondary: p.district || undefined };
}

export async function freeAutocomplete(query: string): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  // Try Nominatim first for Hebrew Israeli addresses (it handles Hebrew street + house numbers accurately)
  try {
    const nomUrl = new URL('https://nominatim.openstreetmap.org/search');
    nomUrl.searchParams.set('q', trimmed);
    nomUrl.searchParams.set('format', 'jsonv2');
    nomUrl.searchParams.set('addressdetails', '1');
    nomUrl.searchParams.set('countrycodes', 'il');
    nomUrl.searchParams.set('accept-language', 'he');
    nomUrl.searchParams.set('limit', '6');

    const res = await fetch(nomUrl.toString(), {
      headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'he,en' },
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      const items = (await res.json()) as NominatimItem[];
      if (items.length > 0) {
        const seen = new Set<string>();
        const suggestions: PlaceSuggestion[] = [];
        for (const item of items) {
          const { label, secondary } = formatNominatimLabel(item);
          if (seen.has(label)) continue;
          seen.add(label);
          suggestions.push({
            id: `nom-${item.place_id}`,
            label,
            secondaryText: secondary,
            lat: Number(item.lat),
            lng: Number(item.lon),
            provider: 'free',
          });
        }
        return suggestions;
      }
    }
  } catch {
    // Fallback to Photon below
  }

  // Fallback: Photon (Komoot) bounded to Israel
  try {
    const photonUrl = new URL('https://photon.komoot.io/api/');
    photonUrl.searchParams.set('q', trimmed);
    photonUrl.searchParams.set('bbox', ISRAEL_BBOX);
    photonUrl.searchParams.set('lat', '32.0853');
    photonUrl.searchParams.set('lon', '34.7818');
    photonUrl.searchParams.set('limit', '6');

    const res = await fetch(photonUrl.toString(), {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      const data = (await res.json()) as { features?: PhotonFeature[] };
      const features = (data.features || []).filter(
        (f) => !f.properties.countrycode || f.properties.countrycode.toUpperCase() === 'IL'
      );
      return features.map((f, idx) => {
        const { label, secondary } = formatPhotonLabel(f.properties);
        return {
          id: `photon-${f.properties.osm_id || idx}`,
          label,
          secondaryText: secondary,
          lat: f.geometry.coordinates[1],
          lng: f.geometry.coordinates[0],
          provider: 'free' as const,
        };
      });
    }
  } catch {
    // Ignore
  }

  return [];
}

export async function freeGeocode(query: string): Promise<{ address: string; lat: number; lng: number } | null> {
  const results = await freeAutocomplete(query);
  if (results.length === 0 || results[0].lat === undefined || results[0].lng === undefined) {
    return null;
  }
  return {
    address: results[0].label,
    lat: results[0].lat,
    lng: results[0].lng,
  };
}

export async function freeReverseGeocode(lat: number, lng: number): Promise<string> {
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('accept-language', 'he');

    const res = await fetch(url.toString(), {
      headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'he,en' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const item = (await res.json()) as NominatimItem;
      const { label } = formatNominatimLabel(item);
      if (label) return label;
    }
  } catch {
    // Fallback to coordinates string
  }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

function haversineMeters(a: StopInput, b: StopInput): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function buildFallbackMatrices(nodes: StopInput[]): { durations: number[][]; distances: number[][] } {
  const n = nodes.length;
  const durations: number[][] = [];
  const distances: number[][] = [];
  for (let i = 0; i < n; i++) {
    const durRow: number[] = [];
    const distRow: number[] = [];
    for (let j = 0; j < n; j++) {
      if (i === j) {
        durRow.push(0);
        distRow.push(0);
      } else {
        // Road factor ~1.3x straight line, average urban speed ~36 km/h (10 m/s)
        const dist = Math.round(haversineMeters(nodes[i], nodes[j]) * 1.3);
        const dur = Math.max(60, Math.round(dist / 10));
        distRow.push(dist);
        durRow.push(dur);
      }
    }
    durations.push(durRow);
    distances.push(distRow);
  }
  return { durations, distances };
}

export async function freeOptimizeRoute(
  start: StopInput,
  stops: StopInput[],
  end?: StopInput | null
): Promise<OptimizeRouteResponse> {
  const allNodes: StopInput[] = [start, ...stops, ...(end ? [end] : [])];
  const endIndex = end ? allNodes.length - 1 : undefined;

  let durations: number[][];
  let distances: number[][];
  let warning: string | undefined;

  // Step 1: Fetch road duration & distance matrix from OSRM
  try {
    const coords = allNodes.map((p) => `${p.lng},${p.lat}`).join(';');
    const tableUrl = `https://router.project-osrm.org/table/v1/driving/${coords}?annotations=duration,distance`;
    const res = await fetch(tableUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`OSRM table HTTP ${res.status}`);
    const data = (await res.json()) as {
      code: string;
      durations?: (number | null)[][];
      distances?: (number | null)[][];
    };
    if (data.code !== 'Ok' || !data.durations || !data.distances) {
      throw new Error(`OSRM table code: ${data.code}`);
    }

    const fallback = buildFallbackMatrices(allNodes);
    durations = data.durations.map((row, i) =>
      row.map((val, j) => (val === null || !Number.isFinite(val) ? fallback.durations[i][j] : Math.round(val)))
    );
    distances = data.distances.map((row, i) =>
      row.map((val, j) => (val === null || !Number.isFinite(val) ? fallback.distances[i][j] : Math.round(val)))
    );
  } catch {
    const fallback = buildFallbackMatrices(allNodes);
    durations = fallback.durations;
    distances = fallback.distances;
    warning = 'שרת הכבישים החינמי (OSRM) לא היה זמין זמנית — חושב אומדן מרחקים חלופי.';
  }

  // Step 2: Solve optimal order using our TSP solver
  const tsp = solveTspPath(durations, { startIndex: 0, endIndex });
  const orderedNodes = tsp.order.map((idx) => allNodes[idx]);

  const originalOrder = allNodes.map((_, i) => i);
  const originalDistanceMeters = Math.round(calculatePathCost(distances, originalOrder));

  // Step 3: Fetch full road polyline & exact leg metrics from OSRM Route API
  let polyline: [number, number][] = orderedNodes.map((n) => [n.lat, n.lng]);
  let legDurations: number[] = [];
  let legDistances: number[] = [];

  try {
    const orderedCoords = orderedNodes.map((p) => `${p.lng},${p.lat}`).join(';');
    const routeUrl = `https://router.project-osrm.org/route/v1/driving/${orderedCoords}?overview=full&geometries=geojson`;
    const res = await fetch(routeUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(9000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        code: string;
        routes?: Array<{
          geometry: { coordinates: [number, number][] };
          legs: Array<{ duration: number; distance: number }>;
        }>;
      };
      if (data.code === 'Ok' && data.routes && data.routes[0]) {
        const route = data.routes[0];
        polyline = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        legDurations = route.legs.map((l) => Math.round(l.duration));
        legDistances = route.legs.map((l) => Math.round(l.distance));
      }
    }
  } catch {
    // Keep matrix-based leg metrics & straight-line polyline fallback
  }

  // Build response legs & ETAs
  const nowMs = Date.now();
  let cumulativeSec = 0;
  let totalDist = 0;

  const orderedStops: OptimizedStop[] = orderedNodes.map((node, idx) => {
    const role: OptimizedStop['role'] =
      idx === 0 ? 'start' : end && idx === orderedNodes.length - 1 ? 'end' : 'waypoint';

    if (idx === 0) {
      return {
        ...node,
        orderIndex: 0,
        role,
        arrivalEtaIso: new Date(nowMs).toISOString(),
      };
    }

    const prevNodeIdx = tsp.order[idx - 1];
    const curNodeIdx = tsp.order[idx];
    const dur = legDurations[idx - 1] ?? durations[prevNodeIdx][curNodeIdx];
    const dist = legDistances[idx - 1] ?? distances[prevNodeIdx][curNodeIdx];

    cumulativeSec += dur;
    totalDist += dist;

    const leg: RouteLeg = {
      fromStopId: orderedNodes[idx - 1].id,
      toStopId: node.id,
      durationSeconds: dur,
      distanceMeters: dist,
      trafficLevel: 'unknown',
      delaySeconds: 0,
    };

    return {
      ...node,
      orderIndex: idx,
      role,
      arrivalEtaIso: new Date(nowMs + cumulativeSec * 1000).toISOString(),
      legFromPrevious: leg,
    };
  });

  const savedDurationSeconds = Math.max(0, Math.round(tsp.originalCost - cumulativeSec));
  const savedDistanceMeters = Math.max(0, Math.round(originalDistanceMeters - totalDist));

  return {
    provider: 'free',
    liveTraffic: false,
    orderedStops,
    totalDurationSeconds: cumulativeSec,
    totalDistanceMeters: totalDist,
    originalDurationSeconds: Math.round(tsp.originalCost),
    originalDistanceMeters,
    savedDurationSeconds,
    savedDistanceMeters,
    polyline,
    computedAtIso: new Date(nowMs).toISOString(),
    warning,
  };
}
