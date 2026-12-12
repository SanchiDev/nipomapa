/**
 * Dispersión con rebote al abrir un clúster: los pines que brotan del grupo viajan
 * desde el centro del clúster pulsado hasta su sitio real (pasándose ~4 % y
 * volviendo) mientras crecen de 0,45 a 1.
 *
 * Rendimiento: la capa principal 'places' no se toca durante la animación (cambiar
 * su icon-size o sus datos en cada frame obligaría a rehacer todos los pines). Los
 * pines en vuelo se dibujan en una capa temporal propia ('fx-scatter') con una
 * fuente de como mucho MAX_SCATTER puntos, la única que recibe setData en cada
 * frame. Los pines reales siguen debajo con opacidad 0 (feature-state 'a'), así que
 * se pueden pulsar y el mapa se puede arrastrar en todo momento; al terminar se
 * vuelven visibles y la capa temporal se vacía.
 */
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { Feature, FeatureCollection, Point } from 'geojson';
import type { MapPointProps } from '../lib/types';

const SCATTER_MS = 340;
/** Clústers más grandes no se animan: casi siempre se dividen en subgrupos. */
export const MAX_SCATTER = 40;
const START_SCALE = 0.45;

const EMPTY: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };

/** easeOutBack suave: con c1 = 1 se pasa un ~3,7 % y vuelve a 1. */
const easeOutBack = (t: number): number => {
  const c1 = 1;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface ScatterPin {
  props: MapPointProps;
  coordinates: [number, number];
}

export interface ClusterFx {
  /**
   * Al pulsar: oculta los pines del clúster (por slug) para que no aparezcan de golpe
   * a mitad del zoom. Si scatter() no llega en 2 s, se vuelven a mostrar.
   */
  hide(slugs: string[]): void;
  /** Al terminar el zoom: los pines indicados salen disparados desde origin hasta su sitio. */
  scatter(origin: [number, number], pins: ScatterPin[]): void;
}

/**
 * Crea la capa temporal sobre 'places', con el mismo icono que los pines reales.
 * 'places' (y 'places-label') deben multiplicar su opacidad por
 * ['coalesce', ['feature-state', 'a'], 1].
 */
export function addClusterFx(map: MapLibreMap, pinImage: ExpressionSpecification): ClusterFx {
  map.addSource('fx-scatter', { type: 'geojson', data: EMPTY });
  map.addLayer(
    {
      id: 'fx-scatter',
      type: 'symbol',
      source: 'fx-scatter',
      layout: {
        'icon-image': pinImage,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        // Mismo icon-size que 'places' multiplicado por la escala de cada frame ('k').
        'icon-size': ['interpolate', ['linear'], ['zoom'], 6, ['*', 0.8, ['get', 'k']], 12, ['get', 'k']],
        'symbol-sort-key': ['case', ['has', 'f'], 1, 0],
      },
      paint: { 'icon-opacity': ['case', ['has', 'x'], 0.5, 1] },
    },
    'places-label',
  );

  const setData = (data: FeatureCollection<Point>): void => {
    void map.getSource<GeoJSONSource>('fx-scatter')?.setData(data);
  };

  let frame = 0;
  let safety = 0;
  let hidden: string[] = [];
  const finish = (): void => {
    cancelAnimationFrame(frame);
    clearTimeout(safety);
    // Primero se muestran los reales y luego se vacía la temporal: en el frame de
    // relevo ambos coinciden en el mismo sitio, sin parpadeo.
    for (const id of hidden) map.removeFeatureState({ source: 'places', id }, 'a');
    hidden = [];
    setData(EMPTY);
  };

  const hide = (slugs: string[]): void => {
    finish();
    if (reducedMotion() || !slugs.length || slugs.length > MAX_SCATTER) return;
    hidden = slugs;
    for (const id of hidden) map.setFeatureState({ source: 'places', id }, { a: 0 });
    safety = window.setTimeout(finish, 2000);
  };

  const scatter = (origin: [number, number], pins: ScatterPin[]): void => {
    clearTimeout(safety);
    const wanted = new Set(hidden);
    const list = pins.filter((p) => wanted.has(p.props.s));
    if (!list.length) {
      finish();
      return;
    }
    const [ox, oy] = origin;
    const frameAt = (p: number): FeatureCollection<Point> => ({
      type: 'FeatureCollection',
      features: list.map(
        ({ props, coordinates: [x, y] }): Feature<Point> => ({
          type: 'Feature',
          properties: { ...props, k: START_SCALE + (1 - START_SCALE) * p },
          geometry: { type: 'Point', coordinates: [ox + (x - ox) * p, oy + (y - oy) * p] },
        }),
      ),
    });
    setData(frameAt(0));
    const start = performance.now();
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / SCATTER_MS);
      if (t >= 1) {
        finish();
        return;
      }
      setData(frameAt(easeOutBack(t)));
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  return { hide, scatter };
}
