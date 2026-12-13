/**
 * Reglas puras (sin red) para encontrar fotos libres de Wikimedia Commons a partir de
 * las etiquetas OSM de un lugar, y para filtrar su licencia y su autor.
 * Las usa scripts/fetch-commons-images.ts; las pruebas están en commons.test.ts.
 */

/** Por dónde se llegó al archivo, en orden de preferencia. */
export type CommonsVia = 'wikimedia_commons' | 'image' | 'wikidata';

/** Extensiones que tratamos como fotografía (fuera SVG, PDF, vídeo, audio…: logos y documentos). */
const PHOTO_EXT = /\.(jpe?g|png|webp|tiff?)$/i;

/**
 * Normaliza un nombre de archivo de Commons a «File:Nombre con espacios.jpg».
 * Acepta «File:», «Image:», «Archivo:» o el nombre suelo. Devuelve null si no es
 * un archivo (p. ej. «Category:…») o no parece una fotografía.
 */
export function normalizeFileTitle(value: string): string | null {
  let v = value.trim();
  try {
    v = decodeURIComponent(v);
  } catch {
    /* ya venía sin codificar */
  }
  v = v.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^(?:file|image|archivo|imagen|fichier|datei)\s*:\s*(.+)$/i.exec(v);
  const name = m ? (m[1] as string).trim() : /^[a-z]+:/i.test(v) ? null : v;
  if (!name || name.includes('|') || !PHOTO_EXT.test(name)) return null;
  return `File:${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/**
 * Archivo de Commons a partir de la etiqueta OSM `image`, sólo si apunta a Commons:
 *   https://commons.wikimedia.org/wiki/File:X.jpg
 *   https://upload.wikimedia.org/wikipedia/commons/a/ab/X.jpg (y …/thumb/a/ab/X.jpg/800px-X.jpg)
 *   File:X.jpg
 * Cualquier otra URL (webs, Flickr, redes sociales…) se ignora.
 */
export function fileFromImageTag(value: string): string | null {
  const v = value.trim();
  if (/^(file|image):/i.test(v)) return normalizeFileTitle(v);
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'commons.wikimedia.org' || host === 'commons.m.wikimedia.org') {
    const wiki = /^\/wiki\/(.+)$/.exec(url.pathname)?.[1];
    if (wiki) return normalizeFileTitle(wiki);
    const title = url.searchParams.get('title');
    return title ? normalizeFileTitle(title) : null;
  }
  if (host === 'upload.wikimedia.org') {
    const thumb = /^\/wikipedia\/commons\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)\//.exec(url.pathname)?.[1];
    const full = /^\/wikipedia\/commons\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)$/.exec(url.pathname)?.[1];
    const name = thumb ?? full;
    return name ? normalizeFileTitle(`File:${name}`) : null;
  }
  return null;
}

/** Candidatos de un lugar, en orden de preferencia, sin repetir archivo. */
export interface Candidate {
  via: CommonsVia;
  /** «File:…» para wikimedia_commons/image; «Q123» para wikidata (falta resolver P18). */
  ref: string;
}

export function candidatesFromTags(tags: Record<string, string>, wikidataQid: string | null): Candidate[] {
  const out: Candidate[] = [];
  const add = (via: CommonsVia, ref: string | null) => {
    if (ref && !out.some((c) => c.ref === ref)) out.push({ via, ref });
  };
  // wikimedia_commons puede llevar varios valores separados por «;»; las categorías se ignoran.
  for (const part of (tags['wikimedia_commons'] ?? '').split(';')) if (part.trim()) add('wikimedia_commons', normalizeFileTitle(part));
  for (const part of (tags['image'] ?? '').split(';')) if (part.trim()) add('image', fileFromImageTag(part));
  const qid = (wikidataQid ?? tags['wikidata'] ?? '').trim();
  if (/^Q[0-9]+$/.test(qid)) add('wikidata', qid);
  return out;
}

/** Valor de un campo de extmetadata (Commons los devuelve como { value, source }). */
export type ExtMetadata = Record<string, { value?: unknown } | undefined>;

const meta = (m: ExtMetadata, key: string): string => {
  const v = m[key]?.value;
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Quita etiquetas HTML y entidades, y deja una sola línea (para el campo Artist). */
export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (all, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
      }
      return ENTITIES[e.toLowerCase()] ?? all;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Autor limpio, o null si Commons no da ninguno útil. Recorta los créditos interminables. */
export function cleanArtist(html: string): string | null {
  let a = stripHtml(html)
    .replace(/^(author|autor|photographer|fotógrafo)\s*:\s*/i, '')
    .replace(/\s*\((talk|discusión|disc\.)\)\s*/gi, ' ')
    .trim();
  if (!a || /^(unknown|desconocido|anonymous|anónimo)\b/i.test(a)) return null;
  if (a.length > 120) a = `${a.slice(0, 117).trimEnd()}…`;
  return a;
}

export interface LicenseVerdict {
  ok: boolean;
  /** Código corto para mostrar: «CC0», «Dominio público», «CC BY 4.0», «CC BY-SA 3.0». */
  short: string;
  reason?: string;
}

/**
 * Licencias admitidas: CC0, dominio público, CC BY y CC BY-SA (cualquier versión o
 * adaptación nacional). Todo lo demás se descarta: NC/ND, GFDL sola, Free Art, uso
 * legítimo, archivos marcados como no libres…
 */
export function judgeLicense(m: ExtMetadata): LicenseVerdict {
  const shortName = stripHtml(meta(m, 'LicenseShortName'));
  const code = meta(m, 'License').toLowerCase().trim();
  const both = `${shortName} ${code}`.toLowerCase();
  const nonFree = meta(m, 'NonFree').toLowerCase();
  if (nonFree === 'true' || nonFree === '1') return { ok: false, short: shortName, reason: 'archivo no libre' };
  if (/\b(nc|nd)\b|non-?commercial|no-?deriv/.test(both.replace(/-/g, ' '))) {
    return { ok: false, short: shortName, reason: 'licencia NC/ND' };
  }
  if (code === 'cc0' || /^cc0\b/.test(code) || /\bcc0\b|cc-zero/i.test(shortName)) return { ok: true, short: 'CC0' };
  if (code === 'pd' || code.startsWith('pd-') || /^(public domain|dominio público|pd\b)/i.test(shortName)) {
    return { ok: true, short: 'Dominio público' };
  }
  const cc = /^cc-by(-sa)?(?:-([0-9.]+))?/.exec(code) ?? /^cc[ -]by([ -]sa)?(?:[ -]([0-9.]+))?/i.exec(shortName);
  if (cc) {
    const sa = Boolean(cc[1]);
    const version = cc[2] ? ` ${cc[2]}` : '';
    return { ok: true, short: `CC BY${sa ? '-SA' : ''}${version}` };
  }
  return { ok: false, short: shortName || code, reason: `licencia no admitida (${shortName || code || 'sin licencia'})` };
}

/** Resultado útil de un archivo de Commons, listo para guardar o informar. */
export interface CommonsImage {
  file_title: string;
  thumb_url: string;
  width: number | null;
  height: number | null;
  author: string | null;
  license: string;
  license_url: string | null;
  description_url: string;
}

/** Forma mínima de un archivo en la respuesta de prop=imageinfo (formatversion=2). */
export interface ImageInfoPage {
  title: string;
  missing?: boolean;
  invalid?: boolean;
  imageinfo?: {
    url?: string;
    thumburl?: string;
    thumbwidth?: number;
    thumbheight?: number;
    descriptionurl?: string;
    mime?: string;
    extmetadata?: ExtMetadata;
  }[];
}

/** Convierte un archivo de Commons en imagen admitida, o explica por qué no vale. */
export function evaluatePage(page: ImageInfoPage): { image: CommonsImage } | { reason: string } {
  if (page.missing || page.invalid) return { reason: 'el archivo no existe en Commons' };
  const info = page.imageinfo?.[0];
  if (!info) return { reason: 'Commons no devolvió imageinfo' };
  if (info.mime && !/^image\/(jpeg|png|webp|tiff)$/.test(info.mime)) return { reason: `no es una foto (${info.mime})` };
  const m = info.extmetadata ?? {};
  const lic = judgeLicense(m);
  if (!lic.ok) return { reason: lic.reason ?? 'licencia no admitida' };
  const author = cleanArtist(meta(m, 'Artist'));
  // CC BY y CC BY-SA obligan a citar al autor: sin autor no se puede usar legalmente.
  if (!author && lic.short.startsWith('CC BY')) return { reason: `${lic.short} sin autor` };
  const thumb = info.thumburl ?? info.url;
  if (!thumb || !/^https:\/\/upload\.wikimedia\.org\//.test(thumb)) return { reason: 'sin URL de miniatura' };
  const description = info.descriptionurl ?? `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`;
  const licenseUrl = meta(m, 'LicenseUrl').trim();
  return {
    image: {
      file_title: page.title,
      thumb_url: thumb,
      width: info.thumbwidth ?? null,
      height: info.thumbheight ?? null,
      author,
      license: lic.short,
      license_url: /^https?:\/\//.test(licenseUrl) ? licenseUrl.replace(/^http:/, 'https:') : null,
      description_url: description.replace(/^http:/, 'https:'),
    },
  };
}

/** P18 (imagen) de una entidad de Wikidata en formato wbgetentities. */
export function p18FromEntity(entity: { claims?: Record<string, unknown[]> } | undefined): string[] {
  const claims = (entity?.claims?.['P18'] ?? []) as { rank?: string; mainsnak?: { datavalue?: { value?: unknown } } }[];
  const preferred = claims.filter((c) => c.rank === 'preferred');
  return (preferred.length ? preferred : claims.filter((c) => c.rank !== 'deprecated'))
    .map((c) => c.mainsnak?.datavalue?.value)
    .filter((v): v is string => typeof v === 'string')
    .map((v) => normalizeFileTitle(`File:${v}`))
    .filter((v): v is string => v !== null);
}
