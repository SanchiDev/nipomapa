-- =============================================================================
-- NipoMapa · Cultura en dos subcategorías
-- -----------------------------------------------------------------------------
-- La rama Cultura y Tradición queda en:
--   · artes-marciales     «Artes marciales y Dojos»  (judo, karate, aikido, kendo…)
--   · centros-culturales  «Centros y cultura»        (centros, fundaciones,
--                          asociaciones, museos y espacios emblemáticos)
-- 1. Renombra ambas y fusiona 'museos' y 'asociaciones' en 'centros-culturales'
--    (lugares, candidatos de importación y destacados), y las borra.
-- 2. public.osm_category_slug() deja de devolver 'museos' y 'asociaciones'.
--    ESPEJO de categoryFor() en scripts/import-osm.ts: mismo orden de reglas.
-- Idempotente: se puede ejecutar varias veces.
-- =============================================================================
begin;

-- 1. Taxonomía --------------------------------------------------------------------
update public.categories set name_es = 'Artes marciales y Dojos', name_ja = '武道', sort_order = 1
where slug = 'artes-marciales';
update public.categories set name_es = 'Centros y cultura', name_ja = '文化', sort_order = 2
where slug = 'centros-culturales';

do $$
declare
  new_id smallint := (select id from public.categories where slug = 'centros-culturales');
  old_id smallint;
begin
  if new_id is null then
    raise exception 'Falta la subcategoría centros-culturales';
  end if;
  for old_id in select id from public.categories where slug in ('museos', 'asociaciones') loop
    update public.places set primary_category_id = new_id where primary_category_id = old_id;
    insert into public.place_categories (place_id, category_id)
      select place_id, new_id from public.place_categories where category_id = old_id
      on conflict do nothing;
    delete from public.place_categories where category_id = old_id;
    update public.import_candidates set suggested_category_id = new_id where suggested_category_id = old_id;
    update public.featured_placements set category_id = new_id where category_id = old_id;
    update public.categories set parent_id = new_id where parent_id = old_id;
    delete from public.categories where id = old_id;
  end loop;
end $$;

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
    -- «Centros y cultura»: museos, centros culturales, asociaciones y fundaciones.
    when tags->>'tourism' in ('museum', 'gallery')
      or tags->>'amenity' in ('arts_centre', 'community_centre', 'cultural_centre')
      or tags ? 'club' or tags->>'office' in ('association', 'ngo', 'foundation') then 'centros-culturales'
    when tags->>'shop' = 'anime' then 'manga-anime'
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
        when coalesce(tags->>'cuisine', '') ~* '(ramen|udon|soba|noodle)' then 'ramen'
        when coalesce(tags->>'cuisine', '') ~* 'sushi' then 'sushi'
        when coalesce(tags->>'cuisine', '') ~* '(izakaya|yakitori)' then 'izakayas'
        else 'restaurantes-japoneses'
      end
    else null
  end
$$;
comment on function public.osm_category_slug(jsonb) is 'Clasifica etiquetas OSM en una subcategoría de NipoMapa. Mantener en sincronía con scripts/import-osm.ts.';

commit;

-- Comprobación: lugares por subcategoría de Cultura
select c.slug, c.name_es, count(p.id) as lugares
from public.categories c
join public.categories r on r.id = c.parent_id and r.slug = 'cultura'
left join public.places p on p.primary_category_id = c.id
group by c.slug, c.name_es, c.sort_order order by c.sort_order;
