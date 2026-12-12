/**
 * Micro-animaciones al abrir un clúster: onda «hanko» en el punto pulsado y
 * entrada elástica (pop) de los pines que brotan del grupo.
 *
 * Todo se anima con propiedades de PINTURA (circle-radius, opacidades y un
 * feature-state numérico), que MapLibre aplica en la GPU sin rehacer la
 * maquetación. Cambiar `icon-size` (propiedad de LAYOUT) en cada frame obligaría
 * al worker a recolocar todos los símbolos de la capa: llegaría con retraso y no
 * sostendría 60 fps en móvil. Por eso el pin real solo aparece con opacidad y lo
 * que «rebota» es un disco de su mismo color y tamaño dibujado debajo.
 */
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { FeatureCollection, Point } from 'geojson';

const RIPPLE_MS = 380;
const POP_MS = 240;
/** Color del sello hanko (el mismo bermellón que el aro de «cercanos»). */
const HANKO = '#c8442f';
/** Radio del círculo del pin a icon-size 1 (ver map-pins.ts). */
const PIN_RADIUS = 12;
/** Clústers más grandes no se animan: casi siempre se dividen en subgrupos y solo gastarían frames. */
export const MAX_POP = 40;

const EMPTY: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
const easeInOutSine = (t: number): number => -(Math.cos(Math.PI * t) - 1) / 2;

/** Escala elástica suave: 0,72 → 1,08 (55 %) → 1,0. */
const popScale = (t: number): number =>
  t < 0.55 ? 0.72 + 0.36 * easeOutCubic(t / 0.55) : 1.08 - 0.08 * easeInOutSine((t - 0.55) / 0.45);

/** El mismo icon-size que la capa 'places' (interpolate 6 → 0,8, 12 → 1). */
const iconSizeAt = (zoom: number): number => (zoom >= 12 ? 1 : zoom <= 6 ? 0.8 : 0.8 + (0.2 * (zoom - 6)) / 6);

export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface PopPin {
  slug: string;
  color: string;
  coordinates: [number, number];
}

export interface ClusterFx {
  /** Onda expansiva desde el clúster pulsado (radio inicial = el del clúster). */
  ripple(center: [number, number], startRadius: number): void;
  /**
   * Al pulsar: oculta los pines del clúster (por slug) para que no aparezcan de golpe
   * a mitad del vuelo. Si pop() no llega en 2 s, se vuelven a mostrar.
   */
  hide(slugs: string[]): void;
  /** Al terminar el vuelo: hace brotar los pines indicados y muestra el resto de ocultos. */
  pop(pins: PopPin[]): void;
}

/**
 * Crea las capas de efectos. Debe llamarse con 'clusters' y 'places' ya añadidas:
 * la onda va bajo los clústers y el disco del pop bajo los pines.
 * 'places' debe multiplicar su icon-opacity por ['coalesce', ['feature-state', 'a'], 1].
 */
export function addClusterFx(map: MapLibreMap, ringColor: () => string): ClusterFx {
  map.addSource('fx-ripple', { type: 'geojson', data: EMPTY });
  map.addLayer(
    {
      id: 'fx-ripple',
      type: 'circle',
      source: 'fx-ripple',
      paint: {
        'circle-radius': 16,
        'circle-color': HANKO,
        'circle-opacity': 0,
        'circle-stroke-width': 2.5,
        'circle-stroke-color': HANKO,
        'circle-stroke-opacity': 0,
      },
    },
    'clusters',
  );
  map.addSource('fx-pop', { type: 'geojson', data: EMPTY });
  map.addLayer(
    {
      id: 'fx-pop',
      type: 'circle',
      source: 'fx-pop',
      paint: {
        'circle-radius': PIN_RADIUS,
        'circle-color': ['get', 'color'],
        'circle-stroke-width': 2,
        'circle-stroke-color': ringColor(),
      },
    },
    'places',
  );

  const setData = (id: string, data: FeatureCollection<Point>): void => {
    void map.getSource<GeoJSONSource>(id)?.setData(data);
  };

  let rippleFrame = 0;
  const ripple = (center: [number, number], startRadius: number): void => {
    if (reducedMotion()) return;
    cancelAnimationFrame(rippleFrame);
    setData('fx-ripple', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: center } }] });
    const start = performance.now();
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / RIPPLE_MS);
      const e = easeOutCubic(t);
      map.setPaintProperty('fx-ripple', 'circle-radius', startRadius + 30 * e);
      map.setPaintProperty('fx-ripple', 'circle-opacity', 0.16 * (1 - e));
      map.setPaintProperty('fx-ripple', 'circle-stroke-opacity', 0.85 * (1 - e));
      if (t < 1) rippleFrame = requestAnimationFrame(step);
      else setData('fx-ripple', EMPTY);
    };
    rippleFrame = requestAnimationFrame(step);
  };

  let popFrame = 0;
  let safety = 0;
  let popping: string[] = [];
  const clearPop = (): void => {
    cancelAnimationFrame(popFrame);
    clearTimeout(safety);
    for (const id of popping) map.removeFeatureState({ source: 'places', id }, 'a');
    popping = [];
    setData('fx-pop', EMPTY);
  };
  const hide = (slugs: string[]): void => {
    clearPop();
    if (reducedMotion() || !slugs.length || slugs.length > MAX_POP) return;
    popping = slugs;
    for (const id of popping) map.setFeatureState({ source: 'places', id }, { a: 0 });
    safety = window.setTimeout(clearPop, 2000);
  };
  const pop = (pins: PopPin[]): void => {
    clearTimeout(safety);
    const hidden = new Set(popping);
    const list = pins.filter((p) => hidden.has(p.slug));
    if (!list.length) {
      clearPop();
      return;
    }
    map.setPaintProperty('fx-pop', 'circle-stroke-color', ringColor());
    setData('fx-pop', {
      type: 'FeatureCollection',
      features: list.map((p) => ({ type: 'Feature', properties: { color: p.color }, geometry: { type: 'Point', coordinates: p.coordinates } })),
    });
    const base = PIN_RADIUS * iconSizeAt(map.getZoom());
    const start = performance.now();
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / POP_MS);
      map.setPaintProperty('fx-pop', 'circle-radius', base * popScale(t));
      // El icono real aparece durante la primera mitad, encima del disco que rebota.
      const alpha = easeOutCubic(Math.min(1, t / 0.5));
      for (const id of popping) map.setFeatureState({ source: 'places', id }, { a: alpha });
      if (t < 1) popFrame = requestAnimationFrame(step);
      else clearPop();
    };
    popFrame = requestAnimationFrame(step);
  };

  return { ripple, hide, pop };
}
