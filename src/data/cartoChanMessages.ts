/**
 * Frases de Carto-chan. Edita o añade libremente: el resto del código sólo lee
 * de aquí.
 *
 * Poses (WebP en /public/carto-chan/web/, originales en brand/carto-chan/):
 *   - neutral  → reposo, saludo tranquilo
 *   - happy    → recomendar algo, celebrar, agradecer una sugerencia
 *   - pointing → señalar un sitio («¡Sorpréndeme!», ojos con estrellas)
 *   - thinking → búsquedas sin resultados y consejos prácticos
 *
 * Modo neko: con la ficha de un sitio de Manga y anime abierta, las mismas poses
 * salen con orejas de gato (imágenes <pose>_neko). Sus frases temáticas están en
 * PLACE_REACTIONS.manga: guiño sutil, sin decir que es un gato ni nombrar el modo.
 *
 * Reglas de estilo: frases cortas (1-2 líneas), útiles y nunca publicitarias.
 * En SURPRISE_MESSAGES, {nombre} se sustituye por el nombre del sitio.
 */

export type CartoPose = 'neutral' | 'happy' | 'pointing' | 'thinking';

export interface CartoTip {
  pose: CartoPose;
  text: string;
  /**
   * Clave para no repetirla (src/lib/carto-director.ts). Por defecto, el propio texto;
   * las frases con huecos ({nombre}, {n}…) llevan la plantilla, así dos variantes
   * de la misma plantilla cuentan como la misma frase.
   */
  key?: string;
}

/**
 * Mensajes por situación concreta (cada uno sale como mucho una vez por visita).
 * La bienvenida, el reposo, el rotador y el toque NO salen de aquí, sino de la
 * baraja de abajo (WELCOME_MESSAGES + TIP_MESSAGES + CURIOSITY_MESSAGES).
 */
export const CONTEXT_MESSAGES = {
  'map:empty': { pose: 'thinking', text: 'Aquí no veo nada con ese filtro. Prueba otra categoría o aleja el mapa.' },
  'map:featured': { pose: 'happy', text: 'Los pines con aro dorado son selección de la redacción. ¡Echa un vistazo!' },
  'search:empty': { pose: 'thinking', text: 'Mmm… no encuentro nada así. Prueba con otra palabra, una ciudad o sin tildes raras.' },
  'place:closed': { pose: 'thinking', text: 'Ojo: este sitio figura como cerrado. Si no es así, avísanos con «Sugerir un cambio».' },
  'suggest:thanks': { pose: 'happy', text: '¡Arigatō! Revisaremos tu sugerencia en unos días.' },
  'map:saved-empty': { pose: 'thinking', text: 'Ninguno de tus guardados está ahora en el mapa: puede que hayan cerrado. Pulsa «Todos» para volver.' },
  'page:not-found': { pose: 'thinking', text: 'Vaya, este camino no lleva a ningún sitio. Puede que el local haya cerrado o cambiado de nombre. ¿Lo buscamos en el mapa?' },
} as const satisfies Record<string, CartoTip>;

export type CartoContext = keyof typeof CONTEXT_MESSAGES;

/**
 * Búsqueda (3+ letras) sin ningún municipio ni sitio: invitación a sugerirlo. Sale una
 * al azar (sin repetir la anterior) en lugar de CONTEXT_MESSAGES['search:empty'].
 */
export const SEARCH_EMPTY_MESSAGES: CartoTip[] = [
  { pose: 'thinking', text: 'Mmm… mi radar aún no detecta nada por ahí. ¿Conoces algún rincón japonés en esa zona? ¡Sugiérelo arriba!' },
  { pose: 'thinking', text: '¡Territorio por explorar! Si sabes de algún restaurante, tienda o dojo ahí, cuéntamelo en «+ Sugerir».' },
  { pose: 'thinking', text: 'Aquí mi mapa sigue en blanco, como papel washi recién hecho. ¿Me ayudas a pintarlo con un sitio?' },
  { pose: 'thinking', text: 'No encuentro nada con ese nombre. Prueba sin tildes raras… o, si existe, ¡sugiérelo y lo añadimos!' },
];

/**
 * Consejo propio de cada subcategoría (o de la rama, si no tiene). Al abrir un sitio
 * entra en la baraja junto a PLACE_REACTIONS; «¡Sorpréndeme!» lo usa como coletilla.
 */
export const PLACE_MESSAGES: Record<string, CartoTip> = {
  // Gastronomía
  'restaurantes-japoneses': { pose: 'thinking', text: 'Consejo: en los restaurantes pequeños conviene reservar, sobre todo el fin de semana.' },
  ramen: { pose: 'happy', text: '¡Ramen! Pregunta por el caldo de la casa: tonkotsu, shoyu o miso.' },
  sushi: { pose: 'happy', text: 'Un truco: el nigiri se moja en soja por el lado del pescado, no del arroz.' },
  izakayas: { pose: 'happy', text: 'Las izakayas son para compartir: pide varios platitos al centro. ¡Kanpai!' },
  'cafeterias-matcha': { pose: 'happy', text: 'Si te gusta el matcha, prueba también el hojicha. Y pregunta por el wagashi de temporada: cambia con la estación.' },
  // Tiendas y Ocio
  'manga-anime': { pose: 'happy', text: '¡Una tienda otaku! Mira si tienen novedades en japonés o ediciones especiales.' },
  'supermercados-asiaticos': { pose: 'thinking', text: 'Ideal para buscar miso, kombu, panko o arroz japonés para cocinar en casa.' },
  librerias: { pose: 'happy', text: 'Busca la sección de literatura japonesa: Murakami, Kawabata o Banana Yoshimoto.' },
  'ceramica-papeleria': { pose: 'happy', text: 'Papel washi, cerámica, furoshiki… perfecto para un regalo con encanto.' },
  karaoke: { pose: 'happy', text: 'El karaoke nació en Japón en los 70. En las salas privadas, ¡nadie te juzga!' },
  // Cultura y Tradición
  'centros-culturales': { pose: 'happy', text: 'Suelen ofrecer clases de japonés, caligrafía o ikebana, y exposiciones abiertas. ¡Mira su agenda!' },
  'artes-marciales': { pose: 'thinking', text: 'Muchos dojos ofrecen una clase de prueba. Pregunta antes de ir.' },
  // Jardines y Naturaleza
  'jardines-japoneses': { pose: 'thinking', text: 'En un jardín japonés todo invita a ir despacio. Fíjate en las piedras y el agua.' },
  parques: { pose: 'neutral', text: 'Un rincón verde para pasear. En primavera, atenta a la floración.' },
  // Instituciones
  'embajada-consulados': { pose: 'thinking', text: 'Para trámites consulares suele hacer falta cita previa. Revisa su web.' },
  // Ramas (si la subcategoría no tiene frase propia)
  gastronomia: { pose: 'thinking', text: '¡Itadakimasu! Si puedes, reserva: los sitios pequeños se llenan rápido.' },
  tiendas: { pose: 'thinking', text: 'Comprueba el horario antes de ir: muchas tiendas cierran a mediodía.' },
  cultura: { pose: 'thinking', text: 'Mira su agenda: a menudo organizan talleres, charlas o exposiciones.' },
  naturaleza: { pose: 'neutral', text: 'Un buen sitio para un paseo tranquilo. En primavera puede haber floración.' },
  instituciones: { pose: 'thinking', text: 'Institución oficial: consulta su web para horarios y cita previa.' },
};

