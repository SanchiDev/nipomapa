-- Clasificación de la cola de revisión (npm run auditar:calidad). Requiere 20261217210000.
--
-- El script nunca cierra ni archiva: guarda las señales y un grupo, y una persona decide
-- en /admin. Grupos:
--   cierre-probable  borrado en OSM (sin sustituto con el mismo nombre), cerrado en OSM,
--                    o web caída + otra señal de abandono y nada que lo respalde
--   revisar          el resto, ordenado por review_score
--   respaldado       calle comercial, edición reciente en OSM o cadena conocida: sale de la cola

alter table public.place_quality
  add column if not exists osm_version       integer,
  add column if not exists osm_edited_at     timestamptz,
  add column if not exists osm_closed_reason text,
  add column if not exists commerce_75m      integer,
  add column if not exists commerce_150m     integer,
  add column if not exists review_group      text check (review_group in ('cierre-probable', 'revisar', 'respaldado')),
  add column if not exists review_score      integer,
  add column if not exists review_evidence   text[] not null default '{}',
  add column if not exists audited_at        timestamptz;

create index if not exists place_quality_review_group_idx on public.place_quality (review_group);
