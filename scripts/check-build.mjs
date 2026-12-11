// Comprueba tras `astro build` que el web worker de MapLibre está en dist/client/_astro.
// Sin él, en producción el mapa sale vacío («Worker failed to load»). Ver src/scripts/map.ts.
import { readdirSync } from 'node:fs';

const dir = new URL('../dist/client/_astro/', import.meta.url);
const files = readdirSync(dir);
const worker = files.find((f) => /^maplibre-gl-worker\..+\.mjs$/.test(f));
if (!worker) {
  console.error('✗ Falta el worker de MapLibre en dist/client/_astro: el mapa no cargaría en producción.');
  process.exit(1);
}
console.log(`✓ Worker de MapLibre incluido: /_astro/${worker}`);