/**
 * Comentario al elegir una categoría en las píldoras de filtros: una al azar, sin
 * repetir la última dicha. Con una subcategoría activa sale la de la subcategoría;
 * con la rama sola (o «Todas») sale la de la rama. No sale al volver a «Todos».
 */
/**
 * Slugs antiguos que aún pueden venir de la base (si no se aplicó la migración de las
 * 5 ramas): se leen con las frases de su nombre actual.
 */
export const CATEGORY_ALIASES: Record<string, string> = {
  oficial: 'instituciones',
  'artesania-japonesa': 'ceramica-papeleria',
  organismos: 'centros-culturales',
};

export const CATEGORY_MESSAGES: Record<string, CartoTip[]> = {
  gastronomia: [
    { pose: 'happy', text: '¡Hora de comer! Ramen, sushi, izakayas… ¿qué te apetece hoy?' },
    { pose: 'happy', text: 'Mi estómago de papel ya ruge. Afina abajo por tipo de cocina.' },
    { pose: 'thinking', text: '¿Antojo de algo dulce? Mira las cafeterías de matcha y wagashi.' },
    { pose: 'pointing', text: 'Los pines con aro dorado son recomendación de la casa. ¡Itadakimasu!' },
  ],
  tiendas: [
    { pose: 'happy', text: '¡De compras! Manga, papelería, cerámica… cuidado con la cartera.' },
    { pose: 'thinking', text: '¿Buscas ingredientes para cocinar en casa? Prueba con los supermercados asiáticos.' },
    { pose: 'happy', text: 'Tiendas y ocio: aquí también hay karaokes para cantar sin vergüenza.' },
    { pose: 'pointing', text: 'Elige abajo una subcategoría si vas buscando algo concreto.' },
  ],
  cultura: [
    { pose: 'happy', text: 'Cultura y tradición: dojos, centros culturales y mucho que aprender.' },
    { pose: 'thinking', text: '¿Te apetece una clase de japonés, caligrafía o ikebana? Busca tu centro más cercano.' },
    { pose: 'pointing', text: 'Muchos de estos sitios organizan talleres y exposiciones. ¡Mira su agenda!' },
  ],
  // Subcategorías: al elegirlas en la segunda fila sustituyen a la frase de la rama.
  'restaurantes-japoneses': [
    { pose: 'happy', text: 'Cocina japonesa de toda la vida: tempura, donburi, gyozas… ¿por dónde empezamos?' },
    { pose: 'thinking', text: 'Si dudas, pide el teishoku del día: arroz, sopa de miso y un poco de todo.' },
    { pose: 'pointing', text: 'Fíjate en los que tienen barra: ver cocinar al chef es parte del espectáculo.' },
  ],
  ramen: [
    { pose: 'happy', text: '¡Ramen! Caldo humeante y fideos recién hechos. ¿Tonkotsu, shoyu o miso?' },
    { pose: 'thinking', text: 'Consejo de experta: el huevo marinado (ajitama) nunca sobra.' },
    { pose: 'pointing', text: 'Sorber los fideos está permitido… ¡y hasta bien visto!' },
  ],
  sushi: [
    { pose: 'happy', text: 'Sushi time: nigiri, maki, sashimi… ¡que no falte el jengibre entre bocado y bocado!' },
    { pose: 'thinking', text: '¿Te dejas llevar? Pide omakase y que el itamae elija por ti.' },
    { pose: 'pointing', text: 'Un truco: moja el nigiri en la soja por el lado del pescado, no del arroz.' },
  ],
  izakayas: [
    { pose: 'happy', text: 'Izakayas: platitos para compartir, algo de beber y buena charla. ¡Kanpai!' },
    { pose: 'pointing', text: 'Prueba el karaage y los yakitori: son el clásico de cualquier izakaya.' },
    { pose: 'thinking', text: 'Aquí se pide poco a poco, ronda a ronda. Sin prisas.' },
  ],
  'cafeterias-matcha': [
    { pose: 'happy', text: 'Matcha recién batido y un mochi blandito: mi plan de tarde favorito.' },
    { pose: 'thinking', text: '¿Dorayaki, daifuku o taiyaki? Elegir solo uno es casi imposible.' },
    { pose: 'pointing', text: 'Si el matcha te parece intenso, prueba el hojicha: tostado y suavecito.' },
  ],
  'manga-anime': [
    { pose: 'happy', text: '¡Tomos nuevos y figuras a la vista! Ya sabes lo que pasa: entras a por uno…' },
    { pose: 'pointing', text: 'Mira bien las vitrinas: a veces esconden ediciones limitadas.' },
    { pose: 'thinking', text: '¿Shonen, shojo, seinen? Aquí encontrarás tu próxima obsesión.' },
  ],
  'supermercados-asiaticos': [
    { pose: 'happy', text: 'Miso, kombu, panko, arroz de grano corto… ¡la despensa japonesa al completo!' },
    { pose: 'thinking', text: 'Pásate por los congelados: gyozas y mochis para una cena exprés.' },
    { pose: 'pointing', text: 'El pasillo de snacks es peligroso: Pocky, senbei, ramune… ¡te lo advierto!' },
  ],
  librerias: [
    { pose: 'happy', text: 'Librerías: de Murakami a Banana Yoshimoto, pasando por el haiku.' },
    { pose: 'thinking', text: '¿Aprendiendo japonés? Busca la sección de idiomas y los libros de kanji.' },
    { pose: 'neutral', text: 'Un buen libro y un té: el plan más tranquilo del mapa.' },
  ],
  'ceramica-papeleria': [
    { pose: 'happy', text: 'Papel washi, cuencos de cerámica, furoshiki… ideas de regalo con mucho encanto.' },
    { pose: 'pointing', text: 'Las piezas hechas a mano tienen pequeñas imperfecciones: ahí está su belleza.' },
    { pose: 'thinking', text: '¿Buscas un detalle? Un juego de palillos bonito nunca falla.' },
  ],
  karaoke: [
    { pose: 'happy', text: '¡Micrófono en mano! ¿Abrimos con un opening de anime o con un clásico?' },
    { pose: 'pointing', text: 'En las salas privadas nadie te juzga… salvo tus amigos.' },
    { pose: 'thinking', text: 'Calienta la voz con algo tranquilo y deja el opening épico para el final.' },
  ],
  'centros-culturales': [
    { pose: 'happy', text: 'Clases de japonés, caligrafía, ikebana… aquí siempre se aprende algo.' },
    { pose: 'thinking', text: 'Muchos centros tienen exposiciones gratuitas. Revisa su agenda antes de ir.' },
    { pose: 'pointing', text: 'Museos, fundaciones y asociaciones: la puerta de entrada a la cultura japonesa.' },
  ],
  'jardines-japoneses': [
    { pose: 'neutral', text: 'Calma zen: agua que corre, piedras quietas y algún koi curioso en el estanque.' },
    { pose: 'thinking', text: 'En un jardín japonés nada está puesto al azar. Fíjate en cómo te guía el camino.' },
    { pose: 'happy', text: 'Primavera de cerezos, otoño de arces: cada estación es un jardín distinto.' },
  ],
  parques: [
    { pose: 'neutral', text: 'Un rincón verde para pasear sin prisa y respirar hondo.' },
    { pose: 'happy', text: '¿Picnic al estilo hanami? Lleva unos onigiri y busca un buen árbol.' },
    { pose: 'thinking', text: 'Algunos parques esconden un rincón japonés: un puente, un farol de piedra…' },
  ],
  'embajada-consulados': [
    { pose: 'thinking', text: 'Para pasaporte, visados o registro de residentes, pide cita previa en su web.' },
    { pose: 'thinking', text: '¿Viajas a Japón? Para estancias turísticas cortas no suele hacer falta visado, pero confírmalo siempre con el consulado.' },
    { pose: 'happy', text: 'Además de trámites, a veces organizan actos culturales abiertos. Echa un ojo a sus anuncios.' },
  ],
  'artes-marciales': [
    { pose: 'pointing', text: 'Judo, kárate, aikido, kendo… ¿cuál es tu camino?' },
    { pose: 'thinking', text: 'Si nunca has entrenado, pregunta por una clase de prueba. ¡Todos empezamos con cinturón blanco!' },
    { pose: 'happy', text: '¡Rei! Al tatami se entra descalzo y con una inclinación.' },
  ],
  naturaleza: [
    { pose: 'neutral', text: 'Jardines para ir despacio: agua, piedras y un poco de calma.' },
    { pose: 'happy', text: 'Si vienes en primavera, quizá te toque hanami bajo los cerezos.' },
    { pose: 'thinking', text: 'Cada estación cambia el jardín: en otoño, fíjate en los arces.' },
  ],
  instituciones: [
    { pose: 'neutral', text: 'Organismos oficiales: aquí está la representación de Japón en España.' },
    { pose: 'pointing', text: 'Japón y España se tratan desde 1614, cuando la embajada Keichō llegó a Sevilla. ¡Más de cuatro siglos de amistad!' },
    { pose: 'thinking', text: '¿Trámites, visados o una duda oficial? Empieza por la web de cada institución: suelen tenerlo todo explicado.' },
  ],
};

