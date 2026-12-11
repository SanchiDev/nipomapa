-- =============================================================================
-- NipoMapa · «Matcha y dulces»
-- -----------------------------------------------------------------------------
-- Las pastelerías japonesas se fusionan en la subcategoría 'cafeterias-matcha',
-- renombrada «Matcha y dulces».
-- 1. Si aún existe 'pastelerias-japonesas', mueve sus lugares, sugerencias y
--    destacados a 'cafeterias-matcha' y la borra.
-- 2. public.osm_category_slug() deja de devolver 'pastelerias-japonesas'.
--    ESPEJO de categoryFor() en scripts/import-osm.ts: mismo orden de reglas.
-- Idempotente: si la fusión ya se hizo a mano en Supabase, no cambia nada más.
-- =============================================================================
begin;

-- 1. Fusión ---------------------------------------------------------------------
update public.categories set name_es = 'Matcha y dulces' where slug = 'cafeterias-matcha';

do $$
declare
  old_id smallint := (select id from public.categories where slug = 'pastelerias-japonesas');
  new_id smallint := (select id from public.categories where slug = 'cafeterias-matcha');
begin
  if old_id is null or new_id is null then
    return;
  end if;
  update public.places set primary_category_id = new_id where primary_category_id = old_id;
  insert into public.place_categories (place_id, category_id)
    select place_id, new_id from public.place_categories where category_id = old_id
    on conflict do nothing;
  delete from public.place_categories where category_id = old_id;
  update public.import_candidates set suggested_category_id = new_id where suggested_category_id = old_id;
  update public.featured_placements set category_id = new_id where category_id = old_id;
  update public.categories set parent_id = new_id where parent_id = old_id;
  delete from public.categories where id = old_id;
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

-- Comprobación
select c.slug, c.name_es, count(p.id) as lugares
from public.categories c
left join public.places p on p.primary_category_id = c.id
where c.slug in ('cafeterias-matcha', 'pastelerias-japonesas')
group by c.slug, c.name_es;
