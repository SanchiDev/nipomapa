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