/*
 * Reacciones al abrir un sitio, por tipo. Cada vez que se abre un sitio, Carto-chan
 * saca la siguiente de una baraja que mezcla estas reacciones con el consejo de su
 * subcategoría (PLACE_MESSAGES), sin repetir hasta haberlas dicho todas.
 * {nombre} se sustituye por el nombre del sitio.
 */
export type PlaceReactionGroup = 'restaurante' | 'matcha' | 'manga' | 'supermercado' | 'tienda' | 'cultura' | 'jardin';

export const PLACE_REACTIONS: Record<PlaceReactionGroup, CartoTip[]> = {
  // Restaurantes, ramen, sushi, izakayas…
  restaurante: [
    { pose: 'happy', text: '¡Qué hambre! ¿Ya sabes qué vas a pedir en {nombre}?' },
    { pose: 'happy', text: 'Itadakimasu… ¡uy, me he adelantado! Mira antes el horario.' },
    { pose: 'thinking', text: '¿Dudas con la carta? Pregunta por el plato de la casa.' },
    { pose: 'happy', text: 'Atrévete con algo que no hayas probado nunca. ¡Para eso estamos!' },
  ],
  // Matcha y dulces
  matcha: [
    { pose: 'happy', text: 'Un matcha y un mochi en {nombre}: plan de tarde resuelto.' },
    { pose: 'thinking', text: 'El matcha se bate con un chasen, un batidor de bambú. ¡Fíjate!' },
    { pose: 'happy', text: 'Los dulces japoneses son poco empalagosos: perfectos para probar varios.' },
  ],
  // Manga y anime
  manga: [
    { pose: 'happy', text: 'Huele a tinta fresca, papel nuevo y decisiones financieras cuestionables.' },
    { pose: 'thinking', text: 'Si alguien llora en el pasillo de novedades, no le hables: acaba de leer el final.' },
    { pose: 'pointing', text: 'Recuerda empezar a leer los carteles de esta tienda de derecha a izquierda.' },
    // Con las orejas de gato puestas (modo neko): sutil, sin decir que es un gato; «nya» sólo en dos.
    { pose: 'thinking', text: '¿Shonen, shojo o seinen? Nya... elegir uno solo es imposible.' },
    { pose: 'happy', text: 'Cuidado al entrar aquí: vienes a por un tomo y sales con la colección entera.' },
    { pose: 'pointing', text: 'Ese brillo en la vitrina tiene pinta de edición limitada difícil de encontrar.' },
    { pose: 'happy', text: 'Entre estanterías de manga y figuras, aquí se pierde la noción del tiempo, nya~' },
    { pose: 'pointing', text: 'Echa un ojo a las figuras: algunas son tan detalladas que parecen salir del anime.' },
  ],
  // Supermercados asiáticos
  supermercado: [
    { pose: 'happy', text: 'Pasillo de snacks raros: entras a por miso y sales con diez cosas.' },
    { pose: 'thinking', text: 'Mira la sección de congelados: gyozas y mochis para tener a mano.' },
  ],
  // Librerías, cerámica y papelería, karaoke
  tienda: [
    { pose: 'happy', text: '¡Peligro para la cartera! Seguro que en {nombre} encuentras algo.' },
    { pose: 'happy', text: 'Mira con calma: los mejores hallazgos se esconden al fondo.' },
  ],
  // Dojos, centros culturales y asociaciones
  cultura: [
    { pose: 'happy', text: '¡Un sitio para aprender algo nuevo! ¿Te animas?' },
    { pose: 'pointing', text: 'En un dojo se saluda con una inclinación al entrar y al salir. ¡Rei!' },
    { pose: 'thinking', text: 'Pregunta si tienen actividades para principiantes.' },
  ],
  // Jardines y parques
  jardin: [
    { pose: 'neutral', text: 'Respira hondo… Aquí el ritmo lo marcan el agua y las piedras.' },
    { pose: 'happy', text: 'Si vienes en primavera, ¡quizá te toque hanami!' },
    { pose: 'thinking', text: 'Los jardines japoneses cambian con cada estación: vale la pena volver.' },
  ],
};

