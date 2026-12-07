import type {
  OptimizeRouteResponse,
  OptimizedStop,
  PlaceSuggestion,
  RouteLeg,
  StopInput,
  TrafficLevel,
} from '../../shared/types.js';
import { calculatePathCost, solveTspPath } from '../../server/tspSolver.js';

function classifyTomTomTraffic(durationSec: number, delaySec: number): TrafficLevel {
  const baseSec = Math.max(1, durationSec - delaySec);
  const ratio = durationSec / baseSec;
  if (ratio >= 1.35 || delaySec >= 300) return 'heavy';
  if (ratio >= 1.15 || delaySec >= 120) return 'moderate';
  return 'low';
}

export async function tomtomAutocomplete(query: string, apiKey: string): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const url = new URL(
    `https://api.tomtom.com/search/2/search/${encodeURIComponent(trimmed)}.json`
  );
  url.searchParams.set('key', apiKey);
  url.searchParams.set('countrySet', 'IL');
  url.searchParams.set('language', 'he-IL');
  url.searchParams.set('limit', '6');
  url.searchParams.set('typeahead', 'true');

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`TomTom Search error (${res.status})`);

  const data = (await res.json()) as {
    results?: Array<{
      id?: string;
      poi?: { name?: string };
      address?: {
        freeformAddress?: string;
        streetNameAndNumber?: string;
        municipality?: string;
      };
      position?: { lat: number; lon: number };
    }>;
  };

  const out: PlaceSuggestion[] = [];
  for (const r of data.results || []) {
    if (!r.position) continue;
    const addr = r.address?.freeformAddress || r.address?.streetNameAndNumber || trimmed;
    const label = r.poi?.name ? `${r.poi.name} — ${addr}` : addr;
    out.push({
      id: `tt-${r.id || `${r.position.lat},${r.position.lon}`}`,
      label,
      secondaryText: r.address?.municipality && !label.includes(r.address.municipality)
        ? r.address.municipality
        : undefined,
      lat: r.position.lat,
      lng: r.position.lon,
      provider: 'tomtom',
    });
  }
  return out;
}

export async function tomtomGeocode(
  query: string,
  apiKey: string
): Promise<{ address: string; lat: number; lng: number } | null> {
  const results = await tomtomAutocomplete(query, apiKey);
  if (results.length === 0 || results[0].lat === undefined || results[0].lng === undefined) {
    return null;
  }
  return {
    address: results[0].label,
    lat: results[0].lat,
    lng: results[0].lng,
  };
}

export async function tomtomReverseGeocode(
  lat: number,
  lng: number,
  apiKey: string
): Promise<string> {
  const url = new URL(`https://api.tomtom.com/search/2/reverseGeocode/${lat},${lng}.json`);
  url.searchParams.set('key', apiKey);
  url.searchParams.set('language', 'he-IL');

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`TomTom Reverse Geocode error (${res.status})`);

  const data = (await res.json()) as {
    addresses?: Array<{ address?: { freeformAddress?: string } }>;
  };
  return data.addresses?.[0]?.address?.freeformAddress || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

interface TomTomRouteResponse {
  routes?: Array<{
    summary: {
      lengthInMeters: number;
      travelTimeInSeconds: number;
      trafficDelayInSeconds?: number;
    };
    legs: Array<{
      summary: {
        lengthInMeters: number;
        travelTimeInSeconds: number;
        trafficDelayInSeconds?: number;
      };
      points?: Array<{ latitude: number; longitude: number }>;
    }>;
  }>;
  optimizedWaypoints?: Array<{ providedIndex: number; optimizedIndex: number }>;
}

async function callTomTomCalculateRoute(
  nodes: StopInput[],
  computeBestOrder: boolean,
  apiKey: string
): Promise<TomTomRouteResponse> {
  const locations = nodes.map((n) => `${n.lat},${n.lng}`).join(':');
  const url = new URL(`https://api.tomtom.com/routing/1/calculateRoute/${locations}/json`);
  url.searchParams.set('key', apiKey);
  url.searchParams.set('traffic', 'true');
  url.searchParams.set('departAt', 'now');
  url.searchParams.set('routeType', 'fastest');
  url.searchParams.set('travelMode', 'car');
  if (computeBestOrder) {
    url.searchParams.set('computeBestOrder', 'true');
  }

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    throw new Error(`TomTom Calculate Route error (${res.status})`);
  }
  return (await res.json()) as TomTomRouteResponse;
}

