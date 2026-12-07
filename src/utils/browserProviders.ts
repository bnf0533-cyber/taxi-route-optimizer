import type {
  GeocodeBatchItemResult,
  OptimizeRouteRequest,
  OptimizeRouteResponse,
  OptimizedStop,
  PlaceSuggestion,
  RouteLeg,
  StopInput,
  TrafficLevel,
} from '../../shared/types';
import { decodePolyline } from '../../server/polyline';
import { calculatePathCost, solveTspPath } from '../../server/tspSolver';
import {
  tomtomAutocomplete,
  tomtomGeocode,
  tomtomOptimizeRoute,
  tomtomReverseGeocode,
} from './tomtomProvider';
import type { ParsedWhatsAppLine } from './whatsappParser';

const ISRAEL_BBOX = '34.2,29.4,35.9,33.4';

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
    coordinates: [number, number];
  };
}

function formatNominatimLabel(item: NominatimItem): { label: string; secondary?: string } {
  const a = item.address;
  if (!a) return { label: item.display_name };
  const streetPart = [a.road, a.house_number].filter(Boolean).join(' ');
  const cityPart = a.city || a.town || a.village || a.suburb || a.neighbourhood || '';
  if (streetPart && cityPart) {
    return { label: `${streetPart}, ${cityPart}`, secondary: a.suburb && a.suburb !== cityPart ? a.suburb : undefined };
  }
  if (streetPart) return { label: streetPart, secondary: cityPart || undefined };
  if (cityPart) return { label: cityPart, secondary: item.display_name };
  return { label: item.display_name };
}

function formatPhotonLabel(p: PhotonFeature['properties']): { label: string; secondary?: string } {
  const streetPart = [p.street, p.housenumber].filter(Boolean).join(' ');
  const cityPart = p.city || p.locality || p.district || '';
  if (p.name && streetPart && p.name !== p.street) {
    return { label: `${p.name} (${streetPart})`, secondary: cityPart || undefined };
  }
  const primary = streetPart || p.name || cityPart || 'כתובת';
  if (cityPart && primary !== cityPart) {
    return { label: `${primary}, ${cityPart}`, secondary: p.district && p.district !== cityPart ? p.district : undefined };
  }
  return { label: primary, secondary: p.district || undefined };
}

function haversineMeters(a: StopInput, b: StopInput): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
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

function parseGoogleDurationSeconds(duration?: string): number {
  if (!duration) return 0;
  const match = duration.match(/^(\d+(?:\.\d+)?)s$/);
  return match ? Math.round(Number(match[1])) : 0;
}

function classifyTraffic(durationSec: number, staticDurationSec?: number): { level: TrafficLevel; delaySec: number } {
  if (!staticDurationSec || staticDurationSec <= 0) return { level: 'unknown', delaySec: 0 };
  const delaySec = Math.max(0, durationSec - staticDurationSec);
  const ratio = durationSec / staticDurationSec;
  if (ratio >= 1.35 || delaySec >= 300) return { level: 'heavy', delaySec };
  if (ratio >= 1.15 || delaySec >= 120) return { level: 'moderate', delaySec };
  return { level: 'low', delaySec };
}

