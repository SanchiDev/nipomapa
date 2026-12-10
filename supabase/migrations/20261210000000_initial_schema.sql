-- =============================================================================
-- NipoMapa · schema.sql · v1.1 (2026-12-10)
-- v1.1: sólo español, is_verified, featured_type, reseñas moderadas, URL /sitio/[slug],
--       sin cuentas públicas (sólo admin/editores inician sesión).
-- Supabase (PostgreSQL 15+ / 17) + PostGIS
--
-- Orden: extensiones → tipos → utilidades → tablas → índices → triggers →
--        RLS → funciones RPC → tareas programadas (pg_cron) → datos semilla.
--
-- Convenciones
--   · Coordenadas siempre en WGS84 (SRID 4326), tipo geography para distancias
--     reales en metros.
--   · Toda tabla pública tiene RLS activado. El rol service_role (Workers de
--     importación y endpoints de servidor) salta RLS; anon y authenticated no.
--   · Funciones SECURITY DEFINER con search_path = '' y nombres cualificados.
--   · Prohibido almacenar datos de Google Places: no existe 'google' en
--     data_source y hay CHECKs que rechazan identificadores y URLs de Google.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Extensiones
-- -----------------------------------------------------------------------------
create schema if not exists extensions;
create extension if not exists postgis    with schema extensions;
create extension if not exists pg_trgm    with schema extensions;
create extension if not exists unaccent   with schema extensions;
create extension if not exists btree_gist with schema extensions;
-- pg_cron se crea al final (sección 9) porque vive en su propio esquema.

-- -----------------------------------------------------------------------------
-- 1. Tipos enumerados
--    Se usan enums sólo para estados de flujo estables. Las taxonomías que
--    crecerán (categorías, etiquetas, tipos de evento) son tablas.
-- -----------------------------------------------------------------------------
create type public.user_role         as enum ('user', 'editor', 'admin');
create type public.publish_status    as enum ('draft', 'published', 'archived');
create type public.place_operational as enum ('open', 'temporarily_closed', 'permanently_closed');
create type public.data_source       as enum ('osm', 'overture', 'wikidata', 'manual', 'user_suggestion');
create type public.region_level      as enum ('comunidad', 'provincia', 'municipio');
create type public.event_status      as enum ('draft', 'published', 'cancelled', 'postponed', 'archived');
create type public.suggestion_kind   as enum ('new_place', 'edit_place', 'report_closed', 'new_event', 'edit_event', 'other');
create type public.suggestion_status as enum ('pending', 'in_review', 'accepted', 'rejected', 'spam');
create type public.import_status     as enum ('new', 'matched', 'merged', 'ignored');
create type public.route_mode        as enum ('walk', 'bike', 'transit', 'car', 'mixed');
create type public.featured_type     as enum ('editorial', 'sponsored');
create type public.review_status     as enum ('pending', 'published', 'rejected', 'spam');

-- -----------------------------------------------------------------------------
-- 2. Utilidades
-- -----------------------------------------------------------------------------

-- unaccent() es STABLE; para índices y columnas generadas hace falta IMMUTABLE.
create or replace function public.immutable_unaccent(text)
returns text
language sql immutable parallel safe strict
set search_path = ''
as $$ select extensions.unaccent('extensions.unaccent'::regdictionary, $1) $$;

-- Normaliza texto para búsqueda difusa: minúsculas y sin tildes.
create or replace function public.normalize_text(text)
returns text
language sql immutable parallel safe strict
set search_path = ''
as $$ select lower(public.immutable_unaccent($1)) $$;

-- Slugs: minúsculas, ascii, guiones. Se valida con CHECK en cada tabla.
create or replace function public.is_valid_slug(text)
returns boolean
language sql immutable parallel safe strict
set search_path = ''
as $$ select $1 ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and length($1) between 2 and 120 $$;

-- Guardia anti-Google para URLs de imágenes/fuentes.
create or replace function public.is_forbidden_google_url(text)
returns boolean
language sql immutable parallel safe strict
set search_path = ''
as $$
  select $1 ~* '(maps\.googleapis\.com|googleusercontent\.com|maps\.gstatic\.com|places\.googleapis\.com|google\.[a-z.]+/maps)'
$$;

-- -----------------------------------------------------------------------------
-- 3. Tablas
-- -----------------------------------------------------------------------------

-- 3.1 Perfiles (1:1 con auth.users) -------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text check (char_length(display_name) <= 60),
  avatar_r2_key text,
  role          public.user_role not null default 'user',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
comment on table public.profiles is 'Perfil público mínimo. El rol sólo lo cambia un admin (privilegios por columna).';

-- 3.2 Regiones administrativas (INE) ------------------------------------------
create table public.regions (
  id          integer generated always as identity primary key,
  level       public.region_level not null,
  parent_id   integer references public.regions (id) on delete restrict,
  ine_code    text not null unique,            -- CCAA '13', provincia '28', municipio '28079'
  name        text not null,
  name_alt    text[] not null default '{}',     -- denominaciones cooficiales
  slug        text not null check (public.is_valid_slug(slug)),
  geom        extensions.geometry(MultiPolygon, 4326),   -- opcional (IGN/OSM, simplificado)
  centroid    extensions.geography(Point, 4326),
  bbox        extensions.box2d,
  place_count integer not null default 0,       -- desnormalizado para SEO (páginas vacías = noindex)
  unique (level, slug),
  check ((level = 'comunidad') = (parent_id is null))
);
comment on table public.regions is 'Jerarquía comunidad → provincia → municipio. Base de las páginas SEO /[municipio]/[categoria].';

-- 3.3 Categorías jerárquicas --------------------------------------------------
create table public.categories (
  id          smallint generated always as identity primary key,
  parent_id   smallint references public.categories (id) on delete restrict,
  slug        text not null unique check (public.is_valid_slug(slug)),
  name_es     text not null,
  name_ja     text,
  description text,
  icon        text,                          -- nombre del sprite en el estilo MapLibre
  color       text check (color ~ '^#[0-9a-fA-F]{6}$'),
  osm_match   jsonb not null default '[]'::jsonb,  -- reglas de mapeo de etiquetas OSM, p.ej. [{"amenity":"restaurant","cuisine":"japanese"}]
  sort_order  smallint not null default 0,
  is_active   boolean not null default true
);