/** Grupo de reacciones de un sitio, por subcategoría o por rama (null = sólo su consejo). */
export function placeReactionGroup(categorySlug: string, rootSlug: string): PlaceReactionGroup | null {
  switch (categorySlug) {
    case 'cafeterias-matcha': return 'matcha';
    case 'manga-anime': return 'manga';
    case 'supermercados-asiaticos': return 'supermercado';
  }
  switch (rootSlug) {
    case 'gastronomia': return 'restaurante';
    case 'tiendas': return 'tienda';
    case 'cultura': return 'cultura';
    case 'naturaleza': return 'jardin';
    default: return null;
  }
}

/*
 * Baraja general de Carto-chan: la bienvenida al cargar el mapa sale de
 * WELCOME_MESSAGES; al tocarla y en el rotador automático sale una al azar de
 * las tres listas, sin repetir hasta haberlas dicho todas. Mantenlas cortas:
 * en móvil el bocadillo es estrecho.
 */

/**
 * ¿Pantalla táctil (móvil, tablet)? Las frases que hablan de gestos se adaptan:
 * con ratón no hay «dos dedos». Estas barajas solo se usan en el cliente; en el
 * servidor (sin window) se toma la variante de escritorio.
 */
const TOUCH = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/** Bienvenida / reposo. */
export const WELCOME_MESSAGES: CartoTip[] = [
  { pose: 'neutral', text: '¿Te ayudo a descubrir algo? Pulsa «¡Sorpréndeme!» y te llevo a un sitio al azar.' },
  { pose: 'neutral', text: '¡Konnichiwa! Hay rincones japoneses por toda España. ¿Empezamos por tu ciudad?' },
  { pose: 'neutral', text: 'Filtra arriba por ramen, manga, jardines… o déjame elegir con «¡Sorpréndeme!».' },
  {
    pose: 'neutral',
    text: TOUCH
      ? 'Acércate con dos dedos: cuantos más círculos abras, más sitios aparecen.'
      : 'Haz zoom o pulsa un círculo: cuantos más abras, más sitios aparecen.',
  },
  { pose: 'neutral', text: '¿Hoy toca matcha, sushi o un paseo zen? Yo te guío.' },
  { pose: 'neutral', text: 'Toca un pin y te cuento qué tiene de especial ese sitio.' },
  { pose: 'neutral', text: '¿Conoces un sitio que falta? Cuéntanoslo con «+ Sugerir», junto al buscador.' },
  { pose: 'neutral', text: 'Busca por nombre, ciudad o tipo de comida: «udon Valencia» también vale.' },
  { pose: 'neutral', text: 'Tengo el mapa listo. ¿Ruta gastronómica o cultural?' },
  // Funciones del mapa
  { pose: 'pointing', text: '¿Sin plan? Pulsa «¡Sorpréndeme!» y dejo que mi brújula elija por ti.' },
  { pose: 'neutral', text: 'Escribe cualquier municipio o provincia en el buscador y vuelo hasta allí contigo.' },
  { pose: 'neutral', text: '¿Vas de viaje? Busca tu destino antes de salir y te enseño qué hay de Japón por allí.' },
  { pose: 'pointing', text: 'Con «¿Qué hay cerca de mí?» te digo los rincones japoneses más próximos a ti.' },
  { pose: 'neutral', text: 'Abre un sitio y pulsa «¿Qué más hay cerca?»: te armo un plan a un paseo.' },
  { pose: 'pointing', text: '¿Vives en las islas? Pulsa el botón de Canarias en los controles del mapa y salto hasta allí.' },
  { pose: 'happy', text: '¿Se te ha cerrado algún sitio favorito o ha cambiado de horario? Avísanos con «Sugerir un cambio» en su página.' },
  { pose: 'neutral', text: 'Filtra por categoría y luego afina con las subcategorías: ramen, dojos, librerías…' },
];

/** Consejos prácticos. */
export const TIP_MESSAGES: CartoTip[] = [
  { pose: 'thinking', text: 'Las barras de ramen pequeñas se llenan rápido: reserva o ve pronto.' },
  { pose: 'thinking', text: 'A mediodía pregunta por el teishoku: un menú con arroz, sopa de miso, plato principal y encurtidos.' },
  { pose: 'thinking', text: 'Antes de ir a un dojo o a un jardín, revisa su horario en festivos y en verano.' },
  { pose: 'thinking', text: 'En el tatami de un dojo se entra descalzo y saludando con una inclinación.' },
  { pose: 'thinking', text: 'No claves los palillos de pie en el arroz: en Japón recuerda a los ritos funerarios.' },
  { pose: 'thinking', text: 'Nunca pases comida de palillo a palillo: también es un gesto de los funerales.' },
  { pose: 'thinking', text: 'El nigiri se puede comer con la mano. ¡Es totalmente correcto!' },
  { pose: 'thinking', text: '¿Omakase? Significa «lo dejo en tus manos»: el chef elige por ti.' },
  { pose: 'thinking', text: 'Para hacer sushi en casa, busca arroz japonés de grano corto en un supermercado asiático.' },
];

