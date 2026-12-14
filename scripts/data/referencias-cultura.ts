/**
 * Espacios culturales japoneses de referencia en España (selección curada).
 *
 * Nombre, dirección y web salen de la web oficial de cada sitio. Las coordenadas
 * NO se escriben a mano: scripts/import-referencias.ts las toma de OpenStreetMap.
 * Si OSM devuelve varios candidatos, fija el bueno en `osm` (p. ej. 'way/123456').
 * `municipio` y `match` son regex válidas tanto en Overpass como en JavaScript.
 *
 * Pendiente: «Jardines Japoneses de Azca» (Madrid) queda fuera hasta confirmar en una fuente
 * fiable que existe y cómo se llama en OSM.
 */
export interface Referencia {
  /** Identificador estable (no cambiar: es la clave del upsert). */
  key: string;
  name: string;
  name_ja?: string;
  /** Subcategoría de NipoMapa. */
  category: 'centros-culturales' | 'artes-marciales' | 'jardines-japoneses';
  /** Municipio (regex sobre el nombre del límite administrativo de OSM, admin_level 8). */
  municipio: string;
  /** Municipio en texto, para buscar en Nominatim si Overpass no responde. */
  ciudad: string;
  /** Búsquedas en Nominatim (por defecto «nombre, ciudad»). Sus resultados se filtran con `match`. */
  buscar?: string[];
  /** Regex del nombre en OSM (sin distinguir mayúsculas). */
  match: string;
  /** Calle esperada: si OSM tiene addr:street y no coincide, el candidato se descarta. */
  street?: string;
  /**
   * Coordenadas propias, SOLO si el sitio no está en OSM: tomadas in situ o sobre la ortofoto
   * del PNOA/OSM (nunca de Google). Con ellas no se consulta OSM. Mejor aún: mapear el sitio
   * en OpenStreetMap y fijar `osm`.
   */
  coords?: { lat: number; lon: number; fuente: string };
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
    name: 'Jardín Japonés del Parque Jardín de la Vega',
    category: 'jardines-japoneses',
    municipio: '^Alcobendas$',
    ciudad: 'Alcobendas',
    buscar: ['Jardín Japonés, Alcobendas', 'Parque Jardín de la Vega, Alcobendas'],
    match: 'Jard[ií]n Japon[eé]s',
    address_street: 'Avenida Olímpica s/n (Parque Jardín de la Vega)',
    address_postcode: '28108',
    summary_es:
      'Jardín de estilo japonés en el Parque Jardín de la Vega, con estanques, puentes de madera, rocas y la Campana de la Paz sobre el agua. Junto a él está el Museo del Bonsái Luis Vallejo.',
    fuente: 'https://www.infobae.com/espana/viajes/2025/05/21/el-rincon-secreto-de-madrid-un-jardin-japones-con-un-museo-de-bonsais-que-poca-gente-conoce/',
  },
  {
    key: 'museo-bonsai-luis-vallejo',
    name: 'Museo del Bonsái Luis Vallejo',
    // Museo: «Centros y cultura» absorbe los museos (migración 20261211150000).
    category: 'centros-culturales',
    municipio: '^Alcobendas$',
    ciudad: 'Alcobendas',
    buscar: ['Museo Bonsái Luis Vallejo, Alcobendas', 'Bonsái, Alcobendas'],
    match: 'Bons[aá]i',
    address_street: 'Avenida Olímpica s/n (Parque Jardín de la Vega)',
    address_postcode: '28108',
    website: 'https://luisvallejoestudiobonsai.com',
    summary_es:
      'Museo de bonsáis abierto en 1995 en el Parque Jardín de la Vega, con más de 300 ejemplares reunidos por el maestro Luis Vallejo y un estanque de carpas koi.',
    fuente: 'https://en.wikipedia.org/wiki/Luis_Vallejo_Bonsai_Museum',
  },
  {
    key: 'bonsais-real-jardin-botanico-madrid',
    name: 'Colección de bonsáis del Real Jardín Botánico',
    category: 'jardines-japoneses',
    municipio: '^Madrid$',
    ciudad: 'Madrid',
    // Si OSM no tiene un elemento propio para la colección, cae en el Real Jardín Botánico.
    // Ojo con el Real Jardín Botánico Alfonso XIII (Complutense): si empatan, fija 'osm'.
    buscar: ['Bonsái, Real Jardín Botánico, Madrid', 'Real Jardín Botánico, Madrid'],
    match: 'Bons[aá]i|Real Jard[ií]n Bot[aá]nico',
    street: 'Murillo',
    address_street: 'Plaza de Murillo 2 (Real Jardín Botánico)',
    address_postcode: '28014',
    website: 'https://www.rjb.csic.es',
    summary_es:
      'Más de un centenar de bonsáis del Real Jardín Botánico (CSIC), colección iniciada con la donación de Felipe González y abierta al público en 2005; suele exponerse en la Terraza de los Laureles.',
    fuente: 'https://www.interempresas.net/Jardineria/442752-Llega-el-Momentum-para-la-coleccion-de-bonsais-del-Real-Jardin-Botanico.html',
  },
  {
    key: 'parque-yamaguchi-pamplona',
    name: 'Parque de Yamaguchi',
    category: 'jardines-japoneses',
    municipio: '^Pamplona',
    ciudad: 'Pamplona',
    buscar: ['Parque de Yamaguchi, Pamplona'],
    match: 'Yamaguchi',
    address_street: 'Avenida de Barañáin 23',
    address_postcode: '31008',
    website: 'https://www.pamplona.es/turismo/parqueyamaguchi',
    summary_es: 'Parque de estilo japonés dedicado a la ciudad hermana de Yamaguchi, junto al Planetario y su Jardín de la Galaxia.',
    fuente: 'https://www.pamplona.es/en/turismo/parqueyamaguchi',
  },
  {
    key: 'jardin-senorio-bertiz',
    name: 'Jardín Histórico-Artístico del Señorío de Bertiz',
    // No es un jardín japonés en sentido estricto: jardín histórico con elementos de inspiración oriental.
    category: 'jardines-japoneses',
    municipio: '^Bertizarana$',
    ciudad: 'Bertizarana',
    buscar: ['Jardín del Señorío de Bertiz', 'Señorío de Bertiz, Bertizarana'],
    match: 'B[eé]rtiz',
    summary_es:
      'Jardín histórico de estilo pintoresco en el Parque Natural Señorío de Bertiz (Oieregi), con bosquetes de bambú junto al lago y un mirador de aire oriental sobre el río Baztan.',
    fuente: 'https://visitandojardines.com/2026/12/09/el-jardin-historico-del-senorio-de-bertiz-en-navarra/',
  },
  {
    key: 'jardin-japones-molino-de-inca',
    name: 'Jardín Japonés del Molino de Inca',
    category: 'jardines-japoneses',
    municipio: '^Torremolinos$',
    ciudad: 'Torremolinos',
    // Si OSM no separa el jardín japonés, cae en el Jardín Botánico Molino de Inca.
    buscar: ['Jardín Japonés, Torremolinos', 'Molino de Inca, Torremolinos'],
    match: 'Molino del? Inca|Jard[ií]n Japon[eé]s',
    address_street: 'Camino de los Pinares (Jardín Botánico Molino de Inca)',
    website: 'https://turismotorremolinos.es/es/descubre/lugares-de-interes/molino-de-inca/',
    summary_es:
      'Jardín japonés de unos 500 m² dentro del Jardín Botánico Molino de Inca, de estilo tsukiyama: montículos y lagos sobre una ladera rocosa.',
    fuente: 'https://turismotorremolinos.es/en/discover/places-of-interest/molino-inca/',
  },
  {
    key: 'jardin-oriental-bienquerido',
    name: 'Jardín Oriental Bienquerido',
    category: 'jardines-japoneses',
    municipio: '^Alhaur[ií]n de la Torre$',
    ciudad: 'Alhaurín de la Torre',
    match: 'Bienquerido',
    // En OSM: «Jardín Oriental ‘Bienquerido’» (leisure=park).
    osm: 'way/265407157',
    address_street: 'Avenida de la Democracia',
    summary_es:
      'Parque de inspiración oriental, abierto en 2011, de más de 12.000 m²: pagodas, puentes sobre el arroyo Bienquerido, estanque con peces, cascada, jardín zen y bambú.',
    fuente: 'https://www.viajamalaga.com/jardin-oriental-bienquerido/',
  },
  {
    key: 'parque-el-majuelo-almunecar',
    name: 'Parque Botánico-Arqueológico El Majuelo',
    // No es un jardín japonés en sentido estricto: parque botánico subtropical con flora de Japón, entre otras.
    category: 'jardines-japoneses',
    municipio: '^Almu[ñn][eé]car$',
    ciudad: 'Almuñécar',
    buscar: ['Parque El Majuelo, Almuñécar', 'El Majuelo, Almuñécar'],
    match: 'Majuelo',
    address_street: 'Avenida de Europa',
    summary_es:
      'Parque al pie del castillo de San Miguel con unas 180 especies subtropicales de varios continentes, entre ellas flora de Japón, y restos arqueológicos romanos.',
    fuente: 'https://en.andalucia.org/listing/parque-bot%c3%a1nico-el-majuelo/15697101/',
  },
  {
    // 14/12: no está en OSM (ni como jardín ni con nombre). Pendiente de mapearlo o de `coords`.
    key: 'jardin-oriental-aviles',
    name: 'Jardín Oriental de Avilés',
    category: 'jardines-japoneses',
    municipio: '^Avil[eé]s$',
    ciudad: 'Avilés',
    buscar: ['Jardín Japonés, Avilés', 'Jardín Oriental, Avilés'],
    match: 'Jard[ií]n (Japon[eé]s|Oriental)',
    summary_es:
      'Jardín de estética zen junto al Centro Niemeyer, en el muelle sur de la dársena de San Agustín; lo abrió la Autoridad Portuaria en 2012 para recibir a los cruceristas.',
    fuente: 'http://jasp-asturias-aviles.blogspot.com/2015/10/avile-jardines-sin-fronteras.html',
  },
  {
    key: 'termas-outariz',
    name: 'Termas de Outariz',
    // Sin subcategoría de termas/bienestar: va a jardines japoneses por su diseño inspirado en los onsen.
    category: 'jardines-japoneses',
    municipio: '^Ourense$',
    ciudad: 'Ourense',
    // Solo el complejo de pago (no las pozas gratuitas ni el aparcamiento): si hay varios, fija 'osm'.
    buscar: ['Termas de Outariz, Ourense', 'Termas Outariz, Ourense'],
    match: '^Termas (de )?Outariz',
    website: 'https://ourense.gal/turismo/en/recurso/estacion-termal-de-outariz/',
    summary_es:
      'Complejo termal de pago a orillas del Miño inspirado en los onsen japoneses: circuito zen, rotenburos y ofuros, sala de té y bar de sushi. Cerca hay pozas termales gratuitas.',
    fuente: 'https://www.hotspringsguides.com/hot-springs/termas-de-outariz-spain',
  },
  {
    key: 'bonsais-jardi-botanic-barcelona',
    name: 'Colección de bonsáis del Jardí Botànic de Barcelona',
    category: 'jardines-japoneses',
    municipio: '^Barcelona$',
    ciudad: 'Barcelona',
    // Si OSM no tiene un elemento propio, cae en el Jardí Botànic (no el Històric): si empatan, fija 'osm'.
    buscar: ['Bonsai, Jardí Botànic, Barcelona', 'Jardí Botànic de Barcelona'],
    match: 'Bons[aá]i|Jard[ií]n? Bot[aàá]nic',
    street: 'Font i Quer',
    address_street: 'Carrer del Doctor Font i Quer s/n (Montjuïc)',
    website: 'https://museuciencies.cat/visitans/exposicions/exposicions-permanents/mostra-de-bonsai/',
    summary_es:
      'Colección permanente de 342 bonsáis del Jardí Botànic de Montjuïc; en los viveros se exponen 36 ejemplares que cambian con las estaciones, con la entrada del jardín.',
    fuente: 'https://agenda.cultura.gencat.cat/ca/activitat.html/20240507038/mostra-de-bonsai-al-jardi-botanic',
  },
  {
    key: 'monumento-hasekura-coria',
    name: 'Monumento a Hasekura Tsunenaga',
    name_ja: '支倉常長像',
    category: 'centros-culturales',
    municipio: '^Coria del R[ií]o$',
    ciudad: 'Coria del Río',
    buscar: ['Hasekura, Coria del Río', 'Hasekura Tsunenaga, Coria del Río'],
    match: 'Hasekura',
    address_street: 'Paseo de Carlos Mesa',
    summary_es:
      'Estatua de Hasekura Tsunenaga junto al Guadalquivir. Su embajada (Keichō) pasó por Coria en 1614; los japoneses que se quedaron dieron origen al apellido «Japón» de cientos de vecinos.',
    fuente: 'https://www.eldiario.es/spin/ocurrio-1614-hoy-dia-cientos-vecinos-localidad-sevillana-apelliden-japon-pm_1_12917440.html',
  },
  {
    key: 'descalzas-reales-madrid',
    name: 'Monasterio de las Descalzas Reales',
    category: 'centros-culturales',
    municipio: '^Madrid$',
    ciudad: 'Madrid',
    buscar: ['Monasterio de las Descalzas Reales, Madrid'],
    match: 'Descalzas Reales',
    address_street: 'Plaza de las Descalzas 3',
    address_postcode: '28013',
    website: 'https://www.patrimonionacional.es',
    summary_es:
      'Monasterio del siglo XVI, hoy museo de Patrimonio Nacional, donde fue bautizado Hasekura Tsunenaga, embajador del daimio Date Masamune, el 17 de febrero de 1615.',
    fuente: 'https://en.wikipedia.org/wiki/Hasekura_Tsunenaga',
  },
  {
    key: 'castillo-de-javier',
    name: 'Castillo de Javier',
    category: 'centros-culturales',
    municipio: '^Javier$',
    ciudad: 'Javier',
    buscar: ['Castillo de Javier, Navarra'],
    match: 'Castillo de Javier|Xabier',
    summary_es:
      'Castillo-museo donde nació en 1506 san Francisco Javier, el misionero jesuita que llegó a Japón en 1549. Conserva una colección de kakemonos japoneses del siglo XIX.',
    fuente: 'https://www.spain.info/es/lugares-interes/castillo-javier/',
  },
  {
    key: 'campana-paz-alcobendas',
    name: 'Campana de la Paz de Alcobendas',
    category: 'centros-culturales',
    municipio: '^Alcobendas$',
    ciudad: 'Alcobendas',
    buscar: ['Campana de la Paz, Alcobendas'],
    match: 'Campana de la Paz',
    summary_es:
      'Réplica de la Campana de la Paz que Japón regaló a la ONU en 1954, colgada en una pagoda del jardín japonés del Parque Jardín de la Vega, junto al Museo del Bonsái.',
    fuente: 'https://luisvallejoestudiobonsai.com/paz-peace/',
  },
  {
    key: 'museo-oriental-valladolid',
    name: 'Museo Oriental',
    category: 'centros-culturales',
    municipio: '^Valladolid$',
    ciudad: 'Valladolid',
    buscar: ['Museo Oriental, Valladolid', 'Colegio de los Agustinos Filipinos, Valladolid'],
    match: 'Museo Oriental|Agustinos Filipinos',
    street: 'Filipinos',
    address_street: 'Paseo de Filipinos 7 (Real Colegio de los Agustinos Filipinos)',
    address_postcode: '47007',
    website: 'http://www.museo-oriental.es',
    summary_es:
      'Museo del Real Colegio de los Agustinos Filipinos con arte de China, Japón y Filipinas, del siglo II a. C. al XIX.',
    fuente: 'https://www.turismocastillayleon.com/es/patrimonio-cultura/museo-oriental',
  },
  {
    // 14/12: no está en OSM y ninguna fuente da su dirección. Pendiente de mapearlo o de `coords`.
    key: 'museo-japones-puebla-de-la-sierra',
    name: 'Museo Japonés de Puebla de la Sierra',
    category: 'centros-culturales',
    municipio: '^Puebla de la Sierra$',
    ciudad: 'Puebla de la Sierra',
    buscar: ['Museo, Puebla de la Sierra'],
    match: 'Japon|Dibujo|Obra Gr[aá]fica',
    summary_es:
      'Museo de dibujo, obra gráfica y arte contemporáneo japonés en la Sierra del Rincón, con obras donadas por la asociación artística Reijinsha de Osaka.',
    fuente: 'https://www.xataka.com/magnet/japon-ha-puesto-pica-espana-forma-peculiar-osaka-madrileno-que-referente-artistico',
  },
];
