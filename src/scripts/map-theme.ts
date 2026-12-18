/**
 * Tema "washi + tinta + índigo" para el mapa base (OpenFreeMap Positron).
 *
 * En lugar de depender de los ids concretos de las capas del estilo (que pueden
 * cambiar entre versiones), se clasifica cada capa por su `source-layer` del
 * esquema OpenMapTiles y por su tipo. Sólo se recolorean capas del mapa base:
 * las capas propias de NipoMapa (fuente 'places') no se tocan.
 */
import type { Map as MapLibreMap, ExpressionSpecification, LayerSpecification } from 'maplibre-gl';

/** Colores del mapa base. Las dos paletas comparten claves. */
export interface MapPalette {
  /** Tierra y fondo. */
  washi: string;
  /** Zonas urbanas. */
  urban: string;
  building: string;
  /** Mar, ríos, embalses. */
  water: string;
  /** Línea de costa y ríos. */
  waterEdge: string;
  /** Parques y vegetación. */
  green: string;
  /** Carreteras. */
  road: string;
  /** Carreteras principales (autovías, nacionales, autonómicas): relleno y borde. */
  roadMajor: string;
  roadCasing: string;
  /** Frontera de país. */
  border: string;
  /** Límites de comunidades autónomas y provincias. */
  borderAdmin: string;
  /** Rótulos. */
  label: string;
  /** Ciudades y pueblos. */
  labelStrong: string;
  /** Nombres de mares y ríos. */
  waterLabel: string;
  /** Hielo, arena y roca: null deja el color del estilo original. */
  bare: string | null;
  /** Capas propias: clusters con «Todos» (relleno, número y aro), aro de los de una rama y nombres de sitios. */
  clusterInk: string;
  clusterInkText: string;
  clusterInkRing: string;
  clusterRing: string;
  /** Grosor del aro de los clusters (fino de noche). */
  clusterRingWidth: number;
  /** Relleno de los pines sin rama conocida. */
  pinInk: string;
  placeLabel: string;
  /** Contorno de los pines individuales. */
  pinRing: string;
}

export type MapMode = 'light' | 'dark';

/** Washi + tinta + índigo (modo claro, sin cambios). */
export const MAP_THEME: MapPalette = {
  /** Papel washi cálido: tierra y fondo. */
  washi: '#F6F1E7',
  /** Zonas urbanas: un punto más oscuro que el papel. */
  urban: '#EEE7DA',
  building: '#E8E0D2',
  /** Ai-iro suave de grabado japonés: mar, ríos, embalses. */
  water: '#B4CEDF',
  /** Línea de costa y ríos: añil más hondo para que la tierra destaque al instante. */
  waterEdge: '#7FA3BD',
  /** Matcha muy suave: parques y vegetación. */
  green: '#DCE5D4',
  /** Carreteras: piedra clara. */
  road: '#DDD6C8',
  roadMajor: '#E2D9C8',
  roadCasing: '#C9BDA9',
  /** Frontera de país: tinta media. */
  border: '#8A8178',
  /** Límites de comunidades autónomas y provincias: tierra cálida. */
  borderAdmin: '#C4B9A8',
  /** Rótulos: tinta diluida sobre washi. */
  label: '#5E574E',
  /** Ciudades y pueblos: tinta carbón nítida. */
  labelStrong: '#3A3532',
  waterLabel: '#6F8BA4',
  bare: null,
  clusterInk: '#1c1c1c',
  clusterInkText: '#ffffff',
  clusterInkRing: '#F6F1E7',
  clusterRing: '#F6F1E7',
  clusterRingWidth: 3,
  pinInk: '#1c1c1c',
  placeLabel: '#1c1c1c',
  pinRing: '#ffffff',
};

/** Tinta sumi-e / noche japonesa (modo oscuro): carbón, azul noche y blanco roto. */
export const MAP_THEME_DARK: MapPalette = {
  /** Tierra: gris pizarra medio, bien separada del mar (como el modo noche de Apple Maps). */
  washi: '#384152',
  urban: '#3d4658',
  building: '#434d60',
  /** Mar: azul noche profundo. */
  water: '#0b111a',
  /** Costa definida: la silueta de la Península y las islas resalta al instante. */
  waterEdge: '#5c789e',
  green: '#36433f',
  road: '#434d5f',
  roadMajor: '#4e596e',
  roadCasing: '#414b5c',
  /** Frontera de país un punto por encima de las autonómicas. */
  border: '#7a86a0',
  borderAdmin: '#5a667d',
  label: '#bdb9b1',
  labelStrong: '#e6e2da',
  waterLabel: '#8aa0ba',
  /** Arena y roca de Positron son casi blancas: de noche, como la tierra urbana. */
  bare: '#3d4658',
  /** «Todos»: interior de tinta nocturna con borde fino blanco roto y número blanco. */
  clusterInk: '#161b24',
  clusterInkText: '#ffffff',
  clusterInkRing: '#e6e2da',
  /** Clusters de una rama (su color): aro blanco roto. */
  clusterRing: '#e6e2da',
  clusterRingWidth: 1.5,
  pinInk: '#4a5262',
  placeLabel: '#e6e2da',
  pinRing: '#e6e2da',
};

