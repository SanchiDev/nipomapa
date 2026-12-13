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
  type MapMouseEvent,
  setWorkerUrl,
} from 'maplibre-gl';
// MapLibre 6 calcula la URL de su web worker en tiempo de ejecución
// (new URL(`./${nombre}`, import.meta.url) con nombre variable), así que Vite no lo
// detecta ni lo copia a dist/: en producción /_astro/maplibre-gl-worker.mjs daba 404
// y el mapa se quedaba vacío. Con ?url Vite lo emite como asset con hash.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { MapPointProps } from '../lib/types';
import { applyMapTheme, pageMode, paletteFor, type MapMode } from './map-theme';
import { THEME_EVENT } from '../lib/theme';
import { addPinImages } from './map-pins';
import { CARTO_HOME_EVENT, cartoEdgeEnter, cartoEdgeLeave, cartoJapanEnter, cartoJapanLeave, cartoQuickOpen, cartoSay, type CartoNearbyItem } from '../lib/carto-chan';
import { matchAreas, normalize, type PlacesCollection, type PlacesData, type SearchArea, type SearchEntry } from './places';

/** Resultado del buscador (ya ordenado por proximidad). */
export interface SearchResult {
  props: MapPointProps;
  lngLat: [number, number];
  inView: boolean;
  /** Distancia aproximada al centro del mapa, en km. */
  km: number;
}

export { normalize } from './places';

export type { SearchArea } from './places';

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
  onSelect: (slug: string, city?: string, lngLat?: [number, number]) => void;
  initialFilter: string | null;
  /** Lugares (se cargan aparte, sin depender de MapLibre). Su fallo lo avisa quien los carga. */
  places: Promise<PlacesData>;
  /** Fallo tras crear el mapa (estilo, teselas base o datos): texto para mostrar al usuario. */
  onError: (message: string) => void;
  /** Clic en una zona del mapa sin pin ni grupo (cierra la ficha rápida). */
  onBackgroundClick?: () => void;
  /** El mapa terminó de cargar (oculta avisos previos como «tarda en cargar»). */
  onReady?: () => void;
}

/** Error con un mensaje ya pensado para el usuario. */
export class MapLoadError extends Error {
  override name = 'MapLoadError';
}

/** MapLibre 6 sólo funciona con WebGL2 (iOS 15+, Android con Chrome moderno). */
function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/** Si el estilo no ha cargado en este tiempo, se avisa (red lenta o bloqueada). */
const SLOW_LOAD_MS = 15000;


const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
/** Encuadre inicial: Península y Baleares. */
const PENINSULA_BOUNDS: LngLatBoundsLike = [[-9.6, 35.8], [4.5, 43.9]];
/** Islas Canarias. */
const CANARIAS_BOUNDS: LngLatBoundsLike = [[-18.25, 27.6], [-13.35, 29.45]];
/**
 * Zonas en las que puede quedar el CENTRO del mapa. No son un tope rígido (sin
 * maxBounds): se puede arrastrar más allá y, al soltar, el mapa rebota.
 *
 * Cada zona tiene una caja ceñida (zoom mínimo: al llegar al borde no se ve media
 * Francia en monitores anchos) y una amplia (zoom de calle: permite centrar
 * Finisterre, Menorca, Tarifa, Ceuta o Melilla). Entre ambas se interpola por zoom.
 */
interface CenterBox { west: number; south: number; east: number; north: number }
const CENTER_BOXES = {
  /** Península, Baleares, Ceuta y Melilla. */
  peninsula: {
    tight: { west: -8.2, south: 36.4, east: 3.0, north: 42.6 },
    wide: { west: -9.8, south: 35.0, east: 4.8, north: 44.2 },
  },
  /** Islas Canarias. */
  canarias: {
    tight: { west: -18.2, south: 27.6, east: -13.4, north: 29.4 },
    wide: { west: -18.5, south: 27.4, east: -13.2, north: 29.6 },
  },
} as const satisfies Record<string, { tight: CenterBox; wide: CenterBox }>;
type BoxName = keyof typeof CENTER_BOXES;

/** Zoom mínimo deseado; en pantallas estrechas baja lo justo para que quepa la Península. */
const MIN_ZOOM = 5.3;
/** A partir de este zoom se usa la caja amplia completa. */
const WIDE_ZOOM = 9;
/**
 * Easter egg del borde: envolventes fijas de España. Fuera de las dos, Carto-chan avisa.
 * Al sur llega a 35,0 para incluir Melilla (35,29) y Ceuta, que el rebote deja centrar.
 */
const SPAIN_BOXES: readonly CenterBox[] = [
  /** Península, Baleares, Ceuta y Melilla. */
  { west: -9.8, south: 35.0, east: 4.6, north: 44.0 },
  /** Islas Canarias. */
  { west: -18.5, south: 27.4, east: -13.2, north: 29.6 },
];
/**
 * Easter egg de Japón: el zoom mínimo baja lo justo para que Península → Japón
 * (JAPAN_DRAG_DEG de longitud) quepa en un solo arrastre de JAPAN_DRAG_FRACTION del
 * ancho de pantalla. Escritorio de 1440 px ≈ 2,7; móvil de 390 px ≈ 0,8.
 */
