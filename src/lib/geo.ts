import type { Place } from './types';

/**
 * Extrae [lng, lat] de la columna geography tal como la devuelve PostgREST.
 * Supabase la entrega por defecto como EWKB en hexadecimal
 * ("0101000020E6100000…"); se acepta también GeoJSON y WKT por si acaso.
 */
export function lngLat(location: Place['location'] | null | undefined): [number, number] | null {
  if (!location) return null;
  if (typeof location === 'object') {
    if (location.type !== 'Point') return null;
    const [lng, lat] = location.coordinates;
    return valid(lng, lat);
  }
  const wkt = /POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/i.exec(location);
  if (wkt) return valid(Number(wkt[1]), Number(wkt[2]));
  return fromEwkbHex(location);
}

function valid(lng: number | undefined, lat: number | undefined): [number, number] | null {
  return Number.isFinite(lng) && Number.isFinite(lat) ? [lng as number, lat as number] : null;
}

/** Decodifica un POINT en (E)WKB hexadecimal sin APIs de Node (Workers). */
function fromEwkbHex(hex: string): [number, number] | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length < 42 || hex.length % 2) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  const view = new DataView(bytes.buffer);
  const little = bytes[0] === 1;
  const type = view.getUint32(1, little);
  if ((type & 0xff) !== 1) return null; // sólo POINT (2D)
  if (type & 0xc0000000) return null; // Z/M no esperados
  const offset = type & 0x20000000 ? 9 : 5; // con SRID embebido (EWKB) o WKB plano
  if (bytes.length < offset + 16) return null;
  return valid(view.getFloat64(offset, little), view.getFloat64(offset + 8, little));
}

/** WKT para escribir geography desde el panel: 'SRID=4326;POINT(lng lat)'. */
export function toEwkt(lng: number, lat: number): string {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) throw new Error('Coordenadas no válidas');
  if (lat < 27 || lat > 44.5 || lng < -18.5 || lng > 4.6) throw new Error('Coordenadas fuera de España');
  return `SRID=4326;POINT(${lng} ${lat})`;
}
