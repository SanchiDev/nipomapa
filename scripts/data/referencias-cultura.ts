/**
 * Espacios culturales japoneses de referencia en España (selección curada).
 *
 * Nombre, dirección y web salen de la web oficial de cada sitio. Las coordenadas
 * NO se escriben a mano: scripts/import-referencias.ts las toma de OpenStreetMap.
 * Si OSM devuelve varios candidatos, fija el bueno en `osm` (p. ej. 'way/123456').
 */
export interface Referencia {
  /** Identificador estable (no cambiar: es la clave del upsert). */
  key: string;
  name: string;
  name_ja?: string;
  /** Subcategoría de NipoMapa. */
  category: 'centros-culturales' | 'artes-marciales' | 'jardines-japoneses' | 'parques';
  /** Municipio (regex sobre el nombre del límite administrativo de OSM, admin_level 8). */
  municipio: string;
  /** Municipio en texto, para buscar en Nominatim si Overpass no responde. */
  ciudad: string;
  /** Regex del nombre en OSM. */
  match: string;
  /** Calle esperada: si OSM tiene addr:street y no coincide, el candidato se descarta. */
  street?: string;
  /** Elemento OSM concreto, si la búsqueda es ambigua. */
  osm?: `${'node' | 'way' | 'relation'}/${number}`;
  address_street?: string;
  address_postcode?: string;
  website?: string;
  summary_es: string;
  /** De dónde salen nombre, dirección y web (para revisarlo). */
  fuente: string;
}

export const REFERENCIAS: Referencia[] = [
  {
    key: 'fundacion-japon-madrid',
    name: 'Fundación Japón Madrid',
    name_ja: '国際交流基金マドリード日本文化センター',
    category: 'centros-culturales',
    municipio: '^Madrid$',
    ciudad: 'Madrid',
    match: 'Fundaci[oó]n Jap[oó]n|Japan Foundation|Palacio de Ca[ñn]ete',
    street: 'Mayor',
    address_street: 'Calle Mayor 69 (Palacio de Cañete), 2.ª planta',
    address_postcode: '28013',
    website: 'https://www.fundacionjapon.es',
    summary_es: 'Centro de la Japan Foundation en España: biblioteca, cursos de japonés, cine, conferencias y exposiciones.',
    fuente: 'https://www.jpf.go.jp/e/about/jfic/lib/link/madrid.html',
  },
  {
    key: 'casa-asia-madrid',
    name: 'Casa Asia Madrid',
    category: 'centros-culturales',
    municipio: '^Madrid$',
    ciudad: 'Madrid',
    match: 'Casa [AÀ]s[ií]a|Palacio de Ca[ñn]ete',
    street: 'Mayor',
    address_street: 'Calle Mayor 69 (Palacio de Cañete)',
    address_postcode: '28013',
    website: 'https://www.casaasia.es',
    summary_es: 'Sede madrileña de Casa Asia, con programación cultural, educativa y de cine sobre Japón y Asia.',
    fuente: 'https://www.casaasia.eu/donde-estamos/',
  },
  {
    key: 'casa-asia-barcelona',
    name: 'Casa Asia Barcelona',
    category: 'centros-culturales',
    municipio: '^Barcelona$',
    ciudad: 'Barcelona',
    // Sede actual (provisional) en la antigua capilla de la Casa dels Infants Orfes, en el Raval.
    match: 'Casa [AÀ]s[ií]a|Infants Orfes|Miseric[oò]rdia',
    street: 'Elisabets',
    address_street: "Carrer d'Elisabets 24 (Capella dels Infants Orfes)",
    address_postcode: '08001',
    website: 'https://www.casaasia.es',
    summary_es: 'Sede central de Casa Asia: exposiciones, ciclos, cursos y actividades sobre Japón y el resto de Asia.',
    fuente: 'https://www.casaasia.eu/donde-estamos/',
  },
  {
    key: 'centro-hispano-japones-salamanca',
    name: 'Centro Cultural Hispano Japonés (Universidad de Salamanca)',
    category: 'centros-culturales',
    municipio: '^Salamanca$',
    ciudad: 'Salamanca',
    match: 'Hispano.?Japon|San Boal',
    street: 'San Boal',
    address_street: 'Plaza de San Boal 11-13 (Palacio de San Boal)',
    address_postcode: '37002',
    website: 'https://www.centrojapones.es',
    summary_es: 'Centro de la Universidad de Salamanca dedicado a Japón: cursos de lengua, biblioteca, exposiciones y su Semana Cultural.',
    fuente: 'https://www.centrojapones.es',
  },
  {
    key: 'jardin-japones-alcobendas',
    name: 'Jardín Japonés de Alcobendas',
    category: 'jardines-japoneses',
    municipio: '^Alcobendas$',
    ciudad: 'Alcobendas',
    match: 'Jard[ií]n Japon[eé]s',
    summary_es: 'Jardín de estilo japonés con estanques, puentes y pabellones.',
    fuente: 'OpenStreetMap',
  },
  {
    key: 'parque-yamaguchi-pamplona',
    name: 'Parque de Yamaguchi',
    category: 'jardines-japoneses',
    municipio: '^Pamplona',
    ciudad: 'Pamplona',
    match: 'Yamaguchi',
    address_street: 'Avenida de Barañáin 23',
    address_postcode: '31008',
    website: 'https://www.pamplona.es/turismo/parqueyamaguchi',
    summary_es: 'Parque de estilo japonés dedicado a la ciudad hermana de Yamaguchi, junto al Planetario y su Jardín de la Galaxia.',
    fuente: 'https://www.pamplona.es/en/turismo/parqueyamaguchi',
  },
];