const JAPAN_DRAG_DEG = 135;
const JAPAN_DRAG_FRACTION = 0.85;
/** Al soltar en Japón, tiempo con la frase a la vista antes de volver solo a España (ms). */
const JAPAN_RETURN_MS = 3000;
/** Rebotes más largos que esto (grados) van en vuelo, no en el easeTo corto. */
const FAR_BOUNCE_DEG = 15;
/** Easter egg de Japón: caja del Japón real. */
const JAPAN_BOX: CenterBox = { west: 129, south: 30, east: 146, north: 46 };
/** Duración del rebote elástico (ms). */
const BOUNCE_MS = 450;
/** Zoom a partir del cual ya no se agrupa: a nivel de barrio se ven los locales sueltos. */
const CLUSTER_MAX_ZOOM = 14;
/** Salto mínimo al pulsar un clúster y zoom máximo al que lleva ese salto. */
const CLUSTER_MIN_STEP = 2.5;
const CLUSTER_ZOOM_CAP = 16.5;
/** Vuelo de cámara al pulsar un clúster: corto para que el desglose se sienta inmediato. */
const CLUSTER_EASE_MS = 320;

/** easeOutBack suave: llega, se pasa un pelín y se asienta (efecto "bouncy"). */
const easeOutBack = (t: number): number => {
  const c1 = 1.15;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

/** Caja de una zona al zoom dado (ceñida en zoom bajo, amplia en zoom de calle). */
function boxAt(name: BoxName, zoom: number): CenterBox {
  const { tight, wide } = CENTER_BOXES[name];
  const t = Math.min(1, Math.max(0, (zoom - MIN_ZOOM) / (WIDE_ZOOM - MIN_ZOOM)));
  const lerp = (a: number, b: number): number => a + (b - a) * t;
  return { west: lerp(tight.west, wide.west), south: lerp(tight.south, wide.south), east: lerp(tight.east, wide.east), north: lerp(tight.north, wide.north) };
}

const inBox = (lng: number, lat: number, b: CenterBox): boolean =>
  lng >= b.west && lng <= b.east && lat >= b.south && lat <= b.north;

const clampToBox = (lng: number, lat: number, b: CenterBox): [number, number] => [
  Math.min(Math.max(lng, b.west), b.east),
  Math.min(Math.max(lat, b.south), b.north),
];

/**
 * Zona "de casa" según hacia dónde se arrastra, con histéresis para que no oscile:
 * desde Península se pasa a Canarias al ir al suroeste (lng < -10.5 y lat < 34.5);
 * desde Canarias se vuelve a Península al ir al noreste (lng > -12.5 o lat > 31).
 */
function homeBox(lng: number, lat: number, last: BoxName): BoxName {
  if (last === 'peninsula') return lng < -10.5 && lat < 34.5 ? 'canarias' : 'peninsula';
  return lng > -12.5 || lat > 31.0 ? 'peninsula' : 'canarias';
}

/** Pantallas de móvil (< 640 px, el breakpoint `sm` de Tailwind). Se evalúa al crear el mapa. */
const MOBILE = typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches;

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

setWorkerUrl(workerUrl);

const EMPTY_FC: PlacesCollection = { type: 'FeatureCollection', features: [] };

/** Resultado de «¿Qué más hay cerca?». */
export interface NearbyResult {
  origin: [number, number];
  items: CartoNearbyItem[];
  /** Hay al menos una sugerencia de otra subcategoría (plan combinado). */
  combined: boolean;
}

export async function createMap({ container, categories, onSelect, initialFilter, places, onError, onReady, onBackgroundClick }: MapOptions) {
  if (!hasWebGL2()) {
    throw new MapLoadError(
      'Tu navegador no permite dibujar el mapa (WebGL2 no disponible o desactivado). Actualiza el navegador o prueba con otro.',
    );
  }
  const rootOf = new Map(categories.map((c) => [c.slug, c.root]));
  const categoryName = new Map(categories.map((c) => [c.slug, c.name]));
  /** Color de cada rama principal (el de la categoría raíz en Supabase). */
  const rootColors = new Map(categories.filter((c) => c.slug === c.root).map((c) => [c.slug, c.color]));
  /** Tema claro/oscuro elegido con el botón sol/luna; cambia en caliente (ver más abajo). */
  let mode: MapMode = pageMode();
  /**
   * Colores de los clusters: los de una rama llevan su color con número blanco; con
   * «Todos» (o rama desconocida) van en tinta: negra en claro, #161b24 con borde fino claro de noche.
   */
  const clusterStyle = (filter: string | null): { fill: string; ring: string; text: string } => {
    const T = paletteFor(mode);
    const branch = filter ? rootColors.get(rootOf.get(filter) ?? filter) : undefined;
    return branch ? { fill: branch, ring: T.clusterRing, text: '#ffffff' } : { fill: T.clusterInk, ring: T.clusterInkRing, text: T.clusterInkText };
  };
  /** Aplica clusterStyle a las capas ya creadas. */
  const paintClusters = (): void => {
    if (!map.getLayer('clusters')) return;
    const c = clusterStyle(activeFilter);
    map.setPaintProperty('clusters', 'circle-color', c.fill);
    map.setPaintProperty('clusters', 'circle-stroke-color', c.ring);
    map.setPaintProperty('clusters', 'circle-stroke-width', paletteFor(mode).clusterRingWidth);
    if (map.getLayer('cluster-count')) map.setPaintProperty('cluster-count', 'text-color', c.text);
  };
  let all: PlacesCollection = { type: 'FeatureCollection', features: [] };
  let activeFilter = initialFilter;
  /** Texto del buscador ya normalizado ('' = sin búsqueda) y sus palabras. */
  let activeQuery = '';
  let activeWords: string[] = [];
  /** Índice de búsqueda por slug. */
  let searchIndex = new Map<string, SearchEntry>();
  /** Municipios y provincias con sitios (derivados de los lugares). */
  let areas: SearchArea[] = [];

  const map = new MapLibreMap({
    container,
    style: STYLE_URL,
    bounds: PENINSULA_BOUNDS,
    fitBoundsOptions: { padding: 24 },
    minZoom: 4, // provisional: updateMinZoom() lo ajusta tras el encuadre inicial
    attributionControl: false,
    maxPitch: 0,
    dragRotate: false,
    // Sin inclinación 3D: ni gesto de dos dedos en vertical ni pitch con el ratón,
    // así el pellizco va siempre a zoom sin pasar por el detector de pitch.
    touchPitch: false,
    pitchWithRotate: false,
    // Inercia al soltar: linearity y maxSpeed son los valores por defecto de
    // MapLibre 6; deceleration sube de 2500 a 2800 para que frene antes y se
    // sienta más firme, como un mapa nativo.
    dragPan: { linearity: 0.3, maxSpeed: 1400, deceleration: 2800 },
  });
  map.touchZoomRotate.disableRotation();

  // Avisos visibles si algo falla antes de que el mapa termine de cargar.
  let loaded = false;
  const slowTimer = setTimeout(() => {
    if (!loaded) onError(navigator.onLine ? 'El mapa está tardando en cargar. Revisa tu conexión y vuelve a intentarlo.' : 'Sin conexión: el mapa necesita internet para cargar.');
  }, SLOW_LOAD_MS);
  map.once('load', () => {
    loaded = true;
    clearTimeout(slowTimer);
    onReady?.();
  });
  map.on('error', (e) => {
    console.error('[NipoMapa] Error del mapa:', e.error);
    // Una tesela suelta que falla no impide usar el mapa; un fallo antes de cargar sí.
    if (!loaded && !(e as { sourceId?: string }).sourceId) onError('No se pudo cargar el mapa base. Revisa tu conexión y vuelve a intentarlo.');
  });
  // Sin arrastre nativo del navegador sobre el mapa (copia fantasma de los clústers en
  // escritorio). Pasaba al arrastrar con texto seleccionado en la página: el navegador
  // arrastraba la selección y MapLibre dejaba de recibir el movimiento. Se borra la
  // selección al pulsar (como haría cualquier clic fuera de ella) y, por si acaso, se
  // cancela todo dragstart. No afecta a pines ni controles: no usan arrastre nativo.
  map.getCanvas().draggable = false;
  container.addEventListener('dragstart', (e) => e.preventDefault());
  container.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) sel.removeAllRanges();
    },
    { capture: true },
  );
  map.getCanvas().addEventListener('webglcontextlost', () => onError('El navegador ha perdido el contexto gráfico del mapa. Recarga la página.'));

  // Paleta washi/índigo/matcha (o sumi-e de noche) sobre el estilo base, antes del primer pintado completo.
  let styleReady = false;
  map.on('style.load', () => {
    styleReady = true;
    applyMapTheme(map, mode);
  });

  // Cambio claro ↔ oscuro con el botón sol/luna: sólo se reescriben los colores
  // (sin setStyle, que recargaría el estilo y borraría sitios y clusters).
  document.addEventListener(THEME_EVENT, () => {
    mode = pageMode();
    if (!styleReady) return; // 'style.load' aplicará el modo nuevo
    applyMapTheme(map, mode, { colorsOnly: true });
    themeOwnLayers();
  });

  /** Colores de las capas propias que dependen del tema. */
  function themeOwnLayers(): void {
    const T = paletteFor(mode);
    paintClusters();
    if (map.getLayer('places')) addPinImages(map, rootColors, T.pinRing, T.pinInk);
    if (map.getLayer('me-label')) {
      map.setPaintProperty('me-label', 'text-color', T.placeLabel);
      map.setPaintProperty('me-label', 'text-halo-color', T.washi);
    }
    if (map.getLayer('places-label')) {
      map.setPaintProperty('places-label', 'text-color', T.placeLabel);
      map.setPaintProperty('places-label', 'text-halo-color', T.washi);
    }
  }

  // Zoom mínimo: el de «España completa» (5,3, o lo justo para que quepa la Península
  // en pantallas estrechas, ≈4,3 en 390 px) o menos si hace falta para que Japón quepa
  // en un solo arrastre (easter egg). Al soltar, el rebote devuelve siempre a España.
  const updateMinZoom = (): void => {
    const fit = map.cameraForBounds(PENINSULA_BOUNDS, { padding: 24 })?.zoom ?? MIN_ZOOM;
    const spain = Math.min(MIN_ZOOM, Math.floor(fit * 10) / 10);
    const width = container.clientWidth || window.innerWidth;
    const japan = Math.log2((JAPAN_DRAG_FRACTION * width * 360) / (512 * JAPAN_DRAG_DEG));
    map.setMinZoom(Math.max(0, Math.min(spain, Math.floor(japan * 10) / 10)));
  };
  updateMinZoom();
  map.on('resize', updateMinZoom);

  // Easter egg de Japón: mientras el usuario arrastra (move con originalEvent, incluida
  // la inercia), si el centro entra en Japón sin ficha abierta, Carto-chan lo celebra al
  // instante. Al soltar allí, la frase se queda JAPAN_RETURN_MS y el mapa vuelve solo a
  // España (o antes, con su botón «Volver a España»). Al llegar, «¡Tadaima!».
  let enJapon = false;
  let japanTimer: number | undefined;
  const flyHome = (): void => {
    window.clearTimeout(japanTimer);
    japanTimer = undefined;
    const camera = map.cameraForBounds(PENINSULA_BOUNDS, { padding: 24 });
    if (camera) map.flyTo({ ...camera, duration: 2600, essential: true }, { nmHome: true });
  };
  document.addEventListener(CARTO_HOME_EVENT, flyHome);
  // Si el usuario vuelve a mover el mapa durante la espera, no se le quita de las manos:
  // al soltar se vuelve a comprobar.
  map.on('movestart', (e) => {
    if ((e as { originalEvent?: unknown }).originalEvent && japanTimer !== undefined) {
      window.clearTimeout(japanTimer);
      japanTimer = undefined;
    }
  });

  // Rebote elástico: al terminar un movimiento con el centro fuera de su zona
  // (Península o Canarias, según hacia dónde se arrastre), vuelve suavemente a su borde.
  // El propio rebote se marca con eventData ({ nmBounce: true }) para no re-evaluarlo
  // en bucle; si el usuario lo interrumpe, su moveend no lleva la marca y se comprueba.
  let lastBox: BoxName = 'peninsula';
  const checkBounds = (): void => {
    if (map.isMoving()) return; // otro movimiento en curso: se comprobará en su moveend
    const { lng, lat } = map.getCenter().wrap();
    if (enJapon) {
      if (inBox(lng, lat, JAPAN_BOX)) {
        // Soltó en Japón: deja leer la frase y vuelve solo.
        if (japanTimer === undefined) japanTimer = window.setTimeout(flyHome, JAPAN_RETURN_MS);
        return;
      }
      enJapon = false; // salió de Japón por su cuenta: rebote normal
      cartoJapanLeave();
    }
    const home = homeBox(lng, lat, lastBox);
    lastBox = home;
    const box = boxAt(home, map.getZoom());
    if (inBox(lng, lat, box)) return;
    const target = clampToBox(lng, lat, box);
    if (Math.abs(target[0] - lng) + Math.abs(target[1] - lat) > FAR_BOUNCE_DEG) {
      // Muy lejos (vista de mundo): vuelo en vez de rebote corto.
      map.flyTo({ center: target, duration: 1600, essential: true }, { nmBounce: true });
    } else {
      map.easeTo({ center: target, duration: BOUNCE_MS, easing: easeOutBack }, { nmBounce: true });
    }
  };

  // Easter egg del borde, en tiempo real: «fuera de España» = el centro está fuera de
  // las dos cajas fijas de SPAIN_BOXES (Península y Baleares, Canarias). Solo un
  // booleano, sin margen de tiempo ni contador: cada vez que sale (sin ficha rápida
  // abierta), Carto-chan dice una frase del borde; al volver a cualquiera de las dos
  // cajas recupera su pose y su baraja habitual, y queda lista para la próxima salida.
  // Solo se ENTRA en «fuera» con un gesto del usuario (move con originalEvent: arrastre,
  // su inercia, rueda o pellizco); los vuelos del código (Península/Canarias, clústers,
  // «¡Sorpréndeme!») no lo disparan. La vuelta a dentro resetea siempre, aunque la
  // provoque el rebote elástico, que también es programático.
  // Japón gana: su frase sustituye a la del borde, y al volver a España la del borde ya
  // no se restaura.
  let estaFueraDeEspana = false;
  map.on('move', (e) => {
    const { lng, lat } = map.getCenter().wrap(); // wrap: también si se da la vuelta al mundo
    const fuera = !SPAIN_BOXES.some((b) => inBox(lng, lat, b));
    const porUsuario = !!(e as { originalEvent?: unknown }).originalEvent;
    if (fuera && !estaFueraDeEspana && porUsuario && !cartoQuickOpen()) {
      estaFueraDeEspana = true;
      cartoEdgeEnter();
    } else if (!fuera && estaFueraDeEspana) {
      estaFueraDeEspana = false;
      cartoEdgeLeave();
    }
    if (porUsuario && !enJapon && inBox(lng, lat, JAPAN_BOX) && !cartoQuickOpen()) {
      enJapon = true;
      cartoJapanEnter();
    }
  });
  map.on('moveend', (e) => {
    const { lng, lat } = map.getCenter();
    container.dataset['center'] = `${lng.toFixed(3)},${lat.toFixed(3)}`; // usado por los tests
    if ((e as { nmHome?: boolean }).nmHome) {
      // Fin del vuelo de vuelta desde Japón.
      if (enJapon) {
        enJapon = false;
        cartoJapanLeave();
      }
      return;
    }
    if ((e as { nmBounce?: boolean }).nmBounce) return;
    // Diferido: al soltar un arrastre, MapLibre aún cierra el gesto tras emitir moveend
    // y cancelaría un easeTo lanzado en el mismo instante.
    setTimeout(checkBounds, 0);
  });

  const geolocate = new GeolocateControl({ positionOptions: { enableHighAccuracy: false }, fitBoundsOptions: { maxZoom: 14 } });
  const attribution = new AttributionControl({
    compact: true,
    customAttribution: 'Lugares: © OpenStreetMap (ODbL) · Wikidata · NipoMapa',
  });
  if (MOBILE) {
    // Móvil (como Google Maps): sin +/− (se usa el pellizco) y el resto abajo a la derecha,
    // al alcance del pulgar. MapLibre apila cada control nuevo de abajo ENCIMA del anterior:
    // quedan, de arriba abajo, «Cerca de mí», Península/Canarias y la (i) de atribución.
    map.addControl(attribution, 'bottom-right');
    map.addControl(new RegionJumpControl(), 'bottom-right');
    map.addControl(geolocate, 'bottom-right');
    // La atribución empieza plegada en su (i): desplegada pasaría por debajo de Carto-chan.
    map.once('load', () => {
      const attrib = container.querySelector('.maplibregl-ctrl-attrib');
      attrib?.classList.remove('maplibregl-compact-show');
      attrib?.removeAttribute('open');
    });
  } else {
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(geolocate, 'top-right');
    map.addControl(new RegionJumpControl(), 'top-right');
    map.addControl(attribution, 'bottom-right');
  }

  /**
   * Rama principal de un punto. La base la envía en 'r'; si faltara (API antigua),
   * se deduce de la jerarquía de categorías.
   */
  const rootOfPoint = (p: MapPointProps): string => p.r ?? rootOf.get(p.c) ?? p.c;

  /** Coincide si contiene TODAS las palabras («udon valencia», «ramen avila»…), sin tildes ni mayúsculas. */
  const matchesQuery = (p: MapPointProps): boolean => {
    if (!activeQuery) return true;
    const text = searchIndex.get(p.s)?.text ?? '';
    return activeWords.every((w) => text.includes(w));
  };
  /** 0 = su ciudad es exactamente lo escrito · 1 = su provincia · 2 = el resto. */
  const rankOf = (p: MapPointProps): number => {
    const entry = searchIndex.get(p.s);
    if (!entry || !activeQuery) return 2;
    if (entry.city === activeQuery) return 0;
    return entry.provinces.includes(activeQuery) ? 1 : 2;
  };

  /** Filtra por categoría principal (con sus subcategorías) y por el texto del buscador. */
  function filtered(): PlacesCollection {
    const f = activeFilter;
    if (!f && !activeQuery) return all;
    // Rama principal: todos sus lugares. Subcategoría: sólo esa categoría exacta.
    const isRoot = f !== null && (rootOf.get(f) ?? f) === f;
    const matchesCat = (p: MapPointProps): boolean => !f || (isRoot ? rootOfPoint(p) === f : p.c === f);
    return {
      ...all,
      features: all.features.filter((ft) => matchesCat(ft.properties) && matchesQuery(ft.properties)),
    };
  }

  let lastRandom: string | null = null;

  function refresh(): void {
    const source = map.getSource<GeoJSONSource>('places');
    if (!source) return;
    const data = filtered();
    source.setData(data);
    container.dataset['visible'] = String(data.features.length);
    paintClusters();
    if (activeFilter && !activeQuery && data.features.length === 0) cartoSay('map:empty');
  }

  const placesReady = places.then((data) => {
    all = data.all;
    searchIndex = data.searchIndex;
    areas = data.areas;
  });
  placesReady.catch(() => undefined); // el aviso lo da quien carga los lugares

  map.on('load', async () => {
    try {
      await placesReady;
    } catch {
      return; // sin datos: el aviso ya lo da quien carga los lugares
    }
    const initial = filtered();
    container.dataset['visible'] = String(initial.features.length);
    map.addSource('places', {
      type: 'geojson',
      data: initial,
      cluster: true,
      clusterRadius: 42,
      clusterMaxZoom: CLUSTER_MAX_ZOOM,
      promoteId: 's',
    });

    map.addLayer({
      id: 'clusters',
      type: 'circle',
      source: 'places',
      filter: ['has', 'point_count'],
      paint: {
        // Un solo color: tinta con "Todos", o el de la rama activa. El tamaño indica la cantidad.
        'circle-color': clusterStyle(activeFilter).fill,
        'circle-radius': ['step', ['get', 'point_count'], 16, 25, 21, 150, 27],
        'circle-stroke-width': paletteFor(mode).clusterRingWidth,
        'circle-stroke-color': clusterStyle(activeFilter).ring,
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
      paint: { 'text-color': clusterStyle(activeFilter).text },
    });
    // Lugares individuales: pin del color de la rama con icono blanco (canvas → addImage).
    const pinImage = addPinImages(map, rootColors, paletteFor(mode).pinRing, paletteFor(mode).pinInk);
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
      paint: { 'text-color': paletteFor(mode).placeLabel, 'text-halo-color': paletteFor(mode).washi, 'text-halo-width': 1.5 },
    });

    // Resaltado de «¿Qué más hay cerca?»: el sitio abierto y sus sugerencias se ven
    // siempre (aunque el filtro o la búsqueda activos los oculten en 'places' o
    // estén dentro de un grupo), con un aro bermellón en las sugerencias.
    map.addSource('nearby', { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: 'nearby-ring',
      type: 'circle',
      source: 'nearby',
      filter: ['!', ['has', 'o']],
      paint: { 'circle-radius': 19, 'circle-opacity': 0, 'circle-stroke-width': 2.5, 'circle-stroke-color': '#c8442f' },
    });
    map.addLayer({
      id: 'nearby-pins',
      type: 'symbol',
      source: 'nearby',
      layout: { 'icon-image': pinImage, 'icon-allow-overlap': true, 'icon-ignore-placement': true },
    });
    // «Tu ubicación» (botón «¿Qué hay cerca de mí?» de Carto-chan): punto índigo discreto con halo.
    map.addSource('me', { type: 'geojson', data: EMPTY_FC });
    map.addLayer({ id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 16, 'circle-color': '#2b4c7e', 'circle-opacity': 0.16 } });
    map.addLayer({
      id: 'me-dot',
      type: 'circle',
      source: 'me',
      paint: { 'circle-radius': 6.5, 'circle-color': '#2b4c7e', 'circle-stroke-width': 2.5, 'circle-stroke-color': '#ffffff' },
    });
    map.addLayer({
      id: 'me-label',
      type: 'symbol',
      source: 'me',
      layout: {
        'text-field': 'Tu ubicación',
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-offset': [0, 1.4],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: { 'text-color': paletteFor(mode).placeLabel, 'text-halo-color': paletteFor(mode).washi, 'text-halo-width': 1.5 },
    });

    map.on('click', 'clusters', async (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0];
      const clusterId = feature?.properties?.['cluster_id'] as number | undefined;
      if (!feature || clusterId === undefined || feature.geometry.type !== 'Point') return;
      const source = map.getSource<GeoJSONSource>('places');
      if (!source) return;
      const current = map.getZoom();
      let expansion = current + CLUSTER_MIN_STEP;
      try {
        expansion = await source.getClusterExpansionZoom(clusterId);
      } catch {
        // el clúster ya no existe (datos refiltrados mientras tanto): basta con el salto mínimo
      }
      // Al menos +2,5 niveles para que un clúster de barrio se abra de un clic, sin pasar de 16,5.
      const zoom = Math.min(CLUSTER_ZOOM_CAP, Math.max(expansion, current + CLUSTER_MIN_STEP));
      map.easeTo({ center: feature.geometry.coordinates as [number, number], zoom, duration: CLUSTER_EASE_MS });
    });

    // Pin resaltado de un cercano: abre su ficha (si 'places' ya lo tiene debajo, lo abre ese).
    map.on('click', 'nearby-pins', (e: MapLayerMouseEvent) => {
      if (map.queryRenderedFeatures(e.point, { layers: ['places'] }).length) return;
      const feature = e.features?.[0];
      const slug = feature?.properties?.['s'] as string | undefined;
      if (!slug || feature?.geometry.type !== 'Point') return;
      onSelect(slug, feature.properties?.['m'] as string | undefined, feature.geometry.coordinates as [number, number]);
    });

    map.on('click', 'places', (e: MapLayerMouseEvent) => {
      const feature: MapGeoJSONFeature | undefined = e.features?.[0];
      const slug = feature?.properties?.['s'] as string | undefined;
      if (!slug || feature?.geometry.type !== 'Point') return;
      const coords = feature.geometry.coordinates as [number, number];
      map.easeTo({ center: coords, zoom: Math.max(map.getZoom(), 14) });
      onSelect(slug, feature.properties?.['m'] as string | undefined, coords);
    });

    // Clic en el mapa vacío (no en un pin, grupo o rótulo, con unos píxeles de margen): avisa para cerrar la ficha.
    map.on('click', (e: MapMouseEvent) => {
      if (!onBackgroundClick) return;
      const { x, y } = e.point;
      const hits = map.queryRenderedFeatures(
        [
          [x - 4, y - 4],
          [x + 4, y + 4],
        ],
        { layers: ['clusters', 'cluster-count', 'places', 'places-label', 'nearby-pins'] },
      );
      if (hits.length === 0) onBackgroundClick();
    });

    for (const layer of ['clusters', 'places', 'nearby-pins']) {
      map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }

    // Enlaces "Ver en el mapa" desde la ficha: /#lat,lng
    const m = /^#(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(location.hash);
    if (m?.[1] && m[2]) map.jumpTo({ center: [Number(m[2]), Number(m[1])], zoom: 16 });

    if (all.features.some((f) => f.properties.f)) setTimeout(() => cartoSay('map:featured'), 12000);
  });

  /** El municipio que se llama exactamente como lo escrito; si no hay, la provincia. */
  function findArea(query: string): SearchArea | null {
    const q = normalize(query);
    if (!q) return null;
    const exact = areas.filter((area) => area.keys.includes(q));
    return exact.find((area) => area.kind === 'ciudad') ?? exact[0] ?? null;
  }

  /**
   * Márgenes que dejan libre el hueco que tapan los paneles (`avoid`: ficha rápida,
   * Carto-chan…), más aire para los pines y para la barra superior.
   */
  function freePadding(avoid: (HTMLElement | null)[]): { top: number; bottom: number; left: number; right: number } {
    const box = container.getBoundingClientRect();
    const pad = { top: 120, bottom: 48, left: 48, right: 48 };
    for (const elm of avoid) {
      // Un panel cerrado (la ficha oculta lleva aria-hidden) no tapa nada.
      if (!elm || elm.getAttribute('aria-hidden') === 'true') continue;
      const r = elm.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Móvil: todo se apila abajo (hoja de la ficha y Carto-chan encima). Escritorio: la
      // ficha va a la izquierda y Carto-chan abajo a la izquierda.
      if (MOBILE || r.bottom >= box.bottom - 48) pad.bottom = Math.max(pad.bottom, box.bottom - r.top + 24);
      else pad.left = Math.max(pad.left, r.right - box.left + 32);
    }
    // Si los paneles dejan poco hueco, se recorta el margen para que fitBounds no falle.
    const maxV = box.height - 80;
    if (pad.top + pad.bottom > maxV) pad.top = Math.max(16, maxV - pad.bottom);
    if (pad.top + pad.bottom > maxV) pad.bottom = Math.max(16, maxV - pad.top);
    const maxH = box.width - 80;
    if (pad.left + pad.right > maxH) pad.right = Math.max(16, maxH - pad.left);
    return pad;
  }

  /** Sitio del mapa → elemento de la lista de Carto-chan. */
  function toItem(ft: PlacesCollection['features'][number], meters: number): CartoNearbyItem {
    const p = ft.properties;
    const root = rootOfPoint(p);
    return {
      slug: p.s,
      name: p.n,
      city: p.m,
      categoryName: categoryName.get(p.c) ?? categoryName.get(root) ?? '',
      root,
      color: rootColors.get(root) ?? paletteFor(mode).pinInk,
      meters,
      lngLat: ft.geometry.coordinates as [number, number],
    };
  }

  /** Pinta en la capa 'nearby' los sugeridos (con aro) y, si hay, el sitio de partida (sin aro). */
  function highlight(slugs: Set<string>, originSlug: string | null): void {
    const features = all.features
      .filter((ft) => slugs.has(ft.properties.s) || ft.properties.s === originSlug)
      .map((ft) => ({ ...ft, properties: { ...ft.properties, ...(ft.properties.s === originSlug ? { o: 1 } : {}) } }));
    map.getSource<GeoJSONSource>('nearby')?.setData({ type: 'FeatureCollection', features } as PlacesCollection);
  }

  /** Encuadra los puntos con suavidad dejando libre el hueco de los paneles. */
  function frame(points: [number, number][], avoid: (HTMLElement | null)[]): void {
    if (points.length === 0) return;
    const lngs = points.map((p) => p[0]);
    const lats = points.map((p) => p[1]);
    map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], {
      padding: freePadding(avoid),
      maxZoom: 16,
      speed: 1.2,
      maxDuration: 1800,
    });
  }

  return {
    setFilter(slug: string | null): void {
      activeFilter = slug;
      refresh();
    },
    /**
     * Filtra los marcadores por texto en tiempo real SIN mover la cámara y devuelve
     * las coincidencias: primero las de la ciudad escrita, luego las de esa provincia;
     * dentro de cada grupo, las visibles en pantalla y después por cercanía al centro.
     */
    search(query: string, limit = 30): { results: SearchResult[]; total: number } {
      activeQuery = normalize(query);
      activeWords = activeQuery ? activeQuery.split(' ') : [];
      refresh();
      if (!activeQuery) return { results: [], total: 0 };
      const bounds = map.getBounds();
      const center = map.getCenter().toArray() as [number, number];
      const matches = filtered().features.map((ft) => {
        const lngLat = ft.geometry.coordinates as [number, number];
        const result: SearchResult = { props: ft.properties, lngLat, inView: bounds.contains(lngLat), km: haversineKm(center, lngLat) };
        return { result, rank: rankOf(ft.properties) };
      });
      matches.sort((a, b) => a.rank - b.rank || Number(b.result.inView) - Number(a.result.inView) || a.result.km - b.result.km);
      return { results: matches.slice(0, limit).map((m) => m.result), total: matches.length };
    },
    /** La ciudad (o, si no, la provincia) que coincide exactamente con lo escrito, sin mover nada. */
    areaFor(query: string): SearchArea | null {
      return findArea(query);
    },
    /** Municipios y provincias para el autocompletado (ver matchAreas). */
    searchAreas(query: string, limit = 4): SearchArea[] {
      return matchAreas(areas, normalize(query), limit);
    },
    /**
     * Encuadra los sitios de un municipio o provincia (el elegido en la lista o, con
     * Enter, el que se llama exactamente como lo escrito) y lo devuelve; si no hay
     * ninguno, no mueve nada y devuelve null. Nunca al escribir.
     */
    flyToArea(target: string | SearchArea): SearchArea | null {
      const area = typeof target === 'string' ? findArea(target) : target;
      if (!area) return null;
      const mobile = container.clientWidth < 640;
      // Margen superior para no quedar bajo el buscador y las categorías.
      const padding = { top: mobile ? 120 : 130, bottom: mobile ? 80 : 60, left: mobile ? 40 : 60, right: mobile ? 70 : 90 };
      const [[w, s], [e, n]] = area.bbox;
      // Un solo sitio (o todos en el mismo punto): al centro, sin acercar de más.
      if (e - w < 1e-4 && n - s < 1e-4) {
        map.flyTo({ center: area.center, zoom: Math.max(map.getZoom(), 14), padding, speed: 1.4, maxDuration: 2500 });
      } else {
        map.fitBounds(area.bbox as LngLatBoundsLike, { padding, maxZoom: 14, speed: 1.4, maxDuration: 2500 });
      }
      return area;
    },
    /** Vuelve al encuadre inicial de la Península (logo de la barra superior). */
    resetView(): void {
      map.fitBounds(PENINSULA_BOUNDS, { padding: 24, duration: 900 });
    },
    /** Vuela a un lugar (sólo tras elegirlo el usuario). */
    focus(lngLat: [number, number]): void {
      map.flyTo({ center: lngLat, zoom: Math.max(map.getZoom(), 15), speed: 1.4, maxDuration: 2500 });
    },
    /**
     * Enlace directo /?sitio=<slug>: busca el sitio entre TODOS los cargados (aunque el
     * filtro lo oculte) y salta a él sin animación. null si no está en el mapa.
     */
    jumpToPlace(slug: string): SearchResult | null {
      const ft = all.features.find((f) => f.properties.s === slug);
      if (!ft) return null;
      const lngLat = ft.geometry.coordinates as [number, number];
      map.jumpTo({ center: lngLat, zoom: Math.max(map.getZoom(), 15) });
      return { props: ft.properties, lngLat, inView: true, km: 0 };
    },
    /** Un lugar al azar de toda España para «¡Sorpréndeme!», sin repetir el anterior. */
    randomPlace(): SearchResult | null {
      const pool = all.features;
      if (!pool.length) return null;
      let ft = pool[Math.floor(Math.random() * pool.length)]!;
      if (pool.length > 1 && ft.properties.s === lastRandom) ft = pool[(pool.indexOf(ft) + 1) % pool.length]!;
      lastRandom = ft.properties.s;
      const lngLat = ft.geometry.coordinates as [number, number];
      return { props: ft.properties, lngLat, inView: true, km: 0 };
    },
    /**
     * Hasta `limit` sitios publicados a menos de `radiusM` metros del sitio `slug`
     * (entre TODOS los cargados, no sólo los que deja ver el filtro), sin los que
     * figuran como no abiertos. Prioriza la variedad para un plan combinado: en
     * cada hueco elige primero otra rama, luego otra subcategoría y, a igualdad,
     * el más cercano. La lista final va ordenada por distancia.
     */
    nearby(slug: string, radiusM: number, limit: number): NearbyResult | null {
      const origin = all.features.find((ft) => ft.properties.s === slug);
      if (!origin) return null;
      const o = origin.geometry.coordinates as [number, number];
      const oProps = origin.properties;
      const candidates = all.features
        .filter((ft) => ft.properties.s !== slug && !ft.properties.x)
        .map((ft) => ({ ft, meters: haversineKm(o, ft.geometry.coordinates as [number, number]) * 1000 }))
        .filter((c) => c.meters <= radiusM);
      const usedSubs = new Set([oProps.c]);
      const usedRoots = new Set([rootOfPoint(oProps)]);
      const chosen: typeof candidates = [];
      while (chosen.length < limit && candidates.length) {
        // 0 = otra rama · 1 = misma rama, otra subcategoría · 2 = subcategoría ya vista.
        const novelty = (p: MapPointProps): number => (usedSubs.has(p.c) ? 2 : usedRoots.has(rootOfPoint(p)) ? 1 : 0);
        let best = 0;
        for (let i = 1; i < candidates.length; i++) {
          const a = candidates[i]!;
          const b = candidates[best]!;
          const d = novelty(a.ft.properties) - novelty(b.ft.properties);
          if (d < 0 || (d === 0 && a.meters < b.meters)) best = i;
        }
        const [c] = candidates.splice(best, 1);
        chosen.push(c!);
        usedSubs.add(c!.ft.properties.c);
        usedRoots.add(rootOfPoint(c!.ft.properties));
      }
      chosen.sort((a, b) => a.meters - b.meters);
      const items = chosen.map(({ ft, meters }) => toItem(ft, meters));
      return { origin: o, items, combined: chosen.some((c) => c.ft.properties.c !== oProps.c) };
    },
    /**
     * Resalta el sitio abierto y sus cercanos y encuadra todos con suavidad. `avoid`
     * son los paneles que tapan el mapa (ficha rápida, Carto-chan): el encuadre deja
     * libre su hueco.
     */
    showNearby(slug: string, { origin, items }: NearbyResult, avoid: (HTMLElement | null)[] = []): void {
      highlight(new Set(items.map((i) => i.slug)), slug);
      map.getSource<GeoJSONSource>('me')?.setData(EMPTY_FC);
      frame([origin, ...items.map((i) => i.lngLat)], avoid);
    },
    /**
     * Los `limit` sitios publicados más cercanos a `lngLat` (la ubicación del usuario),
     * sin límite de radio, entre TODOS los cargados y sin los no abiertos.
     */
    nearestTo(lngLat: [number, number], limit: number): CartoNearbyItem[] {
      return all.features
        .filter((ft) => !ft.properties.x)
        .map((ft) => ({ ft, meters: haversineKm(lngLat, ft.geometry.coordinates as [number, number]) * 1000 }))
        .sort((a, b) => a.meters - b.meters)
        .slice(0, limit)
        .map(({ ft, meters }) => toItem(ft, meters));
    },
    /**
     * Marca «Tu ubicación», resalta los sitios sugeridos y encuadra ambos. Con
     * `frameUser` = false (usuario muy lejos, p. ej. fuera de España) sólo encuadra
     * los sitios, para no abrir medio continente.
     */
    showNearMe(user: [number, number], items: CartoNearbyItem[], avoid: (HTMLElement | null)[] = [], frameUser = true): void {
      highlight(new Set(items.map((i) => i.slug)), null);
      map.getSource<GeoJSONSource>('me')?.setData({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: user }, properties: {} }],
      });
      frame([...(frameUser ? [user] : []), ...items.map((i) => i.lngLat)], avoid);
    },
    /** Vuela a un sitio dejándolo en el hueco libre (fuera de la ficha y de Carto-chan). */
    focusFree(lngLat: [number, number], avoid: (HTMLElement | null)[] = []): void {
      const pad = freePadding(avoid);
      const offset: [number, number] = [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2];
      map.flyTo({ center: lngLat, offset, zoom: Math.max(map.getZoom(), 15), speed: 1.4, maxDuration: 2500 });
    },
    /** Quita el resaltado de los cercanos. */
    clearNearby(): void {
      map.getSource<GeoJSONSource>('nearby')?.setData(EMPTY_FC);
      map.getSource<GeoJSONSource>('me')?.setData(EMPTY_FC);
    },
    /** Avisa cuando el usuario termina de mover el mapa (para reordenar resultados). */
    onMoveEnd(fn: () => void): void {
      map.on('moveend', fn);
    },
    /**
     * Avisa cuando el USUARIO empieza a arrastrar el mapa (ratón o dedo). Los movimientos
     * programáticos (flyTo/easeTo/fitBounds de buscador, clústers, rebote Península/Canarias,
     * «Sorpréndeme»…) no lanzan dragstart; aun así se exige originalEvent por si acaso.
     */
    onUserDragStart(fn: () => void): void {
      map.on('dragstart', (e) => {
        if ((e as { originalEvent?: unknown }).originalEvent) fn();
      });
    },
    /** Ejecuta fn una vez, cuando termine el movimiento de cámara en curso (o el siguiente). */
    afterMove(fn: () => void): void {
      map.once('moveend', fn);
    },
  };
}
