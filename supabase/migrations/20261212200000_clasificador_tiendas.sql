-- =============================================================================
-- NipoMapa · Clasificador OSM: shop=comics, shop=oriental y shop=japanese
-- -----------------------------------------------------------------------------
-- La consulta de tiendas de scripts/lib/osm-rules.ts ahora pide también estas
-- etiquetas exactas:
--   · shop=comics                  → manga-anime
--   · shop=oriental, shop=japanese → supermercados-asiaticos (los bazares con
--     «Japón» en el nombre los descarta antes el importador)
-- ESPEJO de categoryFor() en scripts/lib/osm-rules.ts: mismo orden de reglas.
-- No reclasifica nada: ningún lugar importado tiene aún esas etiquetas.
-- Requiere 20261212170000 y 20261212171000. Idempotente.
-- =============================================================================
begin;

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
    when tags->>'shop' in ('anime', 'comics') then 'manga-anime'
    when tags->>'shop' in ('books', 'gift', 'stationery', 'art', 'craft') and coalesce(tags->>'name', '') ~* '(manga|anime|otaku)' then 'manga-anime'
    when tags->>'shop' = 'books' and coalesce(tags->>'books', '') ~* '(comic|manga)' then 'manga-anime'
    when tags->>'shop' = 'books' then 'librerias'
    -- shop=oriental|japanese (tienda de productos asiáticos/japoneses): con los supermercados.
    when tags->>'shop' in ('supermarket', 'convenience', 'grocery', 'food', 'oriental', 'japanese') then 'supermercados-asiaticos'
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

commit;