export async function browserAutocomplete(
  query: string,
  googleKey?: string,
  tomtomKey?: string
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  if (tomtomKey) {
    try {
      const results = await tomtomAutocomplete(trimmed, tomtomKey);
      if (results.length > 0) return results;
    } catch {
      // Fallback
    }
  }

  if (googleKey) {
    try {
      const res = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': googleKey },
        body: JSON.stringify({ input: trimmed, includedRegionCodes: ['IL'], languageCode: 'he' }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          suggestions?: Array<{
            placePrediction?: {
              placeId: string;
              structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } };
              text?: { text: string };
            };
          }>;
        };
        const out: PlaceSuggestion[] = [];
        for (const s of data.suggestions || []) {
          const p = s.placePrediction;
          if (!p) continue;
          out.push({
            id: p.placeId,
            label: p.structuredFormat?.mainText?.text || p.text?.text || '',
            secondaryText: p.structuredFormat?.secondaryText?.text,
            provider: 'google',
          });
        }
        if (out.length > 0) return out;
      }
    } catch {
      // Fallback to free provider
    }
  }

  // Free: Nominatim
  try {
    const nomUrl = new URL('https://nominatim.openstreetmap.org/search');
    nomUrl.searchParams.set('q', trimmed);
    nomUrl.searchParams.set('format', 'jsonv2');
    nomUrl.searchParams.set('addressdetails', '1');
    nomUrl.searchParams.set('countrycodes', 'il');
    nomUrl.searchParams.set('accept-language', 'he');
    nomUrl.searchParams.set('limit', '6');

    const res = await fetch(nomUrl.toString());
    if (res.ok) {
      const items = (await res.json()) as NominatimItem[];
      const seen = new Set<string>();
      const results: PlaceSuggestion[] = [];
      for (const item of items) {
        const { label, secondary } = formatNominatimLabel(item);
        if (seen.has(label)) continue;
        seen.add(label);
        results.push({
          id: `nom-${item.place_id}`,
          label,
          secondaryText: secondary,
          lat: Number(item.lat),
          lng: Number(item.lon),
          provider: 'free',
        });
      }
      if (results.length > 0) return results;
    }
  } catch {
    // Fallback to Photon
  }

  // Free fallback: Photon
  try {
    const photonUrl = new URL('https://photon.komoot.io/api/');
    photonUrl.searchParams.set('q', trimmed);
    photonUrl.searchParams.set('bbox', ISRAEL_BBOX);
    photonUrl.searchParams.set('lat', '32.0853');
    photonUrl.searchParams.set('lon', '34.7818');
    photonUrl.searchParams.set('limit', '6');
    const res = await fetch(photonUrl.toString());
    if (res.ok) {
      const data = (await res.json()) as { features?: PhotonFeature[] };
      return (data.features || [])
        .filter((f) => !f.properties.countrycode || f.properties.countrycode.toUpperCase() === 'IL')
        .map((f, idx) => {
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

export async function browserPlaceDetails(
  placeId: string,
  googleKey: string
): Promise<{ address: string; lat: number; lng: number }> {
  const res = await fetch(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=he`,
    {
      headers: {
        'X-Goog-Api-Key': googleKey,
        'X-Goog-FieldMask': 'formattedAddress,location',
      },
    }
  );
  if (!res.ok) throw new Error('לא ניתן לטעון את פרטי הכתובת');
  const data = (await res.json()) as {
    formattedAddress?: string;
    location?: { latitude: number; longitude: number };
  };
  if (!data.location) throw new Error('לא נמצא מיקום לכתובת');
  return {
    address: data.formattedAddress || placeId,
    lat: data.location.latitude,
    lng: data.location.longitude,
  };
}

export async function browserReverseGeocode(
  lat: number,
  lng: number,
  tomtomKey?: string
): Promise<string> {
  if (tomtomKey) {
    try {
      return await tomtomReverseGeocode(lat, lng, tomtomKey);
    } catch {
      // Fallback
    }
  }
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('accept-language', 'he');
    const res = await fetch(url.toString());
    if (res.ok) {
      const item = (await res.json()) as NominatimItem;
      const { label } = formatNominatimLabel(item);
      if (label) return label;
    }
  } catch {
    // Fallback
  }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

async function browserGoogleTextGeocode(
  query: string,
  googleKey: string
): Promise<{ address: string; lat: number; lng: number } | null> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': googleKey,
      'X-Goog-FieldMask': 'places.formattedAddress,places.location',
    },
    body: JSON.stringify({ textQuery: query, regionCode: 'IL', languageCode: 'he', pageSize: 1 }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    places?: Array<{ formattedAddress?: string; location?: { latitude: number; longitude: number } }>;
  };
  const top = data.places?.[0];
  if (!top?.location) return null;
  return {
    address: top.formattedAddress || query,
    lat: top.location.latitude,
    lng: top.location.longitude,
  };
}

export async function browserGeocodeBatch(
  items: ParsedWhatsAppLine[],
  googleKey?: string,
  tomtomKey?: string
): Promise<GeocodeBatchItemResult[]> {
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
        resolved = await browserGoogleTextGeocode(item.query, googleKey);
      } catch {
        resolved = null;
      }
    }

    if (!resolved) {
      if (i > 0) await new Promise((r) => setTimeout(r, 350));
      const suggestions = await browserAutocomplete(item.query);
      if (suggestions[0]?.lat !== undefined && suggestions[0]?.lng !== undefined) {
        resolved = {
          address: suggestions[0].label,
          lat: suggestions[0].lat,
          lng: suggestions[0].lng,
        };
      }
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
      results.push({ ...item, success: false, error: 'לא נמצאה כתובת מתאימה בישראל' });
    }
  }
  return results;
}

async function browserGoogleOptimize(
  start: StopInput,
  stops: StopInput[],
  end: StopInput | null | undefined,
  apiKey: string
): Promise<OptimizeRouteResponse> {
  const nowMs = Date.now();
  const departureTime = new Date(nowMs + 60_000).toISOString();

  const computeRoutes = async (
    origin: StopInput,
    dest: StopInput,
    intermediates: StopInput[],
    optimizeOrder: boolean
  ) => {
    const body: Record<string, unknown> = {
      origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
      destination: { location: { latLng: { latitude: dest.lat, longitude: dest.lng } } },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
      departureTime,
      languageCode: 'he',
      units: 'METRIC',
    };
    if (intermediates.length > 0) {
      body.intermediates = intermediates.map((s) => ({
        location: { latLng: { latitude: s.lat, longitude: s.lng } },
      }));
      if (optimizeOrder) body.optimizeWaypointOrder = true;
    }
    const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.duration,routes.legs.staticDuration,routes.legs.distanceMeters,routes.optimizedIntermediateWaypointIndex',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Google Routes error (${res.status})`);
    const data = (await res.json()) as {
      routes?: Array<{
        distanceMeters?: number;
        duration?: string;
        polyline?: { encodedPolyline?: string };
        legs?: Array<{ distanceMeters?: number; duration?: string; staticDuration?: string }>;
        optimizedIntermediateWaypointIndex?: number[];
      }>;
    };
    const route = data.routes?.[0];
    if (!route) throw new Error('No Google route returned');
    return route;
  };

  let orderedNodes: StopInput[];
  let route: Awaited<ReturnType<typeof computeRoutes>>;
  let originalDur = 0;
  let originalDist = 0;

  if (end) {
    route = await computeRoutes(start, end, stops, stops.length > 1);
    const optIdx = route.optimizedIntermediateWaypointIndex;
    const orderedMid = optIdx && optIdx.length === stops.length ? optIdx.map((i) => stops[i]) : stops;
    orderedNodes = [start, ...orderedMid, end];
    originalDur = parseGoogleDurationSeconds(route.duration);
    originalDist = route.distanceMeters ?? 0;
  } else if (stops.length === 1) {
    route = await computeRoutes(start, stops[0], [], false);
    orderedNodes = [start, stops[0]];
    originalDur = parseGoogleDurationSeconds(route.duration);
    originalDist = route.distanceMeters ?? 0;
  } else {
    const allNodes = [start, ...stops];
    const waypoints = allNodes.map((n) => ({
      waypoint: { location: { latLng: { latitude: n.lat, longitude: n.lng } } },
    }));
    const matRes = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,distanceMeters,condition',
      },
      body: JSON.stringify({
        origins: waypoints,
        destinations: waypoints,
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
        departureTime,
      }),
    });
    if (!matRes.ok) throw new Error(`Google Matrix error (${matRes.status})`);
    const elements = (await matRes.json()) as Array<{
      originIndex: number;
      destinationIndex: number;
      duration?: string;
      distanceMeters?: number;
      condition?: string;
    }>;
    const n = allNodes.length;
    const durations: number[][] = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? 0 : 1e9))
    );
    const distances: number[][] = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => (i === j ? 0 : 1e9))
    );
    for (const el of elements) {
      if (el.condition === 'ROUTE_EXISTS') {
        durations[el.originIndex][el.destinationIndex] = parseGoogleDurationSeconds(el.duration);
        distances[el.originIndex][el.destinationIndex] = el.distanceMeters ?? 0;
      }
    }
    const tsp = solveTspPath(durations, { startIndex: 0 });
    orderedNodes = tsp.order.map((idx) => allNodes[idx]);
    originalDur = Math.round(tsp.originalCost);
    originalDist = Math.round(calculatePathCost(distances, allNodes.map((_, i) => i)));
    route = await computeRoutes(
      orderedNodes[0],
      orderedNodes[orderedNodes.length - 1],
      orderedNodes.slice(1, -1),
      false
    );
  }

  let cumulativeSec = 0;
  let totalDist = 0;
  const legs = route.legs || [];
  const orderedStops: OptimizedStop[] = orderedNodes.map((node, idx) => {
    const role: OptimizedStop['role'] =
      idx === 0 ? 'start' : end && idx === orderedNodes.length - 1 ? 'end' : 'waypoint';
    if (idx === 0) {
      return { ...node, orderIndex: 0, role, arrivalEtaIso: new Date(nowMs).toISOString() };
    }
    const gLeg = legs[idx - 1];
    const dur = parseGoogleDurationSeconds(gLeg?.duration);
    const staticDur = parseGoogleDurationSeconds(gLeg?.staticDuration) || undefined;
    const dist = gLeg?.distanceMeters ?? 0;
    const { level, delaySec } = classifyTraffic(dur, staticDur);
    cumulativeSec += dur;
    totalDist += dist;
    const leg: RouteLeg = {
      fromStopId: orderedNodes[idx - 1].id,
      toStopId: node.id,
      durationSeconds: dur,
      staticDurationSeconds: staticDur,
      distanceMeters: dist,
      trafficLevel: level,
      delaySeconds: delaySec,
    };
    return {
      ...node,
      orderIndex: idx,
      role,
      arrivalEtaIso: new Date(nowMs + cumulativeSec * 1000).toISOString(),
      legFromPrevious: leg,
    };
  });

  const polyline = route.polyline?.encodedPolyline
    ? decodePolyline(route.polyline.encodedPolyline)
    : orderedNodes.map((n): [number, number] => [n.lat, n.lng]);

  return {
    provider: 'google',
    liveTraffic: true,
    orderedStops,
    totalDurationSeconds: cumulativeSec,
    totalDistanceMeters: totalDist,
    originalDurationSeconds: Math.max(originalDur, cumulativeSec),
    originalDistanceMeters: Math.max(originalDist, totalDist),
    savedDurationSeconds: Math.max(0, originalDur - cumulativeSec),
    savedDistanceMeters: Math.max(0, originalDist - totalDist),
    polyline,
    computedAtIso: new Date(nowMs).toISOString(),
  };
}

