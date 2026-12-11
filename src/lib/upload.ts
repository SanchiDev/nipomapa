/** Validación de fotos subidas desde el panel (sin APIs de Node). */

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export const LICENSES = [
  { value: 'propia', label: 'Propia (hecha por NipoMapa)' },
  { value: 'cedida', label: 'Cedida por el local / autor' },
  { value: 'CC-BY-SA-4.0', label: 'CC BY-SA 4.0 (Wikimedia Commons)' },
  { value: 'CC-BY-4.0', label: 'CC BY 4.0' },
  { value: 'CC0-1.0', label: 'CC0 (dominio público)' },
] as const;

export type ImageKind = { ext: 'jpg' | 'png' | 'webp' | 'avif'; mime: string };

/** Detecta el formato real por la cabecera del fichero (no se fía del nombre ni del MIME). */
export function sniffImage(bytes: Uint8Array): ImageKind | null {
  const ascii = (from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return { ext: 'png', mime: 'image/png' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  if (ascii(4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(8, 12))) return { ext: 'avif', mime: 'image/avif' };
  return null;
}

/** Clave en R2: lugares/<id del lugar>/<uuid>.<ext> (inmutable: nunca se sobrescribe). */
export function imageKey(placeId: string, kind: ImageKind): string {
  return `lugares/${placeId}/${crypto.randomUUID()}.${kind.ext}`;
}
