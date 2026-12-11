/** Expresiones disponibles (archivos en /public/carto-chan/<expresion>.svg). */
export type CartoExpression = 'saludo' | 'pensativa' | 'alegre' | 'sorprendida';

export interface CartoTip {
  expression: CartoExpression;
  text: string;
}

/** Mensajes por contexto. Breves, útiles y nunca bloqueantes. */
export const CARTO_TIPS = {
  'map:ready': { expression: 'saludo', text: '¡Hola! Soy Carto-chan. Toca un círculo para acercarte o filtra por categoría arriba.' },
  'map:empty': { expression: 'pensativa', text: 'Aquí no veo nada con ese filtro. Prueba otra categoría o aleja el mapa.' },
  'map:featured': { expression: 'alegre', text: 'Los puntos con borde dorado son selección de la redacción.' },
  'place:closed': { expression: 'sorprendida', text: 'Ojo: este sitio figura como cerrado. Si no es así, avísanos con «Sugerir un cambio».' },
  'suggest:thanks': { expression: 'alegre', text: '¡Gracias! Revisaremos tu sugerencia en unos días.' },
} as const satisfies Record<string, CartoTip>;

export type CartoContext = keyof typeof CARTO_TIPS;

/** Dispara un consejo contextual desde cualquier script de cliente. */
export function cartoSay(context: CartoContext): void {
  document.dispatchEvent(new CustomEvent<CartoContext>('carto:say', { detail: context }));
}

/**
 * Comentarios al abrir un sitio, por subcategoría (si existe) o por categoría raíz.
 * Cortos y con información útil, nunca publicitarios.
 */
export const PLACE_TIPS: Record<string, CartoTip> = {
  ramen: { expression: 'alegre', text: '¡Ramen! Pregunta por el caldo de la casa: tonkotsu, shoyu o miso.' },
  sushi: { expression: 'alegre', text: 'Un truco: el nigiri se moja en soja por el lado del pescado, no del arroz.' },
  izakayas: { expression: 'alegre', text: 'Las izakayas son para compartir: pide varios platitos al centro. ¡Kanpai!' },
  'cafeterias-matcha': { expression: 'saludo', text: 'Si te gusta el matcha, prueba también el hojicha: es tostado y más suave.' },
  'pastelerias-japonesas': { expression: 'alegre', text: 'Los wagashi se hacen según la estación. Pregunta cuál es el de ahora.' },
  'manga-anime': { expression: 'alegre', text: '¡Una tienda otaku! Mira si tienen novedades en japonés o ediciones especiales.' },
  'supermercados-asiaticos': { expression: 'saludo', text: 'Ideal para buscar miso, kombu, panko o arroz japonés para cocinar en casa.' },
  'jardines-japoneses': { expression: 'pensativa', text: 'En un jardín japonés todo invita a ir despacio. Fíjate en las piedras y el agua.' },
  'artes-marciales': { expression: 'sorprendida', text: 'Muchos dojos ofrecen una clase de prueba. ¡Pregunta antes de ir!' },
  librerias: { expression: 'saludo', text: 'Busca la sección de literatura japonesa: Murakami, Kawabata o Banana Yoshimoto.' },
  'ceramica-papeleria': { expression: 'alegre', text: 'Papel washi, cerámica, furoshiki… perfecto para un regalo con encanto.' },
  karaoke: { expression: 'alegre', text: 'El karaoke nació en Japón en los 70. En las salas privadas, ¡nadie te juzga!' },
  museos: { expression: 'pensativa', text: 'Revisa si tienen piezas japonesas en exposición permanente o temporal.' },
  'centros-culturales': { expression: 'saludo', text: 'Suelen ofrecer clases de japonés, caligrafía o ikebana. ¡Pregunta!' },
  asociaciones: { expression: 'saludo', text: 'Las asociaciones organizan quedadas, festivales y actividades abiertas.' },
  parques: { expression: 'pensativa', text: 'Un rincón verde para pasear. En primavera, atenta a la floración.' },
  'embajada-consulados': { expression: 'pensativa', text: 'Para trámites consulares suele hacer falta cita previa. Revisa su web.' },
  gastronomia: { expression: 'alegre', text: '¡Itadakimasu! Si puedes, reserva: los sitios pequeños se llenan rápido.' },
  tiendas: { expression: 'saludo', text: 'Comprueba el horario antes de ir: muchas tiendas cierran a mediodía.' },
  cultura: { expression: 'pensativa', text: 'Mira su agenda: a menudo organizan talleres, charlas o exposiciones.' },
  naturaleza: { expression: 'pensativa', text: 'Un buen sitio para un paseo tranquilo. En primavera puede haber floración.' },
  instituciones: { expression: 'pensativa', text: 'Institución oficial: consulta su web para horarios y cita previa.' },
};

/** Hace que Carto-chan comente el sitio abierto (se repite en cada apertura). */
export function cartoReactToPlace(categorySlug: string, rootSlug: string): void {
  const tip = PLACE_TIPS[categorySlug] ?? PLACE_TIPS[rootSlug];
  if (tip) document.dispatchEvent(new CustomEvent<CartoTip>('carto:tip', { detail: tip }));
}
