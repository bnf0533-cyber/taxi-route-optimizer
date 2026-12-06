import type { OptimizedStop, TrafficLevel } from '../../shared/types';

export function buildWazeUrl(lat: number, lng: number): string {
  return `https://waze.com/ul?ll=${lat.toFixed(6)},${lng.toFixed(6)}&navigate=yes`;
}

export function buildGoogleMapsSingleUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}&travelmode=driving`;
}

export function buildGoogleMapsFullRouteUrl(stops: OptimizedStop[]): string {
  if (stops.length < 2) return 'https://www.google.com/maps';
  const origin = stops[0];
  const destination = stops[stops.length - 1];
  const waypoints = stops.slice(1, -1);

  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  url.searchParams.set('origin', `${origin.lat.toFixed(6)},${origin.lng.toFixed(6)}`);
  url.searchParams.set('destination', `${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}`);
  url.searchParams.set('travelmode', 'driving');
  if (waypoints.length > 0) {
    url.searchParams.set(
      'waypoints',
      waypoints.map((w) => `${w.lat.toFixed(6)},${w.lng.toFixed(6)}`).join('|')
    );
  }
  return url.toString();
}

export function formatDurationHe(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) {
    return `${mins} דק׳`;
  }
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (rem === 0) {
    return hours === 1 ? 'שעה' : `${hours} שעות`;
  }
  return `${hours} שע׳ ו-${rem} דק׳`;
}

export function formatDistanceHe(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} מ׳`;
  }
  const km = meters / 1000;
  return `${km >= 10 ? Math.round(km) : km.toFixed(1)} ק״מ`;
}

export function formatTimeHe(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('he-IL', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function getTrafficLabelHe(level: TrafficLevel, delaySeconds: number): string {
  const delayMin = Math.round(delaySeconds / 60);
  switch (level) {
    case 'low':
      return 'תנועה זורמת';
    case 'moderate':
      return delayMin > 0 ? `עומס קל (+${delayMin} דק׳)` : 'עומס קל';
    case 'heavy':
      return delayMin > 0 ? `פקק כבד (+${delayMin} דק׳)` : 'פקק כבד';
    default:
      return 'זמן נסיעה רגיל';
  }
}
