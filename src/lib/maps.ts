/**
 * Enlace «Cómo llegar»: ruta en Google Maps con la URL universal
 * (https://www.google.com/maps/dir/?api=1&destination=…). En móvil abre la app de
 * Google Maps si está instalada; en escritorio, la web. Se usa igual en la ficha
 * rápida del mapa (quick-card.ts) y en la ficha completa (/sitio/[slug]).
 *
 * Destino: las coordenadas del sitio cuando las hay (punto exacto, sin depender de
 * que Google acierte con la dirección); si faltan, «nombre, dirección, ciudad».
 * Sólo es un enlace: no se consulta ni se guarda nada de Google.
 */
export interface DirectionsTarget {
  name?: string | null;
  address?: string | null;
  city?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export function googleDirectionsUrl(t: DirectionsTarget): string | null {
  let destination: string;
  if (Number.isFinite(t.lat) && Number.isFinite(t.lng)) {
    destination = `${t.lat},${t.lng}`;
  } else {
    const city = t.city && !t.address?.includes(t.city) ? t.city : null;
    const parts = [t.name, t.address, city].filter((p): p is string => Boolean(p && p.trim()));
    if (!parts.length) return null;
    destination = parts.join(', ');
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}