/** Curiosidades España–Japón y cultura japonesa. */
export const CURIOSITY_MESSAGES: CartoTip[] = [
  { pose: 'pointing', text: 'En 1614 la embajada Keichō de Hasekura Tsunenaga pasó por Coria del Río. ¡Allí aún vive gente apellidada «Japón»!' },
  { pose: 'happy', text: '«Itadakimasu» se dice antes de comer: es como «recibo con gratitud». Al acabar, «gochisōsama».' },
  { pose: 'happy', text: 'Una izakaya es una taberna para beber y compartir platitos; nada que ver con un restaurante formal.' },
  { pose: 'happy', text: 'Sorber el ramen no es de mala educación en Japón: dicen que así sabe mejor.' },
  { pose: 'pointing', text: 'El kintsugi repara la cerámica rota con laca y oro: las cicatrices se lucen.' },
  { pose: 'happy', text: 'Hanami es salir a ver los cerezos en flor. ¡Picnic bajo los sakura!' },
  { pose: 'happy', text: 'Cuenta la leyenda que quien dobla mil grullas de origami ve cumplido un deseo.' },
  { pose: 'pointing', text: 'El judo lo fundó Jigorō Kanō en 1882. Su nombre significa «camino de la suavidad».' },
  { pose: 'happy', text: 'Mucho «wasabi» fuera de Japón es rábano picante teñido. El de verdad es más suave y aromático.' },
  { pose: 'happy', text: '¡Kanpai! Así se brinda en Japón. Lo educado es servir la copa de los demás, no la tuya.' },
  // Japón curioso
  { pose: 'happy', text: 'En 2023 Japón volvió a contar sus islas: ¡más de 14.000!' },
  { pose: 'pointing', text: 'El shinkansen se inauguró en 1964, justo antes de los Juegos de Tokio.' },
  { pose: 'thinking', text: 'En Japón no se deja propina: hasta puede resultar incómodo.' },
  { pose: 'happy', text: 'Los emojis nacieron en Japón en 1999, obra de Shigetaka Kurita.' },
  { pose: 'happy', text: 'Las mascotas locales (yuru-kyara) arrasan en Japón. ¡Como yo aquí!' },
  { pose: 'pointing', text: 'En Kioto, el Sanjūsangen-dō guarda 1.001 estatuas de Kannon.' },
  { pose: 'thinking', text: 'Para subir al Fuji, la temporada va de julio a principios de septiembre.' },
  { pose: 'neutral', text: 'En Japón se conduce por la izquierda, como en el Reino Unido.' },
  { pose: 'happy', text: 'Japón tiene unos 4 millones de máquinas expendedoras. ¡De casi todo!' },
  // Japón en España
  { pose: 'pointing', text: 'En Coria del Río hay una estatua del samurái Hasekura Tsunenaga.' },
  { pose: 'pointing', text: 'El navarro Francisco Javier llegó a Japón en 1549.' },
  { pose: 'happy', text: 'El bizcocho japonés kasutera debe su nombre a Castilla.' },
  { pose: 'happy', text: '«Arigatō» no viene de «obrigado»: es pura casualidad.' },
  { pose: 'thinking', text: 'El arroz bomba es japónica, de la misma familia que el del sushi.' },
  { pose: 'pointing', text: 'El Botánico de Madrid guarda los bonsáis que donó Felipe González.' },
  { pose: 'neutral', text: 'España y Japón firmaron su primer tratado moderno en 1868.' },
  { pose: 'happy', text: 'Iniesta jugó en el Vissel Kobe: hay mucho cariño futbolero entre ambos.' },
  { pose: 'neutral', text: 'Varias Escuelas Oficiales de Idiomas enseñan japonés. ¡Ganbatte!' },
];

/** Frases del botón «¡Sorpréndeme!» (se elige una al azar). */
export const SURPRISE_MESSAGES: string[] = [
  '¡Mira! Te propongo {nombre}. ¿Lo conocías?',
  '¡Sorpresa! Hoy toca {nombre}.',
  '¿Y si te das una vuelta por {nombre}?',
  'Mi brújula dice… ¡{nombre}!',
  '¡Encontrado! {nombre} te está esperando.',
];

/** Texto del botón y del mensaje si no hay ningún sitio que proponer. */
export const SURPRISE_BUTTON = '¡Sorpréndeme!';
export const SURPRISE_EMPTY: CartoTip = { pose: 'thinking', text: 'Ahora mismo no tengo ningún sitio que proponerte. ¡Vuelve en un rato!' };

/*
 * «¿Qué más hay cerca?»: sustituye a «¡Sorpréndeme!» mientras hay un sitio abierto
 * en la ficha rápida. Busca hasta 3 sitios a menos de NEARBY_RADIUS_M, priorizando
 * otros tipos (subcategorías y ramas) para proponer un plan combinado.
 */
export const NEARBY_BUTTON = '¿Qué más hay cerca?';
/** Radio de búsqueda en metros (1,5 km ≈ 15-20 min andando). */
export const NEARBY_RADIUS_M = 1500;
/** Máximo de sugerencias en la lista del bocadillo. */
export const NEARBY_LIMIT = 3;

/** Hay sugerencias de otros tipos (plan combinado). */
export const NEARBY_FOUND: CartoTip[] = [
  { pose: 'pointing', text: '¡Plan combinado a menos de 15 min andando!' },
  { pose: 'happy', text: '¡Mira lo que hay a un paseo! Así completas el plan.' },
  { pose: 'pointing', text: 'Ya que estás por aquí, no te pierdas esto:' },
];

/** Sólo hay sitios del mismo tipo cerca. */
export const NEARBY_SAME: CartoTip[] = [
  { pose: 'happy', text: 'Cerca sólo hay sitios del mismo estilo… ¡para comparar!' },
  { pose: 'pointing', text: 'Por aquí abundan los sitios como este. ¡Ruta de cata!' },
];

/** Ningún otro sitio en el radio: después vuelve a ofrecer «¡Sorpréndeme!». */
export const NEARBY_EMPTY: CartoTip[] = [
  { pose: 'thinking', text: 'Este rincón es una joya solitaria: no hay otro sitio japonés a menos de 15 min andando.' },
  { pose: 'thinking', text: 'Mmm… a un paseo de aquí no veo nada más. ¿Te sorprendo con otro sitio?' },
];

/*
 * «¿Qué hay cerca de mí?»: botón principal sin ficha abierta («¡Sorpréndeme!» pasa
 * a ser secundario). Usa la ubicación del navegador y lista los NEAR_ME_LIMIT
 * sitios más cercanos, sin límite de radio. {distancia} = la del más cercano.
 */
export const NEAR_ME_BUTTON = '¿Qué hay cerca de mí?';
/** En móvil (bocadillo estrecho), una sola línea. */
export const NEAR_ME_SHORT = 'Cerca de mí';
export const NEAR_ME_LIMIT = 3;
/** A partir de esta distancia (m) se considera que el usuario está lejos (p. ej. fuera de España). */
export const NEAR_ME_FAR_M = 100_000;

