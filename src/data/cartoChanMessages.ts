/**
 * Frases de Carto-chan. Edita o añade libremente: el resto del código sólo lee
 * de aquí.
 *
 * Poses (imágenes en /public/carto-chan/):
 *   - neutral  → reposo, saludo tranquilo
 *   - happy    → recomendar algo, celebrar, agradecer una sugerencia
 *   - pointing → señalar un sitio («¡Sorpréndeme!», ojos con estrellas)
 *   - thinking → búsquedas sin resultados y consejos prácticos
 *
 * Reglas de estilo: frases cortas (1-2 líneas), útiles y nunca publicitarias.
 * En SURPRISE_MESSAGES, {nombre} se sustituye por el nombre del sitio.
 */

export type CartoPose = 'neutral' | 'happy' | 'pointing' | 'thinking';

export interface CartoTip {
  pose: CartoPose;
  text: string;
}

/** Mensajes por situación del mapa (cada uno sale como mucho una vez por visita). */
export const CONTEXT_MESSAGES = {
  'map:ready': { pose: 'happy', text: '¡Hola! Soy Carto-chan. Toca un círculo para acercarte, filtra arriba o pulsa «¡Sorpréndeme!».' },
  'map:empty': { pose: 'thinking', text: 'Aquí no veo nada con ese filtro. Prueba otra categoría o aleja el mapa.' },
  'map:featured': { pose: 'happy', text: 'Los pines con aro dorado son selección de la redacción. ¡Echa un vistazo!' },
  'search:empty': { pose: 'thinking', text: 'Mmm… no encuentro nada así. Prueba con otra palabra, una ciudad o sin tildes raras.' },
  'place:closed': { pose: 'thinking', text: 'Ojo: este sitio figura como cerrado. Si no es así, avísanos con «Sugerir un cambio».' },
  'suggest:thanks': { pose: 'happy', text: '¡Arigatō! Revisaremos tu sugerencia en unos días.' },
  idle: { pose: 'neutral', text: '¿Te ayudo a descubrir algo? Pulsa «¡Sorpréndeme!» y te llevo a un sitio al azar.' },
} as const satisfies Record<string, CartoTip>;

export type CartoContext = keyof typeof CONTEXT_MESSAGES;

/** Comentario al abrir un sitio: por subcategoría (si existe) o por rama. */
export const PLACE_MESSAGES: Record<string, CartoTip> = {
  // Gastronomía
  'restaurantes-japoneses': { pose: 'thinking', text: 'Consejo: en los restaurantes pequeños conviene reservar, sobre todo el fin de semana.' },
  ramen: { pose: 'happy', text: '¡Ramen! Pregunta por el caldo de la casa: tonkotsu, shoyu o miso.' },
  sushi: { pose: 'happy', text: 'Un truco: el nigiri se moja en soja por el lado del pescado, no del arroz.' },
  izakayas: { pose: 'happy', text: 'Las izakayas son para compartir: pide varios platitos al centro. ¡Kanpai!' },
  'cafeterias-matcha': { pose: 'happy', text: 'Si te gusta el matcha, prueba también el hojicha: es tostado y más suave.' },
  'pastelerias-japonesas': { pose: 'happy', text: 'Los wagashi cambian con la estación. Pregunta cuál es el de ahora.' },
  // Tiendas y Ocio
  'manga-anime': { pose: 'happy', text: '¡Una tienda otaku! Mira si tienen novedades en japonés o ediciones especiales.' },
  'supermercados-asiaticos': { pose: 'thinking', text: 'Ideal para buscar miso, kombu, panko o arroz japonés para cocinar en casa.' },
  librerias: { pose: 'happy', text: 'Busca la sección de literatura japonesa: Murakami, Kawabata o Banana Yoshimoto.' },
  'ceramica-papeleria': { pose: 'happy', text: 'Papel washi, cerámica, furoshiki… perfecto para un regalo con encanto.' },
  karaoke: { pose: 'happy', text: 'El karaoke nació en Japón en los 70. En las salas privadas, ¡nadie te juzga!' },
  // Cultura y Tradición
  museos: { pose: 'thinking', text: 'Revisa si tienen piezas japonesas en exposición permanente o temporal.' },
  'centros-culturales': { pose: 'happy', text: 'Suelen ofrecer clases de japonés, caligrafía o ikebana. ¡Pregunta!' },
  asociaciones: { pose: 'happy', text: 'Las asociaciones organizan quedadas, festivales y actividades abiertas.' },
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
export const SURPRISE_EMPTY: CartoTip = { pose: 'thinking', text: 'Ahora mismo no tengo ningún sitio que proponerte. Prueba con «Todos».' };
