/**
 * Mapa principal. SÓLO cliente: este módulo se importa desde un <script> de
 * Astro, que se empaqueta y se ejecuta en el navegador (nunca en SSR).
 */
import {
  AttributionControl,
  GeolocateControl,
  Map as MapLibreMap,
  NavigationControl,
  type GeoJSONSource,
  type IControl,
  type LngLatBoundsLike,
  type MapGeoJSONFeature,
  type MapLayerMouseEvent,
} from 'maplibre-gl';
import type { FeatureCollection, Point } from 'geojson';
import type { MapPointProps } from '../lib/types';
import { applyMapTheme, MAP_THEME } from './map-theme';
import { addPinImages } from './map-pins';
import { cartoSay } from '../lib/carto-chan';

/** Resultado del buscador (ya ordenado por proximidad). */
export interface SearchResult {
  props: MapPointProps;
  lngLat: [number, number];
  inView: boolean;
  /** Distancia aproximada al centro del mapa, en km. */
  km: number;
}

/** Minúsculas y sin tildes, para comparar texto. */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

/** Distancia haversine en km. */
function haversineKm([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

export interface MapCategory {
  slug: string;
  name: string;
  color: string;
  root: string;
}

export interface MapOptions {
  container: HTMLElement;
  categories: MapCategory[];
  /** city: ciudad del punto ('m'), por si la ficha no la trae. */
  onSelect: (slug: string, city?: string) => void;
  initialFilter: string | null;
}

type PlacesCollection = FeatureCollection<Point, MapPointProps>;

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
/** Encuadre inicial: Península y Baleares. */
const PENINSULA_BOUNDS: LngLatBoundsLike = [[-9.6, 35.8], [4.5, 43.9]];
/** Islas Canarias. */
const CANARIAS_BOUNDS: LngLatBoundsLike = [[-18.25, 27.6], [-13.35, 29.45]];
/**
 * Zonas en las que puede quedar el CENTRO del mapa. No son un tope rígido (sin
 * maxBounds): se puede arrastrar más allá y, al soltar, el mapa rebota a la zona
 * de la que venía (Península o Canarias, las mismas del control de salto).
 */
interface CenterBox { west: number; south: number; east: number; north: number }
const CENTER_BOXES = {
  /** Península, Baleares, Ceuta y Melilla. */
  peninsula: { west: -9.8, south: 35.0, east: 4.8, north: 44.2 },
  /** Islas Canarias. */
  canarias: { west: -18.5, south: 27.4, east: -13.2, north: 29.6 },
} as const satisfies Record<string, CenterBox>;
type BoxName = keyof typeof CENTER_BOXES;

/** Zoom mínimo deseado; en pantallas estrechas baja lo justo para que quepa la Península. */
const MIN_ZOOM = 5;
/** Duración del rebote elástico (ms). */
const BOUNCE_MS = 450;

/** easeOutBack suave: llega, se pasa un pelín y se asienta (efecto "bouncy"). */
const easeOutBack = (t: number): number => {
  const c1 = 1.15;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

const clampToBox = (lng: number, lat: number, b: CenterBox): [number, number] => [
  Math.min(Math.max(lng, b.west), b.east),
  Math.min(Math.max(lat, b.south), b.north),
];

/** Zona que contiene el punto, o null si está fuera de ambas. */
function boxOf(lng: number, lat: number): BoxName | null {
  for (const name of Object.keys(CENTER_BOXES) as BoxName[]) {
    const b = CENTER_BOXES[name];
    if (lng >= b.west && lng <= b.east && lat >= b.south && lat <= b.north) return name;
  }
  return null;
}

/** Zona más cercana a un punto (para cuando no se sabe de dónde venía). */
function nearestBox(lng: number, lat: number): BoxName {
  let best: BoxName = 'peninsula';
  let bestD = Infinity;
  for (const name of Object.keys(CENTER_BOXES) as BoxName[]) {
    const [x, y] = clampToBox(lng, lat, CENTER_BOXES[name]);
    const d = (x - lng) ** 2 + (y - lat) ** 2;
    if (d < bestD) [best, bestD] = [name, d];
  }
  return best;
}

/** Control discreto para saltar entre Península y Canarias. */
class RegionJumpControl implements IControl {
  private container: HTMLDivElement | null = null;

  onAdd(map: MapLibreMap): HTMLElement {
    const container = document.createElement('div');
    container.className = 'maplibregl-ctrl maplibregl-ctrl-group nm-region-jump';
    const regions: [string, LngLatBoundsLike][] = [
      ['Península', PENINSULA_BOUNDS],
      ['Canarias', CANARIAS_BOUNDS],
    ];
    for (const [label, bounds] of regions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.title = `Ir a ${label}`;
      button.setAttribute('aria-label', `Centrar el mapa en ${label}`);
      button.addEventListener('click', () => map.fitBounds(bounds, { padding: 32, duration: 900 }));
      container.append(button);
    }
    this.container = container;
    return container;
  }

  onRemove(): void {
    this.container?.remove();
    this.container = null;
  }
}
/** Tinta neutra: puntos sin rama conocida y clusters con el filtro "Todos". */
const INK = '#1c1c1c';

export async function createMap({ container, categories, onSelect, initialFilter }: MapOptions) {
  const rootOf = new Map(categories.map((c) => [c.slug, c.root]));
  /** Color de cada rama principal (el de la categoría raíz en Supabase). */
  const rootColors = new Map(categories.filter((c) => c.slug === c.root).map((c) => [c.slug, c.color]));
  const clusterColor = (filter: string | null): string => (filter ? rootColors.get(rootOf.get(filter) ?? filter) ?? INK : INK);
  let all: PlacesCollection = { type: 'FeatureCollection', features: [] };
  let activeFilter = initialFilter;
  /** Texto del buscador ya normalizado ('' = sin búsqueda). */
  let activeQuery = '';
  const nameOf = new Map(categories.map((c) => [c.slug, c.name]));
  /** Texto indexable por slug: nombre, ciudad, dirección, subcategoría y rama. */
  const haystack = new Map<string, string>();

  const map = new MapLibreMap({
    container,
    style: STYLE_URL,
    bounds: PENINSULA_BOUNDS,
    fitBoundsOptions: { padding: 24 },
    minZoom: 4, // provisional: updateMinZoom() lo ajusta tras el encuadre inicial
    attributionControl: false,
    maxPitch: 0,
    dragRotate: false,
  });
  map.touchZoomRotate.disableRotation();

  // Paleta washi/índigo/matcha sobre el estilo base, antes del primer pintado completo.
  map.on('style.load', () => applyMapTheme(map));

  // Zoom mínimo 5, salvo que la pantalla sea tan estrecha que la Península no quepa:
  // entonces baja justo lo necesario (en un móvil de 390 px, ≈4,3).
  const updateMinZoom = (): void => {
    const fit = map.cameraForBounds(PENINSULA_BOUNDS, { padding: 24 })?.zoom ?? MIN_ZOOM;
    map.setMinZoom(Math.min(MIN_ZOOM, Math.floor(fit * 10) / 10));
  };
  updateMinZoom();
  map.on('resize', updateMinZoom);

  // Rebote elástico: al terminar un movimiento con el centro fuera de las dos zonas,
  // vuelve suavemente al punto más cercano de la zona de la que venía.
  // El flag evita que el propio rebote (que también emite moveend) se re-evalúe en bucle.
  let bouncing = false;
  let lastBox: BoxName | null = boxOf(map.getCenter().lng, map.getCenter().lat);
  map.on('moveend', () => {
    const { lng, lat } = map.getCenter();
    container.dataset['center'] = `${lng.toFixed(3)},${lat.toFixed(3)}`; // usado por los tests
    if (bouncing) {
      bouncing = false;
      return;
    }
    const inside = boxOf(lng, lat);
    if (inside) {
      lastBox = inside;
      return;
    }
    const home = lastBox ?? nearestBox(lng, lat);
    bouncing = true;
    map.easeTo({ center: clampToBox(lng, lat, CENTER_BOXES[home]), duration: BOUNCE_MS, easing: easeOutBack });
  });

  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(
    new GeolocateControl({ positionOptions: { enableHighAccuracy: false }, fitBoundsOptions: { maxZoom: 14 } }),
    'top-right',
  );
  map.addControl(new RegionJumpControl(), 'top-right');
  map.addControl(
    new AttributionControl({
      compact: true,
      customAttribution: 'Lugares: © OpenStreetMap (ODbL) · Wikidata · NipoMapa',
    }),
    'bottom-right',
  );

  const dataPromise = fetch('/api/map.geojson').then(async (res) => {
    if (!res.ok) throw new Error(`Mapa: HTTP ${res.status}`);
    return (await res.json()) as PlacesCollection;
  });

  /**
   * Rama principal de un punto. La base la envía en 'r'; si faltara (API antigua),
   * se deduce de la jerarquía de categorías.
   */
  const rootOfPoint = (p: MapPointProps): string => p.r ?? rootOf.get(p.c) ?? p.c;

  const matchesQuery = (p: MapPointProps): boolean => !activeQuery || (haystack.get(p.s) ?? '').includes(activeQuery);

  /** Filtra por categoría principal (con sus subcategorías) y por el texto del buscador. */
  function filtered(): PlacesCollection {
    const f = activeFilter ? rootOf.get(activeFilter) ?? activeFilter : null;
    if (!f && !activeQuery) return all;
    return {
      ...all,
      features: all.features.filter((ft) => (!f || rootOfPoint(ft.properties) === f) && matchesQuery(ft.properties)),
    };
  }

  let resolveCounts: (counts: Map<string, number>) => void = () => undefined;
  const counts = new Promise<Map<string, number>>((resolve) => (resolveCounts = resolve));

  function refresh(): void {
    const source = map.getSource<GeoJSONSource>('places');
    if (!source) return;
    const data = filtered();
    source.setData(data);
    container.dataset['visible'] = String(data.features.length);
    if (map.getLayer('clusters')) map.setPaintProperty('clusters', 'circle-color', clusterColor(activeFilter));
    if (activeFilter && !activeQuery && data.features.length === 0) cartoSay('map:empty');
  }

  map.on('load', async () => {
    all = await dataPromise;
    // Garantiza 'r' en todos los puntos (API antigua sin 'r': se deduce de la jerarquía).
    for (const ft of all.features) {
      const p = ft.properties;
      p.r ??= rootOf.get(p.c) ?? p.c;
      haystack.set(p.s, normalize([p.n, p.m, p.a, nameOf.get(p.c), nameOf.get(p.r)].filter(Boolean).join(' · ')));
    }
    const byRoot = new Map<string, number>();
    for (const ft of all.features) {
      const r = rootOfPoint(ft.properties);
      byRoot.set(r, (byRoot.get(r) ?? 0) + 1);
    }
    resolveCounts(byRoot);
    const initial = filtered();
    container.dataset['visible'] = String(initial.features.length);
    map.addSource('places', {
      type: 'geojson',
      data: initial,
      cluster: true,
      clusterRadius: 48,
      clusterMaxZoom: 14,
      promoteId: 's',
    });

    map.addLayer({
      id: 'clusters',
      type: 'circle',
      source: 'places',
      filter: ['has', 'point_count'],
      paint: {
        // Un solo color: tinta con "Todos", o el de la rama activa. El tamaño indica la cantidad.
        'circle-color': clusterColor(activeFilter),
        'circle-radius': ['step', ['get', 'point_count'], 16, 25, 21, 150, 27],
        'circle-stroke-width': 3,
        'circle-stroke-color': MAP_THEME.washi,
      },
    });
    map.addLayer({
      id: 'cluster-count',
      type: 'symbol',
      source: 'places',
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
      },
      paint: { 'text-color': '#ffffff' },
    });
    // Lugares individuales: pin del color de la rama con icono blanco (canvas → addImage).
    const pinImage = addPinImages(map, rootColors);
    map.addLayer({
      id: 'places',
      type: 'symbol',
      source: 'places',
      filter: ['!', ['has', 'point_count']],
      layout: {
        'icon-image': pinImage,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 12, 1],
        // Los destacados se dibujan por encima.
        'symbol-sort-key': ['case', ['has', 'f'], 1, 0],
      },
      paint: { 'icon-opacity': ['case', ['has', 'x'], 0.5, 1] },
    });
    map.addLayer({
      id: 'places-label',
      type: 'symbol',
      source: 'places',
      filter: ['!', ['has', 'point_count']],
      minzoom: 14,
      layout: {
        'text-field': ['get', 'n'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'text-offset': [0, 1.5],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: { 'text-color': '#1c1c1c', 'text-halo-color': MAP_THEME.washi, 'text-halo-width': 1.5 },
    });

    map.on('click', 'clusters', async (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      const clusterId = feature?.properties?.['cluster_id'] as number | undefined;
      if (!feature || clusterId === undefined || feature.geometry.type !== 'Point') return;
      const zoom = await map.getSource<GeoJSONSource>('places')?.getClusterExpansionZoom(clusterId);
      map.easeTo({ center: feature.geometry.coordinates as [number, number], zoom: zoom ?? map.getZoom() + 2 });
    });

    map.on('click', 'places', (e: MapLayerMouseEvent) => {
      const feature: MapGeoJSONFeature | undefined = e.features?.[0];
      const slug = feature?.properties?.['s'] as string | undefined;
      if (!slug || feature?.geometry.type !== 'Point') return;
      map.easeTo({ center: feature.geometry.coordinates as [number, number], zoom: Math.max(map.getZoom(), 14) });
      onSelect(slug, feature.properties?.['m'] as string | undefined);
    });

    for (const layer of ['clusters', 'places']) {
      map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }

    // Enlaces "Ver en el mapa" desde la ficha: /#lat,lng
    const m = /^#(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(location.hash);
    if (m?.[1] && m[2]) map.jumpTo({ center: [Number(m[2]), Number(m[1])], zoom: 16 });

    cartoSay('map:ready');
    if (all.features.some((f) => f.properties.f)) setTimeout(() => cartoSay('map:featured'), 12000);
  });

  return {
    /** Nº de lugares publicados por categoría principal (cuando llegan los datos). */
    counts,
    setFilter(slug: string | null): void {
      activeFilter = slug;
      refresh();
    },
    /**
     * Filtra los marcadores por texto en tiempo real SIN mover la cámara y devuelve
     * las coincidencias: primero las visibles en pantalla, luego por cercanía al centro.
     */
    search(query: string, limit = 30): { results: SearchResult[]; total: number } {
      activeQuery = normalize(query);
      refresh();
      if (!activeQuery) return { results: [], total: 0 };
      const bounds = map.getBounds();
      const center = map.getCenter().toArray() as [number, number];
      const matches = filtered().features.map((ft): SearchResult => {
        const lngLat = ft.geometry.coordinates as [number, number];
        return { props: ft.properties, lngLat, inView: bounds.contains(lngLat), km: haversineKm(center, lngLat) };
      });
      matches.sort((a, b) => Number(b.inView) - Number(a.inView) || a.km - b.km);
      return { results: matches.slice(0, limit), total: matches.length };
    },
    /** Vuela a un lugar (sólo tras elegirlo el usuario). */
    focus(lngLat: [number, number]): void {
      map.flyTo({ center: lngLat, zoom: Math.max(map.getZoom(), 15), speed: 1.4 });
    },
    /** Avisa cuando el usuario termina de mover el mapa (para reordenar resultados). */
    onMoveEnd(fn: () => void): void {
      map.on('moveend', fn);
    },
  };
}