-- 3.4 Etiquetas transversales (ramen, vegano, halal, matcha, TCG...) ------------
create table public.tags (
  id      smallint generated always as identity primary key,
  slug    text not null unique check (public.is_valid_slug(slug)),
  kind    text not null check (kind in ('cocina', 'dieta', 'producto', 'servicio', 'ambiente', 'otro')),
  name_es text not null,
  name_ja text
);

-- 3.5 Media (imágenes en R2) ----------------------------------------------------
--     Se guarda la clave del objeto, no la URL: el dominio y las
--     transformaciones (/cdn-cgi/image/...) se resuelven en el front.
create table public.media (
  id          uuid primary key default gen_random_uuid(),
  r2_key      text not null unique check (r2_key !~ '^https?://'),
  width       integer check (width > 0),
  height      integer check (height > 0),
  lqip        text,                                -- placeholder base64/blurhash
  alt_es      text not null,
  author      text,
  license     text not null,                       -- 'propia', 'CC-BY-SA-4.0', 'CC0-1.0', 'cedida'
  source_url  text check (source_url is null or not public.is_forbidden_google_url(source_url)),
  is_public   boolean not null default false,
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
comment on column public.media.license is 'Licencia de la imagen. Las de Wikimedia Commons exigen autor + licencia visibles.';

-- 3.6 Lugares -----------------------------------------------------------------
create table public.places (
  id                  uuid primary key default gen_random_uuid(),
  slug                text not null unique check (public.is_valid_slug(slug)),
  name                text not null check (char_length(name) between 1 and 160),
  name_ja             text,
  name_alt            text[] not null default '{}',
  summary_es          text check (char_length(summary_es) <= 300),  -- meta description
  description_es      text,                                         -- markdown editorial
  primary_category_id smallint not null references public.categories (id) on delete restrict,
  status              public.publish_status not null default 'draft',
  operational_status  public.place_operational not null default 'open',
  location            extensions.geography(Point, 4326) not null,
  municipality_id     integer references public.regions (id) on delete set null,
  address_street      text,
  address_postcode    text check (address_postcode ~ '^[0-5][0-9]{4}$'),
  phone               text,
  website             text check (website is null or website ~* '^https?://'),
  email               text,
  social              jsonb not null default '{}'::jsonb,           -- {"instagram":"..","x":".."}
  opening_hours       text,                                         -- sintaxis OSM opening_hours
  price_level         smallint check (price_level between 1 and 4),
  wikidata_qid        text check (wikidata_qid ~ '^Q[0-9]+$'),
  cover_media_id      uuid references public.media (id) on delete set null,
  locked_fields       text[] not null default '{}',                 -- campos editados a mano: la importación no los pisa
  is_verified         boolean not null default false,               -- curado editorial: verificado a mano
  verified_at         timestamptz,                                  -- última verificación humana
  featured_type       public.featured_type,                         -- null = normal; destacado permanente simple
  rating_avg          numeric(2,1) check (rating_avg between 1 and 5),  -- caché de reseñas publicadas
  rating_count        integer not null default 0,
  published_at        timestamptz,
  closed_at           timestamptz,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  search_vector       tsvector generated always as (
      setweight(to_tsvector('spanish', public.immutable_unaccent(coalesce(name, ''))), 'A')
   || setweight(to_tsvector('simple',  coalesce(name_ja, '')), 'A')
   || setweight(to_tsvector('spanish', public.immutable_unaccent(coalesce(summary_es, ''))), 'B')
   || setweight(to_tsvector('spanish', public.immutable_unaccent(coalesce(description_es, ''))), 'C')
  ) stored,
  check (status <> 'published' or published_at is not null),
  check (operational_status <> 'permanently_closed' or closed_at is not null),
  check (not is_verified or verified_at is not null)
);
comment on column public.places.featured_type is 'Destacado sin calendario (editorial hoy, patrocinado en el futuro). Para campañas con fechas usar featured_placements.';
comment on column public.places.locked_fields is 'Nombres de columnas protegidas frente a reimportaciones (OSM/Overture).';

create table public.place_categories (
  place_id    uuid     not null references public.places (id) on delete cascade,
  category_id smallint not null references public.categories (id) on delete cascade,
  primary key (place_id, category_id)
);

create table public.place_tags (
  place_id uuid     not null references public.places (id) on delete cascade,
  tag_id   smallint not null references public.tags (id) on delete cascade,
  primary key (place_id, tag_id)
);

create table public.place_media (
  place_id   uuid     not null references public.places (id) on delete cascade,
  media_id   uuid     not null references public.media (id) on delete cascade,
  sort_order smallint not null default 0,
  primary key (place_id, media_id)
);

-- 3.7 Procedencia y licencias por fuente --------------------------------------
create table public.place_sources (
  id           bigint generated always as identity primary key,
  place_id     uuid not null references public.places (id) on delete cascade,
  source       public.data_source not null,
  external_id  text not null,                  -- 'node/123', 'way/45', gers id de Overture, 'Q123'
  license      text not null,                  -- 'ODbL-1.0', 'CDLA-Permissive-2.0', 'Apache-2.0', 'CC0-1.0', 'propia'
  attribution  text not null,                  -- texto exacto a mostrar
  source_url   text,
  fields       text[] not null default '{}',   -- qué campos aporta esta fuente
  raw          jsonb,                          -- etiquetas originales (para diff en reimportación)
  fetched_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (source, external_id),
  check (external_id !~ '^ChIJ'),             -- formato de place_id de Google
  check (source_url is null or not public.is_forbidden_google_url(source_url)),
  check (source <> 'osm'      or license = 'ODbL-1.0'),
  check (source <> 'wikidata' or license = 'CC0-1.0')
);
comment on table public.place_sources is 'Una fila por registro externo vinculado. Alimenta la atribución visible y el cumplimiento ODbL.';

-- 3.8 Staging de importación (sólo service_role / staff) ----------------------
create table public.import_candidates (
  id               bigint generated always as identity primary key,
  batch_id         text not null,              -- p.ej. 'osm-2026-12-10'
  source           public.data_source not null check (source in ('osm', 'overture', 'wikidata')),
  external_id      text not null check (external_id !~ '^ChIJ'),
  name             text,
  location         extensions.geography(Point, 4326) not null,
  suggested_category_id smallint references public.categories (id) on delete set null,
  tags             jsonb not null default '{}'::jsonb,
  matched_place_id uuid references public.places (id) on delete set null,
  match_score      real check (match_score between 0 and 1),
  status           public.import_status not null default 'new',
  fetched_at       timestamptz not null default now(),
  unique (source, external_id)
);

-- 3.9 Eventos -----------------------------------------------------------------
create table public.event_types (
  id      smallint generated always as identity primary key,
  slug    text not null unique check (public.is_valid_slug(slug)),
  name_es text not null
);

-- Serie = evento recurrente con URL estable (p.ej. "Japan Weekend Madrid").
create table public.event_series (
  id             uuid primary key default gen_random_uuid(),
  slug           text not null unique check (public.is_valid_slug(slug)),
  name           text not null,
  summary_es     text,
  website        text,
  organizer      text,
  cover_media_id uuid references public.media (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table public.events (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique check (public.is_valid_slug(slug)),
  series_id       uuid references public.event_series (id) on delete set null,
  event_type_id   smallint not null references public.event_types (id) on delete restrict,
  title           text not null,
  summary_es      text check (char_length(summary_es) <= 300),
  description_es  text,
  status          public.event_status not null default 'draft',
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  all_day         boolean not null default false,
  timezone        text not null default 'Europe/Madrid',
  period          tstzrange generated always as (tstzrange(starts_at, ends_at, '[]')) stored,
  place_id        uuid references public.places (id) on delete set null,   -- si ocurre en un lugar del directorio
  venue_name      text,
  location        extensions.geography(Point, 4326),
  municipality_id integer references public.regions (id) on delete set null,
  is_online       boolean not null default false,
  is_free         boolean,
  price_text      text,
  website         text,
  ticket_url      text,
  organizer       text,
  cover_media_id  uuid references public.media (id) on delete set null,
  published_at    timestamptz,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  search_vector   tsvector generated always as (
      setweight(to_tsvector('spanish', public.immutable_unaccent(coalesce(title, ''))), 'A')
   || setweight(to_tsvector('spanish', public.immutable_unaccent(coalesce(summary_es, ''))), 'B')
  ) stored,
  check (ends_at >= starts_at),
  check (ends_at - starts_at <= interval '120 days'),
  check (is_online or place_id is not null or location is not null),
  check (status not in ('published', 'cancelled', 'postponed') or published_at is not null)
);
comment on column public.events.ends_at is 'Caducidad: un evento con ends_at < now() pasa a "finalizado" (la página sigue viva para SEO) y pg_cron lo archiva a los 18 meses.';

-- 3.10 Rutas temáticas --------------------------------------------------------
create table public.routes (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique check (public.is_valid_slug(slug)),
  title            text not null,
  summary_es       text check (char_length(summary_es) <= 300),
  body_es          text,
  region_id        integer references public.regions (id) on delete set null,
  mode             public.route_mode not null default 'walk',
  duration_minutes integer check (duration_minutes > 0),
  distance_m       integer check (distance_m > 0),
  path             extensions.geography(LineString, 4326),  -- trazado opcional precalculado
  cover_media_id   uuid references public.media (id) on delete set null,
  status           public.publish_status not null default 'draft',
  published_at     timestamptz,
  created_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (status <> 'published' or published_at is not null)
);

create table public.route_stops (
  route_id        uuid     not null references public.routes (id) on delete cascade,
  position        smallint not null check (position >= 1),
  place_id        uuid references public.places (id) on delete restrict,
  custom_name     text,
  custom_location extensions.geography(Point, 4326),
  note_es         text,
  stay_minutes    smallint check (stay_minutes > 0),
  primary key (route_id, position),
  check (place_id is not null or (custom_name is not null and custom_location is not null))
);

-- 3.11 Destacados (editoriales o patrocinados) --------------------------------
create table public.featured_placements (
  id           uuid primary key default gen_random_uuid(),
  place_id     uuid references public.places (id) on delete cascade,
  event_id     uuid references public.events (id) on delete cascade,
  route_id     uuid references public.routes (id) on delete cascade,
  slot         text not null check (slot in ('home_hero', 'home_grid', 'map_pin', 'category_top', 'region_top', 'newsletter')),
  region_id    integer  references public.regions (id) on delete cascade,
  category_id  smallint references public.categories (id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  active_period tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  priority     smallint not null default 0,
  featured_type public.featured_type not null default 'editorial',
  sponsor_name text,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  check (num_nonnulls(place_id, event_id, route_id) = 1),
  check (ends_at > starts_at),
  check (featured_type <> 'sponsored' or sponsor_name is not null),
  -- Un mismo lugar no puede ocupar dos veces el mismo hueco a la vez.
  exclude using gist (
    place_id with =, slot with =, coalesce(region_id, 0) with =, coalesce(category_id, 0::smallint) with =, active_period with &&
  ) where (place_id is not null)
);
comment on column public.featured_placements.featured_type is 'Obligatorio marcar "Patrocinado" en la UI (LSSI art. 20: la publicidad debe ser identificable).';

-- 3.12 Sugerencias de usuarios ------------------------------------------------
create table public.suggestions (
  id            uuid primary key default gen_random_uuid(),
  kind          public.suggestion_kind not null,
  status        public.suggestion_status not null default 'pending',
  place_id      uuid references public.places (id) on delete set null,
  event_id      uuid references public.events (id) on delete set null,
  payload       jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 16384),
  message       text check (char_length(message) <= 2000),
  submitted_by  uuid references public.profiles (id) on delete set null,
  contact_email text check (contact_email is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  ip_hash       text,                     -- sha256(ip + sal rotatoria), sólo para rate limiting
  reviewed_by   uuid references public.profiles (id) on delete set null,
  reviewed_at   timestamptz,
  review_note   text,
  created_at    timestamptz not null default now(),
  check (kind not in ('edit_place', 'report_closed') or place_id is not null),
  check (kind <> 'edit_event' or event_id is not null),
  check ((status in ('pending', 'in_review')) = (reviewed_at is null))
);
comment on column public.suggestions.contact_email is 'Dato personal (RGPD): se borra a los 90 días por pg_cron.';

-- 3.13 Reseñas (futuro; sin cuenta, moderadas como las sugerencias) ----------
--     Entran por el endpoint del Worker (Turnstile + service_role) en 'pending'.
create table public.reviews (
  id            uuid primary key default gen_random_uuid(),
  place_id      uuid not null references public.places (id) on delete cascade,
  status        public.review_status not null default 'pending',
  rating        smallint not null check (rating between 1 and 5),
  body          text check (char_length(body) between 20 and 3000),
  author_name   text not null check (char_length(author_name) between 2 and 60),
  visited_on    date,
  contact_email text check (contact_email is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  ip_hash       text,
  reviewed_by   uuid references public.profiles (id) on delete set null,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),
  check ((status = 'pending') = (reviewed_at is null))
);
comment on table public.reviews is 'No usar aggregateRating en JSON-LD de LocalBusiness con reseñas propias (Google lo considera self-serving y no muestra estrellas).';

-- 3.14 Redirecciones 301 (cambios de slug) ------------------------------------
create table public.slug_redirects (
  old_path   text primary key check (old_path ~ '^/'),
  new_path   text not null check (new_path ~ '^/' and new_path <> old_path),
  created_at timestamptz not null default now()
);

-- 3.15 Auditoría --------------------------------------------------------------
create table public.audit_log (
  id         bigint generated always as identity primary key,
  table_name text not null,
  row_id     text not null,
  action     text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  actor      uuid,
  changes    jsonb not null,   -- UPDATE: {"col":[antes, después]}; INSERT/DELETE: fila completa
  at         timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 4. Índices
-- -----------------------------------------------------------------------------
-- Geoespaciales
create index places_location_gix           on public.places using gist (location);
create index places_location_published_gix on public.places using gist (location) where status = 'published';
create index events_location_gix           on public.events using gist (location) where location is not null;
create index events_period_gix             on public.events using gist (period);
create index regions_geom_gix              on public.regions using gist (geom);
create index import_candidates_location_gix on public.import_candidates using gist (location);
create index route_stops_custom_location_gix on public.route_stops using gist (custom_location) where custom_location is not null;
create index featured_active_period_gix    on public.featured_placements using gist (active_period);

-- Búsqueda textual
create index places_search_gin   on public.places using gin (search_vector);
create index places_name_trgm    on public.places using gin (public.normalize_text(name) extensions.gin_trgm_ops);
create index events_search_gin   on public.events using gin (search_vector);
create index regions_name_trgm   on public.regions using gin (public.normalize_text(name) extensions.gin_trgm_ops);

-- Filtros y claves foráneas
create index places_category_status_idx on public.places (primary_category_id, status);
create index places_municipality_idx    on public.places (municipality_id) where status = 'published';
create index places_updated_idx         on public.places (updated_at desc);     -- sitemaps / lastmod
create index places_wikidata_idx        on public.places (wikidata_qid) where wikidata_qid is not null;
create index place_categories_cat_idx   on public.place_categories (category_id);
create index place_tags_tag_idx         on public.place_tags (tag_id);
create index place_sources_place_idx    on public.place_sources (place_id);
create index regions_parent_idx         on public.regions (parent_id);
create index events_upcoming_idx        on public.events (ends_at) where status = 'published';
create index events_series_idx          on public.events (series_id);
create index events_place_idx           on public.events (place_id);
create index events_municipality_idx    on public.events (municipality_id);
create index route_stops_place_idx      on public.route_stops (place_id);
create index featured_slot_idx          on public.featured_placements (slot, ends_at);
create index suggestions_queue_idx      on public.suggestions (status, created_at) where status in ('pending', 'in_review');
create index suggestions_submitter_idx  on public.suggestions (submitted_by);
create index suggestions_ip_idx         on public.suggestions (ip_hash, created_at) where ip_hash is not null;
create index import_candidates_status_idx on public.import_candidates (status, batch_id);
create index audit_log_row_idx          on public.audit_log (table_name, row_id, at desc);
create index reviews_place_idx          on public.reviews (place_id, created_at desc) where status = 'published';
create index reviews_queue_idx          on public.reviews (created_at) where status = 'pending';
create index places_featured_idx        on public.places (featured_type) where featured_type is not null and status = 'published';
create index places_verified_idx        on public.places (primary_category_id) where is_verified and status = 'published';

-- -----------------------------------------------------------------------------
-- 5. Funciones de rol (usadas por RLS)
--    STABLE + SECURITY DEFINER; en políticas se invocan como (select ...) para
--    que Postgres las evalúe una sola vez por consulta (initPlan).
-- -----------------------------------------------------------------------------
create or replace function public.current_user_role()
returns public.user_role
language sql stable security definer
set search_path = ''
as $$
  select coalesce(
    (select p.role from public.profiles p where p.id = (select auth.uid())),
    'user'::public.user_role)
$$;

create or replace function public.is_staff()
returns boolean
language sql stable security definer
set search_path = ''
as $$ select public.current_user_role() in ('editor', 'admin') $$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$ select public.current_user_role() = 'admin' $$;

revoke execute on function public.current_user_role() from public, anon;
grant  execute on function public.current_user_role(), public.is_staff(), public.is_admin() to authenticated, anon;

-- -----------------------------------------------------------------------------
-- 6. Triggers
-- -----------------------------------------------------------------------------
create or replace function public.tg_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger set_updated_at before update on public.profiles     for each row execute function public.tg_set_updated_at();
create trigger set_updated_at before update on public.places       for each row execute function public.tg_set_updated_at();
create trigger set_updated_at before update on public.events       for each row execute function public.tg_set_updated_at();
create trigger set_updated_at before update on public.event_series for each row execute function public.tg_set_updated_at();
create trigger set_updated_at before update on public.routes       for each row execute function public.tg_set_updated_at();

-- Fechas de publicación automáticas.
create or replace function public.tg_set_published_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status::text in ('published', 'cancelled', 'postponed') and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end $$;

create trigger set_published_at before insert or update of status on public.places for each row execute function public.tg_set_published_at();
create trigger set_published_at before insert or update of status on public.events for each row execute function public.tg_set_published_at();
create trigger set_published_at before insert or update of status on public.routes for each row execute function public.tg_set_published_at();

create or replace function public.tg_set_closed_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.operational_status = 'permanently_closed' and new.closed_at is null then
    new.closed_at := now();
  elsif new.operational_status <> 'permanently_closed' then
    new.closed_at := null;
  end if;
  return new;
end $$;

create trigger set_closed_at before insert or update of operational_status on public.places
  for each row execute function public.tg_set_closed_at();

create or replace function public.tg_set_verified_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_verified and (tg_op = 'INSERT' or not old.is_verified) then
    new.verified_at := coalesce(new.verified_at, now());
  end if;
  return new;
end $$;

create trigger set_verified_at before insert or update of is_verified on public.places
  for each row execute function public.tg_set_verified_at();

-- Caché de valoración en places al moderar reseñas.
create or replace function public.tg_refresh_place_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place uuid := coalesce(new.place_id, old.place_id);
begin
  update public.places p
     set rating_avg = s.avg, rating_count = s.n
    from (select round(avg(r.rating)::numeric, 1) as avg, count(*)::int as n
            from public.reviews r
           where r.place_id = v_place and r.status = 'published') s
   where p.id = v_place;
  return null;
end $$;

create trigger refresh_place_rating after insert or update of status, rating or delete on public.reviews
  for each row execute function public.tg_refresh_place_rating();

-- Municipio automático a partir de la geometría (si regions.geom está cargado).
create or replace function public.tg_assign_municipality()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.location is not null and (tg_op = 'INSERT' or new.location is distinct from old.location or new.municipality_id is null) then
    select r.id into new.municipality_id
    from public.regions r
    where r.level = 'municipio'
      and r.geom is not null
      and extensions.st_intersects(r.geom, new.location::extensions.geometry)
    limit 1;
    -- si no hay polígonos cargados se respeta el valor manual
    if new.municipality_id is null and tg_op = 'UPDATE' then
      new.municipality_id := old.municipality_id;
    end if;
  end if;
  return new;
end $$;

create trigger assign_municipality before insert or update of location, municipality_id on public.places
  for each row execute function public.tg_assign_municipality();
create trigger assign_municipality before insert or update of location, municipality_id on public.events
  for each row execute function public.tg_assign_municipality();

-- Al cambiar un slug publicado se crea la redirección 301.
create or replace function public.tg_slug_redirect()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text := case tg_table_name
                     when 'places' then '/sitio/'
                     when 'events' then '/eventos/'
                     when 'routes' then '/rutas/'
                   end;
begin
  if new.slug is distinct from old.slug and old.published_at is not null then
    insert into public.slug_redirects (old_path, new_path)
    values (v_prefix || old.slug, v_prefix || new.slug)
    on conflict (old_path) do update set new_path = excluded.new_path, created_at = now();
    -- evitar cadenas A→B→C: todo lo que apuntaba a A apunta ahora a C
    update public.slug_redirects set new_path = v_prefix || new.slug
    where new_path = v_prefix || old.slug;
    delete from public.slug_redirects where old_path = v_prefix || new.slug;
  end if;
  return new;
end $$;

create trigger slug_redirect after update of slug on public.places for each row execute function public.tg_slug_redirect();
create trigger slug_redirect after update of slug on public.events for each row execute function public.tg_slug_redirect();
create trigger slug_redirect after update of slug on public.routes for each row execute function public.tg_slug_redirect();

-- Contador de lugares por región (para noindex de páginas vacías).
create or replace function public.refresh_region_counts()
returns void
language sql
security definer
set search_path = ''
as $$
  with counts as (
    select r.id, count(p.id)::int as n
    from public.regions r
    left join public.regions m on m.id = r.id or m.parent_id = r.id
                               or m.parent_id in (select c.id from public.regions c where c.parent_id = r.id)
    left join public.places p on p.municipality_id = m.id and m.level = 'municipio' and p.status = 'published'
    group by r.id
  )
  update public.regions r set place_count = c.n
  from counts c where c.id = r.id and r.place_count is distinct from c.n;
$$;
revoke execute on function public.refresh_region_counts() from public, anon, authenticated;

-- Auditoría genérica con diff por columna.
create or replace function public.tg_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old  jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new  jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_diff jsonb;
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(n.key, jsonb_build_array(v_old -> n.key, n.value)), '{}'::jsonb)
      into v_diff
    from jsonb_each(v_new) n
    where n.key not in ('updated_at', 'search_vector', 'period', 'active_period')
      and (v_old -> n.key) is distinct from n.value;
    if v_diff = '{}'::jsonb then
      return new;
    end if;
  else
    v_diff := coalesce(v_new, v_old) - 'search_vector';
  end if;

  insert into public.audit_log (table_name, row_id, action, actor, changes)
  values (tg_table_name, coalesce(v_new ->> 'id', v_old ->> 'id'), tg_op, auth.uid(), v_diff);

  return coalesce(new, old);
end $$;

create trigger audit after insert or update or delete on public.places              for each row execute function public.tg_audit();
create trigger audit after insert or update or delete on public.events              for each row execute function public.tg_audit();
create trigger audit after insert or update or delete on public.routes              for each row execute function public.tg_audit();
create trigger audit after insert or update or delete on public.featured_placements for each row execute function public.tg_audit();
create trigger audit after update                     on public.suggestions         for each row execute function public.tg_audit();
create trigger audit after update or delete           on public.reviews             for each row execute function public.tg_audit();

-- Perfil automático al registrarse.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)), 60))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 7. Row Level Security
-- -----------------------------------------------------------------------------
alter table public.profiles            enable row level security;
alter table public.regions             enable row level security;
alter table public.categories          enable row level security;
alter table public.tags                enable row level security;
alter table public.media               enable row level security;
alter table public.places              enable row level security;
alter table public.place_categories    enable row level security;
alter table public.place_tags          enable row level security;
alter table public.place_media         enable row level security;
alter table public.place_sources       enable row level security;
alter table public.import_candidates   enable row level security;
alter table public.event_types         enable row level security;
alter table public.event_series        enable row level security;
alter table public.events              enable row level security;
alter table public.routes              enable row level security;
alter table public.route_stops         enable row level security;
alter table public.featured_placements enable row level security;
alter table public.suggestions         enable row level security;
alter table public.reviews             enable row level security;
alter table public.slug_redirects      enable row level security;
alter table public.audit_log           enable row level security;

