import type { Place } from './types';

/** Extrae [lng, lat] de la columna geography devuelta por PostgREST (GeoJSON). */
export function lngLat(location: Place['location']): [number, number] | null {
  if (typeof location === 'object' && location.type === 'Point') {
    const [lng, lat] = location.coordinates;
    return [lng, lat];
  }
  // EWKB/WKT: pedir la ubicación vía RPC si ocurre. No debería con PostgREST ≥ 12.
  return null;
}

/** WKT para escribir geography desde el panel: 'SRID=4326;POINT(lng lat)'. */
export function toEwkt(lng: number, lat: number): string {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) throw new Error('Coordenadas no válidas');
  if (lat < 27 || lat > 44.5 || lng < -18.5 || lng > 4.6) throw new Error('Coordenadas fuera de España');
  return `SRID=4326;POINT(${lng} ${lat})`;
}
