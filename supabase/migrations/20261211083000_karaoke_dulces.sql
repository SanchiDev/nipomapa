-- =============================================================================
-- NipoMapa · Karaoke japonés y dulces japoneses
-- -----------------------------------------------------------------------------
-- 1. Nueva subcategoría 'karaoke' en Tiendas y Ocio.
-- 2. public.osm_category_slug() reconoce karaoke (amenity/leisure=karaoke_box o
--    bar/pub/nightclub con karaoke=yes|only) y dulces japoneses (heladerías y
--    cafeterías con mochi, taiyaki, dorayaki, wagashi… en cuisine o en el nombre).
--    ESPEJO de categoryFor() en scripts/import-osm.ts: mismo orden de reglas.
-- 3. Reclasifica los lugares OSM ya importados, respetando las categorías
--    fijadas a mano (locked_fields contiene 'primary_category_id').
-- Idempotente: se puede ejecutar varias veces.
-- =============================================================================
begin;

-- 1. Subcategoría Karaoke --------------------------------------------------------
insert into public.categories (slug, name_es, name_ja, sort_order, parent_id, is_active)
select 'karaoke', 'Karaoke', 'カラオケ', 5, p.id, true
from public.categories p where p.slug = 'tiendas'
on conflict (slug) do update
  set name_es = excluded.name_es, name_ja = excluded.name_ja, sort_order = excluded.sort_order,
      parent_id = excluded.parent_id, is_active = true;

-- 2. Clasificador OSM -----------------------------------------------------------
create or replace function public.osm_category_slug(tags jsonb)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select case
    when tags->>'office' = 'diplomatic' then 'embajada-consulados'
    when tags->>'leisure' = 'garden' then 'jardines-japoneses'
    when tags->>'leisure' = 'park' then 'parques'
    when tags ? 'sport' or tags->>'leisure' in ('dojo', 'sports_centre') or tags->>'amenity' = 'dojo' then 'artes-marciales'
    when tags->>'tourism' in ('museum', 'gallery') then 'museos'
    when tags->>'amenity' in ('arts_centre', 'community_centre', 'cultural_centre') then 'centros-culturales'
    when tags ? 'club' or tags->>'office' in ('association', 'ngo', 'foundation') then 'asociaciones'
    when tags->>'shop' = 'anime' then 'manga-anime'
    when tags->>'shop' = 'books' and coalesce(tags->>'books', '') ~* '(comic|manga)' then 'manga-anime'
    when tags->>'shop' = 'books' then 'librerias'
    when tags->>'shop' in ('supermarket', 'convenience', 'grocery', 'food') then 'supermercados-asiaticos'
    when tags->>'shop' in ('pottery', 'stationery', 'craft', 'gift', 'art', 'houseware') then 'ceramica-papeleria'
    when tags->>'amenity' = 'karaoke_box' or tags->>'leisure' = 'karaoke_box'
      or (tags->>'amenity' in ('bar', 'pub', 'nightclub') and coalesce(tags->>'karaoke', '') ~ '^(yes|only)$') then 'karaoke'
    when tags->>'amenity' in ('restaurant', 'fast_food', 'cafe', 'ice_cream') or tags->>'shop' in ('confectionery', 'pastry', 'bakery', 'tea') then
      case
        when tags->>'shop' in ('confectionery', 'pastry', 'bakery') or tags->>'amenity' = 'ice_cream' then 'pastelerias-japonesas'
        when tags->>'amenity' = 'cafe'
          and (coalesce(tags->>'cuisine', '') || ' ' || coalesce(tags->>'name', ''))
              ~* '(mochi|taiyaki|dorayaki|wagashi|dango|daifuku|castella|kasutera|melon ?pan)' then 'pastelerias-japonesas'
        when tags->>'amenity' = 'cafe' or tags->>'shop' = 'tea' then 'cafeterias-matcha'
        when coalesce(tags->>'cuisine', '') ~* '(ramen|udon|soba|noodle)' then 'ramen'
        when coalesce(tags->>'cuisine', '') ~* 'sushi' then 'sushi'
        when coalesce(tags->>'cuisine', '') ~* '(izakaya|yakitori)' then 'izakayas'
        else 'restaurantes-japoneses'
      end
    else null
  end
$$;
comment on function public.osm_category_slug(jsonb) is 'Clasifica etiquetas OSM en una subcategoría de NipoMapa. Mantener en sincronía con scripts/import-osm.ts.';

-- 3. Reclasificación (sin tocar categorías fijadas a mano) ----------------------
with classified as (
  select distinct on (s.place_id) s.place_id, c.id as category_id
  from public.place_sources s
  join public.categories c on c.slug = public.osm_category_slug(s.raw)
  where s.source = 'osm' and s.raw is not null
  order by s.place_id, s.last_seen_at desc
)
update public.places p
set primary_category_id = cl.category_id
from classified cl
where p.id = cl.place_id
  and p.primary_category_id is distinct from cl.category_id
  and not ('primary_category_id' = any (p.locked_fields));

delete from public.place_categories pc
using public.places p
where pc.place_id = p.id and pc.category_id <> p.primary_category_id;
insert into public.place_categories (place_id, category_id)
select id, primary_category_id from public.places
on conflict do nothing;

commit;

-- Comprobación: lugares por subcategoría afectada
select c.slug, count(p.id) as lugares
from public.categories c
left join public.places p on p.primary_category_id = c.id and p.status = 'published'
where c.slug in ('karaoke', 'pastelerias-japonesas', 'cafeterias-matcha')
group by c.slug order by c.slug;