-- Visibilidad pública de un lugar (reutilizada por tablas hijas).
create or replace function public.place_is_public(p_place_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$ select exists (select 1 from public.places p where p.id = p_place_id and p.status = 'published') $$;
grant execute on function public.place_is_public(uuid) to anon, authenticated;

-- 7.1 Perfiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_staff()));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy profiles_admin_all on public.profiles for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
-- El usuario sólo puede tocar estas columnas; role queda para el admin.
revoke update on public.profiles from authenticated;
grant  update (display_name, avatar_r2_key) on public.profiles to authenticated;
-- Los admins cambian roles mediante una RPC (ver set_user_role) o service_role.

-- 7.2 Catálogos de lectura pública, escritura staff
create policy regions_read      on public.regions      for select to anon, authenticated using (true);
create policy regions_write     on public.regions      for all    to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy categories_read   on public.categories   for select to anon, authenticated using (is_active or (select public.is_staff()));
create policy categories_write  on public.categories   for all    to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy tags_read         on public.tags         for select to anon, authenticated using (true);
create policy tags_write        on public.tags         for all    to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy event_types_read  on public.event_types  for select to anon, authenticated using (true);
create policy event_types_write on public.event_types  for all    to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy event_series_read on public.event_series for select to anon, authenticated using (true);
create policy event_series_write on public.event_series for all   to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));
create policy slug_redirects_read on public.slug_redirects for select to anon, authenticated using (true);

