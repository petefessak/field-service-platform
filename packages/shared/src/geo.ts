export interface GeoPoint {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_000;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance between two points, in metres. */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export interface Geofence {
  enabled: boolean;
  center: GeoPoint | null;
  radiusMeters: number;
}

export type GeofenceResult =
  | { checked: false; reason: 'disabled' | 'no-site-location' | 'no-device-location' }
  | { checked: true; inside: boolean; distanceMeters: number };

/**
 * Geofencing is optional per client or site. When it is on, an arrival outside
 * the radius is flagged for office review, never blocked.
 */
export function checkGeofence(fence: Geofence, position: GeoPoint | null): GeofenceResult {
  if (!fence.enabled) return { checked: false, reason: 'disabled' };
  if (!fence.center) return { checked: false, reason: 'no-site-location' };
  if (!position) return { checked: false, reason: 'no-device-location' };
  const d = distanceMeters(fence.center, position);
  return { checked: true, inside: d <= fence.radiusMeters, distanceMeters: Math.round(d) };
}
