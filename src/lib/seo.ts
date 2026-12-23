import type { Category, Place, PlaceAttribution, Region } from './types';
import { lngLat } from './geo';
import { schemaOpeningHours } from './opening-hours';

const SITE_NAME = 'NipoMapa';

/** Tipo schema.org según la categoría principal o su padre. */
const SCHEMA_TYPE_BY_CATEGORY: Record<string, string> = {
  gastronomia: 'Restaurant',
  'cafeterias-matcha': 'CafeOrCoffeeShop',
  tiendas: 'Store',
  'manga-anime': 'BookStore',
  'supermercados-asiaticos': 'GroceryStore',
  cultura: 'TouristAttraction',
  'artes-marciales': 'SportsActivityLocation',
  naturaleza: 'Park',
  'embajada-consulados': 'Embassy',
  oficial: 'GovernmentOffice',
};

export function schemaTypeFor(category: Category, parent: Category | null): string {
  return SCHEMA_TYPE_BY_CATEGORY[category.slug] ?? (parent ? SCHEMA_TYPE_BY_CATEGORY[parent.slug] : undefined) ?? 'LocalBusiness';
}

/**
 * Cómo lo busca la gente («restaurantes japoneses en Madrid», «tiendas de manga y anime
 * en Barcelona»): títulos, h1 y descripciones de /explorar. Los nombres cortos de la
 * taxonomía (name_es) siguen en filtros, píldoras y migas de pan. Incluye los slugs de la
 * taxonomía antigua (oficial, organismos, artesania-japonesa) por si la BD aún los tiene.
 */
const SEARCH_LABEL_BY_CATEGORY: Record<string, string> = {
  gastronomia: 'Restaurantes y comida japonesa',
  'restaurantes-japoneses': 'Restaurantes japoneses',
  ramen: 'Ramen y fideos japoneses',
  sushi: 'Restaurantes de sushi',
  izakayas: 'Izakayas y bares japoneses',
  'cafeterias-matcha': 'Matcha y dulces japoneses',
  'pastelerias-japonesas': 'Pastelerías japonesas',
  karaoke: 'Karaoke japonés',
  tiendas: 'Tiendas japonesas, manga y anime',
  'manga-anime': 'Tiendas de manga y anime',
  'supermercados-asiaticos': 'Supermercados japoneses y asiáticos',
  librerias: 'Librerías de temática japonesa',
  'ceramica-papeleria': 'Cerámica, papelería y regalos japoneses',
  'artesania-japonesa': 'Artesanía y regalos japoneses',
  cultura: 'Cultura japonesa y artes marciales',
  'artes-marciales': 'Dojos y artes marciales japonesas',
  'centros-culturales': 'Centros culturales japoneses',
  museos: 'Museos y colecciones de arte japonés',
  asociaciones: 'Asociaciones japonesas',
  naturaleza: 'Jardines japoneses y naturaleza',
  'jardines-japoneses': 'Jardines japoneses',
  parques: 'Parques de inspiración japonesa',
  instituciones: 'Embajada y consulados de Japón',
  oficial: 'Embajada y consulados de Japón',
  'embajada-consulados': 'Embajada y consulados de Japón',
  organismos: 'Organismos y fundaciones japonesas',
};

export function searchLabelFor(category: Category): string {
  return SEARCH_LABEL_BY_CATEGORY[category.slug] ?? category.name_es;
}

interface PlaceJsonLdInput {
  place: Place;
  category: Category;
  parent: Category | null;
  /** Rama (gastronomía → servesCuisine). */
  root: Category;
  municipality: Region | null;
  url: string;
  image?: string | undefined;
  /** El sitio en el mapa de NipoMapa (hasMap). */
  mapUrl?: string | undefined;
}

export function placeJsonLd({ place, category, parent, root, municipality, url, image, mapUrl }: PlaceJsonLdInput): Record<string, unknown> {
  const coords = lngLat(place.location);
  const sameAs = [place.website, place.wikidata_qid ? `https://www.wikidata.org/wiki/${place.wikidata_qid}` : null, ...Object.values(place.social)]
    .filter((v): v is string => typeof v === 'string' && v.length > 0);

  const type = schemaTypeFor(category, parent);
  // openingHours en la sintaxis original OSM/schema.org («Mo-Fr 13:00-16:00»), nunca la traducida.
  // TouristAttraction es un Place a secas: no admite openingHours.
  const openingHours = type === 'TouristAttraction' ? undefined : schemaOpeningHours(place.opening_hours);

  return {
    '@context': 'https://schema.org',
    '@type': type,
    '@id': `${url}#lugar`,
    name: place.name,
    ...(place.name_ja ? { alternateName: place.name_ja } : {}),
    ...(place.summary_es ? { description: place.summary_es } : {}),
    url,
    ...(image ? { image } : {}),
    ...(place.phone ? { telephone: place.phone } : {}),
    address: {
      '@type': 'PostalAddress',
      ...(place.address_street ? { streetAddress: place.address_street } : {}),
      ...(place.address_postcode ? { postalCode: place.address_postcode } : {}),
      ...(municipality ? { addressLocality: municipality.name } : {}),
      addressCountry: 'ES',
    },
    ...(coords ? { geo: { '@type': 'GeoCoordinates', longitude: coords[0], latitude: coords[1] } } : {}),
    ...(openingHours ? { openingHours } : {}),
    ...(place.price_level ? { priceRange: '€'.repeat(place.price_level) } : {}),
    // Todo lo de la rama Gastronomía es cocina japonesa (o matcha y dulces japoneses).
    ...(root.slug === 'gastronomia' && (type === 'Restaurant' || type === 'CafeOrCoffeeShop') ? { servesCuisine: 'Japanese' } : {}),
    ...(mapUrl ? { hasMap: mapUrl } : {}),
    ...(sameAs.length ? { sameAs } : {}),
    // Sin aggregateRating: Google ignora (y penaliza) las reseñas propias en LocalBusiness.
  };
}

export function breadcrumbJsonLd(items: { name: string; url: string }[], id?: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    ...(id ? { '@id': id } : {}),
    itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name, item: item.url })),
  };
}

/**
 * La página de la ficha: une el sitio (about), las migas y la web, y dice cuándo cambió
 * (dateModified = updated_at del sitio), una pista de frescura para el rastreo.
 */
export function webPageJsonLd(input: {
  site: URL;
  url: string;
  title: string;
  description: string;
  about: string;
  breadcrumb: string;
  dateModified: string;
}): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': input.url,
    url: input.url,
    name: input.title,
    description: input.description,
    inLanguage: 'es-ES',
    isPartOf: { '@id': `${new URL('/', input.site).toString()}#web` },
    about: { '@id': input.about },
    breadcrumb: { '@id': input.breadcrumb },
    dateModified: input.dateModified,
  };
}

/** Lema principal de NipoMapa. */
export const TAGLINE = 'Un pedacito de Japón en cada rincón de España.';

export function websiteJsonLd(site: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${site}#web`,
    name: SITE_NAME,
    url: site,
    inLanguage: 'es-ES',
    description: `${TAGLINE} Mapa y directorio de la cultura japonesa en España.`,
  };
}

/** Texto de atribución agregado (pie de ficha y mapa). */
export function attributionText(sources: PlaceAttribution[]): string[] {
  return [...new Set(sources.map((s) => s.attribution))];
}
