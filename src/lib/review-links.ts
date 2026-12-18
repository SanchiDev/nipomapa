/**
 * Enlaces y resúmenes para la cola de revisión de /admin. Sin imports: se prueba con
 * npm run test:osm.
 *
 * Google Maps: sólo un ENLACE para comprobar a mano si el local sale abierto o cerrado.
 * NipoMapa nunca guarda nada de Google (regla del proyecto).
 */

export interface LinkInput {
  name: string;
  street: string | null;
  municipality: string | null;
  /** [lng, lat] del lugar, o null. */
  coords: [number, number] | null;
}

/**
 * Búsqueda en Google Maps lo más precisa posible: nombre + calle + municipio como texto
 * y, si hay coordenadas, el mapa centrado en el punto con zoom de calle (/@lat,lng,18z),
 * para que el resultado sea el local de ese sitio y no un homónimo de otra ciudad.
 * Sin coordenadas, la URL documentada (api=1) con el texto.
 */
export function googleMapsUrl(p: LinkInput): string {
  const text = [p.name, p.street, p.municipality].filter((s): s is string => Boolean(s && s.trim())).join(', ');
  if (p.coords) {
    const [lng, lat] = p.coords;
    return `https://www.google.com/maps/search/${encodeURIComponent(text)}/@${lat.toFixed(6)},${lng.toFixed(6)},18z`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}`;
}

/** Última copia de la web en el Internet Archive (útil si la web está caída). */
export const archiveUrl = (website: string): string => `https://web.archive.org/web/${website}`;

/** Mapa de OpenStreetMap centrado en el punto. */
export function osmMapUrl(coords: [number, number]): string {
  const [lng, lat] = coords;
  return `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lng.toFixed(6)}#map=19/${lat.toFixed(6)}/${lng.toFixed(6)}`;
}

/** Orden de importancia de las pruebas para el resumen de una línea. */
const SUMMARY_ORDER: RegExp[] = [
  /^Borrado en OSM/,
  /^Cerrado en OSM/,
  /^Web caída/,
  /^Sustituido en OSM/,
  /^(Sin cambios en OSM desde|Editado en OSM en|Creado en OSM en)/,
  /^(Calle comercial|Aislado)/,
  /^Cadena conocida/,
  /^Etiqueta específica/,
];

/**
 * Resumen de una línea con las 4 pruebas más informativas, en orden de importancia:
 * «Web caída (DNS ENOTFOUND) · Sin cambios en OSM desde 2016 · Calle comercial: 15…».
 * Las débiles (gastronomía, nombre de una palabra, municipio pequeño) quedan fuera.
 */
export function evidenceSummary(evidence: string[]): string {
  const picked: string[] = [];
  for (const re of SUMMARY_ORDER) {
    const e = evidence.find((x) => re.test(x) && !picked.includes(x));
    if (e) picked.push(e);
    if (picked.length === 4) break;
  }
  return picked.join(' · ');
}

/** Tono de una prueba: cierre (rojo), respaldo (verde) o neutra. */
export function evidenceTone(e: string): 'close' | 'backing' | 'neutral' {
  if (/^(Borrado en OSM|Cerrado en OSM|Web caída)/.test(e)) return 'close';
  if (/^(Calle comercial|Editado en OSM|Cadena conocida|Etiqueta específica|Sustituido)/.test(e) && !e.includes('nodo viejo')) return 'backing';
  return 'neutral';
}