export const NEAR_ME_LOOKING: CartoTip = { pose: 'thinking', text: 'Déjame ver dónde estás…' };

export const NEAR_ME_FOUND: CartoTip[] = [
  { pose: 'pointing', text: '¡Lo tienes cerca! Estos son tus sitios japoneses más próximos:' },
  { pose: 'happy', text: '¡Mira lo que hay a tu alrededor!' },
  { pose: 'pointing', text: 'Desde donde estás, te quedan más a mano estos:' },
];

/** El más cercano está a más de NEAR_ME_FAR_M: sólo se encuadran los sitios. */
export const NEAR_ME_FAR: CartoTip = { pose: 'thinking', text: 'Parece que estás lejos: tu sitio más cercano está a {distancia}. ¡Por si te pilla de camino!' };

/** GPS sin señal, tiempo agotado o navegador sin geolocalización (el botón sigue disponible). */
export const NEAR_ME_ERROR: CartoTip = { pose: 'thinking', text: 'No puedo ver tu ubicación; activa el GPS o usa el buscador arriba.' };

/** Permiso bloqueado (PERMISSION_DENIED): el navegador ya no vuelve a preguntar. */
export const NEAR_ME_DENIED: CartoTip = {
  pose: 'thinking',
  text: 'Tienes la ubicación bloqueada para esta web. Actívala en el icono del candado de tu navegador y vuelve a pulsar, o busca tu ciudad arriba.',
};

/**
 * Easter egg: el usuario arrastra el mapa fuera de España y el mapa rebota.
 * Pose thinking (con orejas en modo neko, aunque en la práctica no sale con ficha abierta).
 */
export const EDGE_MESSAGES: CartoTip[] = [
  { pose: 'thinking', text: '¡Eh, que te sales del mapa! Por ahora mis rutas terminan en las fronteras de España.' },
  { pose: 'thinking', text: 'Más allá de aquí solo hay mar abierto… ¡y Japón queda un poco lejos para ir arrastrando el dedo!' },
  { pose: 'thinking', text: '¡Tope cartográfico alcanzado! Si buscas islas, prueba el botón de Canarias en los controles del mapa.' },
  { pose: 'thinking', text: 'Mis mapas aún no llegan tan lejos, pero en España tienes más de 1.660 rincones por explorar.' },
];

/**
 * Easter egg de toques rápidos: al pulsar a Carto-chan muchas veces seguidas, da una
 * vuelta completa y suelta una de estas frases. Nivel 1 a los 5 toques, 2 a los 10 y
 * 3 a los 15 (y cada 5 toques más mientras siga pulsando).
 */
export const TAP_STREAK_EVERY = 5;
/** Pausa máxima entre toques para que cuenten como seguidos (ms). */
export const TAP_STREAK_GAP_MS = 650;
export const TAP_MESSAGES: Record<1 | 2 | 3, CartoTip[]> = {
  1: [
    { pose: 'happy', text: '¡Uy, cosquillas! ¿Me estás buscando a mí o a un buen ramen?' },
    { pose: 'happy', text: '¡Vueltecita! A este ritmo me mareo antes de llegar a Kioto.' },
    { pose: 'happy', text: '¡Hola, hola! Ya te había oído a la primera, ¿eh?' },
  ],
  2: [
    { pose: 'thinking', text: 'Diez toques seguidos… ¿Seguro que esto no es un juego de ritmo?' },
    { pose: 'thinking', text: '¡Me vas a gastar la brújula! Que soy un mapa, no un botón de gacha.' },
    { pose: 'thinking', text: 'Si sigues así, la rosa de los vientos va a señalar a todas partes a la vez.' },
  ],
  3: [
    { pose: 'pointing', text: '¡Combo de quince! Te has ganado el título de «maestro del toque». ¿Ahora buscamos algo en el mapa?' },
    { pose: 'pointing', text: '¡Mareo nivel shinkansen! Vale, vale, ya giro… pero luego me invitas a un mochi.' },
    { pose: 'pointing', text: '¡Ni un trompo en pleno matsuri da tantas vueltas! Me rindo: tú ganas.' },
  ],
};

/**
 * Easter egg de Japón: el usuario aleja el mapa y lo arrastra hasta el Japón real.
 * Sale una al azar (solo texto: al soltar, el mapa vuelve solo a España).
 */
export const JAPAN_MESSAGES: CartoTip[] = [
  { pose: 'pointing', text: '¡Sugoi! ¡Has cruzado medio mundo hasta el Japón real! Aunque mi radar solo cubre los rincones nipones de España… ¿Volvemos?' },
  { pose: 'happy', text: '¡Okaeri… digo, irasshaimase! Bienvenida al Japón de verdad. Mis pines se quedaron en España, ¿te llevo de vuelta?' },
  { pose: 'pointing', text: '¡Hasta aquí has llegado! Esto es Japón, pero mis mapas solo tienen sus rincones en España. ¿Volvemos?' },
];

/** De vuelta de Japón (si aún tenía la frase de Japón a la vista). */
export const JAPAN_BACK: CartoTip = { pose: 'happy', text: '¡Tadaima! De vuelta en casa. Aquí sí tengo cientos de rincones japoneses para ti.' };

/* ------------------------------------------------------------------------- *
 * Momento de la visita (hora y fecha en España). Sale en el primer saludo,
 * una vez por visita: las fechas del calendario japonés siempre, la de la hora
 * a veces. Máximo ~60 caracteres (3 líneas en el bocadillo del móvil a 390 px). Solo fechas fijas y reales (las que cambian cada año, como Setsubun,
 * van con «por estas fechas»).
 * ------------------------------------------------------------------------- */

/** Fecha del calendario: del día `from` al `to` (mes y día, ambos incluidos). */
export interface CalendarTip extends CartoTip {
  from: [number, number];
  to: [number, number];
}

