# NipoMapa: arquitectura, esquema y plan

Versión viva y comentable: https://claude.ai/artifact/Esd41i3gxHd49wrhe74of5 · Copia en el repo: 10/12/2026

## Resumen

La arquitectura aguanta 2 años de crecimiento (decenas de miles de puntos, miles de páginas indexables) con tres ajustes:

1. **Cloudflare Workers en lugar de Pages.** `@astrojs/cloudflare` (v13+, hoy v14) ya no soporta Pages: se despliega a Workers con *static assets*. Mismo edge y mismos bindings (R2, KV).
2. **"Hybrid" no es un modo.** `output: 'static'` por defecto + `export const prerender = false` en páginas dinámicas.
3. **El mapa no consulta Supabase al moverse.** Un GeoJSON compacto cacheado en el edge alimenta el clustering de MapLibre.

Decisiones fijas: procedencia por registro (`place_sources`) desde el primer día (ODbL, reimportaciones sin pisar ediciones, prueba de que no hay datos de Google) y páginas SEO renderizadas bajo demanda con caché de edge, no prerender masivo.

## Decisiones de producto (10/12/2026)

| Tema | Decisión | Reflejo en el esquema |
| --- | --- | --- |
| Cobertura | Híbrida en toda España: base amplia de datos abiertos + curado editorial | `places.is_verified` (+ `verified_at` automático) |
| Idiomas | Sólo español | Sin columnas de traducción ni rutas `/en/` |
| Destacados | Ambos tipos en BD, empezando por editoriales | `featured_type` (`editorial` / `sponsored` / null) en `places` y `featured_placements` |
| Sugerencias | Sin cuenta, con Turnstile, pendientes hasta aprobación en `/admin` | Inserción sólo vía Worker; estado `pending` |
| Reseñas | Futuro, mismo modelo que sugerencias | Tabla `reviews` moderada + caché `rating_avg` / `rating_count` |
| URL de ficha | `/sitio/[slug]` | Redirecciones 301 automáticas |

## Taxonomía (10/12/2026)

Cinco ramas: **Gastronomía** (restaurantes, ramen, sushi, izakayas, matcha y dulces: cafeterías, tés, pastelerías y heladerías) · **Tiendas y Ocio** (manga/anime, supermercados asiáticos, librerías, cerámica/papelería, karaoke) · **Cultura y Tradición** (Artes marciales y Dojos · Centros y cultura: centros, fundaciones, asociaciones y museos) · **Jardines y Naturaleza** (jardines japoneses, parques) · **Instituciones** (embajada y consulados). Migraciones: `20261210230000_taxonomia_5_ramas.sql` `20261211083000_karaoke_dulces.sql` (karaoke con temática japonesa) `20261211140000_matcha_y_dulces.sql` (pastelerías fusionadas en «Matcha y dulces», slug `cafeterias-matcha`) y `20261211150000_cultura_dos_subcategorias.sql` (museos y asociaciones fusionados en «Centros y cultura»). Espacios de referencia curados en `scripts/data/referencias-cultura.ts` (`npm run import:referencias`, coordenadas siempre de OSM). El clasificador OSM existe en SQL (`public.osm_category_slug`, última versión en `20261212210000_clasificador_diplomaticos.sql`) y en `scripts/lib/osm-rules.ts`: deben cambiar juntos. Los hallazgos de OSM entran con `status = 'pending'` (`20261212170000_lugares_pending.sql`) y se publican o descartan en `/admin/pendientes`; el cron mensual es `.github/workflows/sync-osm.yml`.

## Auditoría

### Astro en Cloudflare Workers
- Prerender: páginas legales y guías. Bajo demanda con `s-maxage=3600, stale-while-revalidate=86400`: mapa, fichas, ciudad × categoría, sitemaps. Purga por URL al publicar.
- Supabase vía `supabase-js` (HTTP/PostgREST), compatible con Workers sin APIs de Node. Hyperdrive si algún día hace falta SQL directo.
- Dos claves: `anon` para todo lo público (RLS) y `service_role` sólo en endpoints de servidor concretos.
- Supabase en región UE y plan Pro en producción (el gratuito se pausa).