-- 7.3 Media
create policy media_read  on public.media for select to anon, authenticated using (is_public or (select public.is_staff()));
create policy media_write on public.media for all    to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

-- 7.4 Lugares y tablas hijas
create policy places_read on public.places for select to anon, authenticated
  using (status = 'published' or (select public.is_staff()));
create policy places_insert on public.places for insert to authenticated
  with check ((select public.is_staff()));
create policy places_update on public.places for update to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy places_delete on public.places for delete to authenticated
  using ((select public.is_admin()));

create policy place_categories_read  on public.place_categories for select to anon, authenticated
  using ((select public.is_staff()) or public.place_is_public(place_id));
create policy place_categories_write on public.place_categories for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy place_tags_read  on public.place_tags for select to anon, authenticated
  using ((select public.is_staff()) or public.place_is_public(place_id));
create policy place_tags_write on public.place_tags for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy place_media_read  on public.place_media for select to anon, authenticated
  using ((select public.is_staff()) or public.place_is_public(place_id));
create policy place_media_write on public.place_media for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

-- Fuentes: la atribución es pública; el JSON bruto no.
create policy place_sources_read  on public.place_sources for select to anon, authenticated
  using ((select public.is_staff()) or public.place_is_public(place_id));
create policy place_sources_write on public.place_sources for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
revoke select on public.place_sources from anon;
grant  select (id, place_id, source, external_id, license, attribution, source_url, fields, last_seen_at)
  on public.place_sources to anon;