export const paletteFor = (mode: MapMode): MapPalette => (mode === 'dark' ? MAP_THEME_DARK : MAP_THEME);

/** Tema elegido en la página (clase .dark en <html>; sólo cliente). */
export const pageMode = (): MapMode => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');

const GREEN_CLASSES = new Set(['grass', 'wood', 'forest', 'park', 'meadow', 'scrub', 'farmland', 'wetland', 'cemetery']);

type PaintProp = Parameters<MapLibreMap['setPaintProperty']>[1];
type PaintValue = Parameters<MapLibreMap['setPaintProperty']>[2];
type Paint = Partial<Record<PaintProp, unknown>>;

/** Zoom a partir del cual se engrosan fronteras y carreteras principales. */
const MID_ZOOM = 8;
/** Aumento de grosor a zooms medios/altos (ligero, sin estridencias). */
const ROAD_WIDTH_FACTOR = 1.3;
/** Aumento de grosor de la frontera de país a zooms medios/altos. */
const BORDER_WIDTH_FACTOR = 1.4;
/**
 * Los límites de CC. AA. aparecen desde este zoom (Positron los da desde el 8). Las
 * teselas OpenMapTiles traen admin_level 4 desde el zoom 5; las provincias
 * (admin_level 6) no llegan hasta el 9, así que antes no se pueden pintar.
 */
const ADMIN_BORDER_MINZOOM = 5;
/** Capa propia con la línea de costa, más gruesa que el contorno de 1 px del relleno. */
const COASTLINE_LAYER = 'nm-coastline';
/** Grosor de los límites autonómicos/provinciales: legible en zoom 5 y algo más marcado al acercarse. */
const ADMIN_BORDER_WIDTH = ['interpolate', ['linear'], ['zoom'], 5, 1.4, 8, 1.7, 11, 2.6, 14, 3];

/** Valor de una rampa `interpolate` (lineal o exponencial) en un zoom dado. */
function rampAt(base: number, stops: [number, number][], zoom: number): number {
  const first = stops[0]!;
  if (zoom <= first[0]) return first[1];
  for (let i = 1; i < stops.length; i++) {
    const [z1, v1] = stops[i]!;
    const [z0, v0] = stops[i - 1]!;
    if (zoom > z1) continue;
    const t = base === 1 ? (zoom - z0) / (z1 - z0) : (base ** (zoom - z0) - 1) / (base ** (z1 - z0) - 1);
    return v0 + (v1 - v0) * t;
  }
  return stops[stops.length - 1]![1];
}

/**
 * Engrosa una expresión `interpolate` sobre el zoom a partir de `fromZoom`: igual
 * hasta ese zoom, `factor` veces más gruesa desde un nivel después. MapLibre sólo
 * admite el zoom en un interpolate de primer nivel (no vale envolverlo en `['*', …]`),
 * así que se reescriben las paradas. Un número fijo se convierte en rampa. Si la
 * expresión no tiene la forma esperada se devuelve tal cual.
 */
export function scaleWidth(width: unknown, factor: number, fromZoom = MID_ZOOM): unknown {
  const to = fromZoom + 1;
  if (typeof width === 'number') return ['interpolate', ['linear'], ['zoom'], fromZoom, width, to, width * factor];
  if (!Array.isArray(width) || width[0] !== 'interpolate' || !Array.isArray(width[1]) || !Array.isArray(width[2]) || width[2][0] !== 'zoom') return width;
  const [kind, rawBase] = width[1] as unknown[];
  const base = kind === 'linear' ? 1 : kind === 'exponential' && typeof rawBase === 'number' ? rawBase : null;
  const stops: [number, number][] = [];
  for (let i = 3; i + 1 < width.length; i += 2) {
    const zoom = width[i];
    const value = width[i + 1];
    if (typeof zoom !== 'number' || typeof value !== 'number') return width;
    stops.push([zoom, value]);
  }
  if (base === null || stops.length === 0) return width;
  // Rampa que empieza ya en zoom medio/alto: se engrosa entera.
  if (stops[0]![0] >= fromZoom) return [...width.slice(0, 3), ...stops.flatMap(([z, v]) => [z, v * factor])];
  const out: [number, number][] = stops.filter(([z]) => z < fromZoom);
  out.push([fromZoom, rampAt(base, stops, fromZoom)], [to, rampAt(base, stops, to) * factor]);
  for (const [z, v] of stops) if (z > to) out.push([z, v * factor]);
  return [...width.slice(0, 3), ...out.flat()];
}