### Mapa (MapLibre + OpenFreeMap)
- MapLibre sólo en cliente, con import dinámico: no bloquea el LCP de las fichas.
- GeoJSON compacto (`map_places_geojson()`), ~150 KB con Brotli para 10.000 puntos. Por encima de ~50.000 puntos: PMTiles en R2.
- Estilo Positron de OpenFreeMap; plan B autoalojado (Protomaps en R2) porque OpenFreeMap no tiene SLA.
- Atribución visible: © OpenStreetMap contributors · OpenFreeMap.

### Supabase y PostGIS
- `geography(Point, 4326)` + índices GiST (uno parcial sobre publicados).
- Búsqueda en Postgres: texto completo en español sin tildes + trigramas (`kagra` → «Ramen Kagura»).
- Roles en `profiles` (user/editor/admin) leídos por `is_staff()` / `is_admin()`.
- Auditoría por trigger y 301 automáticos al cambiar slugs.

### Datos y licencias

| Fuente | Licencia | Obligación |
| --- | --- | --- |
| OpenStreetMap | ODbL 1.0 | Atribución y *share-alike* de la base derivada (ofrecer volcado) |
| Overture Places | CDLA Permissive 2.0 / Apache 2.0 / CC0 según proveedor | Atribución recomendada |
| Wikidata | CC0 | Ninguna |
| Wikimedia Commons | Por imagen | Autor + licencia junto a la imagen |
| Edición propia | Propia | — |

- **Google Places bloqueado en la base**: no existe `google` como fuente, CHECK contra ids `ChIJ…` y contra URLs de `googleusercontent` / `maps.googleapis`. Tampoco se copia a mano desde Google Maps.
- Importaciones fuera del Worker (GitHub Actions / local). `locked_fields` protege las ediciones manuales.

### SEO programático
- URLs: `/sitio/[slug]`, `/[municipio]/[categoria]`, `/eventos/[slug]`, `/rutas/[slug]`.
- Ciudad × categoría sólo indexable con ≥ 3 lugares (`regions.place_count`).
- JSON-LD por tipo (`Restaurant`, `Store`, `Museum`…), `BreadcrumbList`, `Event`. Sin `aggregateRating` con reseñas propias.
- Lugar cerrado: página viva con aviso y `noindex`. Evento pasado: «finalizado», archivado a los 18 meses.

### Imágenes, Carto-chan y legal
- R2: se guarda la clave, no la URL; transformaciones `/cdn-cgi/image/…` en el front sólo con dominio propio (con r2.dev se sirve el original). Subida desde /admin (`POST /admin/api/fotos`) con el binding `IMAGES` (`import { env } from 'cloudflare:workers'`): sin claves S3 en el Worker. En dev, `remote: true` sube al bucket real tras `npx wrangler login`.
- Carto-chan: sin BD, mensajes versionados en el repo, carga en reposo, minimizable, respeta `prefers-reduced-motion`.
- Patrocinados identificables (LSSI art. 20). Analítica sin cookies. Email e IP hash de sugerencias borrados a los 90 días.

## Modelo de datos

Ver [`supabase/migrations/20261210000000_initial_schema.sql`](../supabase/migrations/20261210000000_initial_schema.sql) (v1.1): 21 tablas, 35 índices, 45 políticas RLS, RPC `map_places_geojson`, `places_in_bbox`, `places_nearby`, `search_places`, `upcoming_events`, `place_attribution`, y tareas `pg_cron`. Probado en PostgreSQL 16 + PostGIS 3.

## Plan por fases

1. **Fase 0 · Cimientos.** Repo, Astro + Tailwind, Workers con previews, Supabase UE con la migración, R2, CI.
2. **Fase 1 · Núcleo funcional (actual).** Mapa en `/` con filtros, clustering y ficha rápida; ficha SEO `/sitio/[slug]`; `/admin` para lugares y moderación; sugerencias con Turnstile; importación OSM de toda España; Carto-chan.
3. **Fase 2 · SEO programático.** Municipio × categoría, sitemaps, Overture, volcado ODbL.
4. **Fase 3 · Eventos.**
5. **Fase 4 · Rutas temáticas.**
6. **Fase 5 · Reseñas y patrocinio.**

Las tablas de eventos, rutas, reseñas y destacados con calendario existen desde la Fase 0; sus interfaces no se construyen hasta que el mapa funcione con datos.