export const CALENDAR_MESSAGES: CalendarTip[] = [
  // Enero
  { from: [1, 1], to: [1, 3], pose: 'happy', text: '¡Akemashite omedetō! Año Nuevo en Japón: osechi y santuario.' },
  { from: [1, 4], to: [1, 31], pose: 'happy', text: 'En enero se parte el kagami mochi, el pastel de arroz de Año Nuevo.' },
  { from: [1, 4], to: [1, 31], pose: 'neutral', text: 'El 2.º lunes de enero, Japón celebra la mayoría de edad (Seijin no hi).' },
  { from: [1, 1], to: [2, 28], pose: 'happy', text: 'Con este frío, un ramen tonkotsu calienta más que una manta.' },
  // Febrero
  { from: [2, 2], to: [2, 4], pose: 'happy', text: 'Por estas fechas es Setsubun: ¡judías contra los demonios!' },
  { from: [2, 1], to: [2, 28], pose: 'happy', text: 'Febrero: en Japón florecen los ciruelos (ume), antesala del sakura.' },
  { from: [2, 1], to: [2, 14], pose: 'happy', text: 'En Japón, el chocolate de San Valentín se devuelve el 14 de marzo.' },
  { from: [2, 1], to: [2, 28], pose: 'pointing', text: 'En febrero, Sapporo llena sus calles de esculturas de nieve.' },
  // Marzo
  { from: [3, 3], to: [3, 3], pose: 'happy', text: 'Hoy es Hinamatsuri, el día de las niñas: muñecas hina.' },
  { from: [3, 1], to: [3, 31], pose: 'neutral', text: 'Marzo es mes de graduaciones en Japón: el curso acaba con los cerezos.' },
  { from: [3, 1], to: [4, 10], pose: 'pointing', text: 'En Japón, las noticias del tiempo siguen el «frente del cerezo».' },
  // Marzo–abril
  { from: [3, 20], to: [4, 15], pose: 'happy', text: 'Temporada de hanami: picnic bajo los cerezos en flor.' },
  { from: [3, 20], to: [4, 30], pose: 'happy', text: 'Sakura mochi: dulce rosa envuelto en hoja de cerezo. ¡Típico ahora!' },
  // Abril
  { from: [4, 1], to: [4, 30], pose: 'neutral', text: 'Abril en Japón: empiezan el curso escolar y el año fiscal.' },
  { from: [4, 20], to: [5, 6], pose: 'happy', text: 'Llega la Golden Week, las vacaciones estrella de Japón.' },
  // Mayo
  { from: [5, 5], to: [5, 5], pose: 'happy', text: 'Hoy es Kodomo no hi: ¡carpas koi de tela al viento!' },
  { from: [5, 1], to: [5, 31], pose: 'happy', text: 'En mayo llega el shincha, el primer té verde del año en Japón.' },
  { from: [5, 1], to: [5, 10], pose: 'happy', text: 'En mayo ondean los koinobori, carpas de tela por los niños de la casa.' },
  // Junio
  { from: [6, 1], to: [6, 30], pose: 'neutral', text: 'Junio es tsuyu en Japón: lluvias y hortensias (ajisai) en flor.' },
  { from: [6, 1], to: [8, 31], pose: 'happy', text: 'Con el calor llega el hiyashi chūka: ramen frío. ¡Pregúntalo!' },
  { from: [6, 1], to: [6, 30], pose: 'happy', text: 'En junio, en Japón se sale a ver luciérnagas (hotaru) al anochecer.' },
  // Julio
  { from: [7, 7], to: [7, 7], pose: 'happy', text: '¡Tanabata! Hoy se cuelgan deseos en cañas de bambú.' },
  { from: [7, 1], to: [7, 31], pose: 'happy', text: 'Julio en Japón: furin, campanillas de viento que suenan a frescor.' },
  { from: [7, 1], to: [8, 31], pose: 'happy', text: 'Kakigōri: hielo raspado con sirope, el postre japonés del verano.' },
  { from: [7, 1], to: [8, 31], pose: 'pointing', text: 'En verano, Japón se llena de hanabi: festivales de fuegos artificiales.' },
  // Agosto
  { from: [8, 13], to: [8, 16], pose: 'neutral', text: 'Estos días es Obon: farolillos para los antepasados.' },
  { from: [8, 1], to: [8, 31], pose: 'happy', text: 'Agosto en Japón: yukata, farolillos y matsuri de verano.' },
  { from: [8, 1], to: [8, 31], pose: 'happy', text: 'En Obon se baila el bon odori en corro, al son de los taiko.' },
  // Septiembre
  { from: [9, 1], to: [9, 30], pose: 'happy', text: 'Septiembre: tsukimi, mirar la luna llena de otoño con dangos.' },
  { from: [9, 1], to: [10, 31], pose: 'happy', text: 'Otoño en Japón: temporada de sanma a la parrilla y castañas.' },
  { from: [9, 1], to: [9, 30], pose: 'neutral', text: 'En septiembre, Japón honra a sus mayores en el Día del Respeto.' },
  // Octubre
  { from: [10, 1], to: [10, 31], pose: 'pointing', text: 'Octubre de 1614: la embajada de Hasekura desembarca en Sanlúcar.' },
  { from: [10, 1], to: [10, 31], pose: 'happy', text: 'Otoño en Japón: llega el matsutake, la seta más cotizada del país.' },
  { from: [10, 20], to: [10, 31], pose: 'happy', text: 'Halloween arrasa en Japón: Shibuya se llena de disfraces el 31.' },
  // Noviembre
  { from: [11, 1], to: [11, 30], pose: 'happy', text: 'Mes de momiji: los arces japoneses se tiñen de rojo.' },
  { from: [11, 1], to: [11, 15], pose: 'happy', text: 'Shichi-go-san (15/11): niños de 3, 5 y 7 años visitan el santuario.' },
  { from: [11, 1], to: [11, 30], pose: 'pointing', text: 'En Japón, el kōyō (hojas de otoño) atrae casi tanto como el hanami.' },
  // Diciembre
  { from: [12, 1], to: [12, 23], pose: 'happy', text: 'Diciembre en Japón: bōnenkai, cenas para «olvidar el año».' },
  { from: [12, 1], to: [12, 30], pose: 'neutral', text: 'Antes de Año Nuevo, en Japón toca ōsōji: limpieza general.' },
  { from: [12, 1], to: [2, 28], pose: 'happy', text: 'Invierno es tiempo de nabe: guiso japonés para compartir.' },
  { from: [12, 24], to: [12, 25], pose: 'happy', text: 'En Japón, en Nochebuena se cena pollo frito. ¡Desde los 70!' },
  { from: [12, 26], to: [12, 31], pose: 'pointing', text: 'En Nochevieja, los templos japoneses tocan la campana 108 veces.' },
  { from: [12, 31], to: [12, 31], pose: 'happy', text: 'Ōmisoka: soba en Nochevieja, fideos largos, vida larga.' },
];


/** Hora del día (minutos desde las 00:00, ambos incluidos; `days` 0 = lunes, opcional). */
export interface HourTip extends CartoTip {
  from: number;
  to: number;
  days?: number[];
}

