import type {
  OptimizeRouteResponse,
  OptimizedStop,
  PlaceSuggestion,
  RouteLeg,
  StopInput,
  TrafficLevel,
} from '../shared/types.js';
import { decodePolyline } from './polyline.js';
import { calculatePathCost, solveTspPath } from './tspSolver.js';

function parseGoogleDurationSeconds(duration?: string): number {
  if (!duration) return 0;
  // Format is e.g. "1234s"
  const match = duration.match(/^(\d+(?:\.\d+)?)s$/);
  return match ? Math.round(Number(match[1])) : 0;
}

function classifyTraffic(durationSec: number, staticDurationSec?: number): { level: TrafficLevel; delaySec: number } {
  if (!staticDurationSec || staticDurationSec <= 0) {
    return { level: 'unknown', delaySec: 0 };
  }
  const delaySec = Math.max(0, durationSec - staticDurationSec);
  const ratio = durationSec / staticDurationSec;
  if (ratio >= 1.35 || delaySec >= 300) {
    return { level: 'heavy', delaySec };
  }
  if (ratio >= 1.15 || delaySec >= 120) {
    return { level: 'moderate', delaySec };
  }
  return { level: 'low', delaySec };
}

export async function googleAutocomplete(query: string, apiKey: string): Promise<PlaceSuggestion[]> {
  const res = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
    },
    body: JSON.stringify({
      input: query,
      includedRegionCodes: ['IL'],
      languageCode: 'he',
    }),
    signal: AbortSignal.timeout(6000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Places Autocomplete error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as {
    suggestions?: Array<{
      placePrediction?: {
        placeId: string;
        structuredFormat?: {
          mainText?: { text: string };
          secondaryText?: { text: string };
        };
        text?: { text: string };
      };
    }>;
  };

  const results: PlaceSuggestion[] = [];
  for (const s of data.suggestions || []) {
    const pred = s.placePrediction;
    if (!pred) continue;
    results.push({
      id: pred.placeId,
      label: pred.structuredFormat?.mainText?.text || pred.text?.text || '',
      secondaryText: pred.structuredFormat?.secondaryText?.text,
      provider: 'google',
    });
  }
  return results;
}

export async function googlePlaceDetails(
  placeId: string,
  apiKey: string
): Promise<{ address: string; lat: number; lng: number }> {
  const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=he`, {
    headers: {
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'formattedAddress,location',
    },
    signal: AbortSignal.timeout(6000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Place Details error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as {
    formattedAddress?: string;
    location?: { latitude: number; longitude: number };
  };

  if (!data.location) {
    throw new Error('Google Place Details returned no location');
  }

  return {
    address: data.formattedAddress || placeId,
    lat: data.location.latitude,
    lng: data.location.longitude,
  };
}

export async function googleGeocode(
  query: string,
  apiKey: string
): Promise<{ address: string; lat: number; lng: number } | null> {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('address', query);
  url.searchParams.set('region', 'il');
  url.searchParams.set('language', 'he');
  url.searchParams.set('key', apiKey);

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(6000) });
  if (!res.ok) {
    throw new Error(`Google Geocode HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    status: string;
    results?: Array<{
      formatted_address: string;
      geometry: { location: { lat: number; lng: number } };
    }>;
  };

  if (data.status !== 'OK' || !data.results || data.results.length === 0) {
    return null;
  }

  const top = data.results[0];
  return {
    address: top.formatted_address,
    lat: top.geometry.location.lat,
    lng: top.geometry.location.lng,
  };
}

export async function googleReverseGeocode(lat: number, lng: number, apiKey: string): Promise<string> {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('latlng', `${lat},${lng}`);
  url.searchParams.set('language', 'he');
  url.searchParams.set('key', apiKey);

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(6000) });
  if (!res.ok) {
    throw new Error(`Google Reverse Geocode HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    status: string;
    results?: Array<{ formatted_address: string }>;
  };

  if (data.status === 'OK' && data.results && data.results[0]) {
    return data.results[0].formatted_address;
  }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

interface GoogleRouteLeg {
  distanceMeters?: number;
  duration?: string;
  staticDuration?: string;
}

interface GoogleComputeRoutesResponse {
  routes?: Array<{
    distanceMeters?: number;
    duration?: string;
    staticDuration?: string;
    polyline?: { encodedPolyline?: string };
    legs?: GoogleRouteLeg[];
    optimizedIntermediateWaypointIndex?: number[];
  }>;
}

async function callComputeRoutes(
  origin: StopInput,
  destination: StopInput,
  intermediates: StopInput[],
  optimizeWaypointOrder: boolean,
  apiKey: string
): Promise<GoogleComputeRoutesResponse> {
  const departureTime = new Date(Date.now() + 60_000).toISOString();

  const body: Record<string, unknown> = {
    origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
    destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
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
    if (optimizeWaypointOrder) {
      body.optimizeWaypointOrder = true;
    }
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
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Routes API error (${res.status}): ${errText}`);
  }

  return (await res.json()) as GoogleComputeRoutesResponse;
}