-- Staging: sólo staff (la importación escribe con service_role).
create policy import_candidates_staff on public.import_candidates for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

-- 7.5 Eventos (los finalizados siguen siendo legibles: páginas de archivo)
create policy events_read on public.events for select to anon, authenticated
  using (status in ('published', 'cancelled', 'postponed') or (select public.is_staff()));
create policy events_write on public.events for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

-- 7.6 Rutas
create policy routes_read on public.routes for select to anon, authenticated
  using (status = 'published' or (select public.is_staff()));
create policy routes_write on public.routes for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy route_stops_read on public.route_stops for select to anon, authenticated
  using ((select public.is_staff())
         or exists (select 1 from public.routes r where r.id = route_id and r.status = 'published'));
create policy route_stops_write on public.route_stops for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

-- 7.7 Destacados: el público sólo ve los vigentes
create policy featured_read on public.featured_placements for select to anon, authenticated
  using (active_period @> now() or (select public.is_staff()));
create policy featured_write on public.featured_placements for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

-- 7.8 Sugerencias
--   · Público (sin cuenta): NO inserta directamente; lo hace el endpoint del
--     Worker /api/sugerencias con service_role tras validar Turnstile y el
--     rate limit (ip_hash). Quedan en 'pending' hasta que el admin las modera.
--   · Las políticas para usuarios con sesión quedan listas por si algún día
--     se abren cuentas públicas.
create policy suggestions_insert_own on public.suggestions for insert to authenticated
  with check (submitted_by = (select auth.uid()) and status = 'pending' and reviewed_by is null);
