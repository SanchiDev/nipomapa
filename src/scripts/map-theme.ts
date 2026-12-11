/**
 * Tema "washi + tinta + índigo" para el mapa base (OpenFreeMap Positron).
 *
 * En lugar de depender de los ids concretos de las capas del estilo (que pueden
 * cambiar entre versiones), se clasifica cada capa por su `source-layer` del
 * esquema OpenMapTiles y por su tipo. Sólo se recolorean capas del mapa base:
 * las capas propias de NipoMapa (fuente 'places') no se tocan.
 */
import type { Map as MapLibreMap, LayerSpecification } from 'maplibre-gl';

export const MAP_THEME = {
  /** Papel washi cálido: tierra y fondo. */
  washi: '#F4EFE6',
  /** Zonas urbanas: un punto más oscuro que el papel. */
  urban: '#EEE7DA',
  building: '#E8E0D2',
  /** Índigo suave de grabado ukiyo-e: mar, ríos, embalses. */
  water: '#C4D5E3',
  /** Matcha muy suave: parques y vegetación. */
  green: '#DCE5D4',
  /** Carreteras: piedra clara. */
  road: '#DDD6C8',
  /** Fronteras: tinta clara. */
  border: '#9E9589',
  /** Rótulos: tinta diluida sobre washi. */
  label: '#5E574E',
  labelStrong: '#3A3530',
} as const;

const GREEN_CLASSES = new Set(['grass', 'wood', 'forest', 'park', 'meadow', 'scrub', 'farmland', 'wetland', 'cemetery']);

type PaintProp = Parameters<MapLibreMap['setPaintProperty']>[1];
type Paint = Partial<Record<PaintProp, string>>;

/** Pinta de cada capa del mapa base según lo que representa (o null para dejarla). */
function paintFor(layer: LayerSpecification): Paint | null {
  const T = MAP_THEME;
  if (layer.type === 'background') return { 'background-color': T.washi };
  if (!('source-layer' in layer) || !layer['source-layer']) return null;
  const src = layer['source-layer'];
  const id = layer.id.toLowerCase();

  switch (layer.type) {
    case 'fill': {
      if (src === 'water') return { 'fill-color': T.water, 'fill-outline-color': T.water };
      if (src === 'park') return { 'fill-color': T.green, 'fill-outline-color': T.green };
      if (src === 'landcover') {
        if (['ice', 'glacier', 'sand', 'rock'].some((c) => id.includes(c))) return null;
        return { 'fill-color': T.green };
      }
      if (src === 'landuse') return { 'fill-color': [...GREEN_CLASSES].some((c) => id.includes(c)) ? T.green : T.urban };
      if (src === 'building') return { 'fill-color': T.building, 'fill-outline-color': T.road };
      if (src === 'aeroway') return { 'fill-color': T.urban };
      return null;
    }
    case 'line': {
      if (src === 'waterway' || src === 'water') return { 'line-color': T.water };
      if (src === 'boundary') return { 'line-color': T.border };
      if (src === 'transportation' || src === 'aeroway') return { 'line-color': T.road };
      return null;
    }
    case 'symbol': {
      const strong = src === 'place' || id.includes('country') || id.includes('city');
      if (src === 'water_name') return { 'text-color': '#6F8BA4', 'text-halo-color': T.washi };
      return { 'text-color': strong ? T.labelStrong : T.label, 'text-halo-color': T.washi };
    }
    default:
      return null;
  }
}

/** Aplica el tema al estilo cargado. Tolera capas o propiedades inesperadas. */
export function applyMapTheme(map: MapLibreMap): void {
  for (const layer of map.getStyle().layers ?? []) {
    if ('source' in layer && layer.source === 'places') continue;
    const paint = paintFor(layer);
    if (!paint) continue;
    for (const [prop, value] of Object.entries(paint) as [PaintProp, string][]) {
      try {
        map.setPaintProperty(layer.id, prop, value);
      } catch {
        // Propiedad no válida para esta capa: se deja la del estilo original.
      }
    }
  }
}
