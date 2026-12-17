-- Calidad de datos de los lugares (npm run auditar:calidad y /admin).
--
-- Tabla aparte de places para no tocar sus políticas públicas ni su updated_at: sólo la
-- escribe el script (service_role) y sólo la lee el equipo en /admin.
--  - web_*: última comprobación de places.website. web_status = 'dead' cuando el dominio
--    no existe (ENOTFOUND) o responde 404/410 en dos comprobaciones separadas.
--    web_url guarda la URL comprobada: si alguien cambia la web, el aviso deja de valer.
--  - osm_*: última consulta del elemento OSM enlazado. osm_missing_since = ya no existe
--    en OSM (alguien lo borró, casi siempre porque el local cerró).

create table if not exists public.place_quality (
  place_id            uuid primary key references public.places (id) on delete cascade,
  web_url             text,
  web_status          text check (web_status in ('ok', 'dead', 'unknown')),
  web_detail          text,
  web_checked_at      timestamptz,
  web_dead_since      timestamptz,
  osm_checked_at      timestamptz,
  osm_missing_since   timestamptz,
  osm_enriched_at     timestamptz,
  osm_enriched_fields text[] not null default '{}',
  updated_at          timestamptz not null default now()
);
comment on table public.place_quality is 'Avisos de calidad por lugar (web caída, borrado en OSM). Escribe npm run auditar:calidad; lee /admin.';

create index if not exists place_quality_web_dead_idx on public.place_quality (place_id) where web_status = 'dead';
create index if not exists place_quality_osm_missing_idx on public.place_quality (place_id) where osm_missing_since is not null;

alter table public.place_quality enable row level security;
revoke all on public.place_quality from anon;
drop policy if exists place_quality_staff on public.place_quality;
create policy place_quality_staff on public.place_quality for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));