create policy suggestions_read_own on public.suggestions for select to authenticated
  using (submitted_by = (select auth.uid()) or (select public.is_staff()));
create policy suggestions_review on public.suggestions for update to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy suggestions_delete on public.suggestions for delete to authenticated
  using ((select public.is_admin()));
revoke insert on public.suggestions from authenticated;
grant  insert (kind, place_id, event_id, payload, message, submitted_by, contact_email) on public.suggestions to authenticated;

-- 7.9 Reseñas: el público lee las publicadas (sin email ni IP); escribe sólo el Worker.
create policy reviews_read on public.reviews for select to anon, authenticated
  using (status = 'published' or (select public.is_staff()));
create policy reviews_moderate on public.reviews for update to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
create policy reviews_delete on public.reviews for delete to authenticated
  using ((select public.is_admin()));
revoke select on public.reviews from anon;
grant  select (id, place_id, status, rating, body, author_name, visited_on, created_at) on public.reviews to anon;
revoke insert on public.reviews from authenticated;

-- 7.10 Auditoría: lectura staff, escritura sólo vía trigger
create policy audit_log_read on public.audit_log for select to authenticated using ((select public.is_staff()));

-- Endurecimiento: anon nunca escribe en ninguna tabla.
revoke insert, update, delete, truncate on all tables in schema public from anon;

