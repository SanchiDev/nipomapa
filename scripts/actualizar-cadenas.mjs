/**
 * Genera scripts/data/cadenas-nsi.json: nombres de cadenas comerciales presentes en España
 * según el Name Suggestion Index (https://github.com/osmlab/name-suggestion-index,
 * licencia BSD-3-Clause). Lo usa npm run auditar:calidad como señal de respaldo
 * («nombre de cadena conocida»), sin descargar nada en cada ejecución.
 *
 * Para actualizarlo (de vez en cuando basta):
 *   npm pack name-suggestion-index && tar xzf name-suggestion-index-*.tgz package/dist/json/nsi.min.json
 *   node scripts/actualizar-cadenas.mjs package/dist/json/nsi.min.json
 */
import { readFileSync, writeFileSync } from 'node:fs';

const src = process.argv[2];
if (!src) throw new Error('Uso: node scripts/actualizar-cadenas.mjs <ruta a nsi.min.json>');
const nsi = JSON.parse(readFileSync(src, 'utf8')).nsi;

/** Árboles de NSI que pueden corresponder a un lugar de NipoMapa. */
const PATHS = /^brands\/(amenity\/(restaurant|fast_food|cafe|ice_cream|bar|pub)|shop\/|leisure\/(fitness_centre|sports_centre))/;
/** Ámbito: España (y sus comunidades), Europa o todo el mundo. */
const inSpain = (ls) => (ls?.include ?? []).some((x) => /^(es(-|\b|$)|001$|150$|eu$)/i.test(String(x).replace(/\.geojson$/, '')));
const plain = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');

const names = new Set();
for (const [path, cat] of Object.entries(nsi)) {
  if (!PATHS.test(path)) continue;
  for (const item of cat.items) {
    if (!inSpain(item.locationSet)) continue;
    for (const n of [item.tags?.brand, item.tags?.name, item.displayName]) {
      const p = n ? plain(n) : '';
      if (p.length >= 4) names.add(p);
    }
  }
}
const out = [...names].sort();
writeFileSync(new URL('./data/cadenas-nsi.json', import.meta.url), `${JSON.stringify({ fuente: 'name-suggestion-index (BSD-3-Clause)', nombres: out })}\n`);
console.log(`${out.length} nombres de cadenas`);