async function callComputeRouteMatrix(
  nodes: StopInput[],
  apiKey: string
): Promise<{ durations: number[][]; distances: number[][] }> {
  const departureTime = new Date(Date.now() + 60_000).toISOString();
  const waypoints = nodes.map((n) => ({
    waypoint: { location: { latLng: { latitude: n.lat, longitude: n.lng } } },
  }));

  const res = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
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
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Route Matrix error (${res.status}): ${errText}`);
  }

  const elements = (await res.json()) as Array<{
    originIndex: number;
    destinationIndex: number;
    duration?: string;
    distanceMeters?: number;
    condition?: string;
  }>;

  const n = nodes.length;
  const durations = Array.from({ length: n }, () => Array(n).fill(1e9));
  const distances = Array.from({ length: n }, () => Array(n).fill(1e9));

  for (let i = 0; i < n; i++) {
    durations[i][i] = 0;
    distances[i][i] = 0;
  }

  for (const el of elements) {
    if (el.condition === 'ROUTE_EXISTS') {
      durations[el.originIndex][el.destinationIndex] = parseGoogleDurationSeconds(el.duration);
      distances[el.originIndex][el.destinationIndex] = el.distanceMeters ?? 0;
    }
  }

  return { durations, distances };
}

export async function googleOptimizeRoute(
  start: StopInput,
  stops: StopInput[],
  end: StopInput | null | undefined,
  apiKey: string
): Promise<OptimizeRouteResponse> {
  const nowMs = Date.now();
  let orderedNodes: StopInput[];
  let originalDurationSeconds = 0;
  let originalDistanceMeters = 0;

  // Case A: Fixed End Destination -> Google native optimizeWaypointOrder + live traffic
  if (end) {
    const optimizedResp = await callComputeRoutes(start, end, stops, stops.length > 1, apiKey);
    const route = optimizedResp.routes?.[0];
    if (!route) throw new Error('Google Routes returned no route');

    const optIndices = route.optimizedIntermediateWaypointIndex;
    const orderedIntermediates =
      optIndices && optIndices.length === stops.length
        ? optIndices.map((idx) => stops[idx])
        : stops;

    orderedNodes = [start, ...orderedIntermediates, end];

    // If order changed, estimate original duration/distance for comparison
    const orderChanged =
      optIndices && optIndices.some((idx, pos) => idx !== pos);

    const optTotalDur = parseGoogleDurationSeconds(route.duration);
    const optTotalDist = route.distanceMeters ?? 0;

    if (orderChanged) {
      try {
        const origResp = await callComputeRoutes(start, end, stops, false, apiKey);
        const origRoute = origResp.routes?.[0];
        originalDurationSeconds = parseGoogleDurationSeconds(origRoute?.duration) || optTotalDur;
        originalDistanceMeters = origRoute?.distanceMeters ?? optTotalDist;
      } catch {
        originalDurationSeconds = optTotalDur;
        originalDistanceMeters = optTotalDist;
      }
    } else {
      originalDurationSeconds = optTotalDur;
      originalDistanceMeters = optTotalDist;
    }

    return buildGoogleResponse(
      orderedNodes,
      route,
      originalDurationSeconds,
      originalDistanceMeters,
      true,
      nowMs
    );
  }

  // Case B: Open-ended route (passenger drop-offs — any stop can be last)
  if (stops.length === 1) {
    const resp = await callComputeRoutes(start, stops[0], [], false, apiKey);
    const route = resp.routes?.[0];
    if (!route) throw new Error('Google Routes returned no route');
    const dur = parseGoogleDurationSeconds(route.duration);
    const dist = route.distanceMeters ?? 0;
    return buildGoogleResponse([start, stops[0]], route, dur, dist, false, nowMs);
  }

  // Use live-traffic Route Matrix + Exact TSP Solver for open-ended drop-off optimization
  const allNodes = [start, ...stops];
  const { durations, distances } = await callComputeRouteMatrix(allNodes, apiKey);
  const tsp = solveTspPath(durations, { startIndex: 0 });
  orderedNodes = tsp.order.map((idx) => allNodes[idx]);

  originalDurationSeconds = Math.round(tsp.originalCost);
  originalDistanceMeters = Math.round(
    calculatePathCost(
      distances,
      allNodes.map((_, i) => i)
    )
  );

  // Fetch full detailed live-traffic route & polyline for the winning order
  const dest = orderedNodes[orderedNodes.length - 1];
  const intermediates = orderedNodes.slice(1, -1);
  const finalResp = await callComputeRoutes(start, dest, intermediates, false, apiKey);
  const route = finalResp.routes?.[0];
  if (!route) throw new Error('Google Routes returned no route');

  return buildGoogleResponse(
    orderedNodes,
    route,
    originalDurationSeconds,
    originalDistanceMeters,
    false,
    nowMs
  );
}

function buildGoogleResponse(
  orderedNodes: StopInput[],
  route: NonNullable<GoogleComputeRoutesResponse['routes']>[number],
  originalDurationSeconds: number,
  originalDistanceMeters: number,
  hasFixedEnd: boolean,
  nowMs: number
): OptimizeRouteResponse {
  const legs = route.legs || [];
  let cumulativeSec = 0;
  let totalDist = 0;

  const orderedStops: OptimizedStop[] = orderedNodes.map((node, idx) => {
    const role: OptimizedStop['role'] =
      idx === 0 ? 'start' : hasFixedEnd && idx === orderedNodes.length - 1 ? 'end' : 'waypoint';

    if (idx === 0) {
      return {
        ...node,
        orderIndex: 0,
        role,
        arrivalEtaIso: new Date(nowMs).toISOString(),
      };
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
    originalDurationSeconds: Math.max(originalDurationSeconds, cumulativeSec),
    originalDistanceMeters: Math.max(originalDistanceMeters, totalDist),
    savedDurationSeconds: Math.max(0, originalDurationSeconds - cumulativeSec),
    savedDistanceMeters: Math.max(0, originalDistanceMeters - totalDist),
    polyline,
    computedAtIso: new Date(nowMs).toISOString(),
  };
}