async function callTomTomMatrix(
  nodes: StopInput[],
  apiKey: string
): Promise<{ durations: number[][]; distances: number[][] }> {
  const points = nodes.map((n) => ({ point: { latitude: n.lat, longitude: n.lng } }));
  const res = await fetch(`https://api.tomtom.com/routing/matrix/2?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      origins: points,
      destinations: points,
      options: {
        departAt: 'now',
        traffic: 'live',
        routeType: 'fastest',
        travelMode: 'car',
      },
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    throw new Error(`TomTom Matrix error (${res.status})`);
  }

  const payload = (await res.json()) as {
    data?: Array<{
      originIndex: number;
      destinationIndex: number;
      routeSummary?: {
        lengthInMeters: number;
        travelTimeInSeconds: number;
        trafficDelayInSeconds?: number;
      };
    }>;
  };

  const n = nodes.length;
  const durations: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 0 : 1e9))
  );
  const distances: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 0 : 1e9))
  );

  for (const cell of payload.data || []) {
    if (cell.routeSummary) {
      durations[cell.originIndex][cell.destinationIndex] = Math.round(
        cell.routeSummary.travelTimeInSeconds
      );
      distances[cell.originIndex][cell.destinationIndex] = Math.round(
        cell.routeSummary.lengthInMeters
      );
    }
  }

  return { durations, distances };
}

export async function tomtomOptimizeRoute(
  start: StopInput,
  stops: StopInput[],
  end: StopInput | null | undefined,
  apiKey: string
): Promise<OptimizeRouteResponse> {
  const nowMs = Date.now();
  let orderedNodes: StopInput[];
  let routeData: TomTomRouteResponse;
  let originalDurationSeconds = 0;
  let originalDistanceMeters = 0;

  if (end) {
    // Fixed destination: use TomTom native live-traffic computeBestOrder
    const inputNodes = [start, ...stops, end];
    routeData = await callTomTomCalculateRoute(inputNodes, stops.length > 1, apiKey);
    const route = routeData.routes?.[0];
    if (!route) throw new Error('TomTom returned no route');

    if (routeData.optimizedWaypoints && routeData.optimizedWaypoints.length === stops.length) {
      const reordered = new Array<StopInput>(stops.length);
      for (const wp of routeData.optimizedWaypoints) {
        reordered[wp.optimizedIndex] = stops[wp.providedIndex];
      }
      orderedNodes = [start, ...reordered, end];
    } else {
      orderedNodes = inputNodes;
    }

    originalDurationSeconds = Math.round(route.summary.travelTimeInSeconds);
    originalDistanceMeters = Math.round(route.summary.lengthInMeters);

    const changed =
      routeData.optimizedWaypoints?.some((wp) => wp.providedIndex !== wp.optimizedIndex) ?? false;
    if (changed) {
      try {
        const origData = await callTomTomCalculateRoute(inputNodes, false, apiKey);
        if (origData.routes?.[0]) {
          originalDurationSeconds = Math.round(origData.routes[0].summary.travelTimeInSeconds);
          originalDistanceMeters = Math.round(origData.routes[0].summary.lengthInMeters);
        }
      } catch {
        // Keep optimized metrics if comparison call fails
      }
    }
  } else if (stops.length === 1) {
    orderedNodes = [start, stops[0]];
    routeData = await callTomTomCalculateRoute(orderedNodes, false, apiKey);
    const route = routeData.routes?.[0];
    if (!route) throw new Error('TomTom returned no route');
    originalDurationSeconds = Math.round(route.summary.travelTimeInSeconds);
    originalDistanceMeters = Math.round(route.summary.lengthInMeters);
  } else {
    // Open-ended drop-off route: live-traffic Matrix v2 + exact TSP solver + full polyline route
    const allNodes = [start, ...stops];
    const { durations, distances } = await callTomTomMatrix(allNodes, apiKey);
    const tsp = solveTspPath(durations, { startIndex: 0 });
    orderedNodes = tsp.order.map((idx) => allNodes[idx]);

    originalDurationSeconds = Math.round(tsp.originalCost);
    originalDistanceMeters = Math.round(
      calculatePathCost(
        distances,
        allNodes.map((_, i) => i)
      )
    );

    routeData = await callTomTomCalculateRoute(orderedNodes, false, apiKey);
  }

  const route = routeData.routes?.[0];
  if (!route) throw new Error('TomTom returned no route');

  let cumulativeSec = 0;
  let totalDist = 0;
  const polyline: [number, number][] = [];

  const orderedStops: OptimizedStop[] = orderedNodes.map((node, idx) => {
    const role: OptimizedStop['role'] =
      idx === 0 ? 'start' : end && idx === orderedNodes.length - 1 ? 'end' : 'waypoint';

    if (idx === 0) {
      return { ...node, orderIndex: 0, role, arrivalEtaIso: new Date(nowMs).toISOString() };
    }

    const tLeg = route.legs[idx - 1];
    const dur = Math.round(tLeg?.summary?.travelTimeInSeconds ?? 0);
    const delaySec = Math.round(tLeg?.summary?.trafficDelayInSeconds ?? 0);
    const dist = Math.round(tLeg?.summary?.lengthInMeters ?? 0);

    if (tLeg?.points) {
      for (const pt of tLeg.points) {
        polyline.push([pt.latitude, pt.longitude]);
      }
    }

    cumulativeSec += dur;
    totalDist += dist;

    const leg: RouteLeg = {
      fromStopId: orderedNodes[idx - 1].id,
      toStopId: node.id,
      durationSeconds: dur,
      staticDurationSeconds: Math.max(0, dur - delaySec),
      distanceMeters: dist,
      trafficLevel: classifyTomTomTraffic(dur, delaySec),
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

  return {
    provider: 'tomtom',
    liveTraffic: true,
    orderedStops,
    totalDurationSeconds: cumulativeSec,
    totalDistanceMeters: totalDist,
    originalDurationSeconds: Math.max(originalDurationSeconds, cumulativeSec),
    originalDistanceMeters: Math.max(originalDistanceMeters, totalDist),
    savedDurationSeconds: Math.max(0, originalDurationSeconds - cumulativeSec),
    savedDistanceMeters: Math.max(0, originalDistanceMeters - totalDist),
    polyline: polyline.length >= 2 ? polyline : orderedNodes.map((n) => [n.lat, n.lng]),
    computedAtIso: new Date(nowMs).toISOString(),
  };
}
