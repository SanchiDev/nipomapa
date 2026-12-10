# NipoMapa

Mapa y directorio de referencia de la cultura japonesa en España: restaurantes, cafeterías de matcha, tiendas de manga y anime, supermercados asiáticos, museos, jardines, consulados y eventos.

**Stack:** Astro 7 en Cloudflare Workers · Tailwind CSS 4 · MapLibre GL + OpenFreeMap · Supabase (PostgreSQL + PostGIS) · Cloudflare R2.
**Datos:** sólo fuentes abiertas (OpenStreetMap, Overture, Wikidata) y edición propia. **Nunca** datos de Google Places.

Arquitectura y decisiones: [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).

## Fase 1 (en curso)

| Ruta | Qué es |
| --- | --- |
| `/` | Mapa con clustering, filtros por categoría, búsqueda y ficha rápida |
| `/sitio/[slug]` | Ficha SEO (SSR + caché de edge, JSON-LD, 301 de slugs antiguos) |
| `/sugerir` | Formulario público sin cuenta (Turnstile) |
| `/admin` | Panel: lugares (crear/editar, verificado, destacado) y moderación de sugerencias |
| `/api/map.geojson` | GeoJSON compacto del mapa |

## Puesta en marcha

1. **Supabase** (región UE): crea el proyecto y ejecuta `supabase/migrations/20261210000000_initial_schema.sql` (o `supabase db push`). Activa `pg_cron` si el SQL lo pide.
2. **Tu usuario admin**: créalo en *Authentication → Users* (email + contraseña) y luego, en el SQL editor:
   ```sql
   update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'TU_EMAIL');
   ```
3. **Variables**: `cp .env.example .env` y rellena las claves (Turnstile tiene claves de prueba en el ejemplo).
4. **Local**: `npm install && npm run dev`.
5. **Datos iniciales** (toda España desde OSM):
   ```sh
   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run import:osm -- --dry-run   # revisar
   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run import:osm
   ```
6. **Despliegue**: `npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY` (y `TURNSTILE_SECRET_KEY`, `IP_HASH_SALT`), variables públicas en `wrangler.jsonc` o en el dashboard, y `npm run deploy`.

## Reglas del proyecto

- Código de servidor 100 % compatible con Workers: sólo APIs web (`fetch`, `crypto.subtle`), sin `nodejs_compat`.
- MapLibre sólo en cliente (`src/scripts/map.ts`, importado desde `<script>`).
- TypeScript estricto (`astro/tsconfigs/strictest`). `npm run check` debe quedar a 0.
- Atribución de fuentes visible en mapa y fichas (ODbL).

## Pendiente antes de producción

- Generar tipos con `supabase gen types typescript` y sustituir `src/lib/types.ts`.
- Ilustraciones finales de Carto-chan en `public/carto-chan/` (ahora hay marcadores de posición).
- Cargar polígonos municipales (IGN/OSM) en `regions` para asignar municipio automáticamente.
