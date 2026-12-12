/**
 * Pines de los lugares individuales: círculo del color de la rama, borde blanco
 * nítido y un icono lineal blanco en el centro. Se dibujan en <canvas> a la
 * densidad de la pantalla (mínimo 2×) y se registran con map.addImage.
 * SÓLO cliente.
 */
import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl';

/** Iconos en caja de 24×24 (trazo blanco, extremos redondeados). */
export const PIN_ICONS: Record<string, string> = {
  // Cuenco de ramen con palillos
  gastronomia: 'M3.5 11.5h17M5 11.5a7 6.5 0 0 0 14 0M9.5 19h5M12.5 3.5l4.5 6.5M16 2.5l4 6.5',
  // Bolsa de compra (se distingue mejor del edificio de Instituciones)
  tiendas: 'M5 8.5h14l-1.2 11.5H6.2zM9 11V7a3 3 0 0 1 6 0v4',
  // Torii
  cultura: 'M3 5.5q9 2.2 18 0M5 9.5h14M7 6.6V20M17 6.6V20M12 7.2v2.3',
  // Hoja
  naturaleza: 'M5.5 18.5C5 10 10.5 4.8 19.5 4.5c.3 9-5 14.5-14 14M5.5 18.5l8.5-8.5M4 20l1.5-1.5',
  // Edificio institucional
  instituciones: 'M3 9.5L12 4.5l9 5zM6 12v6M10 12v6M14 12v6M18 12v6M4 20h16',
};
export const DEFAULT_ICON = 'M12 4.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15M12 9v6M9 12h6';

const INK = '#1c1c1c';
const GOLD = '#b8860b';

/** Tamaño lógico del pin (px CSS). Deja margen para la sombra y el aro dorado. */
const SIZE = 36;

function drawPin(color: string, icon: string, featured: boolean, ratio: number, ring: string): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE * ratio;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D no disponible');
  ctx.scale(ratio, ratio);
  const c = SIZE / 2;
  const r = featured ? 13 : 12;

  // Sombra suave para despegar el pin del papel washi.
  ctx.save();
  ctx.shadowColor = 'rgba(28, 28, 28, 0.28)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  ctx.beginPath();
  ctx.arc(c, c, r + 2, 0, Math.PI * 2);
  ctx.fillStyle = ring;
  ctx.fill();
  ctx.restore();

  // Aro dorado para destacados.
  if (featured) {
    ctx.beginPath();
    ctx.arc(c, c, r + 3.25, 0, Math.PI * 2);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // Disco del color de la rama dentro de un borde de 2 px (blanco; blanco roto de noche).
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  // Icono blanco centrado (caja 24 → 15 px).
  const box = featured ? 16 : 15;
  ctx.save();
  ctx.translate(c - box / 2, c - box / 2);
  ctx.scale(box / 24, box / 24);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(icon));
  ctx.restore();

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** Nombre de la imagen de un pin (para la expresión icon-image). */
export const pinName = (root: string, featured: boolean): string => `pin-${root}${featured ? '-f' : ''}`;

/**
 * Registra un pin normal y uno destacado por rama, más 'pin-default'.
 * Devuelve la expresión icon-image para la capa de lugares.
 */
export function addPinImages(map: MapLibreMap, rootColors: Map<string, string>, ring = '#ffffff', ink = INK): ExpressionSpecification {
  const ratio = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
  const add = (name: string, data: ImageData): void => {
    // Cambio de tema en caliente: se reemplaza el dibujo sin quitar la imagen de la capa.
    if (map.hasImage(name)) map.updateImage(name, data);
    else map.addImage(name, data, { pixelRatio: ratio });
  };
  for (const [root, color] of rootColors) {
    const icon = PIN_ICONS[root] ?? DEFAULT_ICON;
    add(pinName(root, false), drawPin(color, icon, false, ratio, ring));
    add(pinName(root, true), drawPin(color, icon, true, ratio, ring));
  }
  add('pin-default', drawPin(ink, DEFAULT_ICON, false, ratio, ring));
  add('pin-default-f', drawPin(ink, DEFAULT_ICON, true, ratio, ring));

  return [
    'coalesce',
    ['image', ['concat', 'pin-', ['get', 'r'], ['case', ['has', 'f'], '-f', '']]],
    ['image', ['case', ['has', 'f'], 'pin-default-f', 'pin-default']],
  ];
}