export const HOUR_MESSAGES: HourTip[] = [
  { from: 7 * 60, to: 11 * 60, pose: 'happy', text: '¡Ohayō! ¿Un matcha para empezar el día?' },
  { from: 13 * 60, to: 15 * 60 + 30, pose: 'happy', text: '¡Hora de comer! Filtra por Gastronomía y te guío.' },
  { from: 20 * 60 + 30, to: 23 * 60, pose: 'happy', text: '¿Cena japonesa? Las izakayas son para compartir.' },
  { from: 0, to: 6 * 60, pose: 'neutral', text: '¿De madrugada? Buen momento para planear una ruta.' },
  { from: 10 * 60, to: 13 * 60, days: [5, 6], pose: 'happy', text: 'Fin de semana: ¿jardín japonés o tarde de librerías?' },
  { from: 11 * 60, to: 20 * 60, days: [0], pose: 'thinking', text: 'Lunes: muchos restaurantes descansan. Mira su horario.' },
  { from: 7 * 60, to: 11 * 60, pose: 'thinking', text: 'Desayuno japonés: arroz, sopa de miso y pescado. ¿Te atreves?' },
  { from: 13 * 60, to: 15 * 60 + 30, pose: 'thinking', text: '¿Ramen, sushi o un teishoku? Es la hora perfecta para decidir.' },
  { from: 17 * 60, to: 19 * 60 + 30, pose: 'happy', text: '¿Merienda? Un matcha latte y un dorayaki nunca fallan.' },
  { from: 17 * 60, to: 19 * 60 + 30, pose: 'happy', text: '¡Hora de merendar! Mira «Matcha y dulces» en los filtros.' },
  { from: 20 * 60 + 30, to: 23 * 60, pose: 'happy', text: 'Noche de izakaya: platitos al centro y ¡kanpai!' },
  { from: 23 * 60, to: 24 * 60, pose: 'neutral', text: '¿Trasnochando? Apunta en «Guardados» lo que quieras visitar.' },
];

/* ------------------------------------------------------------------------- *
 * Reacciones al momento al abrir un sitio de gastronomía (hora de comer o cenar).
 * ------------------------------------------------------------------------- */
export const MEAL_MESSAGES: Record<'comer' | 'cenar', CartoTip[]> = {
  comer: [
    { pose: 'happy', text: '¡Llegas a la hora de comer! {nombre} puede ser buen plan.' },
    { pose: 'happy', text: 'Se acerca la hora de comer… ¿y si hoy toca {nombre}?' },
  ],
  cenar: [
    { pose: 'happy', text: '¿Plan para cenar? {nombre} pinta bien para esta noche.' },
    { pose: 'happy', text: 'Hora de cenar: si te animas, mira su horario y ¡itadakimasu!' },
  ],
};

/* ------------------------------------------------------------------------- *
 * Memoria de la sesión (solo en memoria: se olvida al recargar).
 * ------------------------------------------------------------------------- */
export const SESSION_MESSAGES = {
  /** Tercer sitio distinto abierto en la visita. */
  third: { pose: 'pointing', text: 'Ya llevas 3 sitios vistos. ¿Te armo un plan? Pulsa «¿Qué más hay cerca?».' },
  /** Décimo sitio distinto. */
  tenth: { pose: 'happy', text: '¡10 sitios explorados! A este ritmo te sabes el mapa mejor que yo.' },
  /** Tres sitios de la misma subcategoría ({tipo} = plural, p. ej. «sitios de ramen»). */
  sameType: { pose: 'pointing', text: '¡Ya van 3 {tipo}! Se nota lo que te gusta. ¿Pruebas algo distinto? Pulsa «¿Qué más hay cerca?».' },
  /** Vuelve a abrir un sitio que ya vio en esta visita. */
  revisit: { pose: 'happy', text: '¡Otra vez por {nombre}! Se nota que te ha gustado.' },
} as const satisfies Record<string, CartoTip>;

/* ------------------------------------------------------------------------- *
 * «¡Sorpréndeme!» con criterio.
 * ------------------------------------------------------------------------- */

/** Pulsaciones seguidas en la visita: frases que suben de tono (sustituyen al saludo). */
export const SURPRISE_STREAK: Record<number, string> = {
  5: '¡Quinta sorpresa! Hoy mi brújula va lanzada: {nombre}.',
  10: '¡Diez sorpresas! Ya casi conoces el mapa mejor que yo. Toca {nombre}.',
  20: '¡Veinte! Me vas a dejar sin sitios… Aún me queda {nombre}.',
};

/** Ya se habían enseñado todos los sitios en esta visita: empieza otra vuelta. */
export const SURPRISE_RECYCLED = '¡Ya te he enseñado todos los que tenía! Empiezo otra vuelta: {nombre}.';

/** Por qué lo eligió ({distancia} desde el centro de lo que mira el usuario). */
export const SURPRISE_REASONS = {
  zonaComida: 'Es hora de {comida} y está a {distancia} de donde miras.',
  zona: 'Está a {distancia} de donde miras.',
  comida: 'Es hora de {comida}, así que he tirado de cocina.',
} as const;

/* ------------------------------------------------------------------------- *
 * Filtros: la categoría elegida no tiene ningún sitio a la vista.
 * {tipo} = «ningún sitio de ramen», {elmas} = «el más cercano» / «la más cercana», {lo}, {ciudad}, {distancia}.
 * ------------------------------------------------------------------------- */
export const CATEGORY_NONE_VISIBLE: CartoTip[] = [
  { pose: 'thinking', text: 'Por aquí no veo {tipo}. {Elmas} está en {ciudad}, a {distancia}: aleja el mapa y {lo} verás.' },
  { pose: 'thinking', text: 'En esta zona no tengo {tipo}… {elmas} queda en {ciudad}, a {distancia}.' },
];

/* ------------------------------------------------------------------------- *
 * Guardar un sitio (botón «Guardar» de la ficha rápida).
 * ------------------------------------------------------------------------- */
export const SAVED_FIRST: CartoTip = { pose: 'happy', text: '¡Guardado! Lo tienes en «Guardados» para otro día.' };
export const SAVED_MILESTONES: Record<number, CartoTip> = {
  5: { pose: 'happy', text: '¡5 guardados! Eso ya es una ruta en toda regla.' },
  10: { pose: 'pointing', text: '¡10 guardados! Tu lista ya parece una guía de viaje.' },
};
export const SAVED_MESSAGES: CartoTip[] = [
  { pose: 'happy', text: '¡Apuntado! Así no se te olvida.' },
  { pose: 'happy', text: 'Buena elección: ya está en tu lista.' },
  { pose: 'pointing', text: 'Guardado en este navegador. ¡A por él cuando puedas!' },
  { pose: 'happy', text: '¡Otro más para la ruta! Tus guardados crecen.' },
];