-- -----------------------------------------------------------------------------
-- 8. Funciones RPC (SECURITY INVOKER: respetan RLS)
-- -----------------------------------------------------------------------------

-- 8.1 GeoJSON compacto para el mapa (cachear en el edge; ver documento).
create or replace function public.map_places_geojson(p_category_slugs text[] default null)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(jsonb_agg(
      jsonb_build_object(
        'type', 'Feature',
        'id', p.id,
        'geometry', jsonb_build_object(
          'type', 'Point',
          'coordinates', jsonb_build_array(
            round(extensions.st_x(p.location::extensions.geometry)::numeric, 6),
            round(extensions.st_y(p.location::extensions.geometry)::numeric, 6))),
        'properties', jsonb_strip_nulls(jsonb_build_object(
          's', p.slug,
          'n', p.name,
          'c', c.slug,
          'f', coalesce(
                 (select left(fp.featured_type::text, 1) from public.featured_placements fp
                   where fp.place_id = p.id and fp.slot = 'map_pin' and fp.active_period @> now()
                   order by fp.priority desc limit 1),
                 left(p.featured_type::text, 1)),            -- 'e' editorial · 's' patrocinado
          'v', case when p.is_verified then 1 end,
          'x', case when p.operational_status <> 'open' then 1 end))
      ) order by p.id), '[]'::jsonb))
  from public.places p
  join public.categories c on c.id = p.primary_category_id
  where p.status = 'published'
    and p.operational_status <> 'permanently_closed'
    and (p_category_slugs is null or c.slug = any (p_category_slugs)
         or exists (select 1 from public.categories pc where pc.id = c.parent_id and pc.slug = any (p_category_slugs)));
$$;

-- 8.2 Lugares dentro de un bbox (listado lateral sincronizado con el mapa).
create or replace function public.places_in_bbox(
  p_min_lng double precision, p_min_lat double precision,
  p_max_lng double precision, p_max_lat double precision,
  p_category_slugs text[] default null,
  p_limit integer default 200)
returns table (id uuid, slug text, name text, name_ja text, category_slug text,
               lng double precision, lat double precision, cover_media_id uuid, operational_status public.place_operational,
               is_verified boolean, featured_type public.featured_type)
language sql stable
set search_path = ''
as $$
  select p.id, p.slug, p.name, p.name_ja, c.slug,
         extensions.st_x(p.location::extensions.geometry), extensions.st_y(p.location::extensions.geometry),
         p.cover_media_id, p.operational_status, p.is_verified, p.featured_type
  from public.places p
  join public.categories c on c.id = p.primary_category_id
  where p.status = 'published'
    and p.location operator(extensions.&&) extensions.st_makeenvelope(p_min_lng, p_min_lat, p_max_lng, p_max_lat, 4326)::extensions.geography
    and (p_category_slugs is null or c.slug = any (p_category_slugs))
  order by p.featured_type nulls last, p.is_verified desc, p.name
  limit least(greatest(p_limit, 1), 500);
$$;

-- 8.3 Cerca de mí (KNN sobre índice GiST).
create or replace function public.places_nearby(
  p_lng double precision, p_lat double precision,
  p_radius_m integer default 3000,
  p_category_slugs text[] default null,
  p_limit integer default 30)
returns table (id uuid, slug text, name text, category_slug text, distance_m integer)
language sql stable
set search_path = ''
as $$
  with origin as (
    select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as g
  )
  select p.id, p.slug, p.name, c.slug,
         round(extensions.st_distance(p.location, o.g))::int
  from public.places p
  join public.categories c on c.id = p.primary_category_id
  cross join origin o
  where p.status = 'published'
    and p.operational_status <> 'permanently_closed'
    and extensions.st_dwithin(p.location, o.g, least(p_radius_m, 50000))
    and (p_category_slugs is null or c.slug = any (p_category_slugs))
  order by p.location operator(extensions.<->) o.g
  limit least(greatest(p_limit, 1), 100);
$$;

-- 8.4 Búsqueda: texto completo + word_similarity por trigramas (tolera erratas: "kagra" → "Ramen Kagura").
create or replace function public.search_places(p_query text, p_limit integer default 20)
returns table (id uuid, slug text, name text, category_slug text, municipality text, rank real)
language sql stable
set search_path = ''
set pg_trgm.word_similarity_threshold = 0.4
as $$
  with q as (
    select websearch_to_tsquery('spanish', public.immutable_unaccent(p_query)) as ts,
           public.normalize_text(p_query) as norm
  )
  select p.id, p.slug, p.name, c.slug, r.name,
         (ts_rank(p.search_vector, q.ts) + extensions.word_similarity(q.norm, public.normalize_text(p.name)))::real as rank
  from public.places p
  cross join q
  join public.categories c on c.id = p.primary_category_id
  left join public.regions r on r.id = p.municipality_id
  where p.status = 'published'
    and char_length(p_query) between 2 and 100
    and (p.search_vector @@ q.ts or q.norm operator(extensions.<%) public.normalize_text(p.name))
  order by rank desc
  limit least(greatest(p_limit, 1), 50);
$$;

-- 8.5 Próximos eventos (caducidad aplicada aquí: ends_at >= ahora).
create or replace function public.upcoming_events(
  p_from timestamptz default now(),
  p_to timestamptz default now() + interval '90 days',
  p_region_id integer default null,
  p_limit integer default 50)
returns setof public.events
language sql stable
set search_path = ''
as $$
  select e.*
  from public.events e
  left join public.regions m on m.id = e.municipality_id
  left join public.regions pr on pr.id = m.parent_id
  where e.status in ('published', 'postponed')
    and e.period && tstzrange(p_from, p_to, '[]')
    and e.ends_at >= now()
    and (p_region_id is null or p_region_id in (m.id, pr.id, pr.parent_id))
  order by e.starts_at
  limit least(greatest(p_limit, 1), 200);
$$;

