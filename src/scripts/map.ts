/**
 * Mapa principal. SÓLO cliente: este módulo se importa desde un <script> de
 * Astro, que se empaqueta y se ejecuta en el navegador (nunca en SSR).
 */
import {
  AttributionControl,
  GeolocateControl,
  Map as MapLibreMap,
  NavigationControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
  type MapGeoJSONFeature,
  type MapLayerMouseEvent,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// El worker se emite como asset propio y se registra explícitamente: así
// funciona igual en `astro dev` y en el bundle de producción.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { FeatureCollection, Point } from 'geojson';
import type { MapPointProps } from '../lib/types';
import { cartoSay } from '../lib/carto-chan';

export interface MapCategory {
  slug: string;
  name: string;
  color: string;
  root: string;
}

export interface MapOptions {
  container: HTMLElement;
  categories: MapCategory[];
  onSelect: (slug: string) => void;
  initialFilter: string | null;
}

type PlacesCollection = FeatureCollection<Point, MapPointProps>;

setWorkerUrl(workerUrl);

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const SPAIN_BOUNDS: [[number, number], [number, number]] = [[-9.6, 35.8], [4.5, 43.9]];
const FALLBACK_COLOR = '#1c1c1c';

function colorExpression(categories: MapCategory[]): ExpressionSpecification {
  const pairs = categories.flatMap((c) => [c.slug, c.color]);
  return ['match', ['get', 'c'], ...pairs, FALLBACK_COLOR] as unknown as ExpressionSpecification;
}

export async function createMap({ container, categories, onSelect, initialFilter }: MapOptions) {
  const rootOf = new Map(categories.map((c) => [c.slug, c.root]));
  let all: PlacesCollection = { type: 'FeatureCollection', features: [] };
  let activeFilter = initialFilter;

  const map = new MapLibreMap({
    container,
    style: STYLE_URL,
    bounds: SPAIN_BOUNDS,
    fitBoundsOptions: { padding: 24 },
    attributionControl: false,
    maxPitch: 0,
    dragRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(
    new GeolocateControl({ positionOptions: { enableHighAccuracy: false }, fitBoundsOptions: { maxZoom: 14 } }),
    'top-right',
  );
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

  function filtered(): PlacesCollection {
    if (!activeFilter) return all;
    const f = activeFilter;
    return { ...all, features: all.features.filter((ft) => ft.properties.c === f || rootOf.get(ft.properties.c) === f) };
  }

  function refresh(): void {
    const source = map.getSource<GeoJSONSource>('places');
    if (!source) return;
    const data = filtered();
    source.setData(data);
    if (activeFilter && data.features.length === 0) cartoSay('map:empty');
  }

  map.on('load', async () => {
    all = await dataPromise;
    map.addSource('places', {
      type: 'geojson',
      data: filtered(),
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
        'circle-color': ['step', ['get', 'point_count'], '#1f4e79', 25, '#c8102e', 150, '#1c1c1c'],
        'circle-radius': ['step', ['get', 'point_count'], 16, 25, 21, 150, 27],
        'circle-stroke-width': 3,
        'circle-stroke-color': '#f7f4ee',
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
    map.addLayer({
      id: 'places',
      type: 'circle',
      source: 'places',
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': colorExpression(categories),
        'circle-radius': ['case', ['has', 'f'], 9, 7],
        'circle-stroke-width': ['case', ['has', 'f'], 3, 2],
        'circle-stroke-color': ['case', ['has', 'f'], '#b8860b', '#ffffff'],
        'circle-opacity': ['case', ['has', 'x'], 0.5, 1],
      },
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
        'text-offset': [0, 1.2],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: { 'text-color': '#1c1c1c', 'text-halo-color': '#f7f4ee', 'text-halo-width': 1.5 },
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
      onSelect(slug);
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
    setFilter(slug: string | null): void {
      activeFilter = slug;
      refresh();
    },
    /** Busca por nombre (sin tildes) en los puntos ya cargados y centra el primero. */
    search(query: string): MapPointProps | null {
      const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
      const q = norm(query.trim());
      if (q.length < 2) return null;
      const hit = all.features.find((f) => norm(f.properties.n).includes(q));
      if (!hit) return null;
      map.flyTo({ center: hit.geometry.coordinates as [number, number], zoom: 15 });
      return hit.properties;
    },
  };
}