const isMajorRoad = (id: string): boolean => id.includes('motorway') || id.includes('major') || id.includes('trunk') || id.includes('primary');

/** Pinta de cada capa del mapa base según lo que representa (o null para dejarla). */
function paintFor(layer: LayerSpecification, width: unknown, T: MapPalette): Paint | null {
  if (layer.type === 'background') return { 'background-color': T.washi };
  if (!('source-layer' in layer) || !layer['source-layer']) return null;
  const src = layer['source-layer'];
  const id = layer.id.toLowerCase();

  switch (layer.type) {
    case 'fill': {
      if (src === 'water') return { 'fill-color': T.water, 'fill-outline-color': T.water };
      if (src === 'park') return { 'fill-color': T.green, 'fill-outline-color': T.green };
      if (src === 'landcover') {
        if (['ice', 'glacier', 'sand', 'rock'].some((c) => id.includes(c))) return { 'fill-color': T.bare ?? undefined };
        return { 'fill-color': T.green };
      }
      if (src === 'landuse') return { 'fill-color': [...GREEN_CLASSES].some((c) => id.includes(c)) ? T.green : T.urban };
      if (src === 'building') return { 'fill-color': T.building, 'fill-outline-color': T.road };
      if (src === 'aeroway') return { 'fill-color': T.urban };
      return null;
    }
    case 'line': {
      if (src === 'waterway' || src === 'water') return { 'line-color': T.waterEdge };
      if (src === 'boundary') {
        // admin_level 2 = país; el resto (CC. AA. y provincias) va en tinta más clara.
        const country = id.includes('_2') || id.includes('country');
        if (country) return { 'line-color': T.border, 'line-width': scaleWidth(width, BORDER_WIDTH_FACTOR) };
        // CC. AA. (y provincias desde zoom 9): trazo discontinuo visible ya en la vista de España.
        return { 'line-color': T.borderAdmin, 'line-width': ADMIN_BORDER_WIDTH, 'line-dasharray': [4, 2] };
      }
      if (src === 'transportation' && isMajorRoad(id) && !id.includes('tunnel')) {
        if (id.includes('subtle')) return { 'line-color': T.roadMajor };
        const casing = id.includes('casing');
        return { 'line-color': casing ? T.roadCasing : T.roadMajor, 'line-width': scaleWidth(width, ROAD_WIDTH_FACTOR) };
      }
      if (src === 'transportation' || src === 'aeroway') return { 'line-color': T.road };
      return null;
    }
    case 'symbol': {
      if (src === 'water_name') return { 'text-color': T.waterLabel, 'text-halo-color': T.washi };
      // Ciudades, pueblos y países: tinta carbón con halo nítido (sin desenfoque).
      // Las teselas OpenMapTiles no dicen a qué país pertenece cada ciudad, así que
      // no se puede limitar a España: se aplica a todas (el encuadre ya es España).
      const town = src === 'place' && !id.includes('state') && !id.includes('other');
      if (town || id.includes('country') || id.includes('city')) {
        return { 'text-color': T.labelStrong, 'text-halo-color': T.washi, 'text-halo-blur': 0.4, 'text-halo-width': 1.2 };
      }
      return { 'text-color': T.label, 'text-halo-color': T.washi };
    }
    default:
      return null;
  }
}

/**
 * Añade sobre el relleno del agua una línea de costa (y orillas de embalses) que
 * crece con el zoom. Reutiliza la fuente y el filtro de la capa de agua del estilo.
 */