-- 8.6 Atribución agregada por lugar (pie de ficha).
create or replace function public.place_attribution(p_place_id uuid)
returns table (source public.data_source, license text, attribution text, source_url text)
language sql stable
set search_path = ''
as $$
  select distinct on (s.source) s.source, s.license, s.attribution, s.source_url
  from public.place_sources s
  where s.place_id = p_place_id
  order by s.source, s.last_seen_at desc;
$$;

-- 8.7 Cambio de rol (sólo admin).
create or replace function public.set_user_role(p_user_id uuid, p_role public.user_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.profiles set role = p_role where id = p_user_id;
end $$;
revoke execute on function public.set_user_role(uuid, public.user_role) from public, anon;
grant  execute on function public.set_user_role(uuid, public.user_role) to authenticated;

grant execute on function public.map_places_geojson(text[]),
                          public.places_in_bbox(double precision, double precision, double precision, double precision, text[], integer),
                          public.places_nearby(double precision, double precision, integer, text[], integer),
                          public.search_places(text, integer),
                          public.upcoming_events(timestamptz, timestamptz, integer, integer),
                          public.place_attribution(uuid)
  to anon, authenticated;

commit;

-- -----------------------------------------------------------------------------
-- 9. Tareas programadas (pg_cron). Ejecutar tras activar la extensión.
-- -----------------------------------------------------------------------------
create extension if not exists pg_cron;

-- Archiva eventos terminados hace más de 18 meses (las páginas pasan a 410/noindex).
select cron.schedule('nipomapa-archive-events', '15 3 * * *', $$
  update public.events set status = 'archived'
  where status in ('published', 'cancelled', 'postponed') and ends_at < now() - interval '18 months'
$$);

-- RGPD: borra email e IP hash de sugerencias y reseñas con más de 90 días.
select cron.schedule('nipomapa-purge-suggestion-pii', '30 3 * * *', $$
  update public.suggestions set contact_email = null, ip_hash = null
  where created_at < now() - interval '90 days' and (contact_email is not null or ip_hash is not null);
  update public.reviews set contact_email = null, ip_hash = null
  where created_at < now() - interval '90 days' and (contact_email is not null or ip_hash is not null);
$$);

-- Limpia destacados caducados hace más de 1 año y recalcula contadores SEO.
select cron.schedule('nipomapa-housekeeping', '45 3 * * *', $$
  delete from public.featured_placements where ends_at < now() - interval '1 year';
  select public.refresh_region_counts();
$$);

-- -----------------------------------------------------------------------------
-- 10. Datos semilla (taxonomía inicial)
-- -----------------------------------------------------------------------------
begin;

insert into public.categories (slug, name_es, name_ja, sort_order, color, icon) values
  ('gastronomia', 'Gastronomía',            '食',     10, '#C8102E', 'gastronomia'),
  ('tiendas',     'Tiendas',                '店',     20, '#1F4E79', 'tiendas'),
  ('cultura',     'Cultura',                '文化',   30, '#6B4C9A', 'cultura'),
  ('naturaleza',  'Jardines y naturaleza',  '庭園',   40, '#3A7D44', 'naturaleza'),
  ('oficial',     'Organismos oficiales',   '公的機関', 50, '#4A4A4A', 'oficial');

insert into public.categories (parent_id, slug, name_es, name_ja, sort_order, osm_match)
select c.id, v.slug, v.name_es, v.name_ja, v.sort_order, v.osm_match::jsonb
from (values
  ('gastronomia', 'restaurantes-japoneses', 'Restaurantes japoneses', '日本料理', 1, '[{"amenity":"restaurant","cuisine":"japanese"}]'),
  ('gastronomia', 'ramen',                  'Ramen',                  'ラーメン', 2, '[{"amenity":"restaurant","cuisine":"ramen"}]'),
  ('gastronomia', 'sushi',                  'Sushi',                  '寿司',     3, '[{"amenity":"restaurant","cuisine":"sushi"}]'),
  ('gastronomia', 'izakayas',               'Izakayas',               '居酒屋',   4, '[]'),
  ('gastronomia', 'cafeterias-matcha',      'Cafeterías y matcha',    'カフェ',   5, '[{"amenity":"cafe","cuisine":"japanese"}]'),
  ('gastronomia', 'pastelerias-japonesas',  'Pastelerías japonesas',  '和菓子',   6, '[{"shop":"confectionery","cuisine":"japanese"}]'),
  ('tiendas',     'manga-anime',            'Manga y anime',          '漫画・アニメ', 1, '[{"shop":"books","books":"comic"},{"shop":"anime"}]'),
  ('tiendas',     'supermercados-asiaticos','Supermercados asiáticos','アジア食品', 2, '[{"shop":"supermarket","origin":"asian"}]'),
  ('tiendas',     'artesania-japonesa',     'Artesanía y regalos',    '工芸品',   3, '[]'),
  ('cultura',     'museos',                 'Museos y colecciones',   '博物館',   1, '[{"tourism":"museum"}]'),
  ('cultura',     'centros-culturales',     'Centros culturales',     '文化センター', 2, '[]'),
  ('cultura',     'artes-marciales',        'Dojos y artes marciales','道場',     3, '[{"leisure":"sports_centre","sport":"judo"},{"sport":"karate"},{"sport":"aikido"},{"sport":"kendo"}]'),
  ('naturaleza',  'jardines-japoneses',     'Jardines japoneses',     '日本庭園', 1, '[{"leisure":"garden","garden:style":"japanese"}]'),
  ('oficial',     'embajada-consulados',    'Embajada y consulados',  '大使館・領事館', 1, '[{"office":"diplomatic","country":"JP"}]'),
  ('oficial',     'organismos',             'Organismos y fundaciones','団体',     2, '[]')
) as v(parent_slug, slug, name_es, name_ja, sort_order, osm_match)
join public.categories c on c.slug = v.parent_slug;

insert into public.event_types (slug, name_es) values
  ('matsuri', 'Matsuri y festivales'),
  ('salon-manga', 'Salones de manga y anime'),
  ('exposicion', 'Exposiciones'),
  ('taller', 'Talleres'),
  ('cine', 'Cine y ciclos'),
  ('gastronomico', 'Eventos gastronómicos'),
  ('conferencia', 'Charlas y conferencias'),
  ('deportivo', 'Artes marciales y deporte');

commit;