async function browserFreeOptimize(
  start: StopInput,
  stops: StopInput[],
  end?: StopInput | null
): Promise<OptimizeRouteResponse> {
  const allNodes: StopInput[] = [start, ...stops, ...(end ? [end] : [])];
  const endIndex = end ? allNodes.length - 1 : undefined;

  let durations: number[][];
  let distances: number[][];
  let warning: string | undefined;

  try {
    const coords = allNodes.map((p) => `${p.lng},${p.lat}`).join(';');
    const res = await fetch(
      `https://router.project-osrm.org/table/v1/driving/${coords}?annotations=duration,distance`
    );
    if (!res.ok) throw new Error('OSRM error');
    const data = (await res.json()) as {
      code: string;
      durations?: (number | null)[][];
      distances?: (number | null)[][];
    };
    if (data.code !== 'Ok' || !data.durations || !data.distances) throw new Error('OSRM invalid');
    const fallback = buildFallbackMatrices(allNodes);
    durations = data.durations.map((row, i) =>
      row.map((v, j) => (v === null || !Number.isFinite(v) ? fallback.durations[i][j] : Math.round(v)))
    );
    distances = data.distances.map((row, i) =>
      row.map((v, j) => (v === null || !Number.isFinite(v) ? fallback.distances[i][j] : Math.round(v)))
    );
  } catch {
    const fallback = buildFallbackMatrices(allNodes);
    durations = fallback.durations;
    distances = fallback.distances;
    warning = 'שרת הכבישים החינמי (OSRM) לא היה זמין זמנית — חושב אומדן מרחקים חלופי.';
  }

  const tsp = solveTspPath(durations, { startIndex: 0, endIndex });
  const orderedNodes = tsp.order.map((idx) => allNodes[idx]);
  const originalDistanceMeters = Math.round(calculatePathCost(distances, allNodes.map((_, i) => i)));

  let polyline: [number, number][] = orderedNodes.map((n) => [n.lat, n.lng]);
  let legDurations: number[] = [];
  let legDistances: number[] = [];

  try {
    const orderedCoords = orderedNodes.map((p) => `${p.lng},${p.lat}`).join(';');
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${orderedCoords}?overview=full&geometries=geojson`
    );
    if (res.ok) {
      const data = (await res.json()) as {
        code: string;
        routes?: Array<{
          geometry: { coordinates: [number, number][] };
          legs: Array<{ duration: number; distance: number }>;
        }>;
      };
      if (data.code === 'Ok' && data.routes?.[0]) {
        polyline = data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        legDurations = data.routes[0].legs.map((l) => Math.round(l.duration));
        legDistances = data.routes[0].legs.map((l) => Math.round(l.distance));
      }
    }
  } catch {
    // Keep fallback
  }

  const nowMs = Date.now();
  let cumulativeSec = 0;
  let totalDist = 0;

  const orderedStops: OptimizedStop[] = orderedNodes.map((node, idx) => {
    const role: OptimizedStop['role'] =
      idx === 0 ? 'start' : end && idx === orderedNodes.length - 1 ? 'end' : 'waypoint';
    if (idx === 0) {
      return { ...node, orderIndex: 0, role, arrivalEtaIso: new Date(nowMs).toISOString() };
    }
    const prevIdx = tsp.order[idx - 1];
    const curIdx = tsp.order[idx];
    const dur = legDurations[idx - 1] ?? durations[prevIdx][curIdx];
    const dist = legDistances[idx - 1] ?? distances[prevIdx][curIdx];
    cumulativeSec += dur;
    totalDist += dist;
    return {
      ...node,
      orderIndex: idx,
      role,
      arrivalEtaIso: new Date(nowMs + cumulativeSec * 1000).toISOString(),
      legFromPrevious: {
        fromStopId: orderedNodes[idx - 1].id,
        toStopId: node.id,
        durationSeconds: dur,
        distanceMeters: dist,
        trafficLevel: 'unknown',
        delaySeconds: 0,
      },
    };
  });

  return {
    provider: 'free',
    liveTraffic: false,
    orderedStops,
    totalDurationSeconds: cumulativeSec,
    totalDistanceMeters: totalDist,
    originalDurationSeconds: Math.round(tsp.originalCost),
    originalDistanceMeters,
    savedDurationSeconds: Math.max(0, Math.round(tsp.originalCost - cumulativeSec)),
    savedDistanceMeters: Math.max(0, Math.round(originalDistanceMeters - totalDist)),
    polyline,
    computedAtIso: new Date(nowMs).toISOString(),
    warning,
  };
}

export async function browserOptimizeRoute(
  payload: OptimizeRouteRequest,
  googleKey?: string,
  tomtomKey?: string
): Promise<OptimizeRouteResponse> {
  if (tomtomKey) {
    try {
      return await tomtomOptimizeRoute(payload.start, payload.stops, payload.end, tomtomKey);
    } catch {
      if (!googleKey) {
        const fallback = await browserFreeOptimize(payload.start, payload.stops, payload.end);
        fallback.warning =
          'לא ניתן היה להתחבר ל-TomTom API (בדוק את המפתח בהגדרות) — המסלול חושב במנוע החינמי.';
        return fallback;
      }
    }
  }
  if (googleKey && payload.preferGoogle !== false) {
    try {
      return await browserGoogleOptimize(payload.start, payload.stops, payload.end, googleKey);
    } catch {
      const fallback = await browserFreeOptimize(payload.start, payload.stops, payload.end);
      fallback.warning =
        'לא ניתן היה להתחבר ל-Google Maps API (בדוק את המפתח או ההרשאות) — המסלול חושב במנוע החינמי.';
      return fallback;
    }
  }
  return browserFreeOptimize(payload.start, payload.stops, payload.end);
}