function addCoastline(map: MapLibreMap, T: MapPalette): void {
  if (map.getLayer(COASTLINE_LAYER)) {
    map.setPaintProperty(COASTLINE_LAYER, 'line-color', T.waterEdge);
    return;
  }
  const layers = map.getStyle().layers ?? [];
  const index = layers.findIndex((l) => l.type === 'fill' && 'source-layer' in l && l['source-layer'] === 'water');
  const water = layers[index];
  if (!water || water.type !== 'fill') return;
  map.addLayer(
    {
      id: COASTLINE_LAYER,
      type: 'line',
      source: water.source,
      'source-layer': 'water',
      ...(water.filter ? { filter: water.filter } : {}),
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': T.waterEdge,
        'line-opacity': 0.85,
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.9, 8, 1.2, 12, 1.6, 16, 2],
      },
    },
    layers[index + 1]?.id,
  );
}

/** Capas de teselas OpenMapTiles con nombres de países, ciudades y mares. */
const NAMED_SOURCE_LAYERS = new Set(['place', 'water_name']);

/**
 * El estilo positron rotula en inglés («Spain», «France», «Morocco»). En países, ciudades
 * y mares se usa el nombre en español de OSM (name:es) y, si no lo tiene, el latino o el
 * local («España», «Marruecos», «Mar Mediterráneo»; un pueblo sin name:es, con el suyo).
 * Calles y carreteras se quedan como vienen (su nombre local, que es el que se ve en la calle).
 */
const SPANISH_NAME = ['coalesce', ['get', 'name:es'], ['get', 'name:latin'], ['get', 'name']];
function labelInSpanish(map: MapLibreMap, layer: LayerSpecification): void {
  if (layer.type !== 'symbol' || !('source-layer' in layer) || !NAMED_SOURCE_LAYERS.has(layer['source-layer'] ?? '')) return;
  const field = map.getLayoutProperty(layer.id, 'text-field') as unknown;
  if (field === undefined || !JSON.stringify(field).includes('name')) return;
  try {
    map.setLayoutProperty(layer.id, 'text-field', SPANISH_NAME as ExpressionSpecification);
  } catch {
    // Expresión no admitida en esta capa: se queda la del estilo.
  }
}

/**
 * Colores originales del estilo, guardados antes de sobrescribirlos por primera vez,
 * para poder devolverlos al volver a claro (paleta con `bare: null`).
 */
const originals = new WeakMap<MapLibreMap, Map<string, unknown>>();

/** Propiedades de pintura que son colores: lo único que cambia entre claro y oscuro. */
const isColorProp = (prop: string): boolean => prop.endsWith('-color');

/**
 * Aplica el tema al estilo cargado. Tolera capas o propiedades inesperadas.
 *
 * La primera vez (en 'style.load') ajusta también grosores, rayado y zoom mínimo de
 * los límites. Con `colorsOnly` (cambio claro ↔ oscuro en caliente) sólo reescribe
 * los colores: sin setStyle, así que no se recargan fuentes ni teselas y las capas
 * propias (sitios y clusters) siguen ahí; y los grosores no se vuelven a engrosar.
 */
export function applyMapTheme(map: MapLibreMap, mode: MapMode = 'light', { colorsOnly = false } = {}): void {
  const T = paletteFor(mode);
  let saved = originals.get(map);
  if (!saved) originals.set(map, (saved = new Map()));
  try {
    addCoastline(map, T);
  } catch {
    // Sin capa de agua reconocible: se queda el contorno del relleno.
  }
  for (const layer of map.getStyle().layers ?? []) {
    if ('source' in layer && layer.source === 'places') continue;
    if (!colorsOnly) labelInSpanish(map, layer);
    if (!colorsOnly && layer.type === 'line' && 'source-layer' in layer && layer['source-layer'] === 'boundary' && (layer.minzoom ?? 0) > ADMIN_BORDER_MINZOOM) {
      map.setLayerZoomRange(layer.id, ADMIN_BORDER_MINZOOM, layer.maxzoom ?? 24);
    }
    const width = !colorsOnly && layer.type === 'line' ? map.getPaintProperty(layer.id, 'line-width') : undefined;
    const paint = paintFor(layer, width, T);
    if (!paint) continue;
    for (const [prop, themed] of Object.entries(paint) as [PaintProp, unknown][]) {
      if (colorsOnly && !isColorProp(prop)) continue;
      const key = `${layer.id}|${prop}`;
      const value = themed === undefined ? saved.get(key) : themed;
      if (value === undefined) continue;
      try {
        if (themed !== undefined && !saved.has(key)) saved.set(key, map.getPaintProperty(layer.id, prop) ?? null);
        map.setPaintProperty(layer.id, prop, value as PaintValue);
      } catch {
        // Propiedad no válida para esta capa: se deja la del estilo original.
      }
    }
  }
}
