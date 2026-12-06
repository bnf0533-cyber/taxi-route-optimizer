import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { OptimizedStop } from '../../shared/types';

interface RouteMapProps {
  stops: OptimizedStop[];
  polyline: [number, number][];
  completedIds: Set<string>;
}

export function RouteMap({ stops, polyline, completedIds }: RouteMapProps) {
  const mapElRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;

    const map = L.map(mapElRef.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView([32.0853, 34.7818], 12);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;
    layerGroupRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // Draw road polyline
    if (polyline.length >= 2) {
      L.polyline(polyline, {
        color: '#0f1419',
        weight: 8,
        opacity: 0.7,
        lineJoin: 'round',
      }).addTo(group);

      L.polyline(polyline, {
        color: '#f5b800',
        weight: 4.5,
        opacity: 0.98,
        lineJoin: 'round',
      }).addTo(group);
    }

    const boundsPoints: [number, number][] = [];

    stops.forEach((stop) => {
      boundsPoints.push([stop.lat, stop.lng]);
      const isDone = completedIds.has(stop.id);
      const pinClass =
        stop.role === 'start'
          ? 'start'
          : stop.role === 'end'
            ? 'end'
            : 'waypoint';

      const label = stop.role === 'start' ? 'מ' : isDone ? '✓' : String(stop.orderIndex);

      const icon = L.divIcon({
        className: '',
        html: `<div class="custom-map-pin ${pinClass}" style="${isDone ? 'opacity:0.55;' : ''}">${label}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });

      const title =
        stop.role === 'start'
          ? `נקודת התחלה: ${stop.address}`
          : `תחנה ${stop.orderIndex}: ${stop.address}`;

      L.marker([stop.lat, stop.lng], { icon })
        .bindPopup(`<div dir="rtl" style="font-family:Heebo,sans-serif;font-weight:600">${title}</div>`)
        .addTo(group);
    });

    if (polyline.length >= 2) {
      const bounds = L.latLngBounds(polyline);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    } else if (boundsPoints.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36], maxZoom: 15 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 14);
    }

    // Ensure proper tile sizing after layout transitions
    setTimeout(() => map.invalidateSize(), 120);
  }, [stops, polyline, completedIds]);

  return (
    <div className="map-card">
      <div ref={mapElRef} className="map-container" aria-label="מפת המסלול האופטימלי" />
    </div>
  );
}
