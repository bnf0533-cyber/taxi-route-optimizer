export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface PlaceSuggestion {
  id: string;
  label: string;
  secondaryText?: string;
  lat?: number;
  lng?: number;
  provider: 'tomtom' | 'google' | 'free';
}

export interface StopInput {
  id: string;
  address: string;
  lat: number;
  lng: number;
  passengerName?: string;
  phone?: string;
  note?: string;
}

export type TrafficLevel = 'low' | 'moderate' | 'heavy' | 'unknown';

export interface RouteLeg {
  fromStopId: string;
  toStopId: string;
  durationSeconds: number;
  staticDurationSeconds?: number;
  distanceMeters: number;
  trafficLevel: TrafficLevel;
  delaySeconds: number;
}

export interface OptimizedStop extends StopInput {
  orderIndex: number; // 0 = start, 1..N = stops
  role: 'start' | 'waypoint' | 'end';
  arrivalEtaIso: string;
  legFromPrevious?: RouteLeg;
}

export interface OptimizeRouteRequest {
  start: StopInput;
  stops: StopInput[];
  end?: StopInput | null;
  preferGoogle?: boolean;
}

export interface OptimizeRouteResponse {
  provider: 'tomtom' | 'google' | 'free';
  liveTraffic: boolean;
  orderedStops: OptimizedStop[];
  totalDurationSeconds: number;
  totalDistanceMeters: number;
  originalDurationSeconds: number;
  originalDistanceMeters: number;
  savedDurationSeconds: number;
  savedDistanceMeters: number;
  polyline: [number, number][]; // [lat, lng][]
  computedAtIso: string;
  warning?: string;
}

export interface GeocodeBatchItemResult {
  rawLine: string;
  query: string;
  passengerName?: string;
  phone?: string;
  note?: string;
  success: boolean;
  resolvedAddress?: string;
  lat?: number;
  lng?: number;
  error?: string;
}

export interface ServerConfigResponse {
  hasServerGoogleKey: boolean;
  hasServerTomTomKey?: boolean;
}
