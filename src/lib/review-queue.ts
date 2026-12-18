/**
 * Cola de revisión de /admin: posibles fantasmas (ghostFilter) + webs caídas, publicados
 * y sin verificar, con la clasificación que guarda npm run auditar:calidad en
 * place_quality (cierre-probable / revisar / respaldado) y sus pruebas.
 *
 * Los que el script aún no ha auditado van en «sin-auditar», ordenados con suspicion().
 * Sin las migraciones 20261217210000/20261217220000 todo cae en «sin-auditar» y la
 * página sigue funcionando (qualityMissing = true).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadCategories } from './categories';
import { lngLat } from './geo';
import { evidenceSummary } from './review-links';
import { ghostFilter, suspicion } from './admin-quality';
import type { Place } from './types';

export type QueueGroup = 'cierre-probable' | 'revisar' | 'sin-auditar' | 'respaldado';

export const GROUP_LABELS: Record<QueueGroup, string> = {
  'cierre-probable': 'Cierre probable',
  revisar: 'Revisar con calma',
  'sin-auditar': 'Sin auditar todavía',
  respaldado: 'Respaldado',
};
const GROUP_ORDER: QueueGroup[] = ['cierre-probable', 'revisar', 'sin-auditar', 'respaldado'];

export type QueueItem = Pick<Place, 'id' | 'slug' | 'name' | 'primary_category_id' | 'municipality_id' | 'website' | 'address_street' | 'location'> & {
  municipality: { name: string } | null;
  catName: string;
  group: QueueGroup;
  score: number;
  evidence: string[];
  /** Las pruebas más informativas en una línea. */
  summary: string;
  /** [lng, lat] o null. */
  coords: [number, number] | null;
  webDead: boolean;
};

export interface ReviewQueue {
  items: QueueItem[];
  counts: Record<QueueGroup, number>;
  qualityMissing: boolean;
  error: string | null;
}

/** Tope de filas leídas (PostgREST devuelve 1000 por página). */
const MAX_ROWS = 5000;

async function pages<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<{ rows: T[]; error: string | null }> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += 1000) {
    const { data, error } = await fetchPage(from, from + 999);
    if (error) return { rows, error: error.message };
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { rows, error: null };
}

interface Quality {
  place_id: string;
  web_status: string | null;
  web_url: string | null;
  osm_missing_since: string | null;
  review_group?: string | null;
  review_score?: number | null;
  review_evidence?: string[] | null;
}

type Base = Omit<QueueItem, 'catName' | 'group' | 'score' | 'evidence' | 'summary' | 'coords' | 'webDead'>;
const COLS = 'id,slug,name,primary_category_id,municipality_id,website,address_street,location,municipality:regions(name)';

export async function loadReviewQueue(db: SupabaseClient, search = ''): Promise<ReviewQueue> {
  const tree = await loadCategories(db);
  const like = search ? `%${search.replace(/[%_]/g, '')}%` : null;

  // Calidad: con clasificación (migración 20261217220000) o, si falta, sólo los avisos.
  let quality = await pages<Quality>((a, b) =>
    db.from('place_quality').select('place_id,web_status,web_url,osm_missing_since,review_group,review_score,review_evidence').order('place_id').range(a, b),
  );
  if (quality.error) quality = await pages<Quality>((a, b) => db.from('place_quality').select('place_id,web_status,web_url,osm_missing_since').order('place_id').range(a, b));
  const qualityMissing = quality.error !== null;
  const qById = new Map(quality.rows.map((r) => [r.place_id, r]));

  const ghosts = await pages<Base>((a, b) => {
    // Los marcados como cerrados («Cerrado» en /admin) ya están resueltos: fuera de la cola.
    let query = ghostFilter(db.from('places').select(COLS)).neq('operational_status', 'permanently_closed');
    if (like) query = query.ilike('name', like);
    return query.order('id').range(a, b).overrideTypes<Base[], { merge: false }>();
  });
  let error = ghosts.error;
  const ghostIds = new Set(ghosts.rows.map((g) => g.id));
  const deadIds = quality.rows.filter((r) => r.web_status === 'dead' && !ghostIds.has(r.place_id)).map((r) => r.place_id);
  const webDead: Base[] = [];
  for (let i = 0; i < deadIds.length; i += 100) {
    let query = db
      .from('places')
      .select(COLS)
      .in('id', deadIds.slice(i, i + 100))
      .eq('status', 'published')
      .eq('is_verified', false)
      .neq('operational_status', 'permanently_closed');
    if (like) query = query.ilike('name', like);
    const res = await query.overrideTypes<Base[], { merge: false }>();
    if (res.error) error = res.error.message;
    // Si la web ha cambiado desde la comprobación, el aviso ya no vale.
    webDead.push(...(res.data ?? []).filter((p) => p.website !== null && p.website === qById.get(p.id)?.web_url));
  }

  // Sitios publicados por municipio, para la prioridad de los aún no auditados.
  const perMunicipality = new Map<number, number>();
  const published = await pages<{ municipality_id: number | null }>((a, b) =>
    db.from('places').select('municipality_id').eq('status', 'published').not('municipality_id', 'is', null).order('id').range(a, b),
  );
  for (const p of published.rows) if (p.municipality_id !== null) perMunicipality.set(p.municipality_id, (perMunicipality.get(p.municipality_id) ?? 0) + 1);
  const rootOf = (id: number): string | null => {
    const slug = tree.byId.get(id)?.slug;
    return slug ? (tree.rootSlugOf[slug] ?? null) : null;
  };

  const items: QueueItem[] = [...ghosts.rows, ...webDead].map((p) => {
    const qr = qById.get(p.id);
    const isWebDead = qr?.web_status === 'dead' && qr.web_url === p.website;
    const catName = tree.byId.get(p.primary_category_id)?.name_es ?? '—';
    const group = qr?.review_group;
    const coords = lngLat(p.location);
    if (group === 'cierre-probable' || group === 'revisar' || group === 'respaldado') {
      const evidence = qr?.review_evidence ?? [];
      return { ...p, catName, group, score: qr?.review_score ?? 0, evidence, summary: evidenceSummary(evidence), coords, webDead: isWebDead };
    }
    const s = suspicion({
      name: p.name,
      rootSlug: rootOf(p.primary_category_id),
      municipalityPlaces: p.municipality_id !== null ? (perMunicipality.get(p.municipality_id) ?? 0) : null,
      webDead: isWebDead,
      osmMissing: Boolean(qr?.osm_missing_since),
    });
    return { ...p, catName, group: 'sin-auditar' as const, score: s.score, evidence: s.reasons, summary: evidenceSummary(s.reasons), coords, webDead: isWebDead };
  });
  items.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || b.score - a.score || a.name.localeCompare(b.name, 'es'));

  const counts: Record<QueueGroup, number> = { 'cierre-probable': 0, revisar: 0, 'sin-auditar': 0, respaldado: 0 };
  for (const i of items) counts[i.group]++;
  return { items, counts, qualityMissing, error };
}
