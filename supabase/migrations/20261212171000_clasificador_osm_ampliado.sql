-- =============================================================================
-- NipoMapa · Clasificador OSM ampliado (sincronización mensual)
-- -----------------------------------------------------------------------------
-- Requiere 20261212170000_lugares_pending.sql (aplicarla antes, aparte).
-- 1. public.osm_category_slug() aprende:
--    · garden:type=japanese / garden:style=japanese → jardines-japoneses, aunque
--      el elemento sea leisure=park u otra cosa.
--    · Tiendas de libros, regalos, papelería o arte con «manga», «anime» u
--      «otaku» en el nombre → manga-anime.
--    · Ramen, sushi e izakayas también por el NOMBRE del restaurante, no sólo por
--      cuisine («Ramen Kagura» sin cuisine=ramen → ramen).
--    ESPEJO de categoryFor() en scripts/lib/osm-rules.ts: mismo orden de reglas.
-- 2. Reclasifica los lugares OSM ya importados cuya subcategoría cambia, sin tocar
--    las fijadas a mano (locked_fields contiene 'primary_category_id') y sin borrar
--    las categorías secundarias de los demás lugares.
-- 3. Índice para la cola de revisión de /admin/pendientes.
-- Idempotente: se puede ejecutar varias veces.
-- =============================================================================
begin;

-- 1. Clasificador OSM -----------------------------------------------------------
create or replace function public.osm_category_slug(tags jsonb)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case
    when tags->>'office' = 'diplomatic' then 'embajada-consulados'
    when tags->>'leisure' = 'garden' or tags->>'garden:type' = 'japanese' or tags->>'garden:style' = 'japanese' then 'jardines-japoneses'
    when tags->>'leisure' = 'park' then 'parques'
    when tags ? 'sport' or tags->>'leisure' in ('dojo', 'sports_centre') or tags->>'amenity' = 'dojo' then 'artes-marciales'
    -- «Centros y cultura»: museos, centros culturales, asociaciones y fundaciones.
    when tags->>'tourism' in ('museum', 'gallery')
      or tags->>'amenity' in ('arts_centre', 'community_centre', 'cultural_centre')
      or tags ? 'club' or tags->>'office' in ('association', 'ngo', 'foundation') then 'centros-culturales'
    when tags->>'shop' = 'anime' then 'manga-anime'
    when tags->>'shop' in ('books', 'gift', 'stationery', 'art', 'craft') and coalesce(tags->>'name', '') ~* '(manga|anime|otaku)' then 'manga-anime'
    when tags->>'shop' = 'books' and coalesce(tags->>'books', '') ~* '(comic|manga)' then 'manga-anime'
    when tags->>'shop' = 'books' then 'librerias'
    when tags->>'shop' in ('supermarket', 'convenience', 'grocery', 'food') then 'supermercados-asiaticos'
    when tags->>'shop' in ('pottery', 'stationery', 'craft', 'gift', 'art', 'houseware') then 'ceramica-papeleria'
    when tags->>'amenity' = 'karaoke_box' or tags->>'leisure' = 'karaoke_box'
      or (tags->>'amenity' in ('bar', 'pub', 'nightclub') and coalesce(tags->>'karaoke', '') ~ '^(yes|only)$') then 'karaoke'
    when tags->>'amenity' in ('restaurant', 'fast_food', 'cafe', 'ice_cream') or tags->>'shop' in ('confectionery', 'pastry', 'bakery', 'tea') then
      case
        -- «Matcha y dulces»: cafeterías, tés, pastelerías y heladerías japonesas.
        when tags->>'shop' in ('confectionery', 'pastry', 'bakery', 'tea') or tags->>'amenity' in ('cafe', 'ice_cream') then 'cafeterias-matcha'
        -- Cocina + nombre: «Ramen Kagura» sin cuisine=ramen también es ramen.
        when lower(coalesce(tags->>'cuisine', '') || ' ' || coalesce(tags->>'name', '')) ~ '(ramen|udon|soba|noodle)' then 'ramen'
        when lower(coalesce(tags->>'cuisine', '') || ' ' || coalesce(tags->>'name', '')) ~ 'sushi' then 'sushi'
        when lower(coalesce(tags->>'cuisine', '') || ' ' || coalesce(tags->>'name', '')) ~ '(izakaya|yakitori)' then 'izakayas'
        else 'restaurantes-japoneses'
      end
    else null
  end
$$;
comment on function public.osm_category_slug(jsonb) is 'Clasifica etiquetas OSM en una subcategoría de NipoMapa. Mantener en sincronía con scripts/lib/osm-rules.ts.';

-- 2. Reclasificación (sin tocar categorías fijadas a mano) ----------------------
create temporary table reclasificados on commit drop as
with classified as (
  select distinct on (s.place_id) s.place_id, c.id as category_id
  from public.place_sources s
  join public.categories c on c.slug = public.osm_category_slug(s.raw)
  where s.source = 'osm' and s.raw is not null
  order by s.place_id, s.last_seen_at desc
)
select p.id as place_id, p.primary_category_id as old_category_id, cl.category_id as new_category_id
from public.places p
join classified cl on cl.place_id = p.id
where p.primary_category_id is distinct from cl.category_id
  and not ('primary_category_id' = any (p.locked_fields));

update public.places p
set primary_category_id = r.new_category_id
from reclasificados r
where p.id = r.place_id;

delete from public.place_categories pc
using reclasificados r
where pc.place_id = r.place_id and pc.category_id = r.old_category_id;
insert into public.place_categories (place_id, category_id)
select place_id, new_category_id from reclasificados
on conflict do nothing;

-- 3. Cola de revisión -------------------------------------------------------------
create index if not exists places_pending_idx on public.places (primary_category_id, created_at) where status = 'pending';

commit;

-- Comprobación: pendientes y publicados por subcategoría
select c.slug,
       count(p.id) filter (where p.status = 'published') as publicados,
       count(p.id) filter (where p.status = 'pending')   as pendientes
from public.categories c
left join public.places p on p.primary_category_id = c.id
where c.parent_id is not null
group by c.slug, c.sort_order order by c.slug;
