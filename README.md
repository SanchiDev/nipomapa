<div align="center">

<img src="public/favicon.svg" alt="" width="72" height="72" />

# NipoMapa

***«Un pedacito de Japón en cada rincón de España.»***

El mapa de la cultura japonesa en España: restaurantes, cafeterías de matcha, tiendas de manga y anime, dojos, jardines, centros culturales, embajada y consulados en un solo mapa interactivo.

### [🗾 nipomapa.es](https://nipomapa.es)

![Astro](https://img.shields.io/badge/Astro-SSR_en_edge-BC52EE?logo=astro&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers_%2B_R2-F38020?logo=cloudflare&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_%2B_PostGIS-3FCF8E?logo=supabase&logoColor=white)
![MapLibre](https://img.shields.io/badge/MapLibre_GL-OpenFreeMap-396CB2?logo=maplibre&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-estricto-3178C6?logo=typescript&logoColor=white)
![Licencia MIT](https://img.shields.io/badge/c%C3%B3digo-MIT-blue)

<a href="https://nipomapa.es"><img src="public/og-image.png" alt="NipoMapa: mapa interactivo de la cultura japonesa en España" width="820" /></a>

</div>

https://github.com/user-attachments/assets/e87d8f5e-fbc0-4293-8b88-203da8dc6207

---

## ¿Qué es NipoMapa?

NipoMapa es un directorio web y un mapa interactivo de referencia sobre la cultura japonesa en España. Reúne **más de 1.660 lugares** de toda la península, Baleares y Canarias, construidos a partir de datos abiertos y revisados a mano, y los presenta en una interfaz rápida, limpia y pensada primero para el móvil.

Le acompaña **Carto-chan**, una mascota guía de estilo anime que sugiere planes sin estorbar.

## Características clave

| | |
| --- | --- |
| 🗺️ **Mapa interactivo** | MapLibre GL con agrupación de pines (clustering), iconos por categoría y ficha rápida al tocar un lugar. |
| 🏷️ **Filtros por categorías y subcategorías** | Cinco ramas (Gastronomía, Tiendas y Ocio, Cultura y Tradición, Naturaleza e Instituciones) y una segunda fila contextual de subcategorías: ramen, sushi, matcha y dulces, manga, karaoke, artes marciales y dojos… |
| 🔎 **Búsqueda instantánea con tolerancia a tildes** | Busca en el navegador, sin esperar al servidor, por nombre, ciudad, provincia o categoría. «Japon», «japón» y «JAPÓN» encuentran lo mismo. |
| 📍 **«¿Qué hay cerca de mí?»** | Carto-chan usa la geolocalización del navegador para mostrar los lugares más próximos; con una ficha abierta, «¿Qué más hay cerca?» propone hasta 3 sitios a menos de 1,5 km para combinar un plan. |
| 📄 **Fichas SEO dedicadas** | Cada lugar tiene su página `/sitio/[slug]` renderizada en el servidor y cacheada en el edge, con meta tags, Open Graph, JSON-LD de schema.org, redirecciones 301 de slugs antiguos y `sitemap.xml`. |
| 🛠️ **Panel `/admin`** | Alta y edición de lugares, marca de verificado y destacado, subida de fotos a Cloudflare R2 y moderación de sugerencias. Los campos editados a mano quedan bloqueados frente a reimportaciones. |
| 📮 **Buzón comunitario `/sugerir`** | Cualquiera puede proponer un sitio sin crear cuenta. El formulario está protegido con Cloudflare Turnstile y las propuestas llegan como pendientes a la cola de moderación. |
| 🌗 **Tema claro y oscuro** | Estética japonesa minimalista con paleta de alto contraste; el tema oscuro se activa automáticamente según el sistema. |

## Stack y arquitectura

| Capa | Tecnología |
| --- | --- |
| Framework | **Astro** con renderizado en servidor (SSR) en el edge; páginas estáticas donde no hace falta servidor |
| Hosting | **Cloudflare Workers** con static assets (el adaptador actual de Astro ya no admite Cloudflare Pages) |
| Base de datos | **PostgreSQL + PostGIS** en **Supabase**, con Row Level Security y funciones RPC para el mapa y las búsquedas por proximidad |
| Imágenes | **Cloudflare R2**, escritura desde el Worker mediante binding (sin claves S3) |
| Mapa | **MapLibre GL JS** con estilos gratuitos de **OpenFreeMap**, cargado solo en el cliente |
| Estilos | **Tailwind CSS 4** |
| Lenguaje | **TypeScript estricto** (`astro/tsconfigs/strictest`), comprobado en CI con `astro check` |

Algunas decisiones de diseño:

- **El mapa pide un único GeoJSON compacto** (`/api/map.geojson`), generado por una función de PostGIS y cacheado en el edge; el filtrado y la búsqueda ocurren en el navegador.
- **El código de servidor usa solo APIs web** (`fetch`, `crypto.subtle`), 100 % compatible con el runtime de Workers y sin `nodejs_compat`.
- **Las sugerencias anónimas nunca escriben directamente en la base de datos**: pasan por un endpoint del Worker que valida Turnstile y guarda la IP solo como hash con sal.

📐 Arquitectura completa, modelo de datos y decisiones: [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).

## Flujo de datos e ingesta

NipoMapa usa **solo fuentes abiertas** y edición propia. **Nunca** se guardan datos de Google Places (el botón «Cómo llegar» es solo un enlace).

```
OpenStreetMap (Overpass) ──► scripts de importación (Node) ──► Supabase/PostGIS ──► /api/map.geojson ──► mapa
                                     │                                ▲
                       deduplicación + clasificación          /admin y /sugerir
```

- **`npm run import:osm`** consulta Overpass para toda España (restaurantes japoneses, ramen, sushi, takoyaki, tiendas de anime y manga, konbinis, dojos de judo, karate, aikido o kendo, jardines japoneses…), descarta falsos positivos (polideportivos con `sport=judo`, bazares con «Japón» en el nombre…), clasifica cada elemento en una subcategoría y deja los sitios nuevos **pendientes de revisión** en `/admin/pendientes`: nada se publica solo. Reglas en `scripts/lib/osm-rules.ts` (pruebas: `npm run test:osm`).
  - **Deduplicación:** primero por `osm_id` (`place_sources`); si no, busca un lugar en cualquier estado a **menos de 50 m** con un nombre equivalente: igual tras quitar tildes y palabras genéricas («Restaurante», «Bar», «Club»…), contenido en el otro (≥ 4 letras) o con similitud de trigramas ≥ 0,5. Si existe, solo le enlaza la fuente OSM, sin crear un duplicado.
  - **Sincronización mensual:** `.github/workflows/sync-osm.yml` lo ejecuta el día 1 de cada mes con `--solo-nuevos` (inserta pendientes, no toca lo ya importado) y se puede lanzar a mano desde *Actions* en modo simulación. Necesita los secretos `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`.
  - **Respeto a la edición manual:** al reimportar solo se actualizan los campos que no se han bloqueado desde `/admin`.
  - **Trazabilidad:** cada lugar guarda su procedencia y licencia en `place_sources`. Si la etiqueta OSM incluye el identificador de **Wikidata**, se conserva y se enlaza desde el JSON-LD de la ficha.
  - Admite `--dry-run` para revisar los cambios antes de escribir.
- **`npm run import:referencias`** da de alta o completa los espacios culturales de referencia curados a mano (`scripts/data/referencias-cultura.ts`), siempre con coordenadas sacadas de OpenStreetMap y marcados como verificados.
- **`/alta "Nombre, Ciudad"`** (Claude Code, `.claude/skills/alta/`): alta asistida de uno o varios sitios. Claude investiga en fuentes públicas y redacta la ficha; `npm run alta` valida que cada dato tenga su fuente, la sitúa en el portal oficial de CartoCiudad (IGN, CC BY 4.0) o en OSM, busca duplicados y la guarda **pendiente de revisión**. Sin `--guardar` solo simula.
- **`/descubrir "temática y ciudad"`** o **`/descubrir huecos`** (Claude Code, `.claude/skills/descubrir/`): busca sitios auténticos que falten en el mapa y propone un máximo de 5, con fuente propia, actividad reciente y los descartados a la vista. `npm run descubrir` calcula en qué provincias y categorías un sitio más abriría página en `/explorar` y cruza los nombres con todas las fichas, también pendientes, archivadas y cerradas. No escribe nada en la base de datos: lo elegido pasa por `/alta`. Los dos comandos necesitan `SUPABASE_SERVICE_ROLE_KEY` y se paran si falta, para no dar por nuevo un sitio pendiente o archivado.
- **Medios:** las fotos se suben desde la ficha de cada lugar en `/admin`. El Worker comprueba el tipo real del archivo, las guarda en R2, registra autor y licencia y permite elegir la portada o borrarlas.

Los datos de lugares proceden de © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright), publicados bajo licencia **ODbL**; la atribución es visible en el mapa y en las fichas.

## Desarrollo local

**Requisitos:** Node.js 22 o superior, un proyecto de Supabase (región UE) y una cuenta de Cloudflare.

```sh
# 1. Dependencias
npm install

# 2. Variables de entorno
cp .env.example .env   # rellena las claves; Turnstile trae claves de prueba

# 3. Base de datos: aplica las migraciones de supabase/migrations/
#    (con la CLI de Supabase: supabase db push)

# 4. Servidor de desarrollo
npm run dev
```

Para usar la subida de fotos en local hace falta `npx wrangler login`, porque el binding de R2 apunta al bucket remoto.

**Datos iniciales** (se ejecutan en Node, nunca en el Worker):

```sh
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run import:osm -- --dry-run   # revisar (sin claves: solo cuenta Overpass)
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run import:osm
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run import:referencias
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run import:municipios   # límites IGN: municipio de cada lugar
```

**Usuario administrador:** créalo en Supabase (*Authentication → Users*) y asígnale el rol desde el editor SQL:

```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'TU_EMAIL');
```

### Despliegue

Las variables `PUBLIC_*` se incrustan al compilar a partir de `.env`; los secretos se guardan en el Worker:

```sh
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put IP_HASH_SALT

npm run deploy   # = npm run build && wrangler deploy
```

### Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo de Astro |
| `npm run build` | Compila y verifica el resultado |
| `npm run check` | Comprobación de tipos (`astro check`), debe quedar a 0 |
| `npm run deploy` | Compila y despliega en Cloudflare Workers |
| `npm run import:osm` | Importa y deduplica lugares desde OpenStreetMap (nuevos como pendientes) |
| `npm run alta -- ficha.json` | Valida y simula un alta (con `--guardar`, la deja pendiente); con `--buscar "Nombre, Ciudad"`, mira si ya existe |
| `npm run descubrir -- --huecos` | Provincias y categorías a un sitio de tener página en `/explorar`; con `--zona "Navarra"`, lo que ya hay allí; con `--cruzar "Nombre, Ciudad"`, si ya existe. Solo lee |
| `npm run test:alta` | Pruebas del alta asistida y de los huecos |
| `npm run import:municipios` | Carga comunidades, provincias y municipios (IGN) en `regions` y asigna el municipio de cada lugar |
| `npm run test:osm` | Pruebas de las reglas de importación y deduplicación |
| `npm run import:referencias` | Da de alta los espacios culturales de referencia |

## Licencia

| Qué | Licencia |
| --- | --- |
| **Código fuente** | Open source bajo **[MIT](LICENSE)** |
| **Ilustraciones de Carto-chan** (`brand/carto-chan/`, `public/carto-chan/`) | © Álvaro (SanchiDev). **Todos los derechos reservados** (*All rights reserved*) |
| **Marca NipoMapa** (nombre, lema, sello 図, favicons y `og-image.png`) | © Álvaro (SanchiDev). **Todos los derechos reservados** (*All rights reserved*) |
| **Datos de lugares** | © colaboradores de OpenStreetMap, bajo [ODbL](https://www.openstreetmap.org/copyright) |
| **Límites municipales** | © Instituto Geográfico Nacional (Equipamiento Geográfico de Referencia Nacional), [CC BY 4.0](https://www.ign.es), vía [es-atlas](https://github.com/martgnz/es-atlas) |

La licencia MIT cubre **solo el código**. Las ilustraciones de Carto-chan y la marca NipoMapa no se pueden reutilizar, modificar ni redistribuir sin permiso por escrito: si haces un fork, sustitúyelas por las tuyas. Detalle en [`NOTICE`](NOTICE).

### Licencia de los datos

Lugares: © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright) ([ODbL](https://opendatacommons.org/licenses/odbl/)), Wikidata (CC0) y edición propia de NipoMapa. Cartografía base: [OpenFreeMap](https://openfreemap.org) y OpenMapTiles.
